export interface PhotoQualityMetrics {
  sharpnessScore: number;
  meanBrightness: number;
  leftRightDiff: number;
  meanR?: number;
  meanB?: number;
}

export interface AutoLightAdjustment {
  exposure: number;
  warmth: number;
}

/**
 * Computes conservative exposure [-8, +20] and warmth [-10, +14] nudges
 * from measured face luminance and red/blue balance.
 */
export function computeAutoLightAdjustment(metrics: PhotoQualityMetrics): AutoLightAdjustment {
  const targetLuma = 152;
  const rawExposure = Math.round(((targetLuma - metrics.meanBrightness) / Math.max(1, targetLuma)) * 34);
  const exposure = Math.max(-8, Math.min(20, rawExposure));

  let warmth = 0;
  if (
    typeof metrics.meanR === "number" &&
    typeof metrics.meanB === "number" &&
    Number.isFinite(metrics.meanR) &&
    Number.isFinite(metrics.meanB)
  ) {
    // Skin tones normally lean slightly warmer than neutral (R - B ≈ 22..36).
    const rbDiff = metrics.meanR - metrics.meanB;
    const idealDiff = 28;
    const rawWarmth = Math.round((idealDiff - rbDiff) * 0.25);
    warmth = Math.max(-10, Math.min(14, rawWarmth));
  }

  return {
    exposure: exposure === 0 ? 0 : exposure,
    warmth: warmth === 0 ? 0 : warmth,
  };
}

/**
 * Resolution-independent focus & lighting analyzer over the central face box.
 */
export function analyzePortraitQuality(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): PhotoQualityMetrics {
  const x0 = Math.max(1, Math.floor(width * 0.3));
  const x1 = Math.min(width - 2, Math.ceil(width * 0.7));
  const y0 = Math.max(1, Math.floor(height * 0.22));
  const y1 = Math.min(height - 2, Math.ceil(height * 0.68));
  const midX = (x0 + x1) / 2;

  const lumaAt = (px: number, py: number): number => {
    const i = (py * width + px) * 4;
    return 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
  };

  let lumSum = 0;
  let lumCount = 0;
  let rSum = 0;
  let bSum = 0;
  let leftSum = 0;
  let leftCount = 0;
  let rightSum = 0;
  let rightCount = 0;

  // Fallback accumulators in case the entire image is solid near-white.
  let allLumSum = 0;
  let allLumCount = 0;
  let allRSum = 0;
  let allBSum = 0;

  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = (y * width + x) * 4;
      const isStudioWhite = rgba[i] >= 245 && rgba[i + 1] >= 245 && rgba[i + 2] >= 245;
      const c = lumaAt(x, y);

      allLumSum += c;
      allRSum += rgba[i];
      allBSum += rgba[i + 2];
      allLumCount += 1;

      if (!isStudioWhite) {
        lumSum += c;
        rSum += rgba[i];
        bSum += rgba[i + 2];
        lumCount += 1;
        if (x < midX) {
          leftSum += c;
          leftCount += 1;
        } else {
          rightSum += c;
          rightCount += 1;
        }
      }

      const lap =
        4 * c -
        lumaAt(x - 1, y) -
        lumaAt(x + 1, y) -
        lumaAt(x, y - 1) -
        lumaAt(x, y + 1);
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount += 1;
    }
  }

  const meanBrightness =
    lumCount > 0 ? lumSum / lumCount : allLumCount > 0 ? allLumSum / allLumCount : 128;
  const meanR =
    lumCount > 0 ? rSum / lumCount : allLumCount > 0 ? allRSum / allLumCount : 128;
  const meanB =
    lumCount > 0 ? bSum / lumCount : allLumCount > 0 ? allBSum / allLumCount : 128;
  const leftMean = leftCount > 0 ? leftSum / leftCount : meanBrightness;
  const rightMean = rightCount > 0 ? rightSum / rightCount : meanBrightness;
  const leftRightDiff = Math.abs(leftMean - rightMean);

  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const lapVar = lapCount > 0 ? Math.max(0, lapSqSum / lapCount - lapMean * lapMean) : 0;
  const sharpnessScore = lapVar / 12;

  return {
    sharpnessScore: Number(sharpnessScore.toFixed(1)),
    meanBrightness: Number(meanBrightness.toFixed(1)),
    leftRightDiff: Number(leftRightDiff.toFixed(1)),
    meanR: Number(meanR.toFixed(1)),
    meanB: Number(meanB.toFixed(1)),
  };
}

export function measureCanvasQuality(sourceCanvas: HTMLCanvasElement): PhotoQualityMetrics | null {
  try {
    const size = 240;
    const sample = document.createElement("canvas");
    sample.width = size;
    sample.height = size;
    const ctx = sample.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(sourceCanvas, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    return analyzePortraitQuality(data, size, size);
  } catch {
    return null;
  }
}
