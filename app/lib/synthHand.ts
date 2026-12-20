// SYNTHETIC hands for a robustness benchmark of the built-in camera signs.
//
// Public real-hand datasets could not be reached from the build machine, so this file builds
// hands from a small kinematic model instead: a rigid palm, three bones per finger, a thumb
// with a two-way base joint, and a flexion angle at every joint. Forward kinematics gives 21
// points in the same order as MediaPipe Hands, which are then turned, sized, projected and
// spoiled (noise, occlusion, tremor, weak fingers) the way a phone camera might see them.
//
// These are not patients and not real photos. The numbers they give say how the rules cope
// with geometry they were not hand-drawn for; they say nothing about clinical accuracy.

import type { Point } from './camera';
import type { PoseId } from './builtinSigns';
import { seeded } from './hagridEval';

export type V3 = [number, number, number];

/** One synthetic person's hand, in palm lengths (wrist to middle knuckle = about 1). */
export interface HandBuild {
  /** Thumb base (MediaPipe point 1). */
  cmc: V3;
  /** Knuckles of index, middle, ring and little finger (points 5, 9, 13, 17). */
  mcp: V3[];
  /** Thumb bones: CMC→MCP, MCP→IP, IP→tip. */
  thumb: [number, number, number];
  /** Finger bones, index to little: MCP→PIP, PIP→DIP, DIP→tip. */
  fingers: [number, number, number][];
  /** Each finger's resting direction in the palm, degrees from straight up (+ towards the thumb). */
  splay: number[];
}

/** Joint angles in degrees. Flexion bends towards the palm; a negative value over-extends. */
export interface JointAngles {
  /** abd: thumb swung out from the palm's long axis; opp: thumb swung in front of the palm. */
  thumb: { abd: number; opp: number; mcp: number; ip: number };
  /** Index, middle, ring, little. spread adds to the finger's resting direction. */
  fingers: { mcp: number; pip: number; dip: number; spread: number }[];
}

export const AVERAGE_HAND: Readonly<HandBuild> = Object.freeze({
  cmc: [0.25, 0.25, 0.04] as V3,
  mcp: [[0.27, 0.93, 0.02], [0.05, 1.0, 0], [-0.15, 0.95, 0.03], [-0.33, 0.84, 0.07]] as V3[],
  thumb: [0.45, 0.36, 0.3] as [number, number, number],
  fingers: [[0.45, 0.26, 0.21], [0.5, 0.3, 0.22], [0.47, 0.29, 0.21], [0.37, 0.21, 0.19]] as [number, number, number][],
  splay: [8, 0, -8, -18],
});

/** Which point each point hangs from, so bone lengths can be checked. */
export const PARENT = [-1, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];

const RAD = Math.PI / 180;
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** v (a unit vector) turned by deg towards w, in the plane the two span. */
function turnToward(v: V3, w: V3, deg: number): V3 {
  const p = unit(add(w, v, -dot(v, w)));
  const a = deg * RAD;
  return unit([v[0] * Math.cos(a) + p[0] * Math.sin(a), v[1] * Math.cos(a) + p[1] * Math.sin(a), v[2] * Math.cos(a) + p[2] * Math.sin(a)]);
}

const NORMAL: V3 = [0, 0, 1]; // out of the palm
const THUMB_FLEX: V3 = unit([-0.6, 0, 0.8]); // a bending thumb moves across and in front of the palm

/**
 * Forward kinematics: 21 points in MediaPipe order, in the hand's own frame
 * (x towards the thumb, y from wrist to fingers, z out of the palm), for a right hand.
 */
export function handPoints(b: HandBuild, a: JointAngles): V3[] {
  const pts: V3[] = [[0, 0, 0]];
  const t = a.thumb;
  const plane: V3 = [Math.sin(t.abd * RAD), Math.cos(t.abd * RAD), 0];
  const t0 = turnToward(plane, NORMAL, t.opp);
  const dirs = [t0, turnToward(t0, THUMB_FLEX, t.mcp), turnToward(t0, THUMB_FLEX, t.mcp + t.ip)];
  let p: V3 = b.cmc;
  pts.push(p);
  dirs.forEach((d, i) => pts.push((p = add(p, d, b.thumb[i]))));
  for (let f = 0; f < 4; f++) {
    const j = a.fingers[f];
    const al = (b.splay[f] + j.spread) * RAD;
    const u: V3 = [Math.sin(al), Math.cos(al), 0];
    let q: V3 = b.mcp[f];
    pts.push(q);
    let phi = 0;
    [j.mcp, j.pip, j.dip].forEach((ang, i) => {
      phi += ang * RAD;
      q = add(q, [u[0] * Math.cos(phi), u[1] * Math.cos(phi), Math.sin(phi)], b.fingers[f][i]);
      pts.push(q);
    });
  }
  return pts;
}

/** Bone lengths of a set of points (index i = length of the bone ending at point i; 0 for the wrist). */
export function boneLengths(pts: V3[]): number[] {
  return pts.map((p, i) => (i === 0 ? 0 : Math.hypot(p[0] - pts[PARENT[i]][0], p[1] - pts[PARENT[i]][1], p[2] - pts[PARENT[i]][2])));
}

// ───────── people ─────────

export type Rng = () => number;
const uni = (r: Rng, lo: number, hi: number) => lo + (hi - lo) * r();
export function gauss(r: Rng): number {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/**
 * A random person's hand: each finger and the thumb ±15% long (with ±5% per bone), the palm
 * ±15% wide, knuckle line and thumb base shifted a little.
 */
export function randomHand(r: Rng): HandBuild {
  const width = uni(r, 0.85, 1.15);
  const a = AVERAGE_HAND;
  const fl = () => uni(r, 0.85, 1.15);
  const bone = () => uni(r, 0.95, 1.05);
  const tl = fl();
  return {
    cmc: [a.cmc[0] * width, a.cmc[1] * uni(r, 0.9, 1.1), a.cmc[2]],
    mcp: a.mcp.map((m) => [m[0] * width, m[1] * uni(r, 0.97, 1.03), m[2]] as V3),
    thumb: a.thumb.map((x) => x * tl * bone()) as [number, number, number],
    fingers: a.fingers.map((f) => {
      const s = fl();
      return f.map((x) => x * s * bone()) as [number, number, number];
    }),
    splay: a.splay.map((s) => s + uni(r, -3, 3)),
  };
}

// ───────── the eleven hand shapes ─────────

type FingerA = JointAngles['fingers'][number];
const EXT = (spread = 0): FingerA => ({ mcp: 5, pip: 5, dip: 3, spread });
const CURL = (spread = 0): FingerA => ({ mcp: 80, pip: 100, dip: 65, spread });
/** Thumb folded over the curled fingers. */
const TUCK = { abd: 20, opp: 55, mcp: 40, ip: 30 };

/** A relaxed, resting hand: every joint a little bent. */
export const RELAXED: Readonly<JointAngles> = Object.freeze({
  thumb: { abd: 35, opp: 25, mcp: 15, ip: 10 },
  fingers: [0, 0, 0, 0].map(() => ({ mcp: 25, pip: 30, dip: 15, spread: 0 })),
});

const TARGETS: Record<Exclude<PoseId, 'ok' | 'bunched'>, JointAngles> = {
  open: { thumb: { abd: 55, opp: 10, mcp: 0, ip: 0 }, fingers: [EXT(10), EXT(3), EXT(-4), EXT(-12)] },
  fist: { thumb: TUCK, fingers: [CURL(), CURL(), CURL(), CURL()] },
  thumbUp: { thumb: { abd: 80, opp: 0, mcp: -5, ip: -5 }, fingers: [CURL(), CURL(), CURL(), CURL()] },
  thumbDown: { thumb: { abd: 80, opp: 0, mcp: -5, ip: -5 }, fingers: [CURL(), CURL(), CURL(), CURL()] },
  point: { thumb: TUCK, fingers: [EXT(), CURL(), CURL(), CURL()] },
  two: { thumb: { ...TUCK, abd: 10 }, fingers: [EXT(8), EXT(-6), CURL(), CURL()] },
  three: { thumb: { abd: 0, opp: 65, mcp: 45, ip: 35 }, fingers: [EXT(6), EXT(0), EXT(-6), CURL()] },
  pinky: { thumb: TUCK, fingers: [CURL(), CURL(), CURL(), EXT(-8)] },
  callMe: { thumb: { abd: 75, opp: 5, mcp: 0, ip: 0 }, fingers: [CURL(), CURL(), CURL(), EXT(-15)] },
};

const LIMITS = {
  thumb: { abd: [-10, 95], opp: [0, 90], mcp: [-20, 80], ip: [-20, 90] },
  finger: { mcp: [-20, 95], pip: [0, 110], dip: [0, 90], spread: [-30, 30] },
} as const;

type Key = ['t', keyof JointAngles['thumb']] | ['f', number, keyof FingerA];
const get = (a: JointAngles, k: Key) => (k[0] === 't' ? a.thumb[k[1]] : a.fingers[k[1]][k[2]]);
function set(a: JointAngles, k: Key, v: number) {
  const [lo, hi] = k[0] === 't' ? LIMITS.thumb[k[1]] : LIMITS.finger[k[2]];
  v = Math.min(hi, Math.max(lo, v));
  if (k[0] === 't') a.thumb[k[1]] = v;
  else a.fingers[k[1]][k[2]] = v;
}
export const cloneAngles = (a: JointAngles): JointAngles => ({ thumb: { ...a.thumb }, fingers: a.fingers.map((f) => ({ ...f })) });

/** Coordinate descent on joint angles: deterministic, a few hundred forward passes. */
function solve(b: HandBuild, start: JointAngles, keys: Key[], cost: (p: V3[]) => number): JointAngles {
  let a = cloneAngles(start);
  const reg = (x: JointAngles) => keys.reduce((s, k) => s + ((get(x, k) - get(start, k)) / 90) ** 2, 0) * 0.002;
  let best = cost(handPoints(b, a)) + reg(a);
  for (const step of [12, 6, 3, 1.5, 0.75]) {
    for (let it = 0, moved = true; moved && it < 30; it++) {
      moved = false;
      for (const k of keys)
        for (const s of [step, -step]) {
          const c = cloneAngles(a);
          set(c, k, get(a, k) + s);
          const v = cost(handPoints(b, c)) + reg(c);
          if (v < best - 1e-9) {
            best = v;
            a = c;
            moved = true;
          }
        }
    }
  }
  return a;
}

const d2 = (p: V3, q: V3) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
const solved = new WeakMap<HandBuild, Partial<Record<PoseId, JointAngles>>>();

/** Which curled fingers the thumb rests on in each shape (index 0 .. little 3). */
const THUMB_REST: Partial<Record<PoseId, number[]>> = { fist: [0, 1], point: [1, 2], two: [2, 3], three: [3], pinky: [0, 1] };
const THUMB_KEYS: Key[] = [['t', 'abd'], ['t', 'opp'], ['t', 'mcp'], ['t', 'ip']];

/**
 * The target joint angles of a built-in shape for this hand. Where fingertips must meet (OK,
 * bunched) or the thumb must lie on the curled fingers (fist and the others), the angles are
 * solved per hand, so it holds whatever the bone lengths.
 */
export function poseAngles(b: HandBuild, pose: PoseId): JointAngles {
  const cache = solved.get(b) ?? {};
  solved.set(b, cache);
  if (!cache[pose]) cache[pose] = solvePose(b, pose);
  return cloneAngles(cache[pose]!);
}

function solvePose(b: HandBuild, pose: PoseId): JointAngles {
  if (pose === 'ok') {
    const start: JointAngles = { thumb: { abd: 30, opp: 45, mcp: 20, ip: 15 }, fingers: [{ mcp: 45, pip: 55, dip: 30, spread: 0 }, EXT(3), EXT(-3), EXT(-12)] };
    const keys: Key[] = [...THUMB_KEYS, ['f', 0, 'mcp'], ['f', 0, 'pip'], ['f', 0, 'dip'], ['f', 0, 'spread']];
    return solve(b, start, keys, (p) => d2(p[4], p[8]));
  }
  if (pose === 'bunched') {
    const start: JointAngles = { thumb: { abd: 15, opp: 70, mcp: 15, ip: 10 }, fingers: [0, 1, 2, 3].map((f) => ({ mcp: 50, pip: 35, dip: 15, spread: [-6, 0, 6, 14][f] })) };
    const keys: Key[] = [...THUMB_KEYS];
    for (let f = 0; f < 4; f++) keys.push(['f', f, 'mcp'], ['f', f, 'pip'], ['f', f, 'spread']);
    // The tips meet at one point in front of the middle finger, about two-thirds of a finger out.
    const len = b.fingers[1].reduce((x, y) => x + y, 0) * 0.62;
    const meet = add(b.mcp[1], [0, Math.cos(68 * RAD), Math.sin(68 * RAD)], len);
    return solve(b, start, keys, (p) => [4, 8, 12, 16, 20].reduce((s, i) => s + d2(p[i], meet), 0));
  }
  const t = TARGETS[pose];
  const rest = THUMB_REST[pose];
  if (!rest) return cloneAngles(t);
  // The thumb tip lies on the middle bones of the curled fingers, a finger's thickness in front.
  const p0 = handPoints(b, t);
  const target: V3 = [0, 1, 2].map((k) => rest.reduce((s, f) => s + (p0[6 + 4 * f][k] + p0[7 + 4 * f][k]) / 2, 0) / rest.length) as V3;
  target[2] += 0.15;
  return solve(b, t, THUMB_KEYS, (p) => d2(p[4], target));
}

/** Every joint moved a fraction t of the way from a to b. */
export function lerpAngles(a: JointAngles, b: JointAngles, t: number): JointAngles {
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    thumb: { abd: l(a.thumb.abd, b.thumb.abd), opp: l(a.thumb.opp, b.thumb.opp), mcp: l(a.thumb.mcp, b.thumb.mcp), ip: l(a.thumb.ip, b.thumb.ip) },
    fingers: a.fingers.map((f, i) => ({ mcp: l(f.mcp, b.fingers[i].mcp), pip: l(f.pip, b.fingers[i].pip), dip: l(f.dip, b.fingers[i].dip), spread: l(f.spread, b.fingers[i].spread) })),
  };
}

/**
 * A weak hand: each finger (and the thumb) only gets part of the way from rest to the target,
 * by its own share in [lo, hi].
 */
export function weaken(a: JointAngles, r: Rng, lo = 0.5, hi = 1): JointAngles {
  const t = lerpAngles(RELAXED, a, uni(r, lo, hi)).thumb;
  return { thumb: t, fingers: a.fingers.map((_, i) => lerpAngles(RELAXED, a, uni(r, lo, hi)).fingers[i]) };
}

/** Natural variation: every joint ±deg. */
export function wobble(a: JointAngles, r: Rng, deg: number): JointAngles {
  const w = () => uni(r, -deg, deg);
  return {
    thumb: { abd: a.thumb.abd + w(), opp: a.thumb.opp + w(), mcp: a.thumb.mcp + w(), ip: a.thumb.ip + w() },
    fingers: a.fingers.map((f) => ({ mcp: f.mcp + w(), pip: f.pip + w(), dip: f.dip + w(), spread: f.spread + w() / 2 })),
  };
}

/** A random resting hand: every joint somewhere between slightly and half bent. */
export function randomRelaxed(r: Rng): JointAngles {
  return {
    thumb: { abd: uni(r, 20, 50), opp: uni(r, 10, 50), mcp: uni(r, 0, 30), ip: uni(r, 0, 30) },
    fingers: [0, 0, 0, 0].map(() => ({ mcp: uni(r, 20, 50), pip: uni(r, 30, 60), dip: uni(r, 10, 35), spread: uni(r, -5, 5) })),
  };
}

// ───────── the camera ─────────

export interface View {
  left: boolean;
  /** In-plane turn that makes a thumbs-up point up; 0 for the other shapes. */
  baseRollDeg: number;
  rollDeg: number;
  yawDeg: number;
  pitchDeg: number;
  /** Palm length as a share of the picture's height. */
  scale: number;
  /** Camera distance in palm lengths (perspective). */
  distance: number;
  /** Wrist position: x as a share of the width, y of the height. */
  cx: number;
  cy: number;
  /** Picture width / height. */
  aspect: number;
}

export const FRONT_VIEW: Readonly<View> = Object.freeze({ left: false, baseRollDeg: 0, rollDeg: 0, yawDeg: 0, pitchDeg: 0, scale: 0.2, distance: 10, cx: 0.5, cy: 0.7, aspect: 1 });

/** Hand frame → camera frame (x right, y down, z away), after mirroring a left hand. */
function toCamera(p: V3, v: View): V3 {
  let [x, y, z] = [v.left ? -p[0] : p[0], -p[1], -p[2]];
  const rot = (a: number, b: number, deg: number): [number, number] => {
    const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
    return [a * c - b * s, a * s + b * c];
  };
  [x, y] = rot(x, y, v.baseRollDeg);
  [y, z] = rot(y, z, v.pitchDeg);
  [z, x] = rot(z, x, v.yawDeg);
  [x, y] = rot(x, y, v.rollDeg);
  return [x, y, z];
}

/** The in-plane turn that points this hand's thumb straight up (dir -1) or down (dir 1). */
export function thumbRoll(pts: V3[], left: boolean, dir: -1 | 1): number {
  const v = { ...FRONT_VIEW, left };
  const a = toCamera(pts[2], v), b = toCamera(pts[4], v);
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD; // image angle of the thumb
  return (dir === -1 ? -90 : 90) - ang;
}

/** Projects hand points to MediaPipe-style normalised points (x share of width, y share of height). */
export function project(pts: V3[], v: View): Point[] {
  const w = toCamera(pts[0], v);
  return pts.map((p) => {
    const c = toCamera(p, v);
    const f = v.distance / Math.max(0.5, v.distance + (c[2] - w[2]));
    return { x: (v.cx * v.aspect + v.scale * c[0] * f) / v.aspect, y: v.cy + v.scale * c[1] * f, z: v.scale * (c[2] - w[2]) };
  });
}

/** Gaussian noise of sd (share of the picture's height) on every point, the same in true distance on x and y. */
export function addNoise(lm: Point[], sd: number, aspect: number, r: Rng): Point[] {
  if (!(sd > 0)) return lm;
  return lm.map((p) => ({ x: p.x + (sd * gauss(r)) / aspect, y: p.y + sd * gauss(r), z: p.z + sd * gauss(r) }));
}

export interface Occlusion {
  index: number;
  /** collapse: the point is guessed onto the joint it hangs from; jitter: it is guessed far off. */
  mode: 'collapse' | 'jitter';
}

export function randomOcclusion(r: Rng, count: number): Occlusion[] {
  const pool = Array.from({ length: 20 }, (_, i) => i + 1);
  const out: Occlusion[] = [];
  for (let k = 0; k < count; k++) {
    const i = pool.splice(Math.floor(r() * pool.length), 1)[0];
    out.push({ index: i, mode: r() < 0.5 ? 'collapse' : 'jitter' });
  }
  return out;
}

/** Spoils the occluded points: hand trackers always give 21 points, guessing the hidden ones. */
export function occlude(lm: Point[], occ: Occlusion[], v: View, r: Rng): Point[] {
  if (!occ.length) return lm;
  const out = lm.map((p) => ({ ...p }));
  const sd = 0.25 * v.scale; // a quarter of a palm length
  for (const o of occ) {
    if (o.mode === 'collapse') out[o.index] = { ...out[PARENT[o.index]] };
    else out[o.index] = { x: out[o.index].x + (sd * gauss(r)) / v.aspect, y: out[o.index].y + sd * gauss(r), z: out[o.index].z };
  }
  return out;
}

// ───────── conditions and samples ─────────

export interface Tremor {
  /** Whole-hand shake, share of the picture's height. */
  amp: number;
  rollDeg: number;
  /** Shake of every finger's bend. */
  flexDeg: number;
}

export interface Condition {
  id: string;
  label: string;
  rollDeg: number;
  yawDeg: number;
  pitchDeg: number;
  /** Gaussian landmark noise, share of the picture's height. */
  noise: number;
  /** Weak hands: each finger reaches this share of its target bend. */
  weak: [number, number] | null;
  /** Share of hands with 1-3 occluded points. */
  occlusion: number;
  /** Natural joint variation, ±degrees. */
  jointDeg: number;
  /** Read as a held stream through the app's own BuiltinDetector, with this tremor. */
  tremor?: Tremor;
}

const BASE = { rollDeg: 0, yawDeg: 0, pitchDeg: 0, noise: 0, weak: null, occlusion: 0, jointDeg: 5 } as const;
const MILD: Tremor = { amp: 0.003, rollDeg: 2, flexDeg: 4 };
const STRONG: Tremor = { amp: 0.01, rollDeg: 6, flexDeg: 10 };

/** The benchmark's conditions, mildest first. "realistic*" combine everything. */
export const CONDITIONS: Condition[] = [
  { ...BASE, id: 'clean', label: 'Clean: random hand, front view, no noise' },
  { ...BASE, id: 'roll', label: 'In-plane roll ±45°', rollDeg: 45 },
  { ...BASE, id: 'yawPitch', label: 'Yaw and pitch ±40°', yawDeg: 40, pitchDeg: 40 },
  { ...BASE, id: 'rotation', label: 'Roll ±45°, yaw and pitch ±40°', rollDeg: 45, yawDeg: 40, pitchDeg: 40 },
  { ...BASE, id: 'noise2', label: 'Landmark noise sd 0.002', noise: 0.002 },
  { ...BASE, id: 'noise5', label: 'Landmark noise sd 0.005', noise: 0.005 },
  { ...BASE, id: 'noise10', label: 'Landmark noise sd 0.010', noise: 0.01 },
  { ...BASE, id: 'weak', label: 'Weak hand: each finger 50-100% of its bend', weak: [0.5, 1] },
  { ...BASE, id: 'occlusion', label: '1-3 points occluded on every hand', occlusion: 1 },
  { ...BASE, id: 'tremorMild', label: 'Held 2.5 s with mild 4-6 Hz tremor (stream)', noise: 0.002, tremor: MILD },
  { ...BASE, id: 'tremorStrong', label: 'Held 2.5 s with strong 4-6 Hz tremor (stream)', noise: 0.002, tremor: STRONG },
  { ...BASE, id: 'realistic', label: 'Realistic: rotation, noise 0.004, weak hand, 30% occluded', rollDeg: 45, yawDeg: 40, pitchDeg: 40, noise: 0.004, weak: [0.5, 1], occlusion: 0.3 },
  { ...BASE, id: 'realisticTremor', label: 'Realistic plus mild tremor, held 2.5 s (stream)', rollDeg: 45, yawDeg: 40, pitchDeg: 40, noise: 0.004, weak: [0.5, 1], occlusion: 0.3, tremor: MILD },
];

export const ASPECTS = [4 / 3, 16 / 9, 3 / 4, 9 / 16, 1];

export function randomView(r: Rng, c: Condition): View {
  const aspect = ASPECTS[Math.floor(r() * ASPECTS.length)];
  return {
    left: r() < 0.5,
    baseRollDeg: 0,
    rollDeg: uni(r, -c.rollDeg, c.rollDeg),
    yawDeg: uni(r, -c.yawDeg, c.yawDeg),
    pitchDeg: uni(r, -c.pitchDeg, c.pitchDeg),
    scale: uni(r, 0.1, 0.28),
    distance: uni(r, 6, 14),
    cx: uni(r, 0.4, 0.6),
    cy: uni(r, 0.6, 0.75),
    aspect,
  };
}

/** A pool of synthetic people. Different seeds give different people (the TUNE / TEST split). */
export function people(seed: number, count: number): HandBuild[] {
  const r = seeded(seed);
  return Array.from({ length: count }, () => randomHand(r));
}

export const POSES: PoseId[] = ['open', 'fist', 'thumbUp', 'thumbDown', 'point', 'two', 'three', 'pinky', 'callMe', 'ok', 'bunched'];

export type RefuseKind = 'relaxed' | 'halfway' | 'transition';

/** One synthetic hand to read: what it should give, and everything needed to draw it. */
export interface Scene {
  expect: PoseId | null;
  kind: PoseId | RefuseKind;
  build: HandBuild;
  /** Target joint angles (after weakness and natural variation). */
  angles: JointAngles;
  /** For transitions: the angles at the end, and the two shapes. */
  to?: JointAngles;
  pair?: [PoseId, PoseId];
  view: View;
  /** View at the end of a transition (its base roll). */
  toRollDeg?: number;
  occ: Occlusion[];
}

function baseRoll(build: HandBuild, pose: PoseId | null, angles: JointAngles, left: boolean): number {
  if (pose !== 'thumbUp' && pose !== 'thumbDown') return 0;
  return thumbRoll(handPoints(build, angles), left, pose === 'thumbUp' ? -1 : 1);
}

function finish(r: Rng, c: Condition, a: JointAngles): JointAngles {
  return wobble(c.weak ? weaken(a, r, c.weak[0], c.weak[1]) : a, r, c.jointDeg);
}

/** A scene of a built-in shape under a condition. */
export function signScene(r: Rng, c: Condition, build: HandBuild, pose: PoseId): Scene {
  const angles = finish(r, c, poseAngles(build, pose));
  const view = randomView(r, c);
  view.baseRollDeg = baseRoll(build, pose, poseAngles(build, pose), view.left);
  const occ = r() < c.occlusion ? randomOcclusion(r, 1 + Math.floor(r() * 3)) : [];
  return { expect: pose, kind: pose, build, angles, view, occ };
}

/** A scene that should give no sign: a resting hand, a shape half-way between two, or a slow change. */
export function refuseScene(r: Rng, c: Condition, build: HandBuild, kind: RefuseKind): Scene {
  const view = randomView(r, c);
  const occ = r() < c.occlusion ? randomOcclusion(r, 1 + Math.floor(r() * 3)) : [];
  if (kind === 'relaxed') return { expect: null, kind, build, angles: wobble(randomRelaxed(r), r, c.jointDeg), view, occ };
  const i = Math.floor(r() * POSES.length);
  let j = Math.floor(r() * (POSES.length - 1));
  if (j >= i) j++;
  const [A, B] = [POSES[i], POSES[j]];
  const a = finish(r, c, poseAngles(build, A)), b = finish(r, c, poseAngles(build, B));
  const ra = baseRoll(build, A, poseAngles(build, A), view.left), rb = baseRoll(build, B, poseAngles(build, B), view.left);
  if (kind === 'halfway') {
    const t = uni(r, 0.4, 0.6);
    view.baseRollDeg = ra + (rb - ra) * t;
    return { expect: null, kind, build, angles: lerpAngles(a, b, t), view, occ, pair: [A, B] };
  }
  view.baseRollDeg = ra;
  return { expect: null, kind, build, angles: a, to: b, toRollDeg: rb, view, occ, pair: [A, B] };
}

/** The scene's points for one still picture. */
export function drawScene(s: Scene, c: Condition, r: Rng): Point[] {
  const lm = project(handPoints(s.build, s.angles), s.view);
  return occlude(addNoise(lm, c.noise, s.view.aspect, r), s.occ, s.view, r);
}

export interface Frame {
  t: number;
  lm: Point[];
}

/**
 * The scene as a camera stream at 30 frames a second: a held shape with tremor, or for a
 * transition a slow, smooth change from one shape to the other.
 */
export function streamScene(s: Scene, c: Condition, r: Rng, ms = 2500): Frame[] {
  const tr = c.tremor ?? { amp: 0, rollDeg: 0, flexDeg: 0 };
  const hz = uni(r, 4, 6), ph = r() * 2 * Math.PI, phx = r() * 2 * Math.PI;
  const fph = [0, 1, 2, 3, 4].map(() => r() * 2 * Math.PI);
  const out: Frame[] = [];
  for (let t = 0; t <= ms; t += 33) {
    const w = 2 * Math.PI * hz * (t / 1000);
    let a = s.angles;
    let base = s.view.baseRollDeg;
    if (s.to) {
      const u = Math.min(1, t / ms), e = u * u * (3 - 2 * u);
      a = lerpAngles(s.angles, s.to, e);
      base = s.view.baseRollDeg + ((s.toRollDeg ?? 0) - s.view.baseRollDeg) * e;
    }
    if (tr.flexDeg) {
      a = cloneAngles(a);
      a.thumb.mcp += tr.flexDeg * Math.sin(w + fph[0]);
      a.fingers.forEach((f, i) => {
        const k = tr.flexDeg * Math.sin(w + fph[i + 1]);
        f.mcp += k;
        f.pip += k * 0.6;
      });
    }
    const view = { ...s.view, baseRollDeg: base, rollDeg: s.view.rollDeg + tr.rollDeg * Math.sin(w + ph) };
    let lm = project(handPoints(s.build, a), view);
    const dx = tr.amp * Math.sin(w + phx), dy = tr.amp * Math.sin(w + ph);
    if (dx || dy) lm = lm.map((p) => ({ x: p.x + dx / view.aspect, y: p.y + dy, z: p.z }));
    lm = occlude(addNoise(lm, c.noise, view.aspect, r), s.occ, view, r);
    out.push({ t, lm });
  }
  return out;
}
