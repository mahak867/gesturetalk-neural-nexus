import { describe, expect, it } from 'vitest';
import { deadband, handToFrame, Upsampler, type Point } from '../app/lib/camera';
import { LandmarkSmoother } from '../app/lib/cameraSource';
import { activeFingers, features, type Calibration, type Frame } from '../app/lib/sensors';
import { classify, resample, type Seq } from '../app/lib/recognizer';
import { SignStream, WARMUP_FRAMES } from '../app/lib/signStream';

// End to end for the hand camera: noisy MediaPipe-like landmarks → smoothing →
// virtual glove frames → calibration → teaching → recognition, as in the app.

const SHAPES = { open: [0, 0, 0, 0, 0], fist: [0.8, 1, 1, 1, 1], thumbUp: [0, 1, 1, 1, 1] } as const;
type Shape = keyof typeof SHAPES;

function hand(bend: readonly number[]): Point[] {
  const lm: Point[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  lm[0] = { x: 0.5, y: 0.9, z: 0 };
  const baseX = [0.42, 0.46, 0.5, 0.54, 0.58];
  for (let f = 0; f < 5; f++) {
    let p: Point = { x: baseX[f], y: 0.7, z: 0 };
    let ang = 0;
    const per = (f === 0 ? 1.6 : 2.9) / 3;
    lm[1 + f * 4] = p;
    for (let j = 1; j < 4; j++) {
      ang += bend[f] * per;
      p = { x: p.x, y: p.y - 0.05 * Math.cos(ang), z: p.z + 0.05 * Math.sin(ang) };
      lm[1 + f * 4 + j] = p;
    }
  }
  return lm;
}

function rng(seed: number) {
  let s = seed;
  const u = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return { u, g: () => Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(2 * Math.PI * u()) };
}

/** Camera frames at ~30 fps with tracking jitter, turned into 50 Hz glove frames with times. */
function film(script: [Shape, number][], seed: number, smooth = true): { f: Frame; t: number }[] {
  const r = rng(seed);
  const up = new Upsampler();
  const sm = new LandmarkSmoother();
  const out: { f: Frame; t: number }[] = [];
  let prevDir: Point | null = null;
  let prevT = 0;
  let t = 0;
  let seq = 0;
  let cur = hand(SHAPES[script[0][0]]);
  for (const [shape, secs] of script) {
    const from = cur;
    const target = hand(SHAPES[shape]);
    const n = Math.round(secs * 30);
    for (let k = 0; k < n; k++) {
      t += 1000 / 30 + (r.u() - 0.5) * 8;
      const a = Math.min(1, k / 9);
      cur = from.map((p, i) => ({ x: p.x + (target[i].x - p.x) * a, y: p.y + (target[i].y - p.y) * a, z: p.z + (target[i].z - p.z) * a }));
      let lm = cur.map((p) => ({ x: p.x + r.g() * 0.003, y: p.y + r.g() * 0.003, z: p.z + r.g() * 0.006 }));
      if (smooth) lm = sm.push(lm, t);
      const res = handToFrame(lm, prevDir, prevT ? t - prevT : 33, seq++);
      prevDir = res.dir;
      prevT = t;
      for (const f of up.push(res.frame, t)) out.push({ f, t });
    }
  }
  return out;
}

const mean = (rows: number[][]) => rows[0].map((_, i) => rows.reduce((s, r) => s + r[i], 0) / rows.length);

function setUp(seed: number, smooth = true) {
  const relaxed = film([['open', 2]], seed, smooth).slice(30).map((x) => x.f);
  const bentF = film([['fist', 2]], seed + 1, smooth).slice(30).map((x) => x.f);
  const r = mean(relaxed.map((f) => f.flex));
  const bent = r.map((rv, i) => {
    const v = bentF.map((x) => x.flex[i]).sort((a, b) => Math.abs(a - rv) - Math.abs(b - rv));
    return v[Math.floor(v.length * 0.8)];
  });
  const cal: Calibration = { relaxed: r, bent };
  const act = activeFingers(cal);
  const rest = mean(relaxed.map((f) => features(f, cal, act)));
  const signs = (frames: { f: Frame; t: number }[], templates: { id: string; samples: Seq[] }[] = []) => {
    const s = new SignStream(rest, () => templates);
    const got: Seq[] = [];
    const guesses = new Set<string>();
    for (const { f, t } of frames) {
      const seg = s.push(features(f, cal, act), t);
      if (s.guess) guesses.add(s.guess.signId);
      if (seg) got.push(seg);
    }
    return { got, guesses };
  };
  return { signs };
}

const four = (shape: Shape): [Shape, number][] => [['open', 1], [shape, 1.2], ['open', 1.2], [shape, 1.2], ['open', 1.2], [shape, 1.2], ['open', 1.2], [shape, 1.2], ['open', 1.2]];

describe('hand camera signing, end to end', () => {
  it.each([3, 11, 29])('teaches and recognises held signs through camera jitter (seed %i)', (seed) => {
    const { signs } = setUp(seed);
    const yes = signs(film(four('thumbUp'), seed + 2)).got;
    const help = signs(film(four('fist'), seed + 3)).got;
    expect(yes).toHaveLength(4);
    expect(help).toHaveLength(4);
    const templates = [
      { id: 'yes', samples: yes.map((s) => resample(s)) },
      { id: 'help', samples: help.map((s) => resample(s)) },
    ];
    const { got, guesses } = signs(film([['open', 1], ['thumbUp', 1.2], ['open', 1.2], ['fist', 1.2], ['open', 1.2], ['thumbUp', 1.5], ['open', 1]], seed + 4), templates);
    expect(got.map((s) => classify(s, templates).id)).toEqual(['yes', 'help', 'yes']);
    // The live guess names the sign while it is being made.
    expect(guesses).toEqual(new Set(['yes', 'help']));
  });

  it('without smoothing, jitter looks like constant movement and held signs are missed', () => {
    const { signs } = setUp(3, false);
    expect(signs(film(four('thumbUp'), 5, false)).got.length).toBeLessThan(4);
  });

  it('starts clean when the hand leaves the picture, even mid-sign', () => {
    const { signs } = setUp(3);
    const a = film([['open', 1], ['thumbUp', 0.4]], 7); // hand drops out before the sign is held
    const b = film([['open', 1], ['thumbUp', 1.2], ['open', 1]], 8).map(({ f, t }) => ({ f, t: t + a[a.length - 1].t + 1500 }));
    expect(signs([...a, ...b]).got).toHaveLength(1);
  });

  it('ignores the first frames after the hand comes into view', () => {
    const s = new SignStream([0, 0, 0, 0, 0, 0, 0, 1, 0]);
    const wild = [1, 1, 1, 1, 1, 0, 0, 1, 0];
    for (let i = 0; i < WARMUP_FRAMES; i++) {
      s.push(wild, i * 20);
      expect(s.busy).toBe(false);
    }
    s.push(wild, WARMUP_FRAMES * 20);
    s.push(wild, WARMUP_FRAMES * 20 + 20);
    s.push(wild, WARMUP_FRAMES * 20 + 40);
    expect(s.phase).toBe('active');
  });

  it('treats slow palm turning (depth jitter) as none', () => {
    expect(deadband([30, 0, 0])).toEqual([0, 0, 0]);
    const g = deadband([0, 145, 0]);
    expect(g[1]).toBeCloseTo(100);
  });
});
