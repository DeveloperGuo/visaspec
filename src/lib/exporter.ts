import type { DocumentSpec } from "../data/specs";
import {
  computePrintSheetLayout,
  getCoverScale,
  type CropTransform,
  type PrintPackMode,
} from "./biometrics";
import { dataUrlToUint8Array, padJpegToMinBytes, setJpegDpi } from "./jpegDpi";

export interface EncodedJpeg {
  dataUrl: string;
  bytes: Uint8Array;
  sizeKb: number;
  quality: number;
}

export function dataUrlSizeKb(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return 0;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((b64.length * 3) / 4) - padding;
  return Math.max(0, bytes / 1024);
}

export function drawCroppedPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  crop: CropTransform,
  bgColor: string,
): void {
  const imgW = img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const imgH = img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;
  const coverScale = getCoverScale(imgW, imgH, targetW, targetH);
  const scale = coverScale * crop.zoom;

  const exposure = crop.exposure ?? 0;
  const warmth = crop.warmth ?? 0;
  const hasColorAdj = exposure !== 0 || warmth !== 0;

  ctx.save();
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, targetW, targetH);

  ctx.translate(targetW / 2 + crop.offsetX * targetW, targetH / 2 + crop.offsetY * targetH);
  ctx.rotate((crop.rotationDeg * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (hasColorAdj) {
    const layer = document.createElement("canvas");
    layer.width = targetW;
    layer.height = targetH;
    const lctx = layer.getContext("2d")!;
    lctx.translate(targetW / 2 + crop.offsetX * targetW, targetH / 2 + crop.offsetY * targetH);
    lctx.rotate((crop.rotationDeg * Math.PI) / 180);
    lctx.scale(scale, scale);
    lctx.imageSmoothingEnabled = true;
    lctx.imageSmoothingQuality = "high";
    if ("filter" in lctx && exposure !== 0) {
      lctx.filter = `brightness(${(1 + exposure / 100).toFixed(3)})`;
    }
    lctx.drawImage(img, -imgW / 2, -imgH / 2, imgW, imgH);
    if ("filter" in lctx) lctx.filter = "none";

    if (warmth !== 0) {
      // Linear red/blue channel balance applied ONLY to subject pixels (alpha > 0)
      // so the studio white backdrop stays pure #FFFFFF.
      const imgData = lctx.getImageData(0, 0, targetW, targetH);
      const d = imgData.data;
      const rGain = 1 + warmth * 0.0045;
      const bGain = 1 - warmth * 0.0045;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        d[i] = Math.min(255, Math.max(0, Math.round(d[i] * rGain)));
        d[i + 2] = Math.min(255, Math.max(0, Math.round(d[i + 2] * bGain)));
      }
      lctx.putImageData(imgData, 0, 0);
    }

    ctx.restore();
    ctx.drawImage(layer, 0, 0);
    return;
  }

  ctx.drawImage(img, -imgW / 2, -imgH / 2, imgW, imgH);
  ctx.restore();
}

export function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((-24 * Math.PI) / 180);
  ctx.font = `700 ${Math.max(18, Math.round(w * 0.085))}px system-ui, sans-serif`;
  ctx.fillStyle = "rgba(17, 24, 39, 0.24)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("VISASPEC PREVIEW", 0, -h * 0.16);
  ctx.fillText("VISASPEC PREVIEW", 0, h * 0.16);
  ctx.restore();
}

export function drawBiometricOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DocumentSpec,
  opts: { ovalColor?: string } = {},
): void {
  const eyeTopY = (1 - spec.eyeMaxPct / 100) * h;
  const eyeBotY = (1 - spec.eyeMinPct / 100) * h;
  const headTargetPct = (spec.headMinPct + spec.headMaxPct) / 2;
  const headH = (headTargetPct / 100) * h;
  const eyeCenterY = (eyeTopY + eyeBotY) / 2;
  const crownY = Math.max(h * 0.04, eyeCenterY - headH * 0.44);
  const chinY = Math.min(h * 0.96, crownY + headH);

  ctx.save();

  // Translucent eye band
  ctx.fillStyle = "rgba(15, 118, 110, 0.14)";
  ctx.fillRect(0, eyeTopY, w, Math.max(4, eyeBotY - eyeTopY));
  ctx.strokeStyle = "rgba(15, 118, 110, 0.78)";
  ctx.lineWidth = Math.max(1, w / 360);
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(0, eyeTopY);
  ctx.lineTo(w, eyeTopY);
  ctx.moveTo(0, eyeBotY);
  ctx.lineTo(w, eyeBotY);
  ctx.stroke();

  // Vertical centerline
  ctx.strokeStyle = "rgba(37, 99, 235, 0.55)";
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();

  // Biometric head oval guide
  const rx = headH * 0.36;
  const ry = headH * 0.5;
  ctx.setLineDash(opts.ovalColor ? [] : [5, 5]);
  ctx.strokeStyle = opts.ovalColor ?? "rgba(17, 24, 39, 0.58)";
  ctx.lineWidth = Math.max(opts.ovalColor ? 2.6 : 1.2, w / (opts.ovalColor ? 130 : 320));
  ctx.beginPath();
  ctx.ellipse(w / 2, (crownY + chinY) / 2, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Labels
  ctx.setLineDash([]);
  ctx.font = `700 ${Math.max(10, Math.round(h * 0.025))}px ui-monospace, monospace`;
  ctx.fillStyle = "rgba(15, 118, 110, 0.92)";
  ctx.fillText(`EYES ${spec.eyeMinPct}–${spec.eyeMaxPct}%`, 8, Math.max(12, eyeTopY - 5));
  ctx.fillStyle = "rgba(17, 24, 39, 0.75)";
  ctx.fillText(`HEAD ${spec.headMinPct}–${spec.headMaxPct}%`, 8, Math.min(h - 8, chinY + 14));

  ctx.restore();
}

export function renderSinglePhotoCanvas(
  img: HTMLImageElement | HTMLCanvasElement,
  crop: CropTransform,
  spec: DocumentSpec,
  opts: { watermark?: boolean } = {},
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = spec.digitalWidthPx;
  canvas.height = spec.digitalHeightPx;
  const ctx = canvas.getContext("2d")!;
  drawCroppedPhoto(ctx, img, canvas.width, canvas.height, crop, spec.bgColor);
  if (opts.watermark) {
    drawWatermark(ctx, canvas.width, canvas.height);
  }
  return canvas;
}

export function encodeJpegWithinBounds(
  canvas: HTMLCanvasElement,
  opts: { minKb?: number; maxKb?: number; dpi?: number } = {},
): EncodedJpeg {
  const maxKb = opts.maxKb;
  const minKb = opts.minKb;
  const dpi = opts.dpi ?? 300;

  const tryEncode = (q: number): EncodedJpeg => {
    const dataUrl = canvas.toDataURL("image/jpeg", q);
    const rawBytes = dataUrlToUint8Array(dataUrl);
    const bytes = setJpegDpi(rawBytes, dpi);
    return { dataUrl, bytes, sizeKb: bytes.byteLength / 1024, quality: q };
  };

  let best = tryEncode(0.92);
  if (maxKb !== undefined && best.sizeKb > maxKb) {
    let low = 0.35;
    let high = 0.92;
    for (let i = 0; i < 8; i += 1) {
      const mid = (low + high) / 2;
      const attempt = tryEncode(mid);
      if (attempt.sizeKb <= maxKb) {
        best = attempt;
        low = mid;
      } else {
        high = mid;
      }
    }
    if (best.sizeKb > maxKb) {
      best = tryEncode(0.35);
    }
  } else if (minKb !== undefined && best.sizeKb < minKb) {
    best = tryEncode(0.99);
    if (best.sizeKb < minKb) {
      const targetKb =
        maxKb !== undefined ? Math.min(maxKb - 0.5, minKb + 1.5) : minKb + 1.5;
      const padded = padJpegToMinBytes(best.bytes, Math.round(targetKb * 1024));
      best = { ...best, bytes: padded, sizeKb: padded.byteLength / 1024 };
    }
  } else if (minKb !== undefined && best.sizeKb < minKb + 1.5) {
    const targetKb =
      maxKb !== undefined ? Math.min(maxKb - 0.5, minKb + 1.5) : minKb + 1.5;
    if (best.sizeKb < targetKb) {
      const padded = padJpegToMinBytes(best.bytes, Math.round(targetKb * 1024));
      best = { ...best, bytes: padded, sizeKb: padded.byteLength / 1024 };
    }
  }

  return best;
}

export function renderPrintSheetCanvas(
  img: HTMLImageElement | HTMLCanvasElement,
  crop: CropTransform,
  spec: DocumentSpec,
  opts: { watermark?: boolean; packMode?: PrintPackMode } = {},
): { canvas: HTMLCanvasElement; count: number; bytes: Uint8Array; previewUrl: string } {
  const packMode = opts.packMode ?? "safe_bleed";
  const layout = computePrintSheetLayout(spec, 6, 4, 300, packMode);
  const canvas = document.createElement("canvas");
  canvas.width = layout.sheetWidthPx;
  canvas.height = layout.sheetHeightPx;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Render single high-res print tile matching aspect ratio.
  const tileSrc = document.createElement("canvas");
  const unrotatedW = layout.rotated ? layout.tiles[0]?.height ?? 600 : layout.tiles[0]?.width ?? 600;
  const unrotatedH = layout.rotated ? layout.tiles[0]?.width ?? 600 : layout.tiles[0]?.height ?? 600;
  tileSrc.width = unrotatedW;
  tileSrc.height = unrotatedH;
  const tctx = tileSrc.getContext("2d")!;
  drawCroppedPhoto(tctx, img, unrotatedW, unrotatedH, crop, spec.bgColor);
  if (opts.watermark) {
    drawWatermark(tctx, unrotatedW, unrotatedH);
  }

  for (const tile of layout.tiles) {
    ctx.save();
    if (tile.rotated) {
      ctx.translate(tile.x + tile.width / 2, tile.y + tile.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(tileSrc, -tile.height / 2, -tile.width / 2, tile.height, tile.width);
    } else {
      ctx.drawImage(tileSrc, tile.x, tile.y, tile.width, tile.height);
    }
    ctx.restore();

    // Subtle hairline cut outline
    ctx.strokeStyle = "rgba(17, 24, 39, 0.22)";
    ctx.lineWidth = 2;
    ctx.strokeRect(tile.x, tile.y, tile.width, tile.height);
  }

  // Footer note + exact 300px (1.00 in) calibration ruler when bottom white margin leaves room
  // AND stays clear of outer 16-20px borderless overscan edge.
  const maxBottom = layout.tiles.reduce((acc, t) => Math.max(acc, t.y + t.height), 0);
  const bottomMargin = canvas.height - maxBottom;
  if (bottomMargin >= 68) {
    const barW = 300; // exact 1.00 in at 300 DPI
    const barX = Math.round((canvas.width - barW) / 2);
    const labelBaselineMax = canvas.height - 24;

    if (bottomMargin >= 116) {
      ctx.fillStyle = "#6b7280";
      ctx.font = "600 20px ui-monospace, monospace";
      ctx.textAlign = "center";
      const textY = Math.min(labelBaselineMax - 54, maxBottom + 38);
      ctx.fillText(
        `VisaSpec · ${spec.country} ${spec.sizeLabel} · ${layout.count}× copies · Print 4×6" at 100% scale (300 DPI)`,
        canvas.width / 2,
        textY,
      );

      const rulerY = textY + 30;
      ctx.strokeStyle = "#1f2937";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(barX, rulerY);
      ctx.lineTo(barX + barW, rulerY);
      ctx.moveTo(barX, rulerY - 9);
      ctx.lineTo(barX, rulerY + 9);
      ctx.moveTo(barX + barW / 2, rulerY - 5);
      ctx.lineTo(barX + barW / 2, rulerY + 5);
      ctx.moveTo(barX + barW, rulerY - 9);
      ctx.lineTo(barX + barW, rulerY + 9);
      ctx.stroke();

      ctx.fillStyle = "#1f2937";
      ctx.font = "600 17px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("1.00 in (check print scale)", canvas.width / 2, Math.min(labelBaselineMax, rulerY + 23));
    } else {
      const rulerY = Math.min(labelBaselineMax - 20, maxBottom + 24);
      ctx.strokeStyle = "#1f2937";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(barX, rulerY);
      ctx.lineTo(barX + barW, rulerY);
      ctx.moveTo(barX, rulerY - 7);
      ctx.lineTo(barX, rulerY + 7);
      ctx.moveTo(barX + barW / 2, rulerY - 4);
      ctx.lineTo(barX + barW / 2, rulerY + 4);
      ctx.moveTo(barX + barW, rulerY - 7);
      ctx.lineTo(barX + barW, rulerY + 7);
      ctx.stroke();

      ctx.fillStyle = "#1f2937";
      ctx.font = "600 15px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("1.00 in (check print scale)", canvas.width / 2, Math.min(labelBaselineMax, rulerY + 18));
    }
  } else if (bottomMargin >= 54) {
    ctx.fillStyle = "#6b7280";
    ctx.font = "600 20px ui-monospace, monospace";
    ctx.textAlign = "center";
    const textY = Math.min(canvas.height - 28, maxBottom + 38);
    ctx.fillText(
      `VisaSpec · ${spec.country} ${spec.sizeLabel} · ${layout.count}× copies · Print 4×6" at 100% scale (300 DPI)`,
      canvas.width / 2,
      textY,
    );
  }

  const previewUrl = canvas.toDataURL("image/jpeg", 0.9);
  const bytes = setJpegDpi(dataUrlToUint8Array(previewUrl), 300);
  return { canvas, count: layout.count, bytes, previewUrl };
}

export function createSamplePortraitImage(): Promise<HTMLImageElement> {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 1100;
  const ctx = c.getContext("2d")!;

  // Realistic indoor room backdrop so AI background removal shows a clear studio-white swap
  const grad = ctx.createLinearGradient(0, 0, c.width, c.height);
  grad.addColorStop(0, "#cfd6de");
  grad.addColorStop(0.55, "#dde2e8");
  grad.addColorStop(1, "#c5cdd6");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle window & wall frame behind subject
  ctx.fillStyle = "#e6eef6";
  ctx.fillRect(60, 70, 210, 420);
  ctx.strokeStyle = "#b5c0cc";
  ctx.lineWidth = 10;
  ctx.strokeRect(60, 70, 210, 420);
  ctx.fillStyle = "#c1c9d4";
  ctx.fillRect(660, 120, 180, 240);
  ctx.fillStyle = "#b9c2ce";
  ctx.fillRect(0, 740, c.width, 14);

  // Subtle jacket/shoulders
  ctx.fillStyle = "#1f2937";
  ctx.beginPath();
  ctx.ellipse(450, 1080, 340, 270, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Shirt collar
  ctx.fillStyle = "#e5e7eb";
  ctx.beginPath();
  ctx.moveTo(395, 815);
  ctx.lineTo(450, 890);
  ctx.lineTo(505, 815);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = "#dfb595";
  ctx.fillRect(398, 690, 104, 150);

  // Neck shadow
  ctx.fillStyle = "rgba(120, 72, 42, 0.22)";
  ctx.beginPath();
  ctx.ellipse(450, 720, 56, 32, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = "#dfb595";
  ctx.beginPath();
  ctx.ellipse(290, 510, 28, 52, -0.08, 0, Math.PI * 2);
  ctx.ellipse(610, 510, 28, 52, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Hair back
  ctx.fillStyle = "#262322";
  ctx.beginPath();
  ctx.ellipse(450, 415, 180, 215, 0, 0, Math.PI * 2);
  ctx.fill();

  // Head
  ctx.fillStyle = "#e8c2a5";
  ctx.beginPath();
  ctx.ellipse(450, 495, 152, 208, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair top sweep
  ctx.fillStyle = "#262322";
  ctx.beginPath();
  ctx.ellipse(450, 328, 162, 92, 0, Math.PI * 0.96, Math.PI * 2.04);
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = "#2e2724";
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(355, 438);
  ctx.quadraticCurveTo(385, 426, 418, 435);
  ctx.moveTo(482, 435);
  ctx.quadraticCurveTo(515, 426, 545, 438);
  ctx.stroke();

  // Eyes
  for (const ex of [388, 512]) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex, 475, 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2d221c";
    ctx.beginPath();
    ctx.arc(ex, 475, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(ex + 3, 472, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose
  ctx.strokeStyle = "rgba(130, 82, 50, 0.45)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(450, 488);
  ctx.lineTo(442, 560);
  ctx.quadraticCurveTo(450, 570, 462, 560);
  ctx.stroke();

  // Neutral mouth
  ctx.strokeStyle = "#9e5c52";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(405, 622);
  ctx.quadraticCurveTo(450, 630, 495, 622);
  ctx.stroke();

  // Subtle badge noting synthetic demo portrait
  ctx.fillStyle = "rgba(17, 24, 39, 0.45)";
  ctx.font = "600 18px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("SAMPLE STUDIO PORTRAIT (LOCAL)", 450, 1070);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = c.toDataURL("image/png");
  });
}
