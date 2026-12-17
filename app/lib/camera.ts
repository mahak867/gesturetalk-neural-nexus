// Camera input as a "virtual glove".
//
// A phone or laptop camera, read by MediaPipe, is turned into the same Frame the
// glove sends over Bluetooth. Calibration, the segmenter and the DTW recognizer then
// work unchanged, so a patient can start with no hardware at all.
//
//  - Hand mode: 21 hand landmarks → bend per finger (flex), palm direction (accel),
//    palm turning speed (gyro).
//  - Face mode: for patients who cannot move their hands. Blinks, brow raise,
//    mouth open and smile fill the five channels; head direction and turning speed
//    fill the motion channels. Each patient's own movements are learned the same way.
//
// Camera frames arrive at ~30 fps; Upsampler interpolates them to FRAME_HZ (50 Hz).

import { FRAME_HZ, type Frame } from './sensors';

export type CameraMode = 'hand' | 'face';

export interface Point { x: number; y: number; z: number }

/** Channel value 0..1 → millivolts in the default calibration's range (1200 relaxed, 2200 bent). */
export const MV_RELAXED = 1200;
export const MV_SPAN = 1000;
export const toMv = (v: number) => MV_RELAXED + clamp01(v) * MV_SPAN;

// MediaPipe hand landmark indices: wrist 0; then 4 per finger from base to tip.
export const FINGER_CHAINS: number[][] = [
  [1, 2, 3, 4], // thumb
  [5, 6, 7, 8], // index
  [9, 10, 11, 12], // middle
  [13, 14, 15, 16], // ring
  [17, 18, 19, 20], // pinky
];

/** Total bend a finger can comfortably reach, in radians (sum over its joints). */
const MAX_BEND = [1.6, 2.9, 2.9, 2.9, 2.9];

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: Point) => Math.hypot(a.x, a.y, a.z);
const cross = (a: Point, b: Point): Point => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a: Point): Point => { const n = len(a) || 1; return { x: a.x / n, y: a.y / n, z: a.z / n }; };
function clamp01(x: number) { return Math.min(1, Math.max(0, x)); }

/** Angle between two direction vectors, radians (0 = straight on). */
export function turn(a: Point, b: Point): number {
  const la = len(a), lb = len(b);
  if (!la || !lb) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb))));
}

/** Bend 0..1 per finger from 21 landmarks. Straight finger ≈ 0, closed fist ≈ 1. */
export function fingerBends(lm: Point[]): number[] {
  return FINGER_CHAINS.map((chain, i) => {
    const pts = [lm[0], ...chain.map((k) => lm[k])];
    let bend = 0;
    for (let j = 1; j < pts.length - 1; j++) bend += turn(sub(pts[j], pts[j - 1]), sub(pts[j + 1], pts[j]));
    return clamp01(bend / MAX_BEND[i]);
  });
}

/** Unit vector out of the palm (wrist → index base × wrist → pinky base). */
export function palmNormal(lm: Point[]): Point {
  return unit(cross(sub(lm[5], lm[0]), sub(lm[17], lm[0])));
}

/** Angular speed in deg/s between two unit directions dtMs apart, as an axis × speed vector. */
export function angularVelocity(prev: Point | null, cur: Point, dtMs: number): [number, number, number] {
  if (!prev || dtMs <= 0) return [0, 0, 0];
  const ang = turn(prev, cur);
  if (ang < 1e-6) return [0, 0, 0];
  const axis = unit(cross(prev, cur));
  const speed = (ang * 180) / Math.PI / (dtMs / 1000);
  return [axis.x * speed, axis.y * speed, axis.z * speed];
}

/**
 * Camera depth jitter makes the palm look as if it is always turning a little. Turning
 * slower than this (deg/s) is treated as none, so a held sign reads as still.
 */
export const GYRO_DEADBAND = 45;

/** Shrinks an angular velocity by the deadband (anything slower becomes zero). */
export function deadband(g: [number, number, number], limit = GYRO_DEADBAND): [number, number, number] {
  const m = Math.hypot(...g);
  if (m <= limit) return [0, 0, 0];
  const k = (m - limit) / m;
  return [g[0] * k, g[1] * k, g[2] * k];
}

/** Hand landmarks → Frame. `prevDir` is the previous palm normal (for turning speed). */
export function handToFrame(lm: Point[], prevDir: Point | null, dtMs: number, seq: number): { frame: Frame; dir: Point } {
  const bends = fingerBends(lm);
  const dir = palmNormal(lm);
  return {
    dir,
    frame: {
      flex: bends.map(toMv) as Frame['flex'],
      accel: [dir.x, dir.y, dir.z],
      gyro: deadband(angularVelocity(prevDir, dir, dtMs)),
      button: false,
      seq: seq & 0x7f,
    },
  };
}

/** The five face signals used as channels, in order. Names follow MediaPipe's blendshapes. */
export const FACE_CHANNELS = ['eyeBlinkLeft', 'eyeBlinkRight', 'browInnerUp', 'jawOpen', 'mouthSmile'] as const;

/** Head direction from yaw and pitch (radians) as a unit vector; facing the camera ≈ (0, 0, 1). */
export function headDirection(yaw: number, pitch: number): Point {
  return unit({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) });
}

/** Yaw and pitch from a MediaPipe facial transformation matrix (column-major 4×4). */
export function yawPitchFromMatrix(m: ArrayLike<number>): { yaw: number; pitch: number } {
  // Forward axis of the head is the third column.
  const fx = m[8], fy = m[9], fz = m[10];
  return { yaw: Math.atan2(fx, fz), pitch: Math.asin(Math.max(-1, Math.min(1, -fy))) };
}

/** Face blendshape scores (0..1) and head angles → Frame. */
export function faceToFrame(
  scores: Record<string, number>,
  yaw: number,
  pitch: number,
  prevDir: Point | null,
  dtMs: number,
  seq: number,
): { frame: Frame; dir: Point } {
  const get = (k: string) => scores[k] ?? 0;
  const smile = Math.max(get('mouthSmileLeft'), get('mouthSmileRight'), get('mouthSmile'));
  const vals = [get('eyeBlinkLeft'), get('eyeBlinkRight'), get('browInnerUp'), get('jawOpen'), smile];
  const dir = headDirection(yaw, pitch);
  return {
    dir,
    frame: {
      flex: vals.map(toMv) as Frame['flex'],
      accel: [dir.x, dir.y, dir.z],
      gyro: angularVelocity(prevDir, dir, dtMs),
      button: false,
      seq: seq & 0x7f,
    },
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function lerpFrame(a: Frame, b: Frame, t: number, seq: number): Frame {
  return {
    flex: a.flex.map((v, i) => lerp(v, b.flex[i], t)) as Frame['flex'],
    accel: a.accel.map((v, i) => lerp(v, b.accel[i], t)) as Frame['accel'],
    gyro: a.gyro.map((v, i) => lerp(v, b.gyro[i], t)) as Frame['gyro'],
    button: t < 0.5 ? a.button : b.button,
    seq: seq & 0x7f,
  };
}

/**
 * Turns irregular camera samples (~30 fps, jittery) into a steady 50 Hz stream, which
 * the segmenter's timings assume. Gaps longer than maxGapMs (camera lost the hand)
 * restart the stream instead of drawing a long fake line.
 */
export class Upsampler {
  private last: { f: Frame; t: number } | null = null;
  private next = 0;
  private seq = 0;
  readonly step = 1000 / FRAME_HZ;

  constructor(private maxGapMs = 250) {}

  push(f: Frame, tMs: number): Frame[] {
    const out: Frame[] = [];
    if (!this.last || tMs - this.last.t > this.maxGapMs || tMs < this.last.t) {
      this.last = { f, t: tMs };
      this.next = tMs + this.step;
      out.push({ ...f, seq: this.seq++ & 0x7f });
      return out;
    }
    const { f: a, t: ta } = this.last;
    while (this.next <= tMs) {
      const t = (this.next - ta) / (tMs - ta || 1);
      out.push(lerpFrame(a, f, t, this.seq++));
      this.next += this.step;
    }
    this.last = { f, t: tMs };
    return out;
  }

  reset() { this.last = null; }
}
