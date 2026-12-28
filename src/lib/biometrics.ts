import type { DocumentSpec } from "../data/specs";
import type { PhotoQualityMetrics } from "./quality";

/** Accounts for typical hair volume above MediaPipe FaceMesh forehead landmark #10. */
export const CROWN_ABOVE_FOREHEAD_RATIO = 0.48;

export interface CropTransform {
  /** zoom = 1 means image minimally covers the target frame. */
  zoom: number;
  /** Center horizontal offset in normalized target-frame units (positive moves image right). */
  offsetX: number;
  /** Center vertical offset in normalized target-frame units (positive moves image down). */
  offsetY: number;
  /** Rotation in degrees (positive rotates clockwise). */
  rotationDeg: number;
  /** Linear exposure adjustment percentage (-15 to +25, default 0). */
  exposure?: number;
  /** Linear warmth adjustment (-15 cooler to +20 warmer, default 0). */
  warmth?: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface FacePoseSummary {
  yawDeg: number;
  pitchDeg: number;
}

export interface FaceExpressionSummary {
  smileScore: number;
  jawOpenScore: number;
  eyeBlinkScore: number;
}

export interface FaceLandmarksSummary {
  leftEye: Point2D;
  rightEye: Point2D;
  chin: Point2D;
  forehead: Point2D;
  pose?: FacePoseSummary;
  expression?: FaceExpressionSummary;
}

export interface ComplianceCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface PrintTile {
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
}

export type PrintPackMode = "safe_bleed" | "max_pack";

export interface PrintSheetLayout {
  sheetWidthPx: number;
  sheetHeightPx: number;
  dpi: number;
  count: number;
  rotated: boolean;
  packMode: PrintPackMode;
  tiles: PrintTile[];
}

export const DEFAULT_CROP: CropTransform = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  exposure: 0,
  warmth: 0,
};

export function mmToPixels(mm: number, dpi = 300): number {
  return Math.round((mm / 25.4) * dpi);
}

export function getCoverScale(imgW: number, imgH: number, targetW: number, targetH: number): number {
  if (!(imgW > 0) || !(imgH > 0) || !(targetW > 0) || !(targetH > 0)) return 1;
  return Math.max(targetW / imgW, targetH / imgH);
}

function rotatePoint(dx: number, dy: number, deg: number): Point2D {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/**
 * Returns true when the cropped/rotated source photo covers the bottom edge and lower
 * side torso region (leaving top headroom open to seamless white/light backdrop).
 */
export function isLowerFrameCovered(
  crop: CropTransform,
  imgW: number,
  imgH: number,
  targetW: number,
  targetH: number,
  sideCheckFrac = 0.78,
): boolean {
  if (!(imgW > 0) || !(imgH > 0) || !(targetW > 0) || !(targetH > 0)) return true;
  const scale = getCoverScale(imgW, imgH, targetW, targetH) * crop.zoom;
  const rad = (-crop.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const eps = 1.5;

  const samplePoints: Array<[number, number]> = [
    [0, targetH - 1],
    [targetW / 2, targetH - 1],
    [targetW - 1, targetH - 1],
    [0, targetH * sideCheckFrac],
    [targetW - 1, targetH * sideCheckFrac],
  ];

  for (const [tx, ty] of samplePoints) {
    const dx = (tx - targetW / 2 - crop.offsetX * targetW) / scale;
    const dy = (ty - targetH / 2 - crop.offsetY * targetH) / scale;
    const ix = dx * cos - dy * sin;
    const iy = dx * sin + dy * cos;
    if (Math.abs(ix) > imgW / 2 - eps || iy > imgH / 2 - eps || iy < -imgH / 2) {
      return false;
    }
  }
  return true;
}

export function computeAutoCropFromLandmarks(
  landmarks: FaceLandmarksSummary,
  imgW: number,
  imgH: number,
  spec: DocumentSpec,
): CropTransform {
  const eyeLeftPx = { x: landmarks.leftEye.x * imgW, y: landmarks.leftEye.y * imgH };
  const eyeRightPx = { x: landmarks.rightEye.x * imgW, y: landmarks.rightEye.y * imgH };

  // Determine image roll so eyes sit horizontally level.
  const dx = eyeRightPx.x - eyeLeftPx.x;
  const dy = eyeRightPx.y - eyeLeftPx.y;
  const rawDeg = (-Math.atan2(dy, dx) * 180) / Math.PI;
  const rotationDeg = Math.max(-15, Math.min(15, Number.isFinite(rawDeg) ? rawDeg : 0));

  const foreheadToChin = Math.max(0.05, landmarks.chin.y - landmarks.forehead.y);
  const crownY = Math.max(0, landmarks.forehead.y - foreheadToChin * CROWN_ABOVE_FOREHEAD_RATIO);
  const headHeightFrac = Math.max(0.08, landmarks.chin.y - crownY);
  const headHeightPx = headHeightFrac * imgH;

  const targetW = spec.digitalWidthPx;
  const targetH = spec.digitalHeightPx;
  const coverScale = getCoverScale(imgW, imgH, targetW, targetH);

  const eyeMidImgX = ((landmarks.leftEye.x + landmarks.rightEye.x) / 2 - 0.5) * imgW;
  const eyeMidImgY = ((landmarks.leftEye.y + landmarks.rightEye.y) / 2 - 0.5) * imgH;
  const rotatedEye = rotatePoint(eyeMidImgX, eyeMidImgY, rotationDeg);

  // Desired eye line measured from top of target frame.
  const desiredEyeFromBottomPct = (spec.eyeMinPct + spec.eyeMaxPct) / 2;
  const desiredEyeY = (1 - desiredEyeFromBottomPct / 100) * targetH - targetH / 2;

  const buildAtHeadPct = (headPct: number): CropTransform => {
    const desiredHeadPx = (headPct / 100) * targetH;
    const rawZoom = desiredHeadPx / (headHeightPx * coverScale);
    const zoom = Math.max(0.8, Math.min(3.5, Number.isFinite(rawZoom) ? rawZoom : 1));
    const scale = coverScale * zoom;
    const offsetX = -(rotatedEye.x * scale) / targetW;
    const offsetY = (desiredEyeY - rotatedEye.y * scale) / targetH;
    return {
      zoom: Number(zoom.toFixed(3)),
      offsetX: Number(Math.max(-1.2, Math.min(1.2, offsetX)).toFixed(4)),
      offsetY: Number(Math.max(-1.2, Math.min(1.2, offsetY)).toFixed(4)),
      rotationDeg: Number(rotationDeg.toFixed(1)),
      exposure: 0,
      warmth: 0,
    };
  };

  // Start slightly below midpoint (44% of band) for generous hair headroom;
  // if zooming out or straightening exposes white gaps under shoulders/sides,
  // gently increase zoom (within official headMaxPct + 0.5%) until edges sit flush.
  const startHeadPct = spec.headMinPct + (spec.headMaxPct - spec.headMinPct) * 0.44;
  const maxHeadPct = spec.headMaxPct + 0.5;
  let crop = buildAtHeadPct(startHeadPct);

  if (!isLowerFrameCovered(crop, imgW, imgH, targetW, targetH)) {
    for (let hPct = startHeadPct + 1; hPct <= maxHeadPct + 0.01; hPct += 1) {
      const candidate = buildAtHeadPct(Math.min(hPct, maxHeadPct));
      crop = candidate;
      if (isLowerFrameCovered(candidate, imgW, imgH, targetW, targetH)) {
        break;
      }
    }
  }

  return crop;
}

export function estimateFaceMetrics(
  landmarks: FaceLandmarksSummary,
  imgW: number,
  imgH: number,
  crop: CropTransform,
  spec: DocumentSpec,
): { headPct: number; eyeFromBottomPct: number; centerOffsetPct: number } {
  const targetW = spec.digitalWidthPx;
  const targetH = spec.digitalHeightPx;
  const coverScale = getCoverScale(imgW, imgH, targetW, targetH);
  const scale = coverScale * crop.zoom;

  const foreheadToChin = Math.max(0.05, landmarks.chin.y - landmarks.forehead.y);
  const crownY = Math.max(0, landmarks.forehead.y - foreheadToChin * CROWN_ABOVE_FOREHEAD_RATIO);
  const headHeightPx = (landmarks.chin.y - crownY) * imgH * scale;
  const headPct = (headHeightPx / targetH) * 100;

  const eyeMidImgX = ((landmarks.leftEye.x + landmarks.rightEye.x) / 2 - 0.5) * imgW;
  const eyeMidImgY = ((landmarks.leftEye.y + landmarks.rightEye.y) / 2 - 0.5) * imgH;
  const rotatedEye = rotatePoint(eyeMidImgX, eyeMidImgY, crop.rotationDeg);

  const eyeCanvasY = targetH / 2 + crop.offsetY * targetH + rotatedEye.y * scale;
  const eyeFromBottomPct = ((targetH - eyeCanvasY) / targetH) * 100;

  const eyeCanvasX = targetW / 2 + crop.offsetX * targetW + rotatedEye.x * scale;
  const centerOffsetPct = (Math.abs(eyeCanvasX - targetW / 2) / targetW) * 100;

  return { headPct, eyeFromBottomPct, centerOffsetPct };
}

export function evaluateCompliance(opts: {
  crop: CropTransform;
  imgW: number;
  imgH: number;
  spec: DocumentSpec;
  landmarks?: FaceLandmarksSummary | null;
  estimatedKb?: number | null;
  bgRemoved?: boolean;
  bgColorLabel?: string;
  quality?: PhotoQualityMetrics | null;
}): ComplianceCheck[] {
  const { crop, imgW, imgH, spec, landmarks, estimatedKb, bgRemoved, bgColorLabel, quality } = opts;
  const checks: ComplianceCheck[] = [];

  checks.push({
    id: "geometry",
    label: "Output Dimensions",
    status: "pass",
    detail: `${spec.digitalWidthPx}×${spec.digitalHeightPx} px (${spec.sizeLabel} @ ${spec.printDpi} DPI)`,
  });

  const minSourceSide = Math.min(imgW, imgH);
  const upscaleRatio = Math.max(spec.digitalWidthPx / Math.max(1, imgW), spec.digitalHeightPx / Math.max(1, imgH)) * crop.zoom;
  if (minSourceSide < 350 || upscaleRatio > 2.2) {
    checks.push({
      id: "resolution",
      label: "Source Resolution",
      status: "warn",
      detail: `Photo is fairly low-res for this crop (${imgW}×${imgH} px). Use a sharper original if possible.`,
    });
  } else {
    checks.push({
      id: "resolution",
      label: "Source Resolution",
      status: "pass",
      detail: `Sharp source image (${imgW}×${imgH} px).`,
    });
  }

  if (landmarks) {
    const metrics = estimateFaceMetrics(landmarks, imgW, imgH, crop, spec);

    const headOk = metrics.headPct >= spec.headMinPct - 1.5 && metrics.headPct <= spec.headMaxPct + 1.5;
    checks.push({
      id: "head-ratio",
      label: "Head Height Ratio",
      status: headOk ? "pass" : "warn",
      detail: `${metrics.headPct.toFixed(0)}% of height (target ${spec.headMinPct}–${spec.headMaxPct}%).`,
    });

    const eyeOk = metrics.eyeFromBottomPct >= spec.eyeMinPct - 2 && metrics.eyeFromBottomPct <= spec.eyeMaxPct + 2;
    checks.push({
      id: "eye-line",
      label: "Eye Line Height",
      status: eyeOk ? "pass" : "warn",
      detail: `${metrics.eyeFromBottomPct.toFixed(0)}% from bottom (target ${spec.eyeMinPct}–${spec.eyeMaxPct}%).`,
    });

    const centered = metrics.centerOffsetPct <= 6;
    checks.push({
      id: "center",
      label: "Horizontal Centering",
      status: centered ? "pass" : "warn",
      detail: centered ? "Eyes centered horizontally." : `Off-center by ${metrics.centerOffsetPct.toFixed(0)}% — drag to center.`,
    });

    if (landmarks.pose) {
      const yawAbs = Math.abs(landmarks.pose.yawDeg);
      const pitchAbs = Math.abs(landmarks.pose.pitchDeg);
      const straight = yawAbs <= 10 && pitchAbs <= 12;
      checks.push({
        id: "head-pose",
        label: "Facing Straight Ahead",
        status: straight ? "pass" : "warn",
        detail: straight
          ? `Straight-on pose (yaw ${landmarks.pose.yawDeg.toFixed(0)}°, pitch ${landmarks.pose.pitchDeg.toFixed(0)}°).`
          : `Head angled slightly (yaw ${landmarks.pose.yawDeg.toFixed(0)}°, pitch ${landmarks.pose.pitchDeg.toFixed(0)}°) — look straight at the lens when retaking.`,
      });
    }

    if (landmarks.expression) {
      const neutral =
        landmarks.expression.smileScore < 0.35 && landmarks.expression.jawOpenScore < 0.22;
      checks.push({
        id: "expression",
        label: "Neutral Expression",
        status: neutral ? "pass" : "warn",
        detail: neutral
          ? "Neutral, closed-mouth expression."
          : "Relax your smile and keep your mouth closed for strict passport compliance.",
      });

      const eyesOpen = landmarks.expression.eyeBlinkScore < 0.45;
      checks.push({
        id: "eyes-open",
        label: "Eyes Open",
        status: eyesOpen ? "pass" : "warn",
        detail: eyesOpen
          ? "Both eyes open and visible."
          : "Keep both eyes fully open looking directly at the lens.",
      });
    }
  } else {
    checks.push({
      id: "manual-guides",
      label: "Biometric Framing",
      status: "warn",
      detail: `Tap "1-Tap Auto-Fix (AI)" or align eyes inside the ${spec.eyeMinPct}–${spec.eyeMaxPct}% band manually.`,
    });
  }

  if (bgRemoved) {
    checks.push({
      id: "background",
      label: "Background Uniformity",
      status: "pass",
      detail: `Uniform ${bgColorLabel ?? spec.bgLabel} studio background applied on-device.`,
    });
  } else {
    checks.push({
      id: "background",
      label: "Background Uniformity",
      status: "warn",
      detail: `Original wall kept — ensure uniform ${spec.bgLabel.toLowerCase()} backdrop or tap 1-Tap Auto-Fix (AI).`,
    });
  }

  if (quality) {
    const sharpOk = quality.sharpnessScore >= 18;
    checks.push({
      id: "sharpness",
      label: "Focus & Sharpness",
      status: sharpOk ? "pass" : "warn",
      detail: sharpOk
        ? `Crisp facial detail (score ${quality.sharpnessScore.toFixed(0)}).`
        : `Face looks slightly soft (score ${quality.sharpnessScore.toFixed(0)}) — tap to focus on your eyes or use the rear camera in brighter light.`,
    });

    const tooDim = quality.meanBrightness < 95;
    const tooBright = quality.meanBrightness > 225;
    const uneven = quality.leftRightDiff > 26;
    if (tooDim || tooBright || uneven) {
      const reason = tooDim
        ? "Face is underexposed — face a bright window evenly."
        : tooBright
          ? "Face looks overexposed — step slightly back from direct light."
          : "Uneven side shadow detected — face the light source straight on.";
      checks.push({
        id: "lighting",
        label: "Face Lighting & Shadows",
        status: "warn",
        detail: reason,
      });
    } else {
      checks.push({
        id: "lighting",
        label: "Face Lighting & Shadows",
        status: "pass",
        detail: "Even, well-lit face exposure.",
      });
    }
  }

  if (!isLowerFrameCovered(crop, imgW, imgH, spec.digitalWidthPx, spec.digitalHeightPx)) {
    checks.push({
      id: "edge-margin",
      label: "Shoulder Edge Margin",
      status: "warn",
      detail: "Photo edge shows along the bottom or lower sides — zoom in slightly or step back when retaking.",
    });
  }

  if (typeof estimatedKb === "number" && Number.isFinite(estimatedKb)) {
    const overMax = spec.maxKb !== undefined && estimatedKb > spec.maxKb;
    const underMin = spec.minKb !== undefined && estimatedKb < spec.minKb;
    if (overMax) {
      checks.push({
        id: "filesize",
        label: "Digital File Size",
        status: "fail",
        detail: `${estimatedKb.toFixed(0)} KB exceeds ${spec.maxKb} KB limit.`,
      });
    } else if (underMin) {
      checks.push({
        id: "filesize",
        label: "Digital File Size",
        status: "warn",
        detail: `${estimatedKb.toFixed(0)} KB is below ${spec.minKb} KB minimum (try a higher-detail photo).`,
      });
    } else {
      const capText =
        spec.minKb && spec.maxKb
          ? `target ${spec.minKb}–${spec.maxKb} KB`
          : spec.maxKb
            ? `limit ≤ ${spec.maxKb} KB`
            : spec.minKb
              ? `min ≥ ${spec.minKb} KB`
              : "ready for upload & print";
      checks.push({
        id: "filesize",
        label: "Digital File Size",
        status: "pass",
        detail: `${estimatedKb.toFixed(0)} KB (${capText}).`,
      });
    }
  }

  const priority: Record<ComplianceCheck["status"], number> = {
    fail: 0,
    warn: 1,
    pass: 2,
  };
  checks.sort((a, b) => priority[a.status] - priority[b.status]);

  return checks;
}

function packGrid(
  sheetW: number,
  sheetH: number,
  tileW: number,
  tileH: number,
  margin: number,
  gap: number,
  rotated: boolean,
): PrintTile[] {
  const cols = Math.floor((sheetW - margin * 2 + gap) / (tileW + gap));
  const rows = Math.floor((sheetH - margin * 2 + gap) / (tileH + gap));
  if (cols <= 0 || rows <= 0) return [];

  const totalW = cols * tileW + (cols - 1) * gap;
  const totalH = rows * tileH + (rows - 1) * gap;
  const startX = Math.round((sheetW - totalW) / 2);
  const startY = Math.round((sheetH - totalH) / 2);

  const tiles: PrintTile[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      tiles.push({
        x: startX + c * (tileW + gap),
        y: startY + r * (tileH + gap),
        width: tileW,
        height: tileH,
        rotated,
      });
    }
  }
  return tiles;
}

export function computePrintSheetLayout(
  spec: DocumentSpec,
  sheetWidthIn = 6,
  sheetHeightIn = 4,
  dpi = 300,
  packMode: PrintPackMode = "safe_bleed",
): PrintSheetLayout {
  const sheetWidthPx = Math.round(sheetWidthIn * dpi);
  const sheetHeightPx = Math.round(sheetHeightIn * dpi);
  const rawW = mmToPixels(spec.widthMm, dpi);
  const rawH = mmToPixels(spec.heightMm, dpi);

  const tryBest = (margin: number, gap: number): PrintTile[] => {
    const upright = packGrid(sheetWidthPx, sheetHeightPx, rawW, rawH, margin, gap, false);
    const rotated =
      rawW !== rawH
        ? packGrid(sheetWidthPx, sheetHeightPx, rawH, rawW, margin, gap, true)
        : [];
    return rotated.length > upright.length ? rotated : upright;
  };

  let best: PrintTile[];
  if (packMode === "safe_bleed") {
    // Enforce >= 60px (0.2 in) safe margin against CVS/Walgreens/Costco borderless overscan.
    best = tryBest(60, 24);
    if (best.length === 0) {
      best = tryBest(24, 16);
    }
  } else {
    const spacious = tryBest(24, 16);
    const tight = tryBest(0, 0);
    best = spacious.length >= tight.length && spacious.length > 0 ? spacious : tight;
  }

  return {
    sheetWidthPx,
    sheetHeightPx,
    dpi,
    count: best.length,
    rotated: best.length > 0 ? best[0].rotated : false,
    packMode,
    tiles: best,
  };
}
