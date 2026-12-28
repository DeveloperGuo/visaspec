import type { FaceLandmarksSummary } from "./biometrics";
import { getModelUrl, loadVisionFileset } from "./visionRuntime";

export type BgFeatherMode = "tight" | "balanced" | "soft";

export interface RoiRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PortraitMask {
  probs: Float32Array;
  width: number;
  height: number;
  isBackgroundMask: boolean;
  modelName: string;
  roi: RoiRect | null;
}

export interface SegmentResult {
  mask: PortraitMask | null;
  error?: string;
}

const FEATHER_THRESHOLDS: Record<BgFeatherMode, [number, number]> = {
  tight: [0.35, 0.72],
  balanced: [0.18, 0.8],
  soft: [0.08, 0.88],
};

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Converts a background probability [0..1] into a foreground alpha byte [0..255].
 */
export function computeForegroundAlpha(
  bgProb: number,
  mode: BgFeatherMode = "balanced",
): number {
  const clamped = Number.isFinite(bgProb) ? Math.max(0, Math.min(1, bgProb)) : 0;
  const [low, high] = FEATHER_THRESHOLDS[mode];
  const bgFactor = smoothstep(low, high, clamped);
  return Math.round((1 - bgFactor) * 255);
}

/**
 * Exterior-connected 4-neighbor BFS flood-fill over background pixels seeded from
 * top/left/right borders. Any enclosed high-bgProb patch (e.g., bright specular highlights
 * on a dark hoodie shoulder or white shirt) is restored to foreground (bgProb = 0).
 * Keeps a 1px soft boundary halo untouched around exterior-connected background.
 */
export function fillInteriorMaskHoles(
  bgProbs: Float32Array,
  width: number,
  height: number,
  bgThreshold = 0.5,
): Float32Array {
  const count = width * height;
  if (count === 0 || width < 3 || height < 3) return new Float32Array(bgProbs);

  const visited = new Uint8Array(count);
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;

  const enqueue = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx] || bgProbs[idx] < bgThreshold) return;
    visited[idx] = 1;
    queue[tail] = idx;
    tail += 1;
  };

  // Seed top, left, and right edges (subject shoulders sit on bottom edge).
  for (let x = 0; x < width; x += 1) enqueue(x, 0);
  for (let y = 1; y < height; y += 1) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head];
    head += 1;
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }

  const out = new Float32Array(bgProbs);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      if (visited[idx]) continue;

      // Preserve soft alpha within 1px of exterior background for anti-aliased hair edges.
      const nearExterior =
        (x > 0 && visited[idx - 1]) ||
        (x + 1 < width && visited[idx + 1]) ||
        (y > 0 && visited[idx - width]) ||
        (y + 1 < height && visited[idx + width]);

      if (!nearExterior) {
        out[idx] = 0;
      }
    }
  }
  return out;
}

/**
 * Builds RGBA mask bytes where the alpha channel carries foreground opacity.
 */
export function buildAlphaMaskBytes(
  probs: Float32Array,
  width: number,
  height: number,
  opts: { isBackgroundMask: boolean; mode: BgFeatherMode },
): Uint8ClampedArray {
  const count = width * height;
  const rawBg = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const raw = probs[i] ?? 0;
    rawBg[i] = opts.isBackgroundMask ? raw : 1 - raw;
  }
  const cleanedBg = fillInteriorMaskHoles(rawBg, width, height, 0.5);

  const out = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i += 1) {
    const alpha = computeForegroundAlpha(cleanedBg[i], opts.mode);
    const idx = i * 4;
    out[idx] = 255;
    out[idx + 1] = 255;
    out[idx + 2] = 255;
    out[idx + 3] = alpha;
  }
  return out;
}

/**
 * Computes a tighter head-and-shoulders ROI around a detected face so MediaPipe's
 * 256×256 segmentation mask dedicates 2–3× more detail to hair and ears on wide selfies.
 */
export function computeSegmentationRoi(
  landmarks: FaceLandmarksSummary | null | undefined,
  imgW: number,
  imgH: number,
): RoiRect | null {
  if (!landmarks || !(imgW > 0) || !(imgH > 0)) return null;

  const fToC = Math.max(0.05, landmarks.chin.y - landmarks.forehead.y);
  const headH = Math.min(1, fToC * 1.36);
  // If the face already occupies >= 45% of the photo height, full-frame is already tight.
  if (headH >= 0.45) return null;

  const cx = ((landmarks.leftEye.x + landmarks.rightEye.x) / 2) * imgW;
  const crownY = Math.max(0, landmarks.forehead.y - fToC * 0.36) * imgH;
  const headHPx = headH * imgH;

  const roiH = Math.min(imgH, Math.round(headHPx * 2.4));
  const roiW = Math.min(imgW, Math.round(Math.max(headHPx * 2.8, roiH * 0.9)));
  if (roiW * roiH >= imgW * imgH * 0.72) return null;

  const rawX = Math.round(cx - roiW / 2);
  const rawY = Math.round(crownY - headHPx * 0.32);

  const x = Math.max(0, Math.min(imgW - roiW, rawX));
  const y = Math.max(0, Math.min(imgH - roiH, rawY));
  return { x, y, width: roiW, height: roiH };
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 255,
      parseInt(clean.slice(2, 4), 16) || 255,
      parseInt(clean.slice(4, 6), 16) || 255,
    ];
  }
  return [255, 255, 255];
}

/**
 * Lightly lifts semi-transparent edge pixels toward the target studio backdrop
 * to suppress dark/warm wall halos around hair strands.
 */
export function decontaminateAlphaEdges(
  rgba: Uint8ClampedArray,
  bgRgb: [number, number, number],
): void {
  const [br, bg, bb] = bgRgb;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a > 8 && a < 235) {
      const strength = a < 210 ? 0.72 : 0.45;
      const blend = (1 - a / 255) * strength;
      rgba[i] = Math.round(rgba[i] * (1 - blend) + br * blend);
      rgba[i + 1] = Math.round(rgba[i + 1] * (1 - blend) + bg * blend);
      rgba[i + 2] = Math.round(rgba[i + 2] * (1 - blend) + bb * blend);
    }
  }
}

interface MPMaskLike {
  width: number;
  height: number;
  getAsFloat32Array(): Float32Array;
  close(): void;
}

interface SegmenterInstance {
  getLabels(): string[];
  segment(image: HTMLImageElement | HTMLCanvasElement): {
    confidenceMasks?: MPMaskLike[];
  };
}

let segmenterPromise: Promise<{ instance: SegmenterInstance; modelName: string }> | null = null;

async function createSegmenter(
  modelUrl: string,
  modelName: string,
  delegate: "GPU" | "CPU",
): Promise<{ instance: SegmenterInstance; modelName: string }> {
  const { ImageSegmenter } = await import("@mediapipe/tasks-vision");
  const vision = await loadVisionFileset();
  const instance = await ImageSegmenter.createFromOptions(vision, {
    baseOptions: { modelAssetPath: modelUrl, delegate },
    runningMode: "IMAGE",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  return { instance: instance as unknown as SegmenterInstance, modelName };
}

async function getSegmenter(): Promise<{ instance: SegmenterInstance; modelName: string }> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      // Load models same-origin from /models/ because GCS omits CORS headers on image_segmenter/*.tflite.
      const models: ReadonlyArray<{ url: string; name: string }> = [
        { url: getModelUrl("selfie_multiclass_256x256.tflite"), name: "MediaPipe Selfie Multiclass" },
        { url: getModelUrl("selfie_segmenter.tflite"), name: "MediaPipe Selfie Segmenter" },
      ];
      let lastErr: unknown = null;
      for (const m of models) {
        for (const delegate of ["GPU", "CPU"] as const) {
          try {
            return await createSegmenter(m.url, m.name, delegate);
          } catch (err) {
            lastErr = err;
          }
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error("Could not initialize ImageSegmenter.");
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

export async function segmentPortraitForeground(
  image: HTMLImageElement | HTMLCanvasElement,
  landmarks?: FaceLandmarksSummary | null,
): Promise<SegmentResult> {
  try {
    const { instance, modelName } = await getSegmenter();
    const imgW = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width;
    const imgH = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height;
    const roi = computeSegmentationRoi(landmarks, imgW, imgH);

    let inputTarget: HTMLImageElement | HTMLCanvasElement = image;
    if (roi) {
      const roiCanvas = document.createElement("canvas");
      roiCanvas.width = roi.width;
      roiCanvas.height = roi.height;
      const rctx = roiCanvas.getContext("2d")!;
      rctx.drawImage(image, roi.x, roi.y, roi.width, roi.height, 0, 0, roi.width, roi.height);
      inputTarget = roiCanvas;
    }

    const result = instance.segment(inputTarget);
    const masks = result.confidenceMasks ?? [];
    if (masks.length === 0) {
      return { mask: null, error: "empty_mask" };
    }

    try {
      const labels = instance.getLabels?.() ?? [];
      const bgIndex = labels.findIndex((l) => l.toLowerCase().includes("background"));
      const chosenIdx = bgIndex >= 0 ? bgIndex : 0;
      const isBackgroundMask =
        bgIndex >= 0 || labels[0]?.toLowerCase().includes("background") || masks.length > 1;
      const mask = masks[chosenIdx];
      const raw = mask.getAsFloat32Array();
      return {
        mask: {
          probs: new Float32Array(raw),
          width: mask.width,
          height: mask.height,
          isBackgroundMask,
          modelName: roi ? `${modelName} (ROI HD)` : modelName,
          roi,
        },
      };
    } finally {
      for (const m of masks) {
        try {
          m.close();
        } catch {
          // Ignore double-close errors from WASM handles.
        }
      }
    }
  } catch (err) {
    return {
      mask: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function renderCutoutCanvas(
  image: HTMLImageElement | HTMLCanvasElement,
  mask: PortraitMask,
  mode: BgFeatherMode = "balanced",
  bgHex = "#FFFFFF",
): HTMLCanvasElement {
  const imgW = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width;
  const imgH = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height;

  // Keep working cutout <= 1600px on longest side for fast, smooth mobile edge processing.
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(imgW, imgH));
  const outW = Math.max(1, Math.round(imgW * scale));
  const outH = Math.max(1, Math.round(imgH * scale));

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = mask.width;
  maskCanvas.height = mask.height;
  const mctx = maskCanvas.getContext("2d")!;
  const bytes = buildAlphaMaskBytes(mask.probs, mask.width, mask.height, {
    isBackgroundMask: mask.isBackgroundMask,
    mode,
  });
  mctx.putImageData(
    new ImageData(bytes as Uint8ClampedArray<ArrayBuffer>, mask.width, mask.height),
    0,
    0,
  );

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext("2d")!;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if ("filter" in ctx) {
    ctx.filter = "blur(0.8px)";
  }
  if (mask.roi) {
    ctx.drawImage(
      maskCanvas,
      Math.round(mask.roi.x * scale),
      Math.round(mask.roi.y * scale),
      Math.round(mask.roi.width * scale),
      Math.round(mask.roi.height * scale),
    );
  } else {
    ctx.drawImage(maskCanvas, 0, 0, outW, outH);
  }
  if ("filter" in ctx) {
    ctx.filter = "none";
  }

  ctx.globalCompositeOperation = "source-in";
  ctx.drawImage(image, 0, 0, outW, outH);
  ctx.globalCompositeOperation = "source-over";

  // Decontaminate semi-transparent hair/shoulder boundary pixels.
  try {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    decontaminateAlphaEdges(imgData.data, hexToRgb(bgHex));
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore readback errors in restricted contexts.
  }

  return outCanvas;
}
