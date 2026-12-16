// Pure mapping from live glove (or camera) data to the 3D glove's pose.
//
// Everything here is plain math with no WebGL, so it is unit-tested in Node and shared by
// the renderer. The renderer only applies the numbers these functions return.

import { Quaternion, Vector3 } from 'three';

export const FINGER_COUNT = 5;
const DEG = Math.PI / 180;

export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/**
 * Bend 0..1 per finger from the recognizer's feature vector (indices 0..4; see
 * sensors.features). Calibrated values can overshoot to −0.5..1.5, so they are clamped.
 * No data → a relaxed hand.
 */
export function bendsFromFeatures(features: readonly number[] | null | undefined): number[] {
  if (!features) return [0, 0, 0, 0, 0];
  return Array.from({ length: FINGER_COUNT }, (_, i) => clamp01(features[i] ?? 0));
}

/** Gravity / palm direction from the feature vector (indices 5..7), or null if absent. */
export function directionFromFeatures(features: readonly number[] | null | undefined): [number, number, number] | null {
  if (!features || features.length < 8) return null;
  const v: [number, number, number] = [features[5], features[6], features[7]];
  const n = Math.hypot(...v);
  if (!Number.isFinite(n) || n < 1e-6) return null;
  return [v[0] / n, v[1] / n, v[2] / n];
}

/**
 * Joint flexion angles (radians, positive = curl toward the palm) for one finger at
 * bend 0..1. Fingers: [metacarpal cup, MCP, PIP, DIP]. Thumb: [CMC, MCP, IP].
 *
 * The middle joint leads and the fingertip joint follows, as in a real grip, and a
 * relaxed hand (bend 0) keeps a slight natural curl instead of a robotic flat hand.
 */
export function jointAngles(finger: number, bend: number): number[] {
  const b = clamp01(bend);
  if (finger === 0) {
    return [
      (4 + 26 * b) * DEG, // CMC: swings the thumb across the palm
      (6 + 44 * Math.pow(b, 0.9)) * DEG, // MCP
      (6 + 60 * b) * DEG, // IP
    ];
  }
  const cup = finger === 3 ? 4 : finger === 4 ? 9 : 0; // ring and little finger cup slightly
  return [
    cup * b * DEG,
    (5 + 80 * Math.pow(b, 1.15)) * DEG, // MCP
    (8 + 95 * Math.pow(b, 0.8)) * DEG, // PIP
    (5 + 65 * b) * DEG, // DIP
  ];
}

/** How far the thumb rotates toward the fingers (opposition), radians, at bend 0..1. */
export function thumbOpposition(bend: number): number {
  return (8 + 30 * clamp01(bend)) * DEG;
}

/**
 * One step of a critically damped spring (exact solution, stable for any dt): the value
 * follows its target as fast as possible without overshoot, so sensor tremor reads as
 * smooth motion instead of jitter. `omega` is the natural frequency in rad/s.
 */
export function springStep(x: number, v: number, target: number, dt: number, omega = 14): [number, number] {
  if (!(dt > 0)) return [x, v];
  const dx = x - target;
  const k = v + omega * dx;
  const e = Math.exp(-omega * dt);
  return [target + (dx + k * dt) * e, (v - omega * k * dt) * e];
}

/** A bank of springs, one per finger. */
export class FingerSprings {
  readonly x: number[];
  readonly v: number[];
  constructor(n = FINGER_COUNT, readonly omega = 14) {
    this.x = new Array(n).fill(0);
    this.v = new Array(n).fill(0);
  }
  /** Advance toward targets; returns the largest change this step (to skip redundant renders). */
  step(targets: readonly number[], dt: number, snap = false): number {
    let moved = 0;
    for (let i = 0; i < this.x.length; i++) {
      const t = clamp01(targets[i] ?? 0);
      const before = this.x[i];
      if (snap) {
        this.x[i] = t;
        this.v[i] = 0;
      } else {
        [this.x[i], this.v[i]] = springStep(this.x[i], this.v[i], t, Math.min(dt, 0.1), this.omega);
      }
      moved = Math.max(moved, Math.abs(this.x[i] - before));
    }
    return moved;
  }
}

// ---------------------------------------------------------------------------------------
// Wrist orientation
//
// Model axes (the WebXR generic hand, right hand, bind pose): fingers point −Y, the back of
// the hand faces +X, the thumb sits toward −Z.
//
// Glove IMU axes (hardware README): the MPU-6050 lies flat on the back of the hand with its
// Y arrow toward the thumb, so Z is out of the back of the hand and X = Y × Z points along
// the fingers. At rest the accelerometer reads "up" in those axes: flat palm-down = (0,0,1),
// thumb up = (0,1,0).
//
// Camera hand mode puts the palm normal (out of the palm) in MediaPipe image axes
// (x right, y down, z away from the camera) into the same accel slot.

export const MODEL_FINGER = new Vector3(0, -1, 0);
export const MODEL_THUMB = new Vector3(0, 0, -1);
export const MODEL_BACK = new Vector3(1, 0, 0);

export type DirectionSource = 'glove' | 'camera';

/** Glove "up" vector (IMU axes) → the same direction in model axes. */
export function gloveUpToModel([ax, ay, az]: readonly number[]): Vector3 {
  return new Vector3()
    .addScaledVector(MODEL_FINGER, ax)
    .addScaledVector(MODEL_THUMB, ay)
    .addScaledVector(MODEL_BACK, az)
    .normalize();
}

/**
 * The hand's display orientation (model → view) for a live direction reading.
 *
 * `base` is the resting display pose. For the glove, "up" is drawn as `displayUp` (the
 * direction the back of the hand faces in the resting pose), so flat palm-down shows the
 * resting pose and a thumb-up reading turns the thumb toward the top of the screen. For the
 * camera, the palm is turned to face the way the camera saw it face. Minimal rotations are used: gravity cannot tell heading, so none is
 * invented.
 */
export function wristOrientation(dir: readonly number[] | null, source: DirectionSource, base: Quaternion): Quaternion {
  const out = base.clone();
  if (!dir) return out;
  const v = new Vector3(dir[0], dir[1], dir[2]);
  if (!(v.lengthSq() > 1e-12)) return out;
  v.normalize();
  if (source === 'glove') {
    const displayUp = MODEL_BACK.clone().applyQuaternion(base);
    const now = gloveUpToModel(dir).applyQuaternion(base);
    return new Quaternion().setFromUnitVectors(now, displayUp).multiply(base);
  }
  // Camera: MediaPipe (x right, y down, z away) → view (x right, y up, z toward viewer).
  const palm = new Vector3(v.x, -v.y, -v.z);
  const restPalm = MODEL_BACK.clone().negate().applyQuaternion(base);
  return new Quaternion().setFromUnitVectors(restPalm, palm).multiply(base);
}

/** Angle between two orientations, radians. */
export function angleBetween(a: Quaternion, b: Quaternion): number {
  return a.angleTo(b);
}

/**
 * Exponential approach factor for frame-rate independent smoothing: the share of the
 * remaining distance to cover this frame, given a time constant in seconds.
 */
export function approach(dt: number, tau: number): number {
  if (!(dt > 0)) return 0;
  if (!(tau > 0)) return 1;
  return 1 - Math.exp(-dt / tau);
}
