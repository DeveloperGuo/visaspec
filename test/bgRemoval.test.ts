import { describe, expect, it } from "vitest";
import {
  buildAlphaMaskBytes,
  computeForegroundAlpha,
  smoothstep,
} from "../src/lib/bgRemoval";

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
    // At 0.5 background probability, tight cuts harder than soft.
    expect(computeForegroundAlpha(0.5, "tight")).toBeGreaterThan(
      computeForegroundAlpha(0.5, "balanced") * 0.5,
    );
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
});
