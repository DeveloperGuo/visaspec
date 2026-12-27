export type BgFeatherMode = "tight" | "balanced" | "soft";

export interface PortraitMask {
  probs: Float32Array;
  width: number;
  height: number;
  isBackgroundMask: boolean;
  modelName: string;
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
 * Higher background probability yields lower alpha (more transparent).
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
 * Builds RGBA mask bytes where the alpha channel carries foreground opacity.
 */
export function buildAlphaMaskBytes(
  probs: Float32Array,
  width: number,
  height: number,
  opts: { isBackgroundMask: boolean; mode: BgFeatherMode },
): Uint8ClampedArray {
  const count = width * height;
  const out = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i += 1) {
    const raw = probs[i] ?? 0;
    const bgProb = opts.isBackgroundMask ? raw : 1 - raw;
    const alpha = computeForegroundAlpha(bgProb, opts.mode);
    const idx = i * 4;
    out[idx] = 255;
    out[idx + 1] = 255;
    out[idx + 2] = 255;
    out[idx + 3] = alpha;
  }
  return out;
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
): Promise<{ instance: SegmenterInstance; modelName: string }> {
  const visionModule = await import("@mediapipe/tasks-vision");
  const { FilesetResolver, ImageSegmenter } = visionModule;
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm",
  );
  try {
    const instance = await ImageSegmenter.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
      runningMode: "IMAGE",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
    return { instance: instance as unknown as SegmenterInstance, modelName };
  } catch {
    const instance = await ImageSegmenter.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" },
      runningMode: "IMAGE",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
    return { instance: instance as unknown as SegmenterInstance, modelName };
  }
}

async function getSegmenter(): Promise<{ instance: SegmenterInstance; modelName: string }> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      try {
        return await createSegmenter(
          "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite",
          "MediaPipe Selfie Multiclass",
        );
      } catch {
        return await createSegmenter(
          "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
          "MediaPipe Selfie Segmenter",
        );
      }
    })();
  }
  return segmenterPromise;
}

export async function segmentPortraitForeground(
  image: HTMLImageElement | HTMLCanvasElement,
): Promise<PortraitMask | null> {
  try {
    const { instance, modelName } = await getSegmenter();
    const result = instance.segment(image);
    const masks = result.confidenceMasks ?? [];
    if (masks.length === 0) return null;

    try {
      const labels = instance.getLabels?.() ?? [];
      const bgIndex = labels.findIndex((l) => l.toLowerCase().includes("background"));
      const chosenIdx = bgIndex >= 0 ? bgIndex : 0;
      const isBackgroundMask =
        bgIndex >= 0 || labels[0]?.toLowerCase().includes("background") || masks.length > 1;
      const mask = masks[chosenIdx];
      const raw = mask.getAsFloat32Array();
      return {
        probs: new Float32Array(raw),
        width: mask.width,
        height: mask.height,
        isBackgroundMask,
        modelName,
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
  } catch {
    return null;
  }
}

export function renderCutoutCanvas(
  image: HTMLImageElement | HTMLCanvasElement,
  mask: PortraitMask,
  mode: BgFeatherMode = "balanced",
): HTMLCanvasElement {
  const imgW = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width;
  const imgH = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height;

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = mask.width;
  maskCanvas.height = mask.height;
  const mctx = maskCanvas.getContext("2d")!;
  const bytes = buildAlphaMaskBytes(mask.probs, mask.width, mask.height, {
    isBackgroundMask: mask.isBackgroundMask,
    mode,
  });
  mctx.putImageData(new ImageData(bytes as Uint8ClampedArray<ArrayBuffer>, mask.width, mask.height), 0, 0);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = imgW;
  outCanvas.height = imgH;
  const ctx = outCanvas.getContext("2d")!;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if ("filter" in ctx) {
    ctx.filter = "blur(1.2px)";
  }
  ctx.drawImage(maskCanvas, 0, 0, imgW, imgH);
  if ("filter" in ctx) {
    ctx.filter = "none";
  }

  ctx.globalCompositeOperation = "source-in";
  ctx.drawImage(image, 0, 0, imgW, imgH);
  ctx.globalCompositeOperation = "source-over";

  return outCanvas;
}
