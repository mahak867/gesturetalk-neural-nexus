import {
  DEFAULT_PLAN,
  hasImmediateRepeat,
  median,
  NONE,
  outcomeOf,
  planTrials,
  scoreTrials,
  sessionJson,
  summaryText,
  wilson,
  type Session,
  type TestSign,
  type TrialResult,
} from '../app/lib/accuracy';

/** Deterministic random numbers for repeatable shuffles. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const SIGNS: TestSign[] = [
  { id: 'water', label: 'Water' },
  { id: 'pain', label: 'Pain' },
  { id: 'yes', label: 'Yes' },
];

describe('planTrials', () => {
  it('prompts every sign the same number of times, plus rest and junk trials', () => {
    const plan = planTrials(SIGNS, { perSign: 5, rest: 3, junk: 2 }, seeded(1));
    expect(plan).toHaveLength(3 * 5 + 3 + 2);
    for (const s of SIGNS) expect(plan.filter((t) => t.kind === 'sign' && t.signId === s.id)).toHaveLength(5);
    expect(plan.filter((t) => t.kind === 'rest')).toHaveLength(3);
    expect(plan.filter((t) => t.kind === 'junk')).toHaveLength(2);
  });

  it('uses 5 tries per sign by default', () => {
    expect(DEFAULT_PLAN.perSign).toBe(5);
    expect(planTrials(SIGNS, {}, seeded(2)).filter((t) => t.signId === 'pain')).toHaveLength(5);
  });

  it('never prompts the same thing twice in a row, across many shuffles', () => {
    for (let seed = 0; seed < 300; seed++) {
      const plan = planTrials(SIGNS, { perSign: 5, rest: 3, junk: 3 }, seeded(seed));
      expect(hasImmediateRepeat(plan)).toBe(false);
    }
  });

  it('avoids repeats even when one kind is close to half the list', () => {
    // 1 sign x 5, 2 rest, 2 junk: the sign must sit in every other slot.
    for (let seed = 0; seed < 200; seed++) {
      const plan = planTrials([SIGNS[0]], { perSign: 5, rest: 2, junk: 2 }, seeded(seed));
      expect(plan).toHaveLength(9);
      expect(hasImmediateRepeat(plan)).toBe(false);
    }
  });

  it('is actually shuffled', () => {
    const a = planTrials(SIGNS, {}, seeded(3)).map((t) => t.signId ?? t.kind).join();
    const b = planTrials(SIGNS, {}, seeded(4)).map((t) => t.signId ?? t.kind).join();
    expect(a).not.toBe(b);
  });

  it('still returns every trial when repeats cannot be avoided', () => {
    const plan = planTrials([SIGNS[0]], { perSign: 3, rest: 0, junk: 0 }, seeded(5));
    expect(plan).toHaveLength(3);
  });

  it('ignores duplicate sign ids', () => {
    expect(planTrials([SIGNS[0], SIGNS[0]], { perSign: 2, rest: 0, junk: 0 }, seeded(6))).toHaveLength(2);
  });
});

const sign = (prompted: string, recognised: string | null, ms: number | null = 1000, candidates: string[] = recognised ? [recognised] : []): TrialResult => ({
  kind: 'sign', prompted, recognised, candidates, closeness: recognised ? 0.8 : 0.2, ms,
});
const non = (kind: 'rest' | 'junk', recognised: string | null): TrialResult => ({ kind, prompted: null, recognised, candidates: [], closeness: null, ms: null });

// Hand-built set: 9 sign tries (6 correct, 1 wrong, 2 missed), 4 non-signs (1 false accept), 1 skipped.
const TRIALS: TrialResult[] = [
  sign('water', 'water', 900),
  sign('water', 'water', 1100),
  sign('water', 'pain', 1500, ['pain', 'water', 'yes']), // wrong, but right one in the top 3
  sign('pain', 'pain', 1200),
  sign('pain', 'pain', 1300),
  sign('pain', null, null, []), // no answer in time
  sign('yes', 'yes', 800),
  sign('yes', 'yes', 2000),
  sign('yes', null, 1700, ['pain', 'yes']), // "not sure", right one second
  non('rest', null),
  non('rest', null),
  non('junk', 'yes'), // false accept
  non('junk', null),
  { ...sign('water', 'pain'), skipped: true },
];

describe('scoreTrials', () => {
  const m = scoreTrials(TRIALS, SIGNS);

  it('computes top-1 and top-3 accuracy over sign tries only, leaving skips out', () => {
    expect(m.signTrials).toBe(9);
    expect(m.correct).toBe(6);
    expect(m.top1).toBeCloseTo(6 / 9);
    expect(m.top3Hits).toBe(8);
    expect(m.top3).toBeCloseTo(8 / 9);
    expect(m.wrong).toBe(1);
    expect(m.missed).toBe(2);
    expect(m.skipped).toBe(1);
  });

  it('computes rejection and false-accept rates over non-sign trials', () => {
    expect(m.nonSignTrials).toBe(4);
    expect(m.restTrials).toBe(2);
    expect(m.junkTrials).toBe(2);
    expect(m.falseAccepts).toBe(1);
    expect(m.falseAcceptRate).toBeCloseTo(0.25);
    expect(m.rejectionRate).toBeCloseTo(0.75);
  });

  it('takes the median time over correct recognitions only', () => {
    // correct times: 900, 1100, 1200, 1300, 800, 2000 -> sorted 800 900 1100 1200 1300 2000
    expect(m.medianMs).toBe(1150);
  });

  it('scores each sign', () => {
    expect(m.perSign.map((p) => [p.id, p.tries, p.correct])).toEqual([['water', 3, 2], ['pain', 3, 2], ['yes', 3, 2]]);
    expect(m.perSign[0].accuracy).toBeCloseTo(2 / 3);
  });

  it('builds the confusion matrix with a "none" column and rest/junk rows', () => {
    const { rows, cols, counts } = m.confusion;
    expect(rows).toEqual(['water', 'pain', 'yes', 'rest', 'junk']);
    expect(cols).toEqual(['water', 'pain', 'yes', NONE]);
    const at = (r: string, c: string) => counts[rows.indexOf(r)][cols.indexOf(c)];
    expect(at('water', 'water')).toBe(2);
    expect(at('water', 'pain')).toBe(1);
    expect(at('pain', NONE)).toBe(1);
    expect(at('yes', NONE)).toBe(1);
    expect(at('rest', NONE)).toBe(2);
    expect(at('junk', 'yes')).toBe(1);
    expect(at('junk', NONE)).toBe(1);
    // every non-skipped trial lands in exactly one cell
    expect(counts.flat().reduce((a, b) => a + b, 0)).toBe(13);
  });

  it('adds a column for a sign the recogniser answered with that was not being tested', () => {
    const r = scoreTrials([sign('water', 'builtin:open-palm')], [SIGNS[0]]);
    expect(r.confusion.cols).toEqual(['water', 'builtin:open-palm', NONE]);
    expect(r.wrong).toBe(1);
  });

  it('copes with an empty session', () => {
    const e = scoreTrials([], SIGNS);
    expect(e.top1).toBeNull();
    expect(e.top1Range).toBeNull();
    expect(e.falseAcceptRate).toBeNull();
    expect(e.medianMs).toBeNull();
  });
});

describe('outcomeOf', () => {
  it('names each outcome', () => {
    expect(TRIALS.map(outcomeOf)).toEqual([
      'correct', 'correct', 'wrong', 'correct', 'correct', 'missed', 'correct', 'correct', 'missed',
      'refused', 'refused', 'false-accept', 'refused', 'skipped',
    ]);
  });
});

describe('helpers', () => {
  it('median', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('wilson interval brackets the observed rate and stays in 0..1', () => {
    const [lo, hi] = wilson(28, 30)!;
    expect(lo).toBeGreaterThan(0.77);
    expect(lo).toBeLessThan(0.8);
    expect(hi).toBeGreaterThan(0.97);
    expect(hi).toBeLessThanOrEqual(1);
    expect(wilson(0, 0)).toBeNull();
    const [lo0] = wilson(0, 5)!;
    expect(lo0).toBe(0);
  });
});

describe('summaryText', () => {
  const session: Session = {
    startedAt: Date.UTC(2026, 11, 17),
    input: 'the hand camera',
    people: 1,
    strictness: 1,
    plan: { perSign: 3, rest: 2, junk: 2 },
    signs: SIGNS,
    trials: [],
    results: TRIALS,
  };

  it('states the sample size: people, signs, tries and non-signs', () => {
    const t = summaryText(session);
    expect(t).toContain('Tested on 1 person using the hand camera');
    expect(t).toContain('3 signs × 3 tries');
    expect(t).toContain('6 of 9 recognised correctly (67%');
    expect(t).toContain('95% range');
    expect(t).toContain('8 of 9 (89%)');
    expect(t).toContain('1 of 4 wrongly accepted');
    expect(t).toContain('2 resting, 2 random movements');
    expect(t).toContain('Median 1.1 s');
    expect(t).toContain('1 trial skipped');
  });

  it('says plainly when a run was simulated', () => {
    expect(summaryText({ ...session, simulated: true })).toMatch(/^Simulated run/);
  });

  it('gives the total when signs were tried an uneven number of times', () => {
    const t = summaryText({ ...session, results: TRIALS.slice(0, 8) });
    expect(t).toContain('3 signs, 8 tries in all');
  });

  it('pluralises people', () => {
    expect(summaryText({ ...session, people: 3 })).toContain('Tested on 3 people');
  });
});

describe('sessionJson', () => {
  it('includes every trial with its outcome, the metrics and the summary', () => {
    const j = sessionJson({ startedAt: 0, input: 'the glove', people: 1, plan: DEFAULT_PLAN, signs: SIGNS, trials: [], results: TRIALS });
    expect(j.trials).toHaveLength(TRIALS.length);
    expect(j.trials[2]).toMatchObject({ n: 3, outcome: 'wrong' });
    expect(j.metrics.correct).toBe(6);
    expect(j.summary).toContain('6 of 9');
    expect(JSON.parse(JSON.stringify(j)).gesturetalkAccuracy).toBe(1);
  });
});
