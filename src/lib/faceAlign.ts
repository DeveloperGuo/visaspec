import { FaceLandmarker } from "@mediapipe/tasks-vision";
import type { FaceExpressionSummary, FaceLandmarksSummary, FacePoseSummary } from "./biometrics";
import { getModelUrl, loadVisionFileset } from "./visionRuntime";

export interface FaceDetectResult {
  landmarks: FaceLandmarksSummary | null;
  error?: string;
}

const REMOTE_FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

let landmarkerPromise: Promise<FaceLandmarker> | null = null;
let videoLandmarkerPromise: Promise<FaceLandmarker> | null = null;

async function createWithDelegate(
  modelAssetPath: string,
  delegate: "GPU" | "CPU",
  runningMode: "IMAGE" | "VIDEO" = "IMAGE",
): Promise<FaceLandmarker> {
  const vision = await loadVisionFileset();
  return FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath, delegate },
    runningMode,
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
}

async function createLandmarkerForMode(runningMode: "IMAGE" | "VIDEO"): Promise<FaceLandmarker> {
  const localUrl = getModelUrl("face_landmarker.task");
  const candidates = [localUrl, REMOTE_FACE_MODEL_URL];
  let lastErr: unknown = null;
  for (const url of candidates) {
    for (const delegate of ["GPU", "CPU"] as const) {
      try {
        return await createWithDelegate(url, delegate, runningMode);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Could not initialize FaceLandmarker.");
}

async function getFaceLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarkerForMode("IMAGE").catch((err) => {
      landmarkerPromise = null;
      throw err;
    });
  }
  return landmarkerPromise;
}

async function getVideoFaceLandmarker(): Promise<FaceLandmarker> {
  if (!videoLandmarkerPromise) {
    videoLandmarkerPromise = createLandmarkerForMode("VIDEO").catch((err) => {
      videoLandmarkerPromise = null;
      throw err;
    });
  }
  return videoLandmarkerPromise;
}

function extractExpression(
  categories?: Array<{ categoryName: string; score: number }>,
): FaceExpressionSummary | undefined {
  if (!categories || categories.length === 0) return undefined;
  const byName = new Map<string, number>();
  for (const c of categories) {
    byName.set(c.categoryName, c.score);
  }
  const smileScore = Math.max(
    byName.get("mouthSmileLeft") ?? 0,
    byName.get("mouthSmileRight") ?? 0,
  );
  const jawOpenScore = byName.get("jawOpen") ?? 0;
  const eyeBlinkScore = Math.max(
    byName.get("eyeBlinkLeft") ?? 0,
    byName.get("eyeBlinkRight") ?? 0,
  );
  return {
    smileScore: Number(smileScore.toFixed(3)),
    jawOpenScore: Number(jawOpenScore.toFixed(3)),
    eyeBlinkScore: Number(eyeBlinkScore.toFixed(3)),
  };
}

function extractHeadPose(data?: ArrayLike<number>): FacePoseSummary | undefined {
  if (!data || data.length < 16) return undefined;
  // MediaPipe facialTransformationMatrixes are column-major 4x4 homogeneous transforms.
  const r02 = Number(data[8]);
  const r12 = Number(data[9]);
  const r22 = Number(data[10]);
  if (!Number.isFinite(r02) || !Number.isFinite(r12) || !Number.isFinite(r22)) {
    return undefined;
  }
  const clamped = Math.max(-1, Math.min(1, -r12));
  const pitchDeg = (Math.asin(clamped) * 180) / Math.PI;
  const yawDeg = (Math.atan2(r02, r22) * 180) / Math.PI;
  if (!Number.isFinite(pitchDeg) || !Number.isFinite(yawDeg)) return undefined;
  return {
    yawDeg: Number(yawDeg.toFixed(1)),
    pitchDeg: Number(pitchDeg.toFixed(1)),
  };
}

function summarizeDetectionResult(
  result: ReturnType<FaceLandmarker["detect"]>,
): FaceDetectResult {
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

  const expression = extractExpression(result.faceBlendshapes?.[0]?.categories);
  const pose = extractHeadPose(result.facialTransformationMatrixes?.[0]?.data);

  return { landmarks: { leftEye, rightEye, forehead, chin, pose, expression } };
}

export async function detectFaceSummary(
  image: HTMLImageElement | HTMLCanvasElement,
): Promise<FaceDetectResult> {
  try {
    const detector = await getFaceLandmarker();
    return summarizeDetectionResult(detector.detect(image));
  } catch (err) {
    return {
      landmarks: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function detectLiveVideoFrame(
  video: HTMLVideoElement,
  timestampMs: number,
): Promise<FaceDetectResult> {
  try {
    const detector = await getVideoFaceLandmarker();
    return summarizeDetectionResult(detector.detectForVideo(video, timestampMs));
  } catch (err) {
    return {
      landmarks: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
