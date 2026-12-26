import type { FaceLandmarksSummary } from "./biometrics";

interface MediaPipeLandmarkerLike {
  detect(image: HTMLImageElement | HTMLCanvasElement): {
    faceLandmarks?: Array<Array<{ x: number; y: number }>>;
  };
}

let landmarkerPromise: Promise<MediaPipeLandmarkerLike> | null = null;

async function getFaceLandmarker(): Promise<MediaPipeLandmarkerLike> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const visionModule = await import("@mediapipe/tasks-vision");
      const { FilesetResolver, FaceLandmarker } = visionModule;
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm",
      );
      const modelAssetPath =
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
      try {
        return await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate: "GPU" },
          runningMode: "IMAGE",
          numFaces: 1,
        });
      } catch {
        return await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate: "CPU" },
          runningMode: "IMAGE",
          numFaces: 1,
        });
      }
    })();
  }
  return landmarkerPromise;
}

export async function detectFaceSummary(
  image: HTMLImageElement | HTMLCanvasElement,
): Promise<FaceLandmarksSummary | null> {
  try {
    const detector = await getFaceLandmarker();
    const result = detector.detect(image);
    const pts = result.faceLandmarks?.[0];
    if (!pts || pts.length < 400) return null;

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

    return { leftEye, rightEye, forehead, chin };
  } catch {
    return null;
  }
}
