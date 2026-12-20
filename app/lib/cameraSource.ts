// Runs MediaPipe on the camera and emits glove-format frames at 50 Hz.
// Everything runs on the device: the runtime and models are served from this app,
// and no video leaves the browser.

import { faceToFrame, handToFrame, Upsampler, yawPitchFromMatrix, type CameraMode, type Point } from './camera';
import type { Frame } from './sensors';
import { blinkAmount, eyeReading, gazeFeatures, headPose, lookScores, meshEAR, OneEuro, type GazeFeatures } from './gaze';
import { handMotion, lumaOf, type HandStats } from './cameraCoach';
import { cameraConstraints, frameDue, NORMAL_CAMERA, type CameraProfile } from './liteMode';

/** Per camera frame in face mode: gaze features (null without iris points) and how closed the eyes are. */
export interface FaceObservation {
  t: number;
  /** Null when no face is in view. */
  features: GazeFeatures | null;
  /** 0 open .. 1 closed. */
  blink: number;
  /** Raw MediaPipe blendshape scores (0..1) by name, when a face is in view (the pain cue reads them). */
  scores?: Record<string, number>;
}

export interface CameraRun {
  stop: () => void;
  /** True while the camera currently sees a hand (hand mode) or a face (face mode). */
  tracking: () => boolean;
  /** Hand mode: the latest hand points, picture brightness and movement, for framing help. */
  stats: () => HandStats;
}

/**
 * Smooths hand points with a One Euro filter per coordinate: steady when the hand is
 * still (camera jitter no longer looks like movement, so held signs are caught), and
 * quick to follow real movement.
 */
export class LandmarkSmoother {
  private f: OneEuro[] = [];
  constructor(private minCutoff = 1.2, private beta = 0.6) {}
  push(lm: Point[], tMs: number): Point[] {
    if (this.f.length !== lm.length * 3) this.f = Array.from({ length: lm.length * 3 }, () => new OneEuro(this.minCutoff, this.beta));
    return lm.map((p, i) => ({
      x: this.f[i * 3].filter(p.x, tMs),
      y: this.f[i * 3 + 1].filter(p.y, tMs),
      z: this.f[i * 3 + 2].filter(p.z, tMs),
    }));
  }
  reset() { this.f = []; }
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
  /** Picture size and frame rate (Lite mode asks for less on low-end phones). */
  profile: CameraProfile = NORMAL_CAMERA,
): Promise<CameraRun> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: cameraConstraints(profile),
    audio: false,
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();

  let stopped = false;
  let seen = false;
  const stats: HandStats = { landmarks: null, brightness: null, motion: 0 };
  // Brightness from a tiny copy of the picture, a few times a second.
  const probe = document.createElement('canvas');
  probe.width = 32;
  probe.height = 24;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  let probeAt = 0;
  const smoother = new LandmarkSmoother();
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
    let lastReadAt: number | null = null;
    const tick = () => {
      if (stopped) return;
      const now = performance.now();
      // Lite mode skips frames that come faster than its frame rate, even if the camera ignores the request.
      if (video.currentTime !== lastVideoTime && video.readyState >= 2 && frameDue(lastReadAt, now, profile)) {
        lastVideoTime = video.currentTime;
        lastReadAt = now;
        const dt = prevT ? now - prevT : 33;
        let out: { frame: Frame; dir: Point } | null = null;
        if (probeCtx && now - probeAt > 300) {
          probeAt = now;
          try {
            probeCtx.drawImage(video, 0, 0, probe.width, probe.height);
            stats.brightness = lumaOf(probeCtx.getImageData(0, 0, probe.width, probe.height).data);
          } catch {
            /* a frame that cannot be read yet: keep the last value */
          }
        }
        if (mode === 'hand') {
          const r = (detector as import('@mediapipe/tasks-vision').HandLandmarker).detectForVideo(video, now);
          const raw = r.landmarks?.[0];
          if (raw) {
            const lm = smoother.push(raw, now);
            stats.motion = stats.motion * 0.7 + handMotion(stats.landmarks, lm) * 0.3;
            stats.landmarks = lm;
            stats.aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3;
            out = handToFrame(lm, prevDir, dt, seq++);
          } else {
            smoother.reset();
            stats.landmarks = null;
            stats.motion = 0;
          }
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
              const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3;
              const eye = eyeReading(lm, aspect);
              onFace({ t: now, features: eye ? gazeFeatures(eye, headPose(m), lookScores(scores)) : null, blink: blinkAmount(scores, meshEAR(lm)), scores });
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
      stats: () => stats,
    };
  } catch (e) {
    stopStream();
    throw e;
  }
}
