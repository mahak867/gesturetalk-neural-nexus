// Simple hand shapes drawn as a faint guide on the camera picture: open hand, fist,
// thumb up, pointing. A 2D hand is built from a bend per finger, so any shape is one
// line of numbers.

import type { Point } from './camera';

export type ShapeId = 'open' | 'fist' | 'thumbUp' | 'thumbDown' | 'point' | 'two' | 'three' | 'pinky' | 'callMe' | 'ok' | 'bunched';

export const SHAPE_NAMES: Record<ShapeId, string> = {
  open: 'Open hand',
  fist: 'Gentle fist',
  thumbUp: 'Thumb up',
  point: 'Point with one finger',
  two: 'Two fingers up',
  thumbDown: 'Thumb down',
  three: 'Three fingers up',
  pinky: 'Little finger up',
  callMe: 'Thumb and little finger out',
  ok: 'OK circle',
  bunched: 'Fingertips together',
};

/** Bend per finger (thumb, index, middle, ring, pinky), 0 straight .. 1 curled. */
const BENDS: Record<ShapeId, number[]> = {
  open: [0, 0, 0, 0, 0],
  fist: [0.8, 1, 1, 1, 1],
  thumbUp: [0, 1, 1, 1, 1],
  point: [0.8, 0, 1, 1, 1],
  two: [0.8, 0, 0, 1, 1],
  thumbDown: [0, 1, 1, 1, 1],
  three: [0.8, 0, 0, 0, 1],
  pinky: [0.8, 1, 1, 1, 0],
  callMe: [0, 1, 1, 1, 0],
  ok: [0, 0, 0, 0, 0],
  bunched: [0, 0, 0, 0, 0],
};

// Palm-up hand in a 1×1 box: wrist bottom centre, fingers pointing up.
const BASES: [number, number][] = [[0.36, 0.72], [0.4, 0.45], [0.5, 0.42], [0.6, 0.45], [0.68, 0.5]];
const LENGTHS = [[0.12, 0.1, 0.08], [0.13, 0.08, 0.06], [0.14, 0.09, 0.07], [0.13, 0.08, 0.06], [0.1, 0.06, 0.05]];
// Direction each straight finger points (radians from straight up, positive = right).
const ANGLES = [-0.75, -0.12, 0, 0.12, 0.28];
const WRIST: Point = { x: 0.52, y: 0.9, z: 0 };

/** 21 points in MediaPipe order for a given bend per finger. */
export function handPose(bends: number[]): Point[] {
  const pts: Point[] = [WRIST];
  BASES.forEach(([bx, by], f) => {
    const isThumb = f === 0;
    // The thumb starts between wrist and index base; other fingers start at the knuckle.
    let x = bx, y = by;
    if (isThumb) pts.push({ x: (WRIST.x + bx) / 2 - 0.04, y: (WRIST.y + by) / 2 + 0.02, z: 0 });
    pts.push({ x, y, z: 0 });
    let a = ANGLES[f];
    const curl = Math.max(0, Math.min(1, bends[f] ?? 0));
    const segs = LENGTHS[f].slice(0, isThumb ? 2 : 3);
    // Seen from the camera, a curled finger mostly gets shorter (it folds towards the lens)
    // and leans a little; a curled thumb crosses the palm.
    if (isThumb) a += curl * 1.5;
    for (const len of segs) {
      a += curl * (isThumb ? 0.2 : 0.12);
      const l = len * (1 - (isThumb ? 0.35 : 0.72) * curl);
      x += Math.sin(a) * l;
      y -= Math.cos(a) * l;
      pts.push({ x, y, z: 0 });
    }
  });
  return pts;
}

export function shapePose(id: ShapeId): Point[] {
  const pts = handPose(BENDS[id]);
  if (id === 'thumbUp' || id === 'thumbDown') {
    // Thumb up: point the thumb straight up from its base, longer than in the palm view.
    const b = pts[2];
    pts[3] = { x: b.x - 0.01, y: b.y - 0.2, z: 0 };
    pts[4] = { x: b.x, y: b.y - 0.42, z: 0 };
    // Thumb down is the same hand turned over.
    if (id === 'thumbDown') return pts.map((p) => ({ x: 1 - p.x, y: 1.05 - p.y, z: 0 }));
    return pts;
  }
  if (id === 'ok') {
    // Thumb tip and index tip meet in a circle; the other three fingers stay up.
    const meet = { x: (pts[4].x + pts[8].x) / 2 + 0.03, y: (pts[4].y + pts[8].y) / 2 + 0.1, z: 0 };
    pts[3] = { x: (pts[2].x + meet.x) / 2 - 0.03, y: (pts[2].y + meet.y) / 2, z: 0 };
    pts[4] = meet;
    pts[6] = { x: pts[5].x - 0.02, y: pts[5].y - 0.1, z: 0 };
    pts[7] = { x: (pts[6].x + meet.x) / 2 - 0.02, y: (pts[6].y + meet.y) / 2 - 0.03, z: 0 };
    pts[8] = { x: meet.x + 0.01, y: meet.y - 0.005, z: 0 };
    return pts;
  }
  if (id === 'bunched') {
    // All five fingertips meet above the palm, like asking for food.
    const meet = { x: 0.5, y: 0.2, z: 0 };
    for (const [base, tip] of [[2, 4], [5, 8], [9, 12], [13, 16], [17, 20]]) {
      const b = pts[base];
      for (let j = base + 1; j <= tip; j++) {
        const t = (j - base) / (tip - base);
        const jitter = (j - base) * 0.004 * (base % 3 - 1);
        pts[j] = { x: b.x + (meet.x - b.x) * t + jitter, y: b.y + (meet.y - b.y) * t - Math.sin(Math.PI * t) * 0.04, z: 0 };
      }
    }
    return pts;
  }
  return pts;
}

/** The shape to suggest for a sign: from its tip text ("thumb up" …), else a default for Yes, No and Help. */
export function shapeForSign(output: string, tip = ''): ShapeId | null {
  const t = tip.toLowerCase();
  if (t.includes('thumb')) return 'thumbUp';
  if (t.includes('fist')) return 'fist';
  if (t.includes('point')) return 'point';
  if (t.includes('two finger') || t.includes('peace')) return 'two';
  if (t.includes('open') || t.includes('palm') || t.includes('wrist') || t.includes('wave')) return 'open';
  const o = output.trim().toLowerCase();
  if (o === 'yes') return 'thumbUp';
  if (o === 'no') return 'open';
  if (o.startsWith('help')) return 'fist';
  return null;
}
