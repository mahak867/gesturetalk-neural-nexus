// "Look to choose": eye-gaze pointing with dwell or a long blink to select.
//
// Pure maths, no browser APIs, so every step is unit-tested.
//
//  1. Features: where each iris sits inside its eye (MediaPipe FaceLandmarker's 478-point
//     mesh has iris centres at 468 and 473), averaged over both eyes, plus head yaw/pitch.
//  2. Calibration: the person looks at 5 or 9 dots; a ridge-regularised least-squares
//     affine map from features to screen position is fitted. Head pose is part of the
//     fit, so someone who can point with their head but not their eyes is learned too.
//  3. Smoothing: One Euro filter (Casiez, Roussel & Vogel, CHI 2012) — steady when the
//     eyes rest, quick when they jump.
//  4. Snapping: the pointer jumps to the nearest large button, so webcam-grade accuracy
//     is enough.
//  5. Select: dwell (OptiKey-style: a ring fills while you keep looking; the target must
//     be left before it can fire again) or a deliberate long blink that ignores natural
//     blinks (Soukupová & Čech 2016 eye-aspect-ratio, or MediaPipe eyeBlink scores).
//
// Ideas credited to Project Iris (github.com/shawnsony07/iris: iris ratio, least-squares
// affine calibration, snapping, dwell ring) and OptiKey (github.com/OptiKey/OptiKey, GPL-3:
// dwell lock-on and re-arm). No code was copied from either.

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

/** Gaze feature vector: iris h, iris v, head yaw, head pitch. */
export type GazeFeatures = [number, number, number, number];

export function gazeFeatures(iris: { h: number; v: number }, yaw: number, pitch: number): GazeFeatures {
  return [iris.h, iris.v, yaw, pitch];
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

export interface GazeModel {
  mean: number[];
  std: number[];
  /** Weights per standardised feature, then bias, for x and for y. */
  wx: number[];
  wy: number[];
  /** Root-mean-square fit error on the calibration dots, in 0..1 screen units. */
  rms: number;
}

/**
 * Least-squares affine map features → screen point. Features are standardised and
 * ridge-penalised (bias excluded), so a feature that barely moved during calibration
 * (e.g. head pose for someone who held still) gets a small weight instead of noise.
 * lambda = 0 gives plain least squares (Project Iris's 5-point fit).
 */
export function fitGazeModel(features: number[][], targets: P2[], lambda = 0.05): GazeModel | null {
  const n = features.length;
  if (n < 3 || n !== targets.length) return null;
  const d = features[0].length;
  const mean = Array.from({ length: d }, (_, j) => features.reduce((s, f) => s + f[j], 0) / n);
  const std = Array.from({ length: d }, (_, j) => {
    const v = features.reduce((s, f) => s + (f[j] - mean[j]) ** 2, 0) / n;
    return Math.sqrt(v) || 1;
  });
  const X = features.map((f) => [...f.map((v, j) => (v - mean[j]) / std[j]), 1]);
  const k = d + 1;
  const XtX = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)));
  for (let i = 0; i < d; i++) XtX[i][i] += lambda * n;
  const rhs = (pick: (t: P2) => number) => Array.from({ length: k }, (_, i) => X.reduce((s, r, m) => s + r[i] * pick(targets[m]), 0));
  const wx = solve(XtX, rhs((t) => t.x));
  const wy = solve(XtX, rhs((t) => t.y));
  if (!wx || !wy) return null;
  const model: GazeModel = { mean, std, wx, wy, rms: 0 };
  const se = features.reduce((s, f, m) => {
    const p = applyGazeModel(model, f);
    return s + (p.x - targets[m].x) ** 2 + (p.y - targets[m].y) ** 2;
  }, 0);
  model.rms = Math.sqrt(se / n);
  return model;
}

export function applyGazeModel(m: GazeModel, f: number[]): P2 {
  let x = m.wx[m.wx.length - 1], y = m.wy[m.wy.length - 1];
  for (let j = 0; j < m.mean.length; j++) {
    const z = (f[j] - m.mean[j]) / m.std[j];
    x += m.wx[j] * z;
    y += m.wy[j] * z;
  }
  return { x, y };
}

export function isGazeModel(v: unknown): v is GazeModel {
  const m = v as GazeModel;
  const nums = (a: unknown) => Array.isArray(a) && a.every((x) => typeof x === 'number' && Number.isFinite(x));
  return !!m && nums(m.mean) && nums(m.std) && nums(m.wx) && nums(m.wy) &&
    m.wx.length === m.mean.length + 1 && m.wy.length === m.wx.length && m.std.length === m.mean.length && typeof m.rms === 'number';
}

/** Plain-language calibration quality from RMS error (0..1 screen units). */
export function calibrationQuality(rms: number): 'good' | 'fair' | 'poor' {
  return rms < 0.06 ? 'good' : rms < 0.12 ? 'fair' : 'poor';
}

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
