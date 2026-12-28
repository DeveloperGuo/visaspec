import { FilesetResolver } from "@mediapipe/tasks-vision";

export const MEDIAPIPE_VERSION = "0.10.35";

type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

declare global {
  interface Window {
    __VISASPEC_SLUG__?: string;
  }
}

export function getModelUrl(filename: string): string {
  const isNested = typeof window !== "undefined" && Boolean(window.__VISASPEC_SLUG__);
  const prefix = isNested ? "../" : "./";
  return `${prefix}models/${filename}`;
}

export function getWasmBaseUrl(): string {
  const isNested = typeof window !== "undefined" && Boolean(window.__VISASPEC_SLUG__);
  return isNested ? "../wasm" : "./wasm";
}

let filesetPromise: Promise<VisionFileset> | null = null;

export async function loadVisionFileset(): Promise<VisionFileset> {
  if (!filesetPromise) {
    filesetPromise = (async () => {
      const wasmBases = [
        getWasmBaseUrl(),
        `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
        `https://unpkg.com/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
      ];
      let lastErr: unknown = null;
      for (const base of wasmBases) {
        try {
          return await FilesetResolver.forVisionTasks(base);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error("Failed to load MediaPipe WASM runtime.");
    })().catch((err) => {
      filesetPromise = null;
      throw err;
    });
  }
  return filesetPromise;
}
