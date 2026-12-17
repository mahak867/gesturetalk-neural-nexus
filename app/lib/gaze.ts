// "Look to choose": eye-gaze pointing with dwell or a long blink to select.
//
// Pure maths, no browser APIs, so every step is unit-tested.
//
//  1. Features: where each iris sits inside its eye, from the iris centre and rim points of
//     MediaPipe FaceLandmarker's 478-point mesh, relative to the eye corners, in the picture's
//     own axes; both eyes combined, the eye that looks bigger in the picture counting more
//     (its reading is less noisy). Plus lid opening, head turn and head position, and
//     MediaPipe's eyeLook blendshape scores, which calibration can blend into the iris
//     reading (they help most up/down, where the iris moves least).
//  2. Head-decoupled gaze: eye turn + head turn give a gaze ray from the head's position;
//     where it meets the camera's plane is the gaze point (planePoint). Moving the head while
//     looking at one spot leaves that point still. A short head check in calibration measures
//     the person's own eye gain.
//  3. Calibration: 5 or 9 dots, several frames per dot after a settle delay, robust mean per
//     dot (outliers dropped by median absolute deviation), then a ridge-regularised
//     least-squares affine or second-order polynomial map, chosen by leave-one-out error.
//     Four check dots then measure the real accuracy. A one-dot re-centre fixes an offset
//     later (camera or screen moved) without a full calibration.
//  4. Smoothing: a 3-frame median drops one-frame tracking glitches, then a One Euro filter (Casiez, Roussel & Vogel, CHI 2012) — steady when the
//     eyes rest, quick when they jump.
//  5. Snapping: the pointer jumps to the nearest large button within a reach that grows
//     with the measured error, and each confident choice nudges out slow drift
//     (WebGazer-style learning from interactions).
//  6. Select: dwell (OptiKey-style: a ring fills while you keep looking; the target must
//     be left before it can fire again) or a deliberate long blink that ignores natural
//     blinks (Soukupová & Čech 2016 eye-aspect-ratio, or MediaPipe eyeBlink scores).
//
// Ideas credited to Project Iris (github.com/shawnsony07/iris: iris ratio, least-squares
// calibration, snapping, dwell ring), OptiKey (github.com/OptiKey/OptiKey, GPL-3: dwell
// lock-on and re-arm) and WebGazer (Papoutsaki et al. 2016: learning from interactions).
// No code was copied from any of them.

export interface P2 { x: number; y: number }
export interface P3 { x: number; y: number; z?: number }

/** Mesh indices. Eye corners run image-left → image-right for both eyes. */
export const EYE = {
  a: { cornerL: 33, cornerR: 133, top: 159, bottom: 145, iris: 468 },
  b: { cornerL: 362, cornerR: 263, top: 386, bottom: 374, iris: 473 },
} as const;

/** EAR landmark sets (p1..p6) per eye, after Soukupová & Čech. */
export const EAR_POINTS = {
  a: [33, 160, 158, 133, 153, 144],
  b: [362, 385, 387, 263, 373, 380],
} as const;

const d2 = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Where the iris sits in one eye, as (h, v) in eye-width units with (0, 0) at the
 * middle of the eye. h grows image-right, v grows image-down. Using eye width for
 * both axes keeps v stable while the lid moves.
 */
export function irisInEye(cornerL: P2, cornerR: P2, iris: P2): { h: number; v: number } {
  const ux = cornerR.x - cornerL.x, uy = cornerR.y - cornerL.y;
  const w2 = ux * ux + uy * uy;
  if (w2 < 1e-12) return { h: 0, v: 0 };
  const dx = iris.x - (cornerL.x + cornerR.x) / 2;
  const dy = iris.y - (cornerL.y + cornerR.y) / 2;
  return { h: (dx * ux + dy * uy) / w2, v: (ux * dy - uy * dx) / w2 };
}

/** Eye aspect ratio from six points p1..p6: ≈0.3 open, <0.15 closed. */
export function eyeAspectRatio(p: P2[]): number {
  const w = d2(p[0], p[3]);
  if (w < 1e-9) return 0;
  return (d2(p[1], p[5]) + d2(p[2], p[4])) / (2 * w);
}

/** Iris (h, v) averaged over both eyes from a 478-point mesh, or null if no iris points. */
export function irisRatio(lm: P3[]): { h: number; v: number } | null {
  if (lm.length < 478) return null;
  const e = [EYE.a, EYE.b].map((k) => irisInEye(lm[k.cornerL], lm[k.cornerR], lm[k.iris]));
  return { h: (e[0].h + e[1].h) / 2, v: (e[0].v + e[1].v) / 2 };
}

/** Mean EAR of both eyes, or null without a full mesh. */
export function meshEAR(lm: P3[]): number | null {
  if (lm.length < 468) return null;
  const a = eyeAspectRatio(EAR_POINTS.a.map((i) => lm[i]));
  const b = eyeAspectRatio(EAR_POINTS.b.map((i) => lm[i]));
  return (a + b) / 2;
}

/** Blink amount 0 (open) .. 1 (closed): MediaPipe blendshapes if present, else from EAR. */
export function blinkAmount(scores: Record<string, number>, ear: number | null): number {
  const l = scores.eyeBlinkLeft, r = scores.eyeBlinkRight;
  if (typeof l === 'number' && typeof r === 'number') return (l + r) / 2;
  if (ear == null) return 0;
  // 0.28 open → 0, 0.12 closed → 1.
  return Math.min(1, Math.max(0, (0.28 - ear) / 0.16));
}

// ---------------------------------------------------------------- features

/** Iris points: centre then four on the rim (MediaPipe 478-point mesh). */
export const IRIS = { a: [468, 469, 470, 471, 472], b: [473, 474, 475, 476, 477] } as const;

/** Mean of the iris centre and its four rim points: steadier than the centre point alone. */
export function irisCentre(lm: P3[], idx: readonly number[]): P2 {
  let x = 0, y = 0;
  for (const i of idx) { x += lm[i].x; y += lm[i].y; }
  return { x: x / idx.length, y: y / idx.length };
}

export interface EyeReading {
  /** Iris offset from the middle of the eye, picture-right, in eye widths (both eyes averaged). */
  h: number;
  /** Iris offset from the middle of the eye, picture-down, in eye widths. */
  v: number;
  /** Gap between the lids over eye width. The upper lid follows the eye down, so this helps up/down. */
  open: number;
}

/**
 * Where both irises sit inside their eyes, in the picture's own axes (so it adds directly to
 * the head's turn), from the eye corners and lids of a 478-point mesh. `aspect` is the
 * camera picture's width / height: mesh x and y are fractions of different lengths.
 */
export function eyeReading(lm: P3[], aspect = 4 / 3): EyeReading | null {
  if (lm.length < 478) return null;
  const sq = (p: P2): P2 => ({ x: p.x * aspect, y: p.y });
  let h = 0, v = 0, open = 0, sum = 0;
  for (const [k, iris] of [[EYE.a, IRIS.a], [EYE.b, IRIS.b]] as const) {
    const l = sq(lm[k.cornerL]), r = sq(lm[k.cornerR]);
    const c = sq(irisCentre(lm, iris));
    const w = d2(l, r);
    if (w < 1e-9) return null;
    // Landmark jitter is about the same in pixels for both eyes, so in eye widths it grows
    // as 1 / width. Weight each eye by width² (inverse variance): when the head is turned,
    // the far, narrower eye counts less. Equal eyes give the plain average.
    const wt = w * w;
    h += wt * (c.x - (l.x + r.x) / 2) / w;
    v += wt * (c.y - (l.y + r.y) / 2) / w;
    open += wt * d2(sq(lm[k.top]), sq(lm[k.bottom])) / w;
    sum += wt;
  }
  return { h: h / sum, v: v / sum, open: open / sum };
}

/**
 * MediaPipe's eyeLook blendshape scores as one reading per axis: eye turn towards one side
 * (h) and downwards (v), averaged over both eyes, 0 when the scores are missing. Which way
 * "Left" points doesn't matter: calibration learns the sign and scale.
 */
export function lookScores(s: Record<string, number>): { h: number; v: number } {
  const g = (k: string) => (typeof s[k] === 'number' ? s[k] : 0);
  return {
    h: (g('eyeLookOutLeft') - g('eyeLookInLeft') + g('eyeLookInRight') - g('eyeLookOutRight')) / 2,
    v: (g('eyeLookDownLeft') + g('eyeLookDownRight') - g('eyeLookUpLeft') - g('eyeLookUpRight')) / 2,
  };
}

export interface HeadPose {
  /** Turn towards picture-right, radians. */
  yaw: number;
  /** Tilt downwards, radians. */
  pitch: number;
  /** Head position from the camera in cm (x picture-right, y up, z negative in front of the camera). */
  tx: number; ty: number; tz: number;
}

export const NO_HEAD: HeadPose = { yaw: 0, pitch: 0, tx: 0, ty: 0, tz: 0 };

/**
 * Head turn and position from MediaPipe's facial transformation matrix (column-major 4×4,
 * metric space in cm, camera at the origin looking down −z, x right, y up).
 */
export function headPose(m: ArrayLike<number> | null | undefined): HeadPose {
  if (!m || m.length < 16) return NO_HEAD;
  const fx = m[8], fy = m[9], fz = m[10];
  return {
    yaw: Math.atan2(fx, fz),
    pitch: Math.asin(Math.max(-1, Math.min(1, -fy))),
    tx: m[12], ty: m[13], tz: m[14],
  };
}

/** Feature positions in a GazeFeatures vector. */
export const F = { h: 0, v: 1, yaw: 2, pitch: 3, tx: 4, ty: 5, tz: 6, open: 7, lookH: 8, lookV: 9 } as const;

/** One camera frame's gaze reading: [h, v, yaw, pitch, tx, ty, tz, open, lookH, lookV] (see F). */
export type GazeFeatures = [number, number, number, number, number, number, number, number, number, number];

export function gazeFeatures(eye: EyeReading, head: HeadPose = NO_HEAD, look = { h: 0, v: 0 }): GazeFeatures {
  return [eye.h, eye.v, head.yaw, head.pitch, head.tx, head.ty, head.tz, eye.open, look.h, look.v];
}

// ---------------------------------------------------------------- head-decoupled gaze

/**
 * Iris offset (eye widths) per radian of eye turn: eyeball radius (~11 mm) over eye width
 * (~30 mm), a little lower up/down where the lids hide part of the iris. Priors only:
 * the head check in calibration measures the person's own value.
 */
export const K_H = 0.35;
export const K_V = 0.3;

const depthOf = (tz: number) => {
  const d = Math.abs(tz);
  return d < 5 ? 50 : Math.min(150, Math.max(20, d));
};
const clampAngle = (a: number) => Math.max(-1.2, Math.min(1.2, a));

/**
 * Where the gaze ray meets the camera's plane (≈ the screen), in cm: x picture-right,
 * y down. Eye turn (from the iris) plus head turn gives the gaze direction; the head's
 * position gives where the ray starts. So when the head turns or shifts while the eyes stay
 * on one spot, the eyes turn back and this point stays put. kx / ky scale the eye term
 * (1 = the K_H / K_V priors).
 */
export function planePoint(f: readonly number[], kx = 1, ky = 1): P2 {
  const D = depthOf(f[F.tz]);
  return {
    x: f[F.tx] + D * Math.tan(clampAngle(f[F.yaw] + (kx * f[F.h]) / K_H)),
    y: -f[F.ty] + D * Math.tan(clampAngle(f[F.pitch] + (ky * f[F.v]) / K_V)),
  };
}

/** Typical laptop screen just below the camera (cm), for the forward model below. */
const SCREEN = { w: 30, h: 19, top: 1 };
/** Eye-look score per radian of eye turn in the forward model (a guess; calibration learns the real one). */
const LOOK = { h: 1.5, v: 2 };
const clamp1 = (x: number) => Math.max(-1, Math.min(1, x));

/**
 * Forward model: the reading the camera would give for someone looking at screen point p
 * (0..1) with a given head pose. `kh` / `kv` are the person's true iris gains. Used by the
 * guided demo and the tests; the live app never calls it.
 */
export function forwardGaze(p: P2, head: Partial<HeadPose> = {}, kh = K_H, kv = K_V): GazeFeatures {
  const hd = { ...NO_HEAD, tz: -50, ...head };
  // The camera sees the person mirror-wise: their screen-left is the picture's right (+x).
  const sx = SCREEN.w / 2 - SCREEN.w * p.x;
  const sy = -SCREEN.top - SCREEN.h * p.y;
  const dz = -hd.tz;
  const gx = Math.atan((sx - hd.tx) / dz);
  const gy = Math.atan(-(sy - hd.ty) / dz);
  const ex = gx - hd.yaw, ey = gy - hd.pitch;
  return [kh * ex, kv * ey, hd.yaw, hd.pitch, hd.tx, hd.ty, hd.tz, 0.3 - 0.25 * ey, clamp1(LOOK.h * ex), clamp1(LOOK.v * ey)];
}

// ---------------------------------------------------------------- calibration

/** Calibration dot positions in 0..1 screen units. 5 = corners + centre, 9 = 3×3 grid. */
export function calibrationTargets(n: 5 | 9, margin = 0.1): P2[] {
  const lo = margin, mid = 0.5, hi = 1 - margin;
  if (n === 5) return [{ x: mid, y: mid }, { x: lo, y: lo }, { x: hi, y: lo }, { x: hi, y: hi }, { x: lo, y: hi }];
  const out: P2[] = [];
  for (const y of [lo, mid, hi]) for (const x of [lo, mid, hi]) out.push({ x, y });
  // Centre first so the person starts looking straight ahead.
  return [out[4], ...out.slice(0, 4), ...out.slice(5)];
}

/** Check dots after calibration: between the calibration dots, so they test the fit, not repeat it. */
export const CHECK_TARGETS: P2[] = [
  { x: 0.3, y: 0.3 }, { x: 0.7, y: 0.3 }, { x: 0.7, y: 0.7 }, { x: 0.3, y: 0.7 },
];

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Robust summary of the samples taken while looking at one dot (per-feature median). */
export function medianFeatures(samples: number[][]): number[] {
  if (!samples.length) return [];
  return samples[0].map((_, j) => median(samples.map((s) => s[j])));
}

/**
 * Robust average of one dot's samples: drop frames more than 3 robust standard deviations
 * (1.4826 × MAD) from the median in any feature (a glance away, a half blink, a tracking
 * glitch), then average the rest, which is less noisy than the median alone.
 */
export function robustMean(samples: number[][]): number[] {
  if (!samples.length) return [];
  const med = medianFeatures(samples);
  const tol = med.map((m, j) => 3 * 1.4826 * median(samples.map((s) => Math.abs(s[j] - m))));
  const keep = samples.filter((s) => s.every((v, j) => tol[j] < 1e-12 || Math.abs(v - med[j]) <= tol[j]));
  if (!keep.length) return med;
  return med.map((_, j) => keep.reduce((a, s) => a + s[j], 0) / keep.length);
}

/** Solve A x = b (A square) by Gaussian elimination with partial pivoting. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Ridge least squares: minimise |X w − y|² + n Σ pen_i w_i². */
export function ridgeSolve(X: number[][], y: number[], pen: number[]): number[] | null {
  const n = X.length, k = pen.length;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)));
  for (let i = 0; i < k; i++) A[i][i] += pen[i] * n;
  const b = Array.from({ length: k }, (_, i) => X.reduce((s, r, m) => s + r[i] * y[m], 0));
  return solve(A, b);
}

/**
 * How an eyeLook score is blended into one iris axis: the score is mapped into iris units
 * (eye ≈ a + b · look) and given weight w (0 = iris only, 1 = score only).
 */
export interface LookFuse { a: number; b: number; w: number }
export interface LookFusion { h: LookFuse; v: LookFuse }

export const NO_FUSE: LookFuse = { a: 0, b: 0, w: 0 };
export const NO_FUSION: LookFusion = { h: NO_FUSE, v: NO_FUSE };

/** Robust variance: (1.4826 × median absolute deviation)². */
function robustVar(xs: number[]): number {
  const m = median(xs);
  return (1.4826 * median(xs.map((x) => Math.abs(x - m)))) ** 2;
}

function fuseAxis(dots: number[][][], ei: number, li: number): LookFuse {
  const use = dots.filter((s) => s.length >= 3);
  if (use.length < 4) return NO_FUSE;
  const st = use.map((s) => {
    const rows = s.map((f) => [f[ei], f[li] ?? 0]);
    const m = robustMean(rows);
    return { e: m[0], l: m[1], ve: robustVar(rows.map((r) => r[0])), vl: robustVar(rows.map((r) => r[1])) };
  });
  const n = st.length;
  const avg = (g: (x: (typeof st)[0]) => number) => st.reduce((a, x) => a + g(x), 0) / n;
  const me = avg((x) => x.e), ml = avg((x) => x.l);
  const sll = st.reduce((a, x) => a + (x.l - ml) ** 2, 0);
  const sst = st.reduce((a, x) => a + (x.e - me) ** 2, 0);
  if (sll < 1e-8 || sst < 1e-12) return NO_FUSE;
  // Map the score into iris units across the dots.
  const b = st.reduce((a, x) => a + (x.l - ml) * (x.e - me), 0) / sll;
  const a = me - b * ml;
  const ssr = st.reduce((s, x) => s + (x.e - a - b * x.l) ** 2, 0);
  // The score must clearly follow the eye across the dots, or it is left out.
  if (1 - ssr / sst < 0.5) return NO_FUSE;
  // Inverse-variance weight. Frame noise of each reading comes from the spread within a dot;
  // the score's disagreement with the iris across dots counts against it too.
  const ve = avg((x) => x.ve);
  const vl = b * b * avg((x) => x.vl) + ssr / Math.max(1, n - 2);
  const w = ve + vl > 1e-12 ? ve / (ve + vl) : 0;
  return { a, b, w };
}

/**
 * Learn how much to trust the eyeLook scores against the iris, per axis, from the frames
 * taken at each calibration dot (one array of frames per dot). A score that doesn't follow
 * the eye, or is missing, gets weight 0.
 */
export function fitLookFusion(dots: number[][][]): LookFusion {
  return { h: fuseAxis(dots, F.h, F.lookH), v: fuseAxis(dots, F.v, F.lookV) };
}

const mix = (e: number, l: number | undefined, u: LookFuse) => (u.w ? (1 - u.w) * e + u.w * (u.a + u.b * (l ?? 0)) : e);

/** The features with the eyeLook scores blended into the iris reading. */
export function fusedFeatures(f: readonly number[], fuse: LookFusion): number[] {
  const g = [...f];
  g[F.h] = mix(f[F.h], f[F.lookH], fuse.h);
  g[F.v] = mix(f[F.v], f[F.lookV], fuse.v);
  return g;
}

export interface GazeModel {
  version: 3;
  /** Measured eye gain against the K_H / K_V priors (1 = prior). */
  kx: number;
  ky: number;
  /** 1 = affine, 2 = second-order polynomial. */
  order: 1 | 2;
  /** Whether lid opening is used for up/down. */
  lid: boolean;
  /** How the eyeLook scores are blended into the iris reading. */
  fuse: LookFusion;
  /** Standardisation of [plane x, plane y, lid opening]. */
  mean: number[];
  std: number[];
  /** Weights per design term (see designRow), bias last. */
  wx: number[];
  wy: number[];
  /** Root-mean-square fit error on the calibration dots, in 0..1 screen units. */
  rms: number;
  /** Leave-one-out error on the calibration dots (an honest estimate), 0..1 screen units. */
  loo: number;
  /** Measured error on the check dots, as a fraction of screen width; null if not checked. */
  error: number | null;
}

function designRow(z: number[], order: 1 | 2, lid: boolean): number[] {
  const r = [z[0], z[1]];
  if (lid) r.push(z[2]);
  if (order === 2) r.push(z[0] * z[0], z[0] * z[1], z[1] * z[1]);
  r.push(1);
  return r;
}

function penalties(order: 1 | 2, lid: boolean, lambda: number): number[] {
  const p = [lambda, lambda];
  if (lid) p.push(lambda * 2);
  if (order === 2) p.push(lambda * 4, lambda * 4, lambda * 4);
  p.push(0);
  return p;
}

const inputsOf = (f: readonly number[], kx: number, ky: number, fuse: LookFusion) => {
  const p = planePoint(fusedFeatures(f, fuse), kx, ky);
  return [p.x, p.y, f[F.open] ?? 0];
};

export interface FitOptions {
  /** Ridge strength on standardised inputs (bias is never penalised). */
  lambda?: number;
  /** Measured eye gains from the head check (default 1 = priors). */
  kx?: number;
  ky?: number;
  /** Polynomial order, or 'auto' to pick by leave-one-out error. */
  order?: 1 | 2 | 'auto';
  /** Use lid opening, or 'auto' to pick by leave-one-out error. */
  lid?: boolean | 'auto';
  /** eyeLook blending from fitLookFusion (default: iris only). */
  fuse?: LookFusion;
}

function fitFixed(inputs: number[][], targets: P2[], order: 1 | 2, lid: boolean, lambda: number) {
  const n = inputs.length;
  const mean = [0, 1, 2].map((j) => inputs.reduce((s, f) => s + f[j], 0) / n);
  const std = [0, 1, 2].map((j) => Math.sqrt(inputs.reduce((s, f) => s + (f[j] - mean[j]) ** 2, 0) / n) || 1);
  const X = inputs.map((f) => designRow(f.map((v, j) => (v - mean[j]) / std[j]), order, lid));
  const pen = penalties(order, lid, lambda);
  const wx = ridgeSolve(X, targets.map((t) => t.x), pen);
  const wy = ridgeSolve(X, targets.map((t) => t.y), pen);
  return wx && wy ? { mean, std, wx, wy } : null;
}

function predict(m: { mean: number[]; std: number[]; wx: number[]; wy: number[] }, inp: number[], order: 1 | 2, lid: boolean): P2 {
  const r = designRow(inp.map((v, j) => (v - m.mean[j]) / m.std[j]), order, lid);
  let x = 0, y = 0;
  for (let i = 0; i < r.length; i++) { x += m.wx[i] * r[i]; y += m.wy[i] * r[i]; }
  return { x, y };
}

/** Mean leave-one-out error of one model shape (screen units). */
function looError(inputs: number[][], targets: P2[], order: 1 | 2, lid: boolean, lambda: number): number {
  let sum = 0;
  for (let i = 0; i < inputs.length; i++) {
    const m = fitFixed(inputs.filter((_, k) => k !== i), targets.filter((_, k) => k !== i), order, lid, lambda);
    if (!m) return Infinity;
    const p = predict(m, inputs[i], order, lid);
    sum += Math.hypot(p.x - targets[i].x, p.y - targets[i].y);
  }
  return sum / inputs.length;
}

/**
 * Fit the eyes → screen map from calibration dots: each dot's robust-mean reading is turned
 * into a head-decoupled gaze point (planePoint), then a ridge-regularised least-squares
 * affine or second-order polynomial maps it to the screen. With 'auto', the shape with the
 * lowest leave-one-out error wins (the richer one only if clearly better), so 5 dots stay
 * affine and a curved screen mapping is still learned from 9.
 */
export function fitGazeModel(features: number[][], targets: P2[], opts: FitOptions = {}): GazeModel | null {
  const n = features.length;
  if (n < 3 || n !== targets.length) return null;
  const { lambda = 0.01, kx = 1, ky = 1, fuse = NO_FUSION } = opts;
  const inputs = features.map((f) => inputsOf(f, kx, ky, fuse));
  const lidSpread = Math.sqrt(inputs.reduce((s, f, _, a) => s + (f[2] - a.reduce((t, g) => t + g[2], 0) / n) ** 2, 0) / n);
  const orders: (1 | 2)[] = opts.order === 1 || opts.order === 2 ? [opts.order] : n >= 7 ? [1, 2] : [1];
  const lids: boolean[] = typeof opts.lid === 'boolean' ? [opts.lid] : lidSpread > 0.003 && n >= 5 ? [false, true] : [false];
  // Simplest first; a richer shape must beat the best so far by 10%.
  const shapes = orders.flatMap((o) => lids.map((l) => ({ order: o, lid: l })));
  let best = shapes[0];
  let bestLoo = shapes.length > 1 || n >= 4 ? looError(inputs, targets, best.order, best.lid, lambda) : NaN;
  for (const s of shapes.slice(1)) {
    const e = looError(inputs, targets, s.order, s.lid, lambda);
    if (e < bestLoo * 0.9) { best = s; bestLoo = e; }
  }
  const m = fitFixed(inputs, targets, best.order, best.lid, lambda);
  if (!m) return null;
  const model: GazeModel = { version: 3, kx, ky, order: best.order, lid: best.lid, fuse, ...m, rms: 0, loo: Number.isFinite(bestLoo) ? bestLoo : 0, error: null };
  const se = features.reduce((s, f, i) => {
    const p = applyGazeModel(model, f);
    return s + (p.x - targets[i].x) ** 2 + (p.y - targets[i].y) ** 2;
  }, 0);
  model.rms = Math.sqrt(se / n);
  if (!Number.isFinite(bestLoo)) model.loo = model.rms;
  return model;
}

export function applyGazeModel(m: GazeModel, f: readonly number[]): P2 {
  return predict(m, inputsOf(f, m.kx, m.ky, m.fuse), m.order, m.lid);
}

export function isGazeModel(v: unknown): v is GazeModel {
  const m = v as GazeModel;
  const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  const nums = (a: unknown) => Array.isArray(a) && a.every(num);
  const fuse = (u: unknown) => {
    const x = u as LookFuse;
    return !!x && num(x.a) && num(x.b) && num(x.w) && x.w >= 0 && x.w <= 1;
  };
  if (!m || m.version !== 3 || (m.order !== 1 && m.order !== 2) || typeof m.lid !== 'boolean') return false;
  if (!m.fuse || !fuse(m.fuse.h) || !fuse(m.fuse.v)) return false;
  const k = designRow([0, 0, 0], m.order, m.lid).length;
  return num(m.kx) && num(m.ky) && nums(m.mean) && nums(m.std) && m.mean.length === 3 && m.std.length === 3 &&
    nums(m.wx) && nums(m.wy) && m.wx.length === k && m.wy.length === k && num(m.rms) && num(m.loo) &&
    (m.error === null || num(m.error));
}

/**
 * Head check: while the eyes stay on one dot and the head gently turns or shifts, the right
 * eye gain is the one that keeps the gaze point still. Searched over both signs, so a camera
 * that reports head turn the other way round is handled too. Returns the priors (1) when
 * the head hardly moved, or the eyes clearly did not stay on the dot.
 */
export function headGain(samples: number[][]): { kx: number; ky: number; moved: boolean } {
  const variance = (xs: number[]) => {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length;
  };
  const one = (axis: 'x' | 'y') => {
    if (samples.length < 8) return null;
    const at = (k: number) => variance(samples.map((f) => (axis === 'x' ? planePoint(f, k, 1).x : planePoint(f, 1, k).y)));
    const headOnly = at(0);
    // Under ~1 cm of head-driven movement there is nothing to learn from.
    if (headOnly < 1) return null;
    let bestK = 1, bestV = Infinity;
    for (let i = 30; i <= 300; i++) {
      for (const k of [i / 100, -i / 100]) {
        const v = at(k);
        if (v < bestV) { bestV = v; bestK = k; }
      }
    }
    return bestV < 0.35 * headOnly ? bestK : null;
  };
  const kx = one('x'), ky = one('y');
  return { kx: kx ?? 1, ky: ky ?? 1, moved: kx != null || ky != null };
}

/**
 * Error on the check dots: mean distance between where the model puts each dot's robust
 * reading and the dot, as a fraction of screen width. `aspect` = screen width / height.
 */
export function checkError(model: GazeModel, points: { samples: number[][]; t: P2 }[], aspect = 16 / 10): number | null {
  const errs = points.filter((p) => p.samples.length >= 3).map((p) => {
    const q = applyGazeModel(model, robustMean(p.samples));
    return Math.hypot(q.x - p.t.x, (q.y - p.t.y) / aspect);
  });
  return errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null;
}

/**
 * Quick re-centre: the person looks at one dot (`samples` are that dot's frames) and the map
 * is shifted so the reading lands on it. Fixes an offset, such as a nudged camera or a laptop
 * lid at a new angle, without a full calibration. Null with too few frames, or when the shift
 * is so large that the eyes were probably elsewhere.
 */
export function recentre(m: GazeModel, samples: number[][], t: P2, maxShift = 0.25): GazeModel | null {
  if (samples.length < 5) return null;
  const p = applyGazeModel(m, robustMean(samples));
  const dx = t.x - p.x, dy = t.y - p.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) > maxShift) return null;
  // The bias is the last weight: adding to it moves every point by the same amount.
  const k = m.wx.length - 1;
  return { ...m, wx: m.wx.map((w, i) => (i === k ? w + dx : w)), wy: m.wy.map((w, i) => (i === k ? w + dy : w)) };
}

/** Plain-language calibration quality from RMS error (0..1 screen units). */
export function calibrationQuality(rms: number): 'good' | 'fair' | 'poor' {
  return rms < 0.06 ? 'good' : rms < 0.12 ? 'fair' : 'poor';
}

/** Readout from the check error (fraction of screen width): good, fair, or calibrate again. */
export function accuracyLevel(error: number): 'good' | 'fair' | 'poor' {
  return error < 0.08 ? 'good' : error < 0.15 ? 'fair' : 'poor';
}

/** The error to plan with: the measured one if the check ran, else leave-one-out. */
export const modelError = (m: GazeModel) => m.error ?? m.loo;

// ---------------------------------------------------------------- smoothing

/** One Euro filter for one value. minCutoff in Hz (lower = steadier); beta raises cutoff with speed. */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(public minCutoff = 1, public beta = 0.02, public dCutoff = 1) {}

  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(value: number, tMs: number): number {
    if (this.x == null || tMs <= this.t) {
      this.x ??= value;
      this.t = tMs;
      return this.x;
    }
    const dt = (tMs - this.t) / 1000;
    this.t = tMs;
    const dRaw = (value - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dRaw - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }

  reset() { this.x = null; this.dx = 0; }
}

export class OneEuro2D {
  private fx: OneEuro;
  private fy: OneEuro;
  constructor(minCutoff = 1, beta = 0.02) {
    this.fx = new OneEuro(minCutoff, beta);
    this.fy = new OneEuro(minCutoff, beta);
  }
  filter(p: P2, tMs: number): P2 { return { x: this.fx.filter(p.x, tMs), y: this.fy.filter(p.y, tMs) }; }
  reset() { this.fx.reset(); this.fy.reset(); }
}

/**
 * Median of the last three points, per axis: drops a one-frame tracking glitch completely,
 * which a One Euro filter would partly follow, for one frame of delay on a real jump.
 */
export class Median3 {
  private ps: P2[] = [];
  filter(p: P2): P2 {
    this.ps.push(p);
    if (this.ps.length > 3) this.ps.shift();
    if (this.ps.length < 3) return p;
    const [a, b, c] = this.ps;
    const mid = (x: number, y: number, z: number) => Math.max(Math.min(x, y), Math.min(Math.max(x, y), z));
    return { x: mid(a.x, b.x, c.x), y: mid(a.y, b.y, c.y) };
  }
  reset() { this.ps = []; }
}

/** Exponential moving average, kept for comparison with Project Iris's smoothing. */
export function ema(prev: number | null, value: number, alpha: number): number {
  return prev == null ? value : prev + alpha * (value - prev);
}

// ---------------------------------------------------------------- snapping

export interface Target { id: string; left: number; top: number; right: number; bottom: number }

/** Distance from a point to a rectangle (0 inside). */
export function distToRect(p: P2, r: Target): number {
  const dx = Math.max(r.left - p.x, 0, p.x - r.right);
  const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
  return Math.hypot(dx, dy);
}

/**
 * The target the pointer is on, or the nearest one within maxDist px.
 * `stickyId` (the current target) wins ties within `hysteresis` px so the
 * highlight doesn't flicker between neighbours.
 */
export function snapTarget(p: P2, targets: Target[], maxDist: number, stickyId: string | null = null, hysteresis = 24): Target | null {
  let best: Target | null = null;
  let bestD = Infinity;
  for (const t of targets) {
    const d = distToRect(p, t) - (t.id === stickyId ? hysteresis : 0);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best && bestD <= maxDist ? best : null;
}

/**
 * How far (px) the pointer may be from a button and still snap to it: at least 12% of the
 * short side, more when the measured error is larger, and at least 20% on a board of a few
 * big tiles. Capped so looking well away from every button chooses nothing.
 */
export function snapReach(width: number, height: number, error: number, board = false): number {
  const short = Math.min(width, height);
  const base = Math.max(0.12 * short, 1.5 * error * width, board ? 0.2 * short : 0);
  return Math.min(base, 0.35 * short);
}

/**
 * Slow drift correction. When the eyes choose a button, the person was looking at it, so
 * the pointer's offset from its centre is part error. A small share of that offset is
 * learned and added back to later points. Offsets too large to be drift are ignored, and
 * the correction is capped, so one wrong choice cannot pull the pointer far.
 */
export class DriftCorrector {
  offset: P2 = { x: 0, y: 0 };
  constructor(public rate = 0.25, public max = 0.08, public ignoreBeyond = 0.25) {}

  apply(p: P2): P2 { return { x: p.x + this.offset.x, y: p.y + this.offset.y }; }

  /** `point`: the corrected pointer when the choice fired; `target`: the chosen button's centre (0..1 units). */
  learn(point: P2, target: P2) {
    const ex = target.x - point.x, ey = target.y - point.y;
    if (Math.hypot(ex, ey) > this.ignoreBeyond) return;
    let x = this.offset.x + this.rate * ex, y = this.offset.y + this.rate * ey;
    const m = Math.hypot(x, y);
    if (m > this.max) { x *= this.max / m; y *= this.max / m; }
    this.offset = { x, y };
  }

  reset() { this.offset = { x: 0, y: 0 }; }
}

// ---------------------------------------------------------------- dwell

/**
 * Dwell selection. Keep looking at one target for dwellMs to fire. Short losses of the
 * target (< graceMs, e.g. a saccade or a blink) don't reset progress. After firing, the
 * target must be left before it can fire again (OptiKey-style re-arm), so staring
 * doesn't repeat a phrase.
 */
export class Dwell {
  private id: string | null = null;
  private start = 0;
  private lastSeen = 0;
  private fired = false;
  constructor(public dwellMs = 1000, public graceMs = 250) {}

  update(targetId: string | null, tMs: number, dwellMs = this.dwellMs): { id: string | null; progress: number; fire: boolean } {
    if (targetId == null) {
      if (this.id != null && tMs - this.lastSeen > this.graceMs) { this.id = null; this.fired = false; }
      return { id: this.id, progress: this.id && !this.fired ? this.progressAt(this.lastSeen, dwellMs) : 0, fire: false };
    }
    if (targetId !== this.id) {
      this.id = targetId;
      this.start = tMs;
      this.fired = false;
    }
    this.lastSeen = tMs;
    if (this.fired) return { id: this.id, progress: 0, fire: false };
    const progress = this.progressAt(tMs, dwellMs);
    if (progress >= 1) {
      this.fired = true;
      return { id: this.id, progress: 1, fire: true };
    }
    return { id: this.id, progress, fire: false };
  }

  private progressAt(t: number, dwellMs: number) { return Math.min(1, (t - this.start) / dwellMs); }

  reset() { this.id = null; this.fired = false; }
}

// ---------------------------------------------------------------- blink select

/**
 * Deliberate-blink detector. Eyes count as closed above `closeAt` and open again below
 * `openAt` (hysteresis). A closure fires only if it lasted between minMs and maxMs:
 * natural blinks (~100–400 ms) are ignored, and so is resting with the eyes shut.
 * It fires when the eyes reopen. `closed` lets the caller freeze the pointer.
 */
export class BlinkSelect {
  private closedAt: number | null = null;
  constructor(public minMs = 600, public maxMs = 2500, public closeAt = 0.55, public openAt = 0.35) {}

  update(amount: number, tMs: number): { closed: boolean; heldMs: number; fire: boolean } {
    if (this.closedAt == null) {
      if (amount >= this.closeAt) this.closedAt = tMs;
      return { closed: this.closedAt != null, heldMs: 0, fire: false };
    }
    const held = tMs - this.closedAt;
    if (amount <= this.openAt) {
      this.closedAt = null;
      return { closed: false, heldMs: held, fire: held >= this.minMs && held <= this.maxMs };
    }
    return { closed: true, heldMs: held, fire: false };
  }

  reset() { this.closedAt = null; }
}
