import type { FaceLandmarksSummary } from "./biometrics";
import { computeSegmentationRoi, type PortraitMask, type RoiRect, type SegmentResult } from "./bgRemoval";
import { getModelUrl, getWasmBaseUrl } from "./visionRuntime";

export const MODNET_INPUT_SIZE = 512;

/**
 * Converts RGBA pixel bytes (HWC, 0..255) into a normalized CHW Float32Array in [-1, 1]
 * matching MODNet's expected input format `(pixel / 255 - 0.5) / 0.5`.
 */
export function imageDataToModnetTensor(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Float32Array {
  const planeSize = width * height;
  const out = new Float32Array(3 * planeSize);
  for (let i = 0; i < planeSize; i += 1) {
    const srcIdx = i * 4;
    out[i] = (rgba[srcIdx] ?? 0) / 127.5 - 1;
    out[planeSize + i] = (rgba[srcIdx + 1] ?? 0) / 127.5 - 1;
    out[planeSize * 2 + i] = (rgba[srcIdx + 2] ?? 0) / 127.5 - 1;
  }
  return out;
}

/**
 * Wraps MODNet's foreground alpha matte output [0..1] into a PortraitMask compatible
 * with `renderCutoutCanvas` and `buildAlphaMaskBytes`.
 */
export function modnetOutputToPortraitMask(
  outputData: Float32Array | ArrayLike<number>,
  width: number,
  height: number,
  roi: RoiRect | null = null,
): PortraitMask {
  const count = width * height;
  const probs = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const v = Number(outputData[i] ?? 0);
    probs[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }
  return {
    probs,
    width,
    height,
    isBackgroundMask: false,
    modelName: roi ? "MODNet HD (512px ROI)" : "MODNet HD (512px)",
    roi,
  };
}

interface OrtSessionLike {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>;
}

interface OrtModuleLike {
  env: {
    wasm: {
      wasmPaths?: string | Record<string, string>;
      numThreads?: number;
      proxy?: boolean;
    };
  };
  Tensor: new (type: "float32", data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: {
    create(
      path: string,
      options?: { executionProviders?: string[]; graphOptimizationLevel?: string },
    ): Promise<OrtSessionLike>;
  };
}

let sessionPromise: Promise<{ ort: OrtModuleLike; session: OrtSessionLike }> | null = null;

async function getModnetSession(): Promise<{ ort: OrtModuleLike; session: OrtSessionLike }> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = (await import("onnxruntime-web/wasm")) as unknown as OrtModuleLike;
      const wasmBase =
        typeof window !== "undefined"
          ? new URL(getWasmBaseUrl(), window.location.href).href.replace(/\/+$/, "")
          : getWasmBaseUrl().replace(/\/+$/, "");
      // Use single-threaded same-origin WASM so zero COOP/COEP headers and zero external requests are needed.
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = {
        wasm: `${wasmBase}/ort-wasm-simd-threaded.wasm`,
        mjs: `${wasmBase}/ort-wasm-simd-threaded.mjs`,
      };
      const modelUrl =
        typeof window !== "undefined"
          ? new URL(getModelUrl("modnet_q8.onnx"), window.location.href).href
          : getModelUrl("modnet_q8.onnx");
      const session = await ort.InferenceSession.create(modelUrl, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      return { ort, session };
    })().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

export async function runModnetMatting(
  image: HTMLImageElement | HTMLCanvasElement,
  landmarks?: FaceLandmarksSummary | null,
): Promise<SegmentResult> {
  try {
    const { ort, session } = await getModnetSession();
    const imgW = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width;
    const imgH = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height;
    const roi = computeSegmentationRoi(landmarks, imgW, imgH);

    const prep = document.createElement("canvas");
    prep.width = MODNET_INPUT_SIZE;
    prep.height = MODNET_INPUT_SIZE;
    const pctx = prep.getContext("2d");
    if (!pctx) return { mask: null, error: "canvas_context_unavailable" };
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = "high";

    if (roi) {
      pctx.drawImage(
        image,
        roi.x,
        roi.y,
        roi.width,
        roi.height,
        0,
        0,
        MODNET_INPUT_SIZE,
        MODNET_INPUT_SIZE,
      );
    } else {
      pctx.drawImage(image, 0, 0, MODNET_INPUT_SIZE, MODNET_INPUT_SIZE);
    }

    const rgba = pctx.getImageData(0, 0, MODNET_INPUT_SIZE, MODNET_INPUT_SIZE).data;
    const tensorData = imageDataToModnetTensor(rgba, MODNET_INPUT_SIZE, MODNET_INPUT_SIZE);
    const inputName = session.inputNames[0] ?? "input";
    const outputName = session.outputNames[0] ?? "output";
    const inputTensor = new ort.Tensor("float32", tensorData, [
      1,
      3,
      MODNET_INPUT_SIZE,
      MODNET_INPUT_SIZE,
    ]);

    const outputs = await session.run({ [inputName]: inputTensor });
    const outTensor = outputs[outputName] ?? Object.values(outputs)[0];
    if (!outTensor?.data || outTensor.data.length < MODNET_INPUT_SIZE * MODNET_INPUT_SIZE) {
      return { mask: null, error: "empty_mask" };
    }

    const mask = modnetOutputToPortraitMask(
      outTensor.data,
      MODNET_INPUT_SIZE,
      MODNET_INPUT_SIZE,
      roi,
    );
    return { mask };
  } catch (err) {
    return {
      mask: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
