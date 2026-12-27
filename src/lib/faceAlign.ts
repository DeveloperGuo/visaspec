import { FaceLandmarker } from "@mediapipe/tasks-vision";
import type { FaceLandmarksSummary } from "./biometrics";
import { getModelUrl, loadVisionFileset } from "./visionRuntime";

export interface FaceDetectResult {
  landmarks: FaceLandmarksSummary | null;
  error?: string;
}

const REMOTE_FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

async function createWithDelegate(
  modelAssetPath: string,
  delegate: "GPU" | "CPU",
): Promise<FaceLandmarker> {
  const vision = await loadVisionFileset();
  return FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: "IMAGE",
    numFaces: 1,
  });
}

async function getFaceLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const localUrl = getModelUrl("face_landmarker.task");
      const candidates = [localUrl, REMOTE_FACE_MODEL_URL];
      let lastErr: unknown = null;
      for (const url of candidates) {
        for (const delegate of ["GPU", "CPU"] as const) {
          try {
            return await createWithDelegate(url, delegate);
          } catch (err) {
            lastErr = err;
          }
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error("Could not initialize FaceLandmarker.");
    })().catch((err) => {
      landmarkerPromise = null;
      throw err;
    });
  }
  return landmarkerPromise;
}

export async function detectFaceSummary(
  image: HTMLImageElement | HTMLCanvasElement,
): Promise<FaceDetectResult> {
  try {
    const detector = await getFaceLandmarker();
    const result = detector.detect(image);
    const pts = result.faceLandmarks?.[0];
    if (!pts || pts.length < 400) {
      return { landmarks: null, error: "no_face" };
    }

    // Canonical MediaPipe FaceMesh indices:
    // Left eye outer/inner: 33 / 133, Right eye inner/outer: 362 / 263, Forehead: 10, Chin: 152
    const leftEye = {
      x: (pts[33].x + pts[133].x) / 2,
      y: (pts[33].y + pts[133].y) / 2,
    };
    const rightEye = {
      x: (pts[362].x + pts[263].x) / 2,
      y: (pts[362].y + pts[263].y) / 2,
    };
    const forehead = { x: pts[10].x, y: pts[10].y };
    const chin = { x: pts[152].x, y: pts[152].y };

    return { landmarks: { leftEye, rightEye, forehead, chin } };
  } catch (err) {
    return {
      landmarks: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
