import {
  addCalTrials,
  buildCalibration,
  calibrate,
  compareRules,
  conformalQuantile,
  decideSet,
  guaranteeText,
  isFalseYes,
  loadCalTrials,
  looScores,
  MAX_STORED_TRIALS,
  minCalibration,
  noneScore,
  predictionSet,
  scoresOf,
  type CalTrial,
  type Conformal,
} from '../app/lib/conformal';
import { dtw, resample, signLimit, type Seq, type Template } from '../app/lib/recognizer';

/** Deterministic random numbers (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rng: () => number) {
  return Math.sqrt(-2 * Math.log(rng() || 1e-12)) * Math.cos(2 * Math.PI * rng());
}

// ── synthetic signs: a smooth prototype per sign, each attempt a noisy, time-warped copy ──
type Proto = { a: number[]; w: number[]; p: number[]; b: number[] };
const proto = (rng: () => number): Proto => ({
  a: Array.from({ length: 9 }, () => 0.15 + rng() * 0.35),
  w: Array.from({ length: 9 }, () => 1 + rng() * 3),
  p: Array.from({ length: 9 }, () => rng() * 6.28),
  b: Array.from({ length: 9 }, () => rng()),
});
function attempt(pr: Proto, rng: () => number, noise = 0.04): Seq {
  const len = 20 + Math.floor(rng() * 20);
  const amp = 1 + gauss(rng) * 0.08;
  const shift = gauss(rng) * 0.15;
  const raw: Seq = Array.from({ length: len }, (_, i) => {
    const t = i / (len - 1);
    return pr.a.map((a, k) => pr.b[k] + a * amp * Math.sin(pr.w[k] * (t + shift * 0.1) * 3 + pr.p[k]) + gauss(rng) * noise);
  });
  return resample(raw);
}

describe('finite-sample quantile', () => {
  it('needs n ≥ 1/α − 1 examples', () => {
    expect(minCalibration(0.1)).toBe(9);
    expect(minCalibration(0.05)).toBe(19);
    expect(minCalibration(0.02)).toBe(49);
  });

  it('takes the ⌈(n+1)(1−α)⌉-th smallest score', () => {
    const s = Array.from({ length: 19 }, (_, i) => 19 - i); // 19..1, unsorted
    expect(conformalQuantile(s, 0.05)).toBe(19); // k = 19 of 19
    expect(s[0]).toBe(19); // input not mutated
    expect(conformalQuantile(Array.from({ length: 99 }, (_, i) => i + 1), 0.1)).toBe(90); // k = 90
    expect(conformalQuantile(Array.from({ length: 40 }, (_, i) => i + 1), 0.1)).toBe(37); // ⌈41 × 0.9⌉ = 37
    expect(conformalQuantile(Array.from({ length: 9 }, (_, i) => i + 1), 0.1)).toBe(9);
  });

  it('is infinite (no guarantee) below the minimum size', () => {
    expect(conformalQuantile(Array.from({ length: 18 }, () => 1), 0.05)).toBe(Infinity);
    expect(conformalQuantile([], 0.1)).toBe(Infinity);
    expect(conformalQuantile(Array.from({ length: 8 }, () => 1), 0.1)).toBe(Infinity);
  });

  it('covers exchangeable data at k/(n+1) ≥ 1 − α on average, across many seeds', () => {
    for (const [alpha, n] of [[0.1, 9], [0.05, 19], [0.05, 60], [0.02, 49]] as const) {
      let hit = 0, total = 0;
      for (let seed = 1; seed <= 400; seed++) {
        const rng = seeded(seed * 7919 + n);
        const draw = () => Math.exp(gauss(rng)); // skewed, like distance ratios
        const q = conformalQuantile(Array.from({ length: n }, draw), alpha);
        for (let i = 0; i < 300; i++) {
          if (draw() <= q) hit++;
          total++;
        }
      }
      const cov = hit / total;
      const k = Math.ceil((n + 1) * (1 - alpha) - 1e-9);
      expect(cov).toBeGreaterThanOrEqual(1 - alpha - 0.006);
      expect(Math.abs(cov - k / (n + 1))).toBeLessThan(0.006);
    }
  });
});

describe('prediction sets and decisions', () => {
  const c = (over: Partial<Conformal> = {}): Conformal => ({ alpha: 0.05, qSign: 0.5, qNone: -0.8, nSign: 30, nNone: 20, needed: 19, ready: true, noneReady: true, ...over });

  it('one sign → accept; 2–3 → confirm; 0 or >3 → refuse', () => {
    expect(decideSet({ signs: ['yes'], none: false })).toEqual({ kind: 'accept', id: 'yes' });
    expect(decideSet({ signs: ['yes', 'no'], none: false })).toEqual({ kind: 'confirm', ids: ['yes', 'no'] });
    expect(decideSet({ signs: ['a', 'b', 'c'], none: false }).kind).toBe('confirm');
    expect(decideSet({ signs: ['a', 'b', 'c', 'd'], none: false })).toEqual({ kind: 'refuse', why: 'too-many' });
    expect(decideSet({ signs: [], none: true })).toEqual({ kind: 'refuse', why: 'empty' });
  });

  it('asks instead of adding when "not a sign" is also plausible or uncalibrated', () => {
    expect(decideSet({ signs: ['yes'], none: true })).toEqual({ kind: 'confirm', ids: ['yes'] });
    expect(decideSet({ signs: ['yes'], none: null }, null).kind).toBe('confirm');
    expect(decideSet({ signs: ['yes'], none: null }, 'yes').kind).toBe('accept');
  });

  it('builds the set from scores ≤ q, best first, with the "not a sign" score', () => {
    const set = predictionSet({ a: 0.4, b: 0.1, c: 0.9 }, c());
    expect(set.signs).toEqual(['b', 'a']);
    expect(noneScore({ a: 0.4, b: 0.1 })).toBe(-0.1);
    expect(set.none).toBe(false); // −0.1 > −0.8
    expect(predictionSet({ a: 0.95 }, c()).none).toBe(true); // −0.95 ≤ −0.8
    expect(predictionSet({ a: 0.1 }, c({ noneReady: false, qNone: Infinity })).none).toBeNull();
  });

  it('says when calibration is too small', () => {
    const small = calibrate({ sign: [0.1, 0.2, 0.3], none: [] }, 0.05);
    expect(small.ready).toBe(false);
    expect(small.needed).toBe(19);
    expect(guaranteeText(small)).toMatch(/needs 19, has 3/);
    const ok = calibrate({ sign: Array.from({ length: 25 }, (_, i) => i / 25), none: [] }, 0.05);
    expect(ok.ready).toBe(true);
    expect(ok.noneReady).toBe(false);
    expect(guaranteeText(ok)).toMatch(/At most 5% false yes, guaranteed on 25 calibration examples/);
    expect(guaranteeText(ok)).toMatch(/not covered yet/);
    // Small n with a coarse α is fine: 9 examples are enough for 10%.
    expect(calibrate({ sign: Array.from({ length: 9 }, () => 0.3), none: [] }, 0.1).ready).toBe(true);
  });

  it('accepts only the offered levels', () => {
    expect([0, 0.1, 0.05, 0.02].every(isFalseYes)).toBe(true);
    expect(isFalseYes(0.2)).toBe(false);
  });
});

describe('leave-one-out calibration', () => {
  it('matches a direct recomputation per sample', () => {
    const rng = seeded(3);
    const p = proto(rng);
    const t: Template = { id: 'x', samples: Array.from({ length: 4 }, () => attempt(p, rng)) };
    const got = looScores([t]);
    const want = t.samples.map((s, i) => {
      const rest = t.samples.filter((_, k) => k !== i);
      return Math.min(...rest.map((r) => dtw(s, r))) / signLimit(rest);
    });
    got.forEach((g, i) => expect(g).toBeCloseTo(want[i], 10));
    expect(looScores([{ id: 'one', samples: [t.samples[0]] }])).toEqual([]);
  });

  it('scores a trial against its prompted sign, and non-signs by the nearest sign', () => {
    const rng = seeded(4);
    const ps = [proto(rng), proto(rng)];
    const tm: Template[] = ps.map((p, i) => ({ id: `s${i}`, samples: [attempt(p, rng), attempt(p, rng), attempt(p, rng)] }));
    const seq = attempt(ps[0], rng);
    const sc = scoresOf(seq, tm);
    const cal = buildCalibration(tm, [
      { kind: 'sign', prompted: 's0', seq },
      { kind: 'junk', prompted: null, seq },
      { kind: 'sign', prompted: 'builtin:open', seq }, // not taught: left out
    ]);
    expect(cal.sign).toHaveLength(6 + 1);
    expect(cal.sign[6]).toBeCloseTo(sc.s0, 10);
    expect(cal.none).toEqual([noneScore(sc)]);
  });
});

/** Taught vocabulary + fresh attempts; returns measured rates. */
function simulate(seed: number, alpha: number, opts: { signs?: number; samples?: number; tests?: number; junkCal?: number } = {}) {
  const { signs = 6, samples = 5, tests = 60, junkCal = 0 } = opts;
  const rng = seeded(seed);
  const ps = Array.from({ length: signs }, () => proto(rng));
  const tm: Template[] = ps.map((p, i) => ({ id: `s${i}`, samples: Array.from({ length: samples }, () => attempt(p, rng)) }));
  const junk: CalTrial[] = Array.from({ length: junkCal }, () => ({ kind: 'junk', prompted: null, seq: attempt(proto(rng), rng) }));
  const c = calibrate(buildCalibration(tm, junk), alpha);
  let covered = 0, wrongYes = 0, n = 0, junkYes = 0, nj = 0;
  for (let i = 0; i < tests; i++) {
    const k = Math.floor(rng() * signs);
    const sc = scoresOf(attempt(ps[k], rng), tm);
    const set = predictionSet(sc, c);
    if (set.signs.includes(`s${k}`)) covered++;
    const d = decideSet(set, null);
    if (d.kind === 'accept' && d.id !== `s${k}`) wrongYes++;
    n++;
    if (junkCal) {
      const js = scoresOf(attempt(proto(rng), rng), tm);
      if (decideSet(predictionSet(js, c), null).kind === 'accept') junkYes++;
      nj++;
    }
  }
  return { c, covered, wrongYes, n, junkYes, nj };
}

describe('end to end on synthetic signs', () => {
  it('keeps coverage ≥ 1 − α and false yes ≤ α on fresh attempts, across seeds', () => {
    let cov = 0, wrong = 0, n = 0, junkYes = 0, nj = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const r = simulate(seed * 101, 0.1, { junkCal: 15 });
      expect(r.c.ready).toBe(true); // 6 signs × 5 samples = 30 ≥ 9
      cov += r.covered;
      wrong += r.wrongYes;
      n += r.n;
      junkYes += r.junkYes;
      nj += r.nj;
    }
    // LOO calibration is slightly conservative, so coverage should sit at or above 90%.
    expect(cov / n).toBeGreaterThanOrEqual(0.9 - 0.02);
    expect(wrong / n).toBeLessThanOrEqual(0.1);
    expect(junkYes / nj).toBeLessThanOrEqual(0.1 + 0.03);
  }, 60000);

  it('compares the rules on a test session, leaving each turn out of its own calibration', () => {
    const rng = seeded(77);
    const ps = Array.from({ length: 4 }, () => proto(rng));
    const tm: Template[] = ps.map((p, i) => ({ id: `s${i}`, samples: Array.from({ length: 5 }, () => attempt(p, rng)) }));
    const trials: CalTrial[] = [];
    for (let r = 0; r < 5; r++) ps.forEach((p, i) => trials.push({ kind: 'sign', prompted: `s${i}`, seq: attempt(p, rng) }));
    for (let r = 0; r < 12; r++) trials.push({ kind: 'junk', prompted: null, seq: attempt(proto(rng), rng) });
    const cmp = compareRules(trials, tm, 0.1);
    expect(cmp.signTrials).toBe(20);
    expect(cmp.nonSignTrials).toBe(12);
    expect(cmp.nSign).toBe(20 + 19); // 4 × 5 LOO + the 19 other sign turns
    expect(cmp.nNone).toBe(11);
    expect(cmp.ready).toBe(true);
    expect(cmp.coverage).not.toBeNull();
    const c = cmp.conformal;
    expect(c.correct + c.wrong + c.falseAccepts + c.confirms + c.refused).toBe(32);
    expect(c.confirmHits).toBeLessThanOrEqual(c.confirms);
  }, 30000);
});

describe('stored test turns', () => {
  beforeEach(() => localStorage.clear());
  it('keeps the latest turns per person', () => {
    const t: CalTrial = { kind: 'junk', prompted: null, seq: [[0.123456789, 1]] };
    addCalTrials('p1', Array.from({ length: MAX_STORED_TRIALS + 5 }, () => t));
    expect(loadCalTrials('p1')).toHaveLength(MAX_STORED_TRIALS);
    expect(loadCalTrials('p1')[0].seq[0][0]).toBe(0.1235);
    expect(loadCalTrials('p2')).toEqual([]);
  });
});

/** Measured numbers for the report; run with REPORT=1. */
it.runIf(!!process.env.REPORT)('reports synthetic coverage', () => {
  for (const [alpha, n] of [[0.1, 9], [0.05, 19], [0.02, 49]] as const) {
    let hit = 0, total = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const rng = seeded(seed * 13 + n);
      const draw = () => Math.exp(gauss(rng));
      const q = conformalQuantile(Array.from({ length: n }, draw), alpha);
      for (let i = 0; i < 1000; i++, total++) if (draw() <= q) hit++;
    }
    console.log(`quantile alpha=${alpha} n=${n} coverage=${(hit / total).toFixed(4)} over ${total} draws`);
  }
  for (const alpha of [0.1, 0.05, 0.02]) {
    let cov = 0, wrong = 0, n = 0, junkYes = 0, nj = 0, ready = 0, sizes = 0;
    const seeds = 30;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = simulate(seed * 31 + 5, alpha, { signs: 6, samples: 10, tests: 50, junkCal: 60 });
      if (!r.c.ready) continue;
      ready++;
      cov += r.covered;
      wrong += r.wrongYes;
      n += r.n;
      junkYes += r.junkYes;
      nj += r.nj;
      sizes += r.c.nSign;
    }
    console.log(`alpha=${alpha} seeds=${ready}/${seeds} calN=${sizes / ready} coverage=${(cov / n).toFixed(3)} wrongYes=${(wrong / n).toFixed(3)} junkYes=${(junkYes / nj).toFixed(3)} (n=${n})`);
  }
}, 300000);
