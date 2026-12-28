import { describe, expect, it } from "vitest";
import {
  buildAlphaMaskBytes,
  computeForegroundAlpha,
  computeSegmentationRoi,
  decontaminateAlphaEdges,
  fillInteriorMaskHoles,
  hexToRgb,
  smoothstep,
} from "../src/lib/bgRemoval";
import {
  imageDataToModnetTensor,
  MODNET_INPUT_SIZE,
  modnetOutputToPortraitMask,
} from "../src/lib/hdMatting";

describe("bgRemoval pure alpha math", () => {
  it("clamps smoothstep to [0, 1] with smooth midpoint", () => {
    expect(smoothstep(0.2, 0.8, 0.0)).toBe(0);
    expect(smoothstep(0.2, 0.8, 1.0)).toBe(1);
    expect(smoothstep(0.2, 0.8, 0.5)).toBeCloseTo(0.5, 5);
  });

  it("maps background probabilities to foreground alpha across feather modes", () => {
    for (const mode of ["tight", "balanced", "soft"] as const) {
      expect(computeForegroundAlpha(0.02, mode)).toBe(255);
      expect(computeForegroundAlpha(0.98, mode)).toBe(0);
    }
    expect(computeForegroundAlpha(0.75, "tight")).toBe(0);
    expect(computeForegroundAlpha(0.75, "soft")).toBeGreaterThan(0);
  });

  it("builds RGBA mask bytes correctly for background vs foreground masks", () => {
    const probs = new Float32Array([0.0, 0.5, 1.0]);
    const bgBytes = buildAlphaMaskBytes(probs, 3, 1, {
      isBackgroundMask: true,
      mode: "balanced",
    });
    expect(bgBytes.length).toBe(12);
    expect(bgBytes[3]).toBe(255);
    expect(bgBytes[11]).toBe(0);

    const fgBytes = buildAlphaMaskBytes(probs, 3, 1, {
      isBackgroundMask: false,
      mode: "balanced",
    });
    expect(fgBytes[3]).toBe(0);
    expect(fgBytes[11]).toBe(255);
  });

  it("computes tighter ROI for wide selfies and skips when face fills frame", () => {
    const wideSelfie = {
      leftEye: { x: 0.46, y: 0.28 },
      rightEye: { x: 0.54, y: 0.28 },
      forehead: { x: 0.5, y: 0.22 },
      chin: { x: 0.5, y: 0.36 },
    };
    const roi = computeSegmentationRoi(wideSelfie, 3000, 4000);
    expect(roi).not.toBeNull();
    expect(roi!.width).toBeLessThan(3000);
    expect(roi!.height).toBeLessThan(4000);
    expect(roi!.x).toBeGreaterThanOrEqual(0);
    expect(roi!.y).toBeGreaterThanOrEqual(0);

    const tightPortrait = {
      leftEye: { x: 0.35, y: 0.42 },
      rightEye: { x: 0.65, y: 0.42 },
      forehead: { x: 0.5, y: 0.2 },
      chin: { x: 0.5, y: 0.72 },
    };
    expect(computeSegmentationRoi(tightPortrait, 1000, 1200)).toBeNull();
  });

  it("decontaminates semi-transparent boundary pixels toward target backdrop", () => {
    expect(hexToRgb("#FFFFFF")).toEqual([255, 255, 255]);
    const rgba = new Uint8ClampedArray([
      40, 40, 40, 100, // semi-transparent edge pixel -> should lighten
      40, 40, 40, 255, // solid interior -> untouched
      40, 40, 40, 0,   // fully transparent -> untouched
    ]);
    decontaminateAlphaEdges(rgba, [255, 255, 255]);
    expect(rgba[0]).toBeGreaterThan(40);
    expect(rgba[4]).toBe(40);
    expect(rgba[8]).toBe(40);
  });

  it("fills enclosed interior holes while preserving exterior background", () => {
    // 7x7 grid: outer ring is background (1.0), interior 5x5 is foreground (0.0)
    // except center pixel (3,3) which simulates a specular highlight hole (0.95).
    const w = 7;
    const h = 7;
    const bg = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const isOuter = x === 0 || x === w - 1 || y === 0;
        bg[y * w + x] = isOuter ? 1.0 : 0.0;
      }
    }
    bg[3 * w + 3] = 0.95; // enclosed shoulder highlight hole

    const filled = fillInteriorMaskHoles(bg, w, h, 0.5);
    expect(filled[0]).toBe(1.0);          // exterior corner stays background
    expect(filled[3 * w + 3]).toBe(0);    // interior hole closed to foreground
    expect(filled[2 * w + 3]).toBe(0);    // foreground stays foreground
  });

  it("converts RGBA pixels to normalized CHW Float32Array for MODNet", () => {
    const rgba = new Uint8ClampedArray([
      0, 127.5, 255, 255,
      255, 0, 127.5, 255,
    ]);
    const tensor = imageDataToModnetTensor(rgba, 2, 1);
    expect(tensor.length).toBe(3 * 2 * 1);
    // R plane: -1, +1
    expect(tensor[0]).toBeCloseTo(-1, 3);
    expect(tensor[1]).toBeCloseTo(1, 3);
    // G plane: ~0, -1
    expect(tensor[2]).toBeCloseTo(0, 1);
    expect(tensor[3]).toBeCloseTo(-1, 3);
    // B plane: +1, ~0
    expect(tensor[4]).toBeCloseTo(1, 3);
    expect(tensor[5]).toBeCloseTo(0, 1);

    const fullRgba = new Uint8ClampedArray(MODNET_INPUT_SIZE * MODNET_INPUT_SIZE * 4);
    expect(imageDataToModnetTensor(fullRgba, MODNET_INPUT_SIZE, MODNET_INPUT_SIZE).length).toBe(
      3 * MODNET_INPUT_SIZE * MODNET_INPUT_SIZE,
    );
  });

  it("wraps MODNet output into a clamped foreground PortraitMask", () => {
    const raw = new Float32Array([-0.2, 0.5, 1.4, Number.NaN]);
    const mask = modnetOutputToPortraitMask(raw, 2, 2, null);
    expect(mask.isBackgroundMask).toBe(false);
    expect(mask.modelName).toBe("MODNet HD (512px)");
    expect(mask.width).toBe(2);
    expect(mask.height).toBe(2);
    expect(mask.roi).toBeNull();
    expect(Array.from(mask.probs)).toEqual([0, 0.5, 1, 0]);

    const roi = { x: 10, y: 20, width: 300, height: 400 };
    const roiMask = modnetOutputToPortraitMask(new Float32Array([0.1, 0.9, 0.2, 0.8]), 2, 2, roi);
    expect(roiMask.roi).toEqual(roi);
    expect(roiMask.modelName).toContain("ROI");
  });
});
