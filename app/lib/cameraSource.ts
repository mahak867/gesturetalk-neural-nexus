// Runs MediaPipe on the camera and emits glove-format frames at 50 Hz.
// Everything runs on the device: the runtime and models are served from this app,
// and no video leaves the browser.

import { faceToFrame, handToFrame, Upsampler, yawPitchFromMatrix, type CameraMode, type Point } from './camera';
import type { Frame } from './sensors';
import { blinkAmount, gazeFeatures, irisRatio, meshEAR, type GazeFeatures } from './gaze';

/** Per camera frame in face mode: gaze features (null without iris points) and how closed the eyes are. */
export interface FaceObservation {
  t: number;
  /** Null when no face is in view. */
  features: GazeFeatures | null;
  /** 0 open .. 1 closed. */
  blink: number;
}

export interface CameraRun {
  stop: () => void;
  /** True while the camera currently sees a hand (hand mode) or a face (face mode). */
  tracking: () => boolean;
}

const WASM_PATH = '/mediapipe';
const MODELS = {
  hand: '/models/hand_landmarker.task',
  face: '/models/face_landmarker.task',
};

export async function startCamera(
  mode: CameraMode,
  video: HTMLVideoElement,
  emit: (f: Frame) => void,
  onFace?: (o: FaceObservation) => void,
): Promise<CameraRun> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();

  let stopped = false;
  let seen = false;
  const stopStream = () => stream.getTracks().forEach((t) => t.stop());

  try {
    const vision = await import('@mediapipe/tasks-vision');
    const files = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
    const up = new Upsampler();
    let prevDir: Point | null = null;
    let prevT = 0;
    let seq = 0;

    // GPU is much faster, but some phones and browsers cannot run MediaPipe's GPU delegate;
    // fall back to the CPU there instead of failing to start the camera.
    type Detector = import('@mediapipe/tasks-vision').HandLandmarker | import('@mediapipe/tasks-vision').FaceLandmarker;
    const create = (delegate: 'GPU' | 'CPU'): Promise<Detector> =>
      mode === 'hand'
        ? vision.HandLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetPath: MODELS.hand, delegate },
            runningMode: 'VIDEO',
            numHands: 1,
          })
        : vision.FaceLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetPath: MODELS.face, delegate },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
    const detector = await create('GPU').catch(() => create('CPU'));

    let lastVideoTime = -1;
    const tick = () => {
      if (stopped) return;
      const now = performance.now();
      if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
        lastVideoTime = video.currentTime;
        const dt = prevT ? now - prevT : 33;
        let out: { frame: Frame; dir: Point } | null = null;
        if (mode === 'hand') {
          const r = (detector as import('@mediapipe/tasks-vision').HandLandmarker).detectForVideo(video, now);
          const lm = r.landmarks?.[0];
          if (lm) out = handToFrame(lm, prevDir, dt, seq++);
        } else {
          const r = (detector as import('@mediapipe/tasks-vision').FaceLandmarker).detectForVideo(video, now);
          const cats = r.faceBlendshapes?.[0]?.categories;
          if (cats) {
            const scores: Record<string, number> = {};
            for (const c of cats) scores[c.categoryName] = c.score;
            const m = r.facialTransformationMatrixes?.[0]?.data;
            const { yaw, pitch } = m ? yawPitchFromMatrix(m) : { yaw: 0, pitch: 0 };
            out = faceToFrame(scores, yaw, pitch, prevDir, dt, seq++);
            if (onFace) {
              const lm = r.faceLandmarks?.[0] ?? [];
              const iris = irisRatio(lm);
              onFace({ t: now, features: iris ? gazeFeatures(iris, yaw, pitch) : null, blink: blinkAmount(scores, meshEAR(lm)) });
            }
          } else {
            onFace?.({ t: now, features: null, blink: 0 });
          }
        }
        seen = !!out;
        if (out) {
          prevDir = out.dir;
          prevT = now;
          for (const f of up.push(out.frame, now)) emit(f);
        } else {
          prevDir = null;
          up.reset();
        }
      }
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    };
    tick();

    return {
      stop: () => {
        stopped = true;
        detector.close();
        stopStream();
        video.srcObject = null;
      },
      tracking: () => seen,
    };
  } catch (e) {
    stopStream();
    throw e;
  }
}
