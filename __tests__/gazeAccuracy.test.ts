// End-to-end eye-pointing accuracy on a simulated person: noisy iris and eyeLook readings,
// a head that sways, the odd tracking glitch, and a camera that moves between sessions.
// Each change is compared with the pipeline as it was before it.

import {
  applyGazeModel, calibrationTargets, CHECK_TARGETS, checkError, EYE, eyeReading, F, fitGazeModel, fitLookFusion,
  forwardGaze, headGain, IRIS, isGazeModel, K_H, lookScores, Median3, NO_FUSION, OneEuro2D, recentre, robustMean,
  type GazeModel, type HeadPose, type LookFusion, type P2, type P3,
} from '../app/lib/gaze';

/** Seeded uniform and normal random numbers. */
function rng(seed: number) {
  let s = Math.imul(seed + 1, 2654435761) >>> 0;
  const u = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s + 0.5) / 2 ** 32;
  };
  const n = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  return { u, n };
}

// The person's own eye gains differ from the built-in priors, as they will in real life.
const KH = K_H * 0.86, KV = 0.26;
const ASPECT = 16 / 10;

interface Noise {
  /** Frame noise of the iris reading, eye widths (up/down is worse: the lids cover the iris). */
  h: number; v: number;
  /** Frame noise of the eyeLook scores. */
  look: number;
  /** Share of frames with a tracking glitch. */
  glitch: number;
  /** Camera tilted since calibration (radians, reads as head pitch). */
  tilt: number;
}
const REAL: Noise = { h: 0.012, v: 0.02, look: 0.08, glitch: 0.03, tilt: 0 };

/** One camera frame of the simulated person looking at p, at frame i. */
function frame(p: P2, i: number, r: ReturnType<typeof rng>, nz: Noise, head: Partial<HeadPose> = {}): number[] {
  // Fixational eye movement, then a slowly swaying head.
  const q = { x: p.x + r.n() * 0.004, y: p.y + r.n() * 0.004 };
  const f = forwardGaze(q, {
    yaw: 0.03 * Math.sin(i / 50) + 0.004 * r.n(), pitch: 0.02 * Math.sin(i / 70) + 0.004 * r.n(),
    tx: Math.sin(i / 90), ty: 0.6 * Math.sin(i / 110), tz: -50 + 2 * Math.sin(i / 130), ...head,
  }, KH, KV);
  f[F.pitch] += nz.tilt;
  f[F.h] += r.n() * nz.h;
  f[F.v] += r.n() * nz.v;
  f[F.open] += r.n() * 0.01;
  f[F.lookH] += r.n() * nz.look;
  f[F.lookV] += r.n() * nz.look;
  if (r.u() < nz.glitch) {
    f[F.h] += (r.u() < 0.5 ? -1 : 1) * 0.08;
    f[F.v] += (r.u() < 0.5 ? -1 : 1) * 0.08;
  }
  return f;
}

interface Pipeline { fuse: boolean; median: boolean }
const BEFORE: Pipeline = { fuse: false, median: false };
const AFTER: Pipeline = { fuse: true, median: true };

/** The app's calibration: 9 dots, head check, 4 check dots, then a refit on every dot. */
function calibrate(pl: Pipeline, nz: Noise, seed: number): GazeModel {
  const r = rng(seed);
  let i = 0;
  const take = (t: P2, n: number, head?: (k: number) => Partial<HeadPose>) => Array.from({ length: n }, (_, k) => frame(t, i++, r, nz, head?.(k)));
  const dots = calibrationTargets(9).map((t) => ({ t, samples: take(t, 24) }));
  const sweep = take({ x: 0.5, y: 0.5 }, 120, (k) => ({ yaw: 0.15 * Math.sin(k / 6), pitch: 0.1 * Math.sin(k / 4), tz: -50 }));
  const checks = CHECK_TARGETS.map((t) => ({ t, samples: take(t, 20) }));
  const gain = headGain(sweep);
  const fit = (pts: { t: P2; samples: number[][] }[]) => {
    const fuse: LookFusion = pl.fuse ? fitLookFusion(pts.map((p) => p.samples)) : NO_FUSION;
    return fitGazeModel(pts.map((p) => robustMean(p.samples)), pts.map((p) => p.t), { kx: gain.kx, ky: gain.ky, fuse })!;
  };
  const m = fit(dots);
  const error = checkError(m, checks, ASPECT);
  return { ...fit([...dots, ...checks]), error };
}

/** Mean pointer error (share of screen width) while looking at 40 random spots, after it settles. */
function pointerError(m: GazeModel, pl: Pipeline, nz: Noise, seed: number): number {
  const r = rng(seed);
  const smooth = new OneEuro2D(0.6, 1.2);
  const med = new Median3();
  let i = 0, sum = 0, n = 0;
  for (let k = 0; k < 40; k++) {
    const t = { x: 0.1 + 0.8 * r.u(), y: 0.1 + 0.8 * r.u() };
    for (let j = 0; j < 45; j++, i++) {
      let p = applyGazeModel(m, frame(t, 10_000 + i, r, nz));
      if (pl.median) p = med.filter(p);
      p = smooth.filter({ x: Math.min(1.05, Math.max(-0.05, p.x)), y: Math.min(1.05, Math.max(-0.05, p.y)) }, i * 33);
      if (j >= 12) { sum += Math.hypot(p.x - t.x, (p.y - t.y) / ASPECT); n++; }
    }
  }
  return sum / n;
}

/** Average over several simulated people and sessions. */
function avg(fn: (seed: number) => number, runs = 6) {
  let s = 0;
  for (let k = 1; k <= runs; k++) s += fn(k * 101);
  return s / runs;
}

describe('eye pointing on a simulated person', () => {
  it('blending in the eyeLook scores cuts the pointer error, most up and down', () => {
    const only = { ...BEFORE, median: true };
    const before = avg((s) => pointerError(calibrate(only, REAL, s), only, REAL, s + 1));
    const after = avg((s) => pointerError(calibrate(AFTER, REAL, s), AFTER, REAL, s + 1));
    expect(after).toBeLessThan(before * 0.9);
    // The weights follow the noise: up/down (noisy iris) leans on the score more than side to side.
    const r = rng(17);
    const dots = calibrationTargets(9).map((t, k) => Array.from({ length: 24 }, (_, j) => frame(t, k * 24 + j, r, REAL)));
    const fuse = fitLookFusion(dots);
    expect(fuse.v.w).toBeGreaterThan(fuse.h.w);
    expect(fuse.v.w).toBeGreaterThan(0.3);
  });

  it('ignores eyeLook scores that are missing or do not follow the eye', () => {
    const r0 = rng(23);
    const dots = calibrationTargets(9).map((t, k) => Array.from({ length: 24 }, (_, j) => frame(t, k * 24 + j, r0, REAL)));
    const missing = dots.map((d) => d.map((f) => { const g = [...f]; g[F.lookH] = 0; g[F.lookV] = 0; return g; }));
    expect(fitLookFusion(missing)).toEqual(NO_FUSION);
    const r = rng(99);
    const random = dots.map((d) => d.map((f) => { const g = [...f]; g[F.lookH] = r.n(); g[F.lookV] = r.n(); return g; }));
    const f = fitLookFusion(random);
    expect(f.h.w).toBe(0);
    expect(f.v.w).toBe(0);
    // Old 8-number readings (no scores) still work.
    expect(fitLookFusion(dots.map((d) => d.map((g) => g.slice(0, 8))))).toEqual(NO_FUSION);
  });

  it('the 3-frame median removes tracking glitches the One Euro filter would follow', () => {
    const noMed = { ...AFTER, median: false };
    const before = avg((s) => pointerError(calibrate(noMed, REAL, s), noMed, REAL, s + 1));
    const after = avg((s) => pointerError(calibrate(AFTER, REAL, s), AFTER, REAL, s + 1));
    expect(after).toBeLessThan(before * 0.95);
    // A real jump gets through one frame later, not lost.
    const m = new Median3();
    const xs = [0, 0, 0, 1, 1, 1].map((x) => m.filter({ x, y: 0 }).x);
    expect(xs).toEqual([0, 0, 0, 0, 1, 1]);
    const g = new Median3();
    expect([0, 0, 9, 0, 0].map((x) => g.filter({ x, y: x }).y)).toEqual([0, 0, 0, 0, 0]);
  });

  it('a one-dot re-centre fixes a camera that moved since calibration', () => {
    const tilted = { ...REAL, tilt: 0.04 };
    let before = 0, after = 0;
    for (let k = 1; k <= 6; k++) {
      const m = calibrate(AFTER, REAL, k * 101);
      const r = rng(k);
      const centre = Array.from({ length: 24 }, (_, j) => frame({ x: 0.5, y: 0.5 }, j, r, tilted));
      const fixed = recentre(m, centre, { x: 0.5, y: 0.5 })!;
      expect(isGazeModel(fixed)).toBe(true);
      before += pointerError(m, AFTER, tilted, k);
      after += pointerError(fixed, AFTER, tilted, k);
    }
    expect(after).toBeLessThan(before * 0.6);
    // Refuses with too few frames, or when the eyes were clearly somewhere else.
    const m = calibrate(AFTER, REAL, 5);
    const r = rng(3);
    expect(recentre(m, [frame({ x: 0.5, y: 0.5 }, 0, r, REAL)], { x: 0.5, y: 0.5 })).toBeNull();
    const away = Array.from({ length: 24 }, (_, j) => frame({ x: 0.05, y: 0.95 }, j, r, REAL));
    expect(recentre(m, away, { x: 0.5, y: 0.5 })).toBeNull();
  });

  it('all together: lower pointer error than before', () => {
    const before = avg((s) => pointerError(calibrate(BEFORE, REAL, s), BEFORE, REAL, s + 1));
    const after = avg((s) => pointerError(calibrate(AFTER, REAL, s), AFTER, REAL, s + 1));
    // Simulated: about 5.7% of the screen width before, 3.1% after.
    expect(after).toBeLessThan(before * 0.7);
    const m = calibrate(AFTER, REAL, 11);
    expect(m.error).not.toBeNull();
    expect(isGazeModel(m)).toBe(true);
  });
});

describe('weighting the two eyes', () => {
  // Mesh with eye a `wa` and eye b `wb` wide (picture units), both irises at h = 0.1,
  // every landmark with the same pixel jitter.
  const mesh = (wa: number, wb: number, r: ReturnType<typeof rng>, sd: number) => {
    const lm: P3[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
    const put = (i: number, x: number, y: number) => { lm[i] = { x: x + r.n() * sd, y: y + r.n() * sd }; };
    for (const [e, x0, w] of [['a', 0.3, wa], ['b', 0.6, wb]] as const) {
      const k = EYE[e];
      put(k.cornerL, x0, 0.5); put(k.cornerR, x0 + w, 0.5); put(k.top, x0 + w / 2, 0.5 - 0.15 * w); put(k.bottom, x0 + w / 2, 0.5 + 0.15 * w);
      const c = { x: x0 + w / 2 + 0.1 * w, y: 0.5 };
      IRIS[e].forEach((i) => put(i, c.x, c.y));
    }
    return lm;
  };
  /** The plain average used before: each eye's offset in its own eye widths, halved. */
  const plain = (lm: P3[]) => {
    let h = 0;
    for (const e of ['a', 'b'] as const) {
      const k = EYE[e];
      const c = IRIS[e].reduce((s, i) => s + lm[i].x, 0) / 5;
      h += (c - (lm[k.cornerL].x + lm[k.cornerR].x) / 2) / (lm[k.cornerR].x - lm[k.cornerL].x);
    }
    return h / 2;
  };
  const rmsErr = (xs: number[]) => Math.sqrt(xs.reduce((s, x) => s + (x - 0.1) ** 2, 0) / xs.length);

  it('equal eyes give the plain average', () => {
    const lm = mesh(0.08, 0.08, rng(1), 0);
    expect(eyeReading(lm, 1)!.h).toBeCloseTo(0.1, 6);
  });

  it('with the head turned, the narrower eye counts less and the reading is steadier', () => {
    const r = rng(4);
    const meshes = Array.from({ length: 2000 }, () => mesh(0.08, 0.035, r, 0.0008));
    const before = rmsErr(meshes.map(plain));
    const after = rmsErr(meshes.map((lm) => eyeReading(lm, 1)!.h));
    expect(after).toBeLessThan(before * 0.8);
  });
});

describe('saved model', () => {
  it('rejects older models and bad blending weights', () => {
    const m = calibrate(AFTER, REAL, 3);
    expect(isGazeModel(m)).toBe(true);
    const { fuse: _fuse, ...noFuse } = m;
    void _fuse;
    expect(isGazeModel({ ...noFuse, version: 2 })).toBe(false);
    expect(isGazeModel(noFuse)).toBe(false);
    expect(isGazeModel({ ...m, fuse: { ...m.fuse, v: { ...m.fuse.v, w: 1.5 } } })).toBe(false);
    expect(isGazeModel({ ...m, fuse: { ...m.fuse, h: { a: 0, b: NaN, w: 0 } } })).toBe(false);
  });
});

describe('eyeLook scores', () => {
  it('turn MediaPipe blendshapes into one reading per axis', () => {
    expect(lookScores({})).toEqual({ h: 0, v: 0 });
    expect(lookScores({ eyeLookDownLeft: 0.6, eyeLookDownRight: 0.4 }).v).toBeCloseTo(0.5);
    expect(lookScores({ eyeLookUpLeft: 0.2, eyeLookUpRight: 0.2 }).v).toBeCloseTo(-0.2);
    // Looking to one side: one eye looks out, the other in, and both add up.
    expect(lookScores({ eyeLookOutLeft: 0.5, eyeLookInRight: 0.5 }).h).toBeCloseTo(0.5);
    expect(lookScores({ eyeLookInLeft: 0.5, eyeLookOutRight: 0.5 }).h).toBeCloseTo(-0.5);
  });
});
