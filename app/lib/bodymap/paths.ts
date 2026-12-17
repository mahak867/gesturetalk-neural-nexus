// SVG geometry for the body map. Original artwork, drawn for GestureTalk.
//
// Each muscle is stored compactly as two "sides" (point lists running along the fibre
// direction). The outline is the smoothed side A, a rounded cap, side B reversed and a
// second cap; the strands are curves interpolated between the two sides, so they follow
// the muscle the way real fibres do. Only the viewer's-left half is drawn by hand; the
// other half is its mirror image, so the figure is always symmetric.
//
// Paths are built once when this module loads (pure and deterministic, so server and
// client render the same strings). Nothing here runs per frame.

import type { RegionBase, RegionId, View } from './regions';

type P = readonly [number, number];
type Flat = readonly number[];

/** Figure width in SVG units (each view is W x H, centred on x = W / 2). */
export const W = 240;
export const H = 520;
const CX = W / 2;

interface Muscle { r: RegionBase; a: Flat; b: Flat; c0?: number; c1?: number; n?: number; mid?: boolean }
interface Blob { r: RegionBase | null; pts: Flat; mirror?: boolean; mid?: boolean; detail?: Flat[] }

const m = (r: RegionBase, a: Flat, b: Flat, o: Partial<Muscle> = {}): Muscle => ({ r, a, b, ...o });

// ------------------------------------------------------------------ front (viewer-left half = patient's right)

const FRONT_MUSCLES: Muscle[] = [
  // neck: sternocleidomastoid and the front edge of the trapezius
  m('neck', [105, 60, 106, 72, 110, 84, 115, 93], [111, 61, 113, 72, 116, 83, 118.5, 91], { c0: 0.5, c1: 0.4, n: 2, mid: true }),
  m('neck', [102, 71, 93, 79, 82, 85, 72, 89], [106, 80, 99, 86, 90, 90, 81, 93], { c0: 0.2, c1: 0.6, n: 2, mid: true }),
  // deltoid
  m('shoulder', [86, 96, 80, 107, 74, 121, 67, 135, 61.5, 149], [75, 90, 61, 96, 53, 112, 54, 131, 60.5, 149], { c0: 0.7, c1: 0.3, n: 4 }),
  // pectoralis major (sternum -> humerus)
  m('chest', [117.5, 97, 105, 95, 93, 98, 85, 106, 80, 118], [117.5, 139, 105, 144, 93, 141, 85, 133, 80, 123], { c0: 0, c1: 0.5, n: 6 }),
  // upper arm: coracobrachialis strip + biceps
  m('upper-arm', [82, 124, 83, 142, 80, 161, 74, 179, 66, 194], [79, 127, 79.5, 145, 76.5, 163, 70.5, 180, 63, 194], { c0: 0.5, c1: 0.3, n: 1 }),
  m('upper-arm', [76, 131, 76, 148, 72.5, 165, 66, 180, 59, 193], [65, 151, 61, 161, 56.5, 172, 53.5, 183, 55, 193], { c0: 0.5, c1: 0.5, n: 3 }),
  // forearm: brachioradialis + two flexor bundles
  m('forearm', [52, 199, 44, 215, 39, 234, 36, 252, 35, 266], [58, 201, 52, 217, 47, 236, 43, 254, 40, 266], { c0: 0.6, c1: 0.2, n: 1 }),
  m('forearm', [61.5, 200, 56, 217, 51, 236, 46, 254, 42.5, 267], [65.5, 200, 61, 217, 56, 236, 50, 254, 44.5, 267], { c0: 0.6, c1: 0.2, n: 1 }),
  m('forearm', [69, 198, 65, 215, 59.5, 234, 53.5, 253, 47, 267], [74, 195, 73, 211, 67, 232, 58, 252, 49, 267], { c0: 0.6, c1: 0.2, n: 2 }),
  // rectus abdominis: four rows of segments (the left halves; mirrored)
  m('abdomen', [104, 146, 102.5, 155, 104, 165], [118.5, 144, 118.5, 155, 118.5, 166], { c0: 0.12, c1: 0.12, n: 2, mid: true }),
  m('abdomen', [104.5, 169, 103.5, 179, 104.5, 189.5], [118.5, 169, 118.5, 179, 118.5, 190], { c0: 0.12, c1: 0.12, n: 2, mid: true }),
  m('abdomen', [105, 193, 104.5, 203, 105.5, 213.5], [118.5, 193, 118.5, 203, 118.5, 214], { c0: 0.12, c1: 0.12, n: 2, mid: true }),
  m('abdomen', [106, 217.5, 107.5, 235, 114, 252], [118.5, 217.5, 118.5, 236, 118.5, 255], { c0: 0.12, c1: 0.8, n: 2, mid: true }),
  // sides: serratus digits + external oblique
  m('side', [84, 139, 91, 141, 98.5, 145], [84.5, 145, 91, 147, 99, 150], { c0: 0.3, c1: 0.6, n: 1 }),
  m('side', [84.5, 150, 91, 152, 99, 155.5], [85, 156, 91, 158, 99.5, 161], { c0: 0.3, c1: 0.6, n: 1 }),
  m('side', [85, 161, 91, 163, 99.5, 166.5], [86, 166.5, 92, 168, 99.5, 171], { c0: 0.3, c1: 0.6, n: 1 }),
  m('side', [100.5, 176, 100.5, 194, 101.5, 212, 103.5, 231, 108.5, 249], [87, 172, 86, 191, 87.5, 209, 92, 226, 100, 242], { c0: 0.5, c1: 0.6, n: 4 }),
  // hip / groin: tensor fasciae latae + iliopsoas wedge
  m('hip', [92, 236, 88, 246, 85, 257, 83.5, 268], [99, 246, 95.5, 254, 92, 263, 89.5, 271], { c0: 0.5, c1: 0.5, n: 2 }),
  m('hip', [103.5, 252, 107, 260, 111, 268, 115.5, 276], [101, 255, 101.5, 263, 104.5, 271, 110, 279], { c0: 0.5, c1: 0.6, n: 1 }),
  // thigh: vastus lateralis, rectus femoris, sartorius / adductors, vastus medialis
  m('thigh', [83, 274, 79, 300, 79, 330, 82.5, 355, 89, 372], [90, 279, 88, 303, 88, 330, 90, 352, 93, 368], { c0: 0.5, c1: 0.5, n: 3 }),
  m('thigh', [94, 270, 92, 298, 92, 327, 94, 350, 97, 368], [102.5, 268, 104.5, 297, 104, 325, 102, 348, 100, 368], { c0: 0.6, c1: 0.4, n: 3 }),
  m('thigh', [108, 274, 110.5, 298, 112.5, 322, 114, 348, 113, 377], [113, 281, 116.5, 300, 118, 322, 118, 348, 116, 376], { c0: 0.5, c1: 0.5, n: 1 }),
  m('thigh', [106.5, 331, 106.5, 346, 104.5, 360, 102.5, 373], [108.5, 329, 110.5, 344, 110.5, 360, 106, 376], { c0: 0.5, c1: 0.6, n: 1 }),
  // shin: peroneals, tibialis anterior, medial gastrocnemius
  m('shin', [86, 405, 83, 424, 84, 446, 88, 465, 92, 476], [90, 405, 88, 424, 88.5, 446, 91, 464, 94, 474], { c0: 0.5, c1: 0.4, n: 1 }),
  m('shin', [93, 405, 92, 424, 92, 446, 94, 464, 96.5, 476], [99, 405, 99, 424, 98.5, 446, 98, 464, 99, 476], { c0: 0.5, c1: 0.4, n: 2 }),
  m('shin', [102.5, 406, 102.5, 422, 102.5, 440, 101.5, 456, 100.5, 470], [106, 404, 111, 418, 112, 436, 108, 454, 101.5, 471], { c0: 0.5, c1: 0.3, n: 1 }),
];

const HEAD: Flat = [120, 8, 134, 11, 142, 24, 143, 40, 139, 55, 131, 65, 120, 69, 109, 65, 101, 55, 97, 40, 98, 24, 106, 11];
const HAND: Flat = [34.5, 271, 47, 271, 51.5, 283, 52.5, 297, 50, 312, 44, 320.5, 37, 320, 32, 312, 30, 301, 25.5, 293, 20, 285, 19.5, 280, 24.5, 280, 30.5, 285, 32.5, 279];
const HAND_LINES: Flat[] = [[38, 303, 37, 318], [42, 304, 42.5, 319], [46, 303, 47.5, 316]];
const KNEE: Flat = [90, 375, 100, 372, 110, 376, 112, 387, 107, 398, 99, 401, 91, 397, 87.5, 386];
const FOOT: Flat = [92, 478, 103, 478, 106, 486, 111, 494, 112.5, 502, 105, 506.5, 90, 506.5, 84, 503, 86, 494, 90, 486];
const FOOT_LINES: Flat[] = [[97, 497, 96.5, 505], [102, 497, 102.5, 505.5], [106.5, 496, 107.5, 504.5]];

const FRONT_BLOBS: Blob[] = [
  { r: 'head', pts: HEAD, mid: true },
  { r: 'hand', pts: HAND, detail: HAND_LINES },
  { r: 'knee', pts: KNEE },
  { r: 'foot', pts: FOOT, detail: FOOT_LINES },
];

// ------------------------------------------------------------------ back (viewer-left half = patient's left)

const BACK_MUSCLES: Muscle[] = [
  // trapezius: upper (descending) and middle/lower parts
  m('upper-back', [117, 66, 110, 76, 99, 84, 88, 89, 79, 93], [119, 87, 114, 94, 105, 98.5, 95, 100.5, 85.5, 101], { c0: 0.2, c1: 0.6, n: 3, mid: true }),
  m('upper-back', [119, 105, 110, 110, 100, 115.5, 91, 120], [119, 192, 114.5, 170, 107, 148, 97, 127.5], { c0: 0, c1: 0.5, n: 4, mid: true }),
  // rear deltoid
  m('shoulder-back', [88, 106, 81, 115, 74.5, 126, 67.5, 138, 61.5, 149], [76, 94, 61, 97, 53, 113, 54, 132, 60.5, 149], { c0: 0.7, c1: 0.3, n: 4 }),
  // shoulder blade: infraspinatus + teres major
  m('shoulder-blade', [94, 131, 88, 127, 81, 124, 74.5, 123], [102, 158, 95, 152, 86, 142.5, 76.5, 131], { c0: 0.1, c1: 0.6, n: 3 }),
  m('shoulder-blade', [103.5, 162.5, 95.5, 158.5, 86.5, 150.5, 77, 139], [104, 170, 96.5, 168, 86.5, 160, 77.5, 146.5], { c0: 0.3, c1: 0.6, n: 1 }),
  // upper arm: triceps lateral + long head
  m('upper-arm-back', [57.5, 153, 54, 164, 52, 177, 53, 191], [65.5, 151, 63.5, 164, 61.5, 177, 59, 191], { c0: 0.6, c1: 0.5, n: 2 }),
  m('upper-arm-back', [69.5, 150, 68, 164, 66, 178, 62.5, 192], [80, 143, 80.5, 157, 77, 175, 69, 192], { c0: 0.6, c1: 0.5, n: 2 }),
  // forearm: extensor bundles
  m('forearm-back', [52, 199, 44, 215, 39, 234, 36, 252, 35, 266], [58, 201, 52, 217, 47, 236, 43, 254, 40, 266], { c0: 0.6, c1: 0.2, n: 1 }),
  m('forearm-back', [61.5, 200, 56, 217, 51, 236, 46, 254, 42.5, 267], [65.5, 200, 61, 217, 56, 236, 50, 254, 44.5, 267], { c0: 0.6, c1: 0.2, n: 1 }),
  m('forearm-back', [69, 198, 65, 215, 59.5, 234, 53.5, 253, 47, 267], [74, 195, 73, 211, 67, 232, 58, 252, 49, 267], { c0: 0.6, c1: 0.2, n: 2 }),
  // mid back: latissimus dorsi (spine -> armpit)
  m('mid-back', [110.5, 177, 102, 175, 93, 169, 84.5, 160, 78, 151], [104, 216, 96, 211, 89, 201, 84, 185, 80.5, 160], { c0: 0, c1: 0.5, n: 5 }),
  // lower back: erector spinae columns
  m('lower-back', [109, 197, 106.5, 214, 105, 232, 105.5, 249, 110.5, 263], [118.5, 194, 118.5, 214, 118.5, 233, 118.5, 251, 118.5, 265], { c0: 0.4, c1: 0.5, n: 3, mid: true }),
  // buttock: gluteus medius + maximus
  m('buttock', [105.5, 241, 97, 236.5, 89, 240, 83.5, 253], [106.5, 258, 99, 258.5, 91, 262, 86, 270], { c0: 0.4, c1: 0.45, n: 3 }),
  m('buttock', [118.5, 270, 109, 264, 99, 264, 90.5, 270, 86, 282], [118.5, 310, 110, 313.5, 100, 311, 92, 303, 88, 292], { c0: 0, c1: 0.6, n: 5 }),
  // back of thigh: vastus lateralis edge, biceps femoris, semitendinosus, adductor magnus
  m('thigh-back', [84, 292, 80, 313, 80, 336, 84, 358, 88, 372], [88.5, 299, 86.5, 317, 86.5, 338, 88.5, 358, 91, 370], { c0: 0.5, c1: 0.5, n: 1 }),
  m('thigh-back', [92.5, 316, 90.5, 332, 90.5, 348, 92.5, 362, 94.5, 377], [100.5, 317, 100.5, 334, 99.5, 350, 97.5, 365, 96.5, 377], { c0: 0.5, c1: 0.4, n: 2 }),
  m('thigh-back', [104, 317, 104, 334, 104, 350, 102, 366, 100, 379], [110.5, 318, 112, 335, 111, 352, 107, 368, 103, 380], { c0: 0.5, c1: 0.4, n: 2 }),
  m('thigh-back', [113, 317, 115, 330, 114.5, 344, 111, 357], [118, 318, 118, 331, 117, 345, 114, 358], { c0: 0.5, c1: 0.5, n: 1 }),
  // calf: gastrocnemius heads, soleus edges
  m('calf', [86, 399, 82, 415, 84, 432, 90, 446, 97, 453], [98.5, 397, 99, 413, 99, 429, 99, 443, 99, 453], { c0: 0.7, c1: 0.4, n: 3 }),
  m('calf', [115, 399, 118, 415, 116, 432, 110, 446, 103, 453], [101.5, 397, 101.5, 413, 101.5, 429, 101.5, 443, 101.5, 453], { c0: 0.7, c1: 0.4, n: 3 }),
  m('calf', [83.5, 437, 86, 452, 91, 466], [87.5, 449, 91, 458, 94, 467], { c0: 0.4, c1: 0.5, n: 0 }),
  m('calf', [97, 455, 98.5, 466, 99, 476], [104, 455, 102, 466, 101.5, 476], { c0: 0.5, c1: 0.3, n: 0 }),
];

const HEEL: Flat = [93, 478, 107, 478, 110, 488, 109, 500, 103, 506.5, 97, 506.5, 91, 500, 90, 488];

const BACK_BLOBS: Blob[] = [
  { r: 'head-back', pts: HEAD, mid: true },
  { r: null, pts: HAND, detail: HAND_LINES },
  { r: null, pts: KNEE.map((v, i) => (i % 2 ? v : v + 0.5)) },
  { r: 'heel', pts: HEEL },
];

// ------------------------------------------------------------------ geometry helpers

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const pt = (p: P) => `${f(p[0])} ${f(p[1])}`;
const pairs = (flat: Flat): P[] => {
  const out: P[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
};
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k];
const len = (a: P) => Math.hypot(a[0], a[1]) || 1;
const unit = (a: P): P => [a[0] / len(a), a[1] / len(a)];
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Catmull-Rom through the points, as cubic Bezier segments (no leading M). */
function spline(ps: P[], closed = false): string {
  const n = ps.length;
  const at = (i: number) => (closed ? ps[(i + n) % n] : ps[Math.max(0, Math.min(n - 1, i))]);
  let d = '';
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = add(p1, sub(p2, p0), 1 / 6);
    const c2 = add(p2, sub(p3, p1), -1 / 6);
    d += `C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
  }
  return d;
}

/** Rounded cap from p (heading along tp) to q (heading along tq). */
function cap(p: P, tp: P, q: P, tq: P, k: number): string {
  const w = len(sub(p, q));
  if (k <= 0 || w < 0.6) return `L${pt(q)}`;
  return `C${pt(add(p, unit(tp), w * k))} ${pt(add(q, unit(tq), w * k))} ${pt(q)}`;
}

function muscleOutline(a: P[], b: P[], c0 = 0.5, c1 = 0.5): string {
  const n = a.length - 1;
  const tA1 = sub(a[n], a[n - 1]), tB1 = sub(b[n], b[n - 1]);
  const tA0 = sub(a[0], a[1]), tB0 = sub(b[0], b[1]);
  return `M${pt(a[0])}${spline(a)}${cap(a[n], tA1, b[n], tB1, c1)}${spline([...b].reverse())}${cap(b[0], tB0, a[0], tA0, c0)}Z`;
}

function fibres(a: P[], b: P[], count: number): string {
  let d = '';
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const ps = a.map((p, j) => lerp(p, b[j], t));
    const last = ps.length - 1;
    ps[0] = lerp(ps[0], ps[1], 0.16);
    ps[last] = lerp(ps[last], ps[last - 1], 0.16);
    d += `M${pt(ps[0])}${spline(ps)}`;
  }
  return d;
}

const blobPath = (ps: P[]) => `M${pt(ps[0])}${spline(ps, true)}Z`;
const linePath = (ps: P[]) => `M${pt(ps[0])}${spline(ps)}`;

// ------------------------------------------------------------------ assembly

export interface RegionShape {
  id: RegionId;
  /** Outline(s) of every muscle in the region, one path. */
  d: string;
  /** Muscle strands (striations), one path. */
  strands: string;
  /** Bounding box in SVG units: x, y, w, h. */
  box: readonly [number, number, number, number];
  /** True for joints, hands, feet and the head: drawn as simple neutral shapes. */
  plain: boolean;
}

export interface ViewShapes {
  regions: RegionShape[];
  /** Non-selectable neutral shapes (back of hands, back of knees). */
  plain: string;
  /** Small neutral detail lines (fingers, toes). */
  details: string;
}

const mirrorPts = (ps: P[]): P[] => ps.map(([x, y]) => [W - x, y] as P);

function buildView(view: View, muscles: Muscle[], blobs: Blob[]): ViewShapes {
  // Viewer's left is the patient's right on the front view and the patient's left on the back.
  const leftSide = view === 'front' ? 'r' : 'l';
  const rightSide = view === 'front' ? 'l' : 'r';
  const acc = new Map<RegionId, { d: string; s: string; xs: number[]; ys: number[]; plain: boolean }>();
  const order: RegionId[] = [];
  const put = (id: RegionId, d: string, s: string, ps: P[], plain: boolean) => {
    let e = acc.get(id);
    if (!e) { e = { d: '', s: '', xs: [], ys: [], plain }; acc.set(id, e); order.push(id); }
    e.d += d;
    e.s += s;
    for (const [x, y] of ps) { e.xs.push(x); e.ys.push(y); }
  };
  const idFor = (r: RegionBase, mid: boolean | undefined, side: 'r' | 'l') => (mid ? r : `${r}-${side}`) as RegionId;

  for (const mu of muscles) {
    const a = pairs(mu.a), b = pairs(mu.b);
    const avgW = a.reduce((s, p, i) => s + len(sub(p, b[i])), 0) / a.length;
    const n = mu.n ?? Math.max(1, Math.round(avgW / 4));
    for (const [side, A, B] of [[leftSide, a, b], [rightSide, mirrorPts(a), mirrorPts(b)]] as const) {
      put(idFor(mu.r, mu.mid, side), muscleOutline(A, B, mu.c0, mu.c1), n > 0 ? fibres(A, B, n) : '', [...A, ...B], false);
    }
  }

  let plain = '';
  let details = '';
  for (const bl of blobs) {
    const ps = pairs(bl.pts);
    const copies: ['r' | 'l', P[], P[][]][] = bl.mid
      ? [[leftSide, ps, []]]
      : [[leftSide, ps, (bl.detail ?? []).map(pairs)], [rightSide, mirrorPts(ps), (bl.detail ?? []).map((l) => mirrorPts(pairs(l)))]];
    for (const [side, P2, lines] of copies) {
      for (const l of lines) details += linePath(l);
      if (bl.r) put(idFor(bl.r, bl.mid, side), blobPath(P2), '', P2, true);
      else plain += blobPath(P2);
    }
  }

  const regions: RegionShape[] = order.map((id) => {
    const e = acc.get(id)!;
    const x0 = Math.min(...e.xs), x1 = Math.max(...e.xs), y0 = Math.min(...e.ys), y1 = Math.max(...e.ys);
    return { id, d: e.d, strands: e.s, box: [x0, y0, x1 - x0, y1 - y0] as const, plain: e.plain };
  });
  // Top-to-bottom, then patient's right before left: a natural order for scanning.
  regions.sort((p, q) => p.box[1] + p.box[3] / 2 - (q.box[1] + q.box[3] / 2) || p.box[0] - q.box[0]);
  return { regions, plain, details };
}

export const SHAPES: Record<View, ViewShapes> = {
  front: buildView('front', FRONT_MUSCLES, FRONT_BLOBS),
  back: buildView('back', BACK_MUSCLES, BACK_BLOBS),
};

export const REGION_SHAPE = Object.fromEntries(
  (['front', 'back'] as const).flatMap((v) => SHAPES[v].regions.map((r) => [r.id, r])),
) as Record<RegionId, RegionShape>;

/** Centre of a region's bounding box, in SVG units of its view. */
export function regionCentre(id: RegionId): P {
  const [x, y, w, h] = REGION_SHAPE[id].box;
  return [x + w / 2, y + h / 2];
}

export { CX };
