import { describe, expect, it } from "vitest";
import { analyzePortraitQuality, computeAutoLightAdjustment } from "../src/lib/quality";

function makeSolidImage(w: number, h: number, gray: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    out[i * 4] = gray;
    out[i * 4 + 1] = gray;
    out[i * 4 + 2] = gray;
    out[i * 4 + 3] = 255;
  }
  return out;
}

describe("analyzePortraitQuality", () => {
  it("distinguishes crisp high-contrast textures from flat blurry images", () => {
    const flat = makeSolidImage(80, 80, 140);
    const flatM = analyzePortraitQuality(flat, 80, 80);
    expect(flatM.sharpnessScore).toBe(0);
    expect(flatM.meanBrightness).toBeCloseTo(140, 1);
    expect(flatM.leftRightDiff).toBe(0);

    const sharp = makeSolidImage(80, 80, 140);
    for (let y = 0; y < 80; y += 1) {
      for (let x = 0; x < 80; x += 1) {
        const val = (x + y) % 2 === 0 ? 180 : 100;
        const i = (y * 80 + x) * 4;
        sharp[i] = val;
        sharp[i + 1] = val;
        sharp[i + 2] = val;
      }
    }
    const sharpM = analyzePortraitQuality(sharp, 80, 80);
    expect(sharpM.sharpnessScore).toBeGreaterThan(100);
  });

  it("detects dim exposure and uneven left/right side shadows", () => {
    const dim = makeSolidImage(80, 80, 60);
    expect(analyzePortraitQuality(dim, 80, 80).meanBrightness).toBeCloseTo(60, 1);

    const shadowed = makeSolidImage(80, 80, 160);
    for (let y = 0; y < 80; y += 1) {
      for (let x = 0; x < 40; x += 1) {
        const i = (y * 80 + x) * 4;
        shadowed[i] = 90;
        shadowed[i + 1] = 90;
        shadowed[i + 2] = 90;
      }
    }
    expect(analyzePortraitQuality(shadowed, 80, 80).leftRightDiff).toBeGreaterThan(50);
  });
});

describe("computeAutoLightAdjustment", () => {
  it("nudges dim cool portraits brighter and warmer within conservative clamps", () => {
    const adj = computeAutoLightAdjustment({
      sharpnessScore: 40,
      meanBrightness: 80,
      leftRightDiff: 8,
      meanR: 70,
      meanB: 95,
    });
    expect(adj.exposure).toBeGreaterThan(0);
    expect(adj.exposure).toBeLessThanOrEqual(20);
    expect(adj.warmth).toBeGreaterThan(0);
    expect(adj.warmth).toBeLessThanOrEqual(14);
  });

  it("nudges overexposed warm portraits darker and cooler within clamps", () => {
    const adj = computeAutoLightAdjustment({
      sharpnessScore: 40,
      meanBrightness: 230,
      leftRightDiff: 5,
      meanR: 250,
      meanB: 160,
    });
    expect(adj.exposure).toBeLessThan(0);
    expect(adj.exposure).toBeGreaterThanOrEqual(-8);
    expect(adj.warmth).toBeLessThan(0);
    expect(adj.warmth).toBeGreaterThanOrEqual(-10);
  });

  it("returns zero warmth when channel means are absent", () => {
    const adj = computeAutoLightAdjustment({
      sharpnessScore: 50,
      meanBrightness: 152,
      leftRightDiff: 4,
    });
    expect(adj.exposure).toBe(0);
    expect(adj.warmth).toBe(0);
  });
});
