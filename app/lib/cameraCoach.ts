// Framing help for signing by camera: is a hand in view, is it a good size, is the
// room bright enough, and is the hand still enough to read. Pure functions, so the
// thresholds are unit-tested and the screen only draws the answer.

import type { Point } from './camera';

/** What the camera saw on its latest frame. Coordinates are 0..1 of the picture. */
export interface HandStats {
  /** 21 hand points, or null when no hand is in view. */
  landmarks: Point[] | null;
  /** Average picture brightness 0 (black) .. 1 (white); null until first measured. */
  brightness: number | null;
  /** Smoothed movement of the hand per frame, in picture widths. */
  motion: number;
  /** Picture width / height, so hand distances can be measured truly. */
  aspect?: number;
}

export interface HandBox { minX: number; maxX: number; minY: number; maxY: number; size: number; cx: number; cy: number }

export function handBox(lm: Point[]): HandBox {
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const p of lm) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, size: Math.max(maxX - minX, maxY - minY), cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** Mean distance each point moved between two frames (picture widths). */
export function handMotion(a: Point[] | null, b: Point[] | null): number {
  if (!a || !b || a.length !== b.length || !a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
  return s / a.length;
}

export type CoachState = 'dark' | 'nohand' | 'edge' | 'far' | 'close' | 'moving' | 'ready';

export const COACH = {
  /** Below this the picture is too dark for reliable hand points. */
  dark: 0.22,
  /** Hand box (longest side, share of the picture) smaller than this: too far. */
  far: 0.2,
  /** Larger than this: too close, fingers leave the frame when signing. */
  close: 0.7,
  /** Points this close to the picture edge are likely to be cut off. */
  edge: 0.025,
  /** Smoothed movement above this reads as "moving". */
  moving: 0.012,
};

export const COACH_TEXT: Record<CoachState, string> = {
  dark: 'Too dark. Face a window or turn on a light.',
  nohand: 'Hold your hand up, palm to the camera.',
  edge: 'Move your hand towards the middle.',
  far: 'Bring your hand a little closer.',
  close: 'Move your hand back a little.',
  moving: 'Hand found. Signing…',
  ready: 'Hand found. Ready.',
};

/** Good framing: the states where signs can be read well. */
export const isGood = (s: CoachState) => s === 'moving' || s === 'ready';

export type SignPhase = 'rest' | 'active' | 'holding';

export const NO_SIGNS_TEXT = 'Hand found, but no signs are taught yet. Open Signs to teach Yes, No and Help.';

/**
 * The line under the camera. On Talk (`needsSigns`) with nothing taught, a held
 * hand can't turn into a word, so say that instead of "Got it".
 */
export function coachLine(state: CoachState, phase: SignPhase, opts: { needsSigns?: boolean; taught?: number } = {}): string {
  if (!isGood(state)) return COACH_TEXT[state];
  if (opts.needsSigns && !opts.taught) return NO_SIGNS_TEXT;
  if (phase === 'active') return 'Reading the sign. Hold it still…';
  if (phase === 'holding') return 'Got it. Relax your hand to sign again.';
  return COACH_TEXT[state];
}

export function coach(s: HandStats): CoachState {
  const dark = s.brightness != null && s.brightness < COACH.dark;
  if (!s.landmarks || s.landmarks.length < 21) return dark ? 'dark' : 'nohand';
  const b = handBox(s.landmarks);
  if (b.minX < COACH.edge || b.minY < COACH.edge || b.maxX > 1 - COACH.edge || b.maxY > 1 - COACH.edge) return 'edge';
  if (b.size < COACH.far) return 'far';
  if (b.size > COACH.close) return 'close';
  if (dark) return 'dark';
  return s.motion > COACH.moving ? 'moving' : 'ready';
}

/** Average luma 0..1 of RGBA pixel data (sampled from a tiny copy of the picture). */
export function lumaOf(data: ArrayLike<number>): number {
  let s = 0, n = 0;
  for (let i = 0; i + 2 < data.length; i += 4) {
    s += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    n++;
  }
  return n ? s / n / 255 : 0;
}

/** Bones between MediaPipe hand points, for drawing the skeleton. */
export const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
