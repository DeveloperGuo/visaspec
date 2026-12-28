import { describe, expect, it } from "vitest";
import { SPEC_BY_ID } from "../src/data/specs";
import {
  DEFAULT_CROP,
  computeAutoCropFromLandmarks,
  computePrintSheetLayout,
  evaluateCompliance,
  isLowerFrameCovered,
  mmToPixels,
} from "../src/lib/biometrics";

describe("biometric geometry math", () => {
  it("converts millimeters to 300-DPI pixels accurately", () => {
    expect(mmToPixels(50.8, 300)).toBe(600);
    expect(mmToPixels(35, 300)).toBe(413);
    expect(mmToPixels(45, 300)).toBe(531);
  });

  it("packs optimal photo counts in both safe_bleed and max_pack modes", () => {
    const usSafe = computePrintSheetLayout(SPEC_BY_ID.get("us-passport")!, 6, 4, 300, "safe_bleed");
    expect(usSafe.count).toBe(2);
    for (const tile of usSafe.tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(60);
      expect(tile.y).toBeGreaterThanOrEqual(60);
      expect(tile.x + tile.width).toBeLessThanOrEqual(1740);
      expect(tile.y + tile.height).toBeLessThanOrEqual(1140);
    }

    const usMax = computePrintSheetLayout(SPEC_BY_ID.get("us-passport")!, 6, 4, 300, "max_pack");
    expect(usMax.sheetWidthPx).toBe(1800);
    expect(usMax.sheetHeightPx).toBe(1200);
    expect(usMax.count).toBe(6);

    const jpVisaMax = computePrintSheetLayout(SPEC_BY_ID.get("japan-visa")!, 6, 4, 300, "max_pack");
    expect(jpVisaMax.count).toBe(6);

    const jp35Safe = computePrintSheetLayout(SPEC_BY_ID.get("japan-passport")!, 6, 4, 300, "safe_bleed");
    expect(jp35Safe.count).toBeGreaterThanOrEqual(4);
    const jp35Max = computePrintSheetLayout(SPEC_BY_ID.get("japan-passport")!, 6, 4, 300, "max_pack");
    expect(jp35Max.count).toBe(8);

    const canadaMax = computePrintSheetLayout(SPEC_BY_ID.get("canada-passport")!, 6, 4, 300, "max_pack");
    expect(canadaMax.count).toBe(4);
    expect(canadaMax.rotated).toBe(true);
  });

  it("computes auto-crop rotation, zoom, and offsets from facial landmarks", () => {
    const spec = SPEC_BY_ID.get("us-passport")!;
    const landmarks = {
      leftEye: { x: 0.42, y: 0.43 },
      rightEye: { x: 0.58, y: 0.45 }, // slightly tilted
      forehead: { x: 0.5, y: 0.3 },
      chin: { x: 0.5, y: 0.66 },
    };
    const crop = computeAutoCropFromLandmarks(landmarks, 1000, 1200, spec);
    expect(crop.rotationDeg).toBeLessThan(0);
    expect(crop.zoom).toBeGreaterThanOrEqual(0.8);
    expect(crop.zoom).toBeLessThanOrEqual(3.5);
    expect(Math.abs(crop.offsetX)).toBeLessThan(0.5);
    expect(Math.abs(crop.offsetY)).toBeLessThan(0.5);

    const checks = evaluateCompliance({
      crop,
      imgW: 1000,
      imgH: 1200,
      spec,
      landmarks,
      estimatedKb: 140,
      bgRemoved: true,
      quality: { sharpnessScore: 42, meanBrightness: 148, leftRightDiff: 8 },
    });
    expect(checks.find((c) => c.id === "geometry")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "head-ratio")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "eye-line")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "background")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "sharpness")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "lighting")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "filesize")?.status).toBe("pass");
  });

  it("flags soft focus and dim lighting in compliance checks", () => {
    const spec = SPEC_BY_ID.get("us-passport")!;
    const checks = evaluateCompliance({
      crop: DEFAULT_CROP,
      imgW: 800,
      imgH: 800,
      spec,
      quality: { sharpnessScore: 8, meanBrightness: 78, leftRightDiff: 10 },
    });
    expect(checks.find((c) => c.id === "sharpness")?.status).toBe("warn");
    expect(checks.find((c) => c.id === "lighting")?.status).toBe("warn");
  });

  it("flags oversized digital files and undersized China COVA files", () => {
    const ds160 = SPEC_BY_ID.get("us-visa-ds160")!;
    const over = evaluateCompliance({
      crop: DEFAULT_CROP,
      imgW: 800,
      imgH: 800,
      spec: ds160,
      estimatedKb: 310,
      bgRemoved: false,
    });
    expect(over.find((c) => c.id === "filesize")?.status).toBe("fail");
    expect(over.find((c) => c.id === "background")?.status).toBe("warn");

    const china = SPEC_BY_ID.get("china-visa")!;
    const under = evaluateCompliance({
      crop: DEFAULT_CROP,
      imgW: 800,
      imgH: 1000,
      spec: china,
      estimatedKb: 25,
    });
    expect(under.find((c) => c.id === "filesize")?.status).toBe("warn");
  });

  it("detects exposed bottom/side photo edges and nudges auto-crop zoom to stay flush", () => {
    const spec = SPEC_BY_ID.get("us-passport")!;
    expect(
      isLowerFrameCovered({ zoom: 0.86, offsetX: 0, offsetY: -0.05, rotationDeg: 0 }, 864, 1152, 600, 600),
    ).toBe(false);
    expect(
      isLowerFrameCovered({ zoom: 1.05, offsetX: 0, offsetY: 0, rotationDeg: 0 }, 864, 1152, 600, 600),
    ).toBe(true);

    // Normal ~6-deg tilted portrait with room around shoulders auto-nudges zoom so edges stay flush
    const normalLandmarks = {
      leftEye: { x: 0.43, y: 0.415 },
      rightEye: { x: 0.57, y: 0.4 },
      forehead: { x: 0.5, y: 0.31 },
      chin: { x: 0.5, y: 0.59 },
    };
    const normalCrop = computeAutoCropFromLandmarks(normalLandmarks, 864, 1152, spec);
    expect(isLowerFrameCovered(normalCrop, 864, 1152, spec.digitalWidthPx, spec.digitalHeightPx)).toBe(true);

    // Extremely close-up tilted portrait caps zoom within official headMaxPct and warns on edge-margin
    const tightLandmarks = {
      leftEye: { x: 0.42, y: 0.43 },
      rightEye: { x: 0.58, y: 0.4 },
      forehead: { x: 0.5, y: 0.27 },
      chin: { x: 0.5, y: 0.65 },
    };
    const tightCrop = computeAutoCropFromLandmarks(tightLandmarks, 864, 1152, spec);
    const checks = evaluateCompliance({
      crop: tightCrop,
      imgW: 864,
      imgH: 1152,
      spec,
      landmarks: tightLandmarks,
    });
    expect(checks.find((c) => c.id === "head-ratio")?.status).toBe("pass");
    expect(checks.find((c) => c.id === "edge-margin")?.status).toBe("warn");
  });

  it("evaluates head pose, expression, and eyes-open checks and sorts warnings before passes", () => {
    const spec = SPEC_BY_ID.get("us-passport")!;
    const baseLandmarks = {
      leftEye: { x: 0.43, y: 0.43 },
      rightEye: { x: 0.57, y: 0.43 },
      forehead: { x: 0.5, y: 0.3 },
      chin: { x: 0.5, y: 0.65 },
    };
    const crop = computeAutoCropFromLandmarks(baseLandmarks, 864, 1152, spec);

    const passChecks = evaluateCompliance({
      crop,
      imgW: 864,
      imgH: 1152,
      spec,
      landmarks: {
        ...baseLandmarks,
        pose: { yawDeg: 2, pitchDeg: -3 },
        expression: { smileScore: 0.05, jawOpenScore: 0.02, eyeBlinkScore: 0.08 },
      },
      bgRemoved: true,
      estimatedKb: 120,
    });
    expect(passChecks.find((c) => c.id === "head-pose")?.status).toBe("pass");
    expect(passChecks.find((c) => c.id === "expression")?.status).toBe("pass");
    expect(passChecks.find((c) => c.id === "eyes-open")?.status).toBe("pass");

    const warnChecks = evaluateCompliance({
      crop,
      imgW: 864,
      imgH: 1152,
      spec,
      landmarks: {
        ...baseLandmarks,
        pose: { yawDeg: 18, pitchDeg: 1 },
        expression: { smileScore: 0.62, jawOpenScore: 0.31, eyeBlinkScore: 0.65 },
      },
      bgRemoved: true,
      estimatedKb: 120,
    });
    expect(warnChecks.find((c) => c.id === "head-pose")?.status).toBe("warn");
    expect(warnChecks.find((c) => c.id === "expression")?.status).toBe("warn");
    expect(warnChecks.find((c) => c.id === "eyes-open")?.status).toBe("warn");

    // Warnings/failures must be sorted ahead of pass checks
    const firstPassIdx = warnChecks.findIndex((c) => c.status === "pass");
    const lastWarnIdx = warnChecks.reduce((acc, c, i) => (c.status !== "pass" ? i : acc), -1);
    expect(lastWarnIdx).toBeGreaterThanOrEqual(0);
    if (firstPassIdx >= 0) {
      expect(lastWarnIdx).toBeLessThan(firstPassIdx);
    }
  });
});
