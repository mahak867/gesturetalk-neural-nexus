import { sessionJson, wilson, type Session, type TrialResult } from '../app/lib/accuracy';
import { conformalQuantile, minCalibration } from '../app/lib/conformal';
import {
  attachScores,
  checkSessions,
  cleanLabel,
  deviceLabel,
  inputTypeOf,
  leaveOnePersonOut,
  parseSession,
  pooledMarkdown,
  poolFiles,
  rateOf,
  type PoolTrial,
} from '../app/lib/pooled';
import { resample } from '../app/lib/recognizer';

type T = Partial<TrialResult> & { kind: TrialResult['kind'] };

/** A downloaded-session-shaped object. */
let clock = 0;
function file(tester: string | undefined, trials: T[], extra: Record<string, unknown> = {}, startedAt = new Date(Date.UTC(2026, 11, 20, 9) + ++clock * 60000).toISOString()) {
  return {
    gesturetalkAccuracy: 1,
    tester,
    condition: 'Good light',
    inputType: 'hand camera',
    device: 'Chrome 131 on Windows',
    appVersion: '2.0.0+abc1234',
    date: startedAt.slice(0, 10),
    startedAt,
    simulated: false,
    people: 1,
    strictness: 1,
    signs: [
      { id: `${tester}-w`, label: 'Water' },
      { id: `${tester}-p`, label: 'Pain' },
    ],
    trials: trials.map((t, i) => ({ n: i + 1, prompted: null, recognised: null, candidates: [], closeness: null, ms: null, ...t })),
    ...extra,
  };
}

/** k correct of n for a sign (ids belong to the tester), with times. */
function signTurns(tester: string, sign: 'w' | 'p', n: number, k: number, ms = 1000): T[] {
  const id = `${tester}-${sign}`;
  const other = `${tester}-${sign === 'w' ? 'p' : 'w'}`;
  return Array.from({ length: n }, (_, i) =>
    i < k
      ? { kind: 'sign', prompted: id, recognised: id, candidates: [id, other], ms }
      : { kind: 'sign', prompted: id, recognised: i % 2 ? other : null, candidates: [other, id], ms: i % 2 ? ms : null },
  );
}
const nonSign = (kind: 'rest' | 'junk', n: number, accepted: number, tester: string): T[] =>
  Array.from({ length: n }, (_, i) => ({ kind, recognised: i < accepted ? `${tester}-w` : null, candidates: [] }));

describe('labels and devices', () => {
  it('turns a user agent into a coarse label', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131 on Windows');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15')).toBe('Safari 17 on macOS');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge 131 on Windows');
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox 133 on Linux');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome 131 on Android');
    expect(deviceLabel(null)).toBe('unknown device');
  });
  it('names input types', () => {
    expect(inputTypeOf('hand')).toBe('hand camera');
    expect(inputTypeOf('glove')).toBe('glove');
    expect(inputTypeOf('face')).toBe('eyes');
    expect(inputTypeOf(null)).toBe('unknown');
  });
  it('cleans tester labels', () => {
    expect(cleanLabel('  Tester   2 ')).toBe('Tester 2');
    expect(cleanLabel('x'.repeat(80))).toHaveLength(40);
    expect(cleanLabel(7)).toBe('');
  });
});

describe('sessionJson metadata', () => {
  it('carries version, tester, device, input type, date and conformal scores, but no movement', () => {
    const s: Session = {
      startedAt: Date.parse('2026-12-20T09:30:00Z'),
      input: 'the hand camera',
      people: 1,
      plan: { perSign: 1, rest: 0, junk: 0 },
      signs: [{ id: 'a', label: 'A' }],
      trials: [{ kind: 'sign', signId: 'a' }],
      results: [{ kind: 'sign', prompted: 'a', recognised: 'a', candidates: ['a'], closeness: 0.8, ms: 900, seq: [[1, 2]], scores: { a: 0.2 }, ruleId: 'a' }],
      tester: 'Tester 3',
      condition: 'Dim light',
      inputType: 'hand camera',
      device: 'Chrome 131 on Windows',
      appVersion: '2.0.0+abc1234',
    };
    const j = sessionJson(s);
    expect(j).toMatchObject({ tester: 'Tester 3', condition: 'Dim light', inputType: 'hand camera', device: 'Chrome 131 on Windows', appVersion: '2.0.0+abc1234', date: '2026-12-20' });
    expect(j.trials[0]).toMatchObject({ scores: { a: 0.2 }, ruleId: 'a' });
    expect('seq' in j.trials[0]).toBe(false);
    // And the download pools.
    expect(parseSession(JSON.parse(JSON.stringify(j)), 'x.json').ok).toBe(true);
  });
});

describe('checking files', () => {
  const ok = file('Tester 1', signTurns('Tester 1', 'w', 2, 2));
  it('accepts a good session and keeps only the tester label about the person', () => {
    const r = parseSession({ ...ok, patientName: 'Somebody', notes: 'private' }, 'a.json');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.session.tester).toBe('Tester 1');
      expect(JSON.stringify(r.session)).not.toContain('Somebody');
      expect(JSON.stringify(r.session)).not.toContain('private');
    }
  });
  it.each([
    ['not an object', null, /not a GestureTalk/],
    ['wrong marker', { ...ok, gesturetalkAccuracy: 2 }, /not a GestureTalk/],
    ['simulated', { ...ok, simulated: true }, /simulated/],
    ['two people', { ...ok, people: 2 }, /more than one person/],
    ['no tester', { ...ok, tester: '   ' }, /no tester label/],
    ['no trials', { ...ok, trials: [] }, /no trials/],
    ['bad kind', { ...ok, trials: [{ kind: 'dance', prompted: null, recognised: null, candidates: [], ms: null }] }, /trial 1: unknown kind/],
    ['bad time', { ...ok, trials: [{ kind: 'rest', prompted: null, recognised: null, candidates: [], ms: -5 }] }, /bad time/],
    ['bad scores', { ...ok, trials: [{ kind: 'rest', prompted: null, recognised: null, candidates: [], ms: null, scores: { a: 'x' } }] }, /bad conformal scores/],
    ['all skipped', { ...ok, trials: [{ kind: 'rest', prompted: null, recognised: null, candidates: [], ms: null, skipped: true }] }, /every trial was skipped/],
    ['pooled file', { gesturetalkAccuracyPooled: 1 }, /already a pooled/],
  ])('rejects %s', (_, raw, why) => {
    const r = parseSession(raw, 'f.json');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(why);
  });
  it('drops duplicate sessions: the same file twice, or the same trials renamed', () => {
    const a = file('Tester 1', signTurns('Tester 1', 'w', 3, 2), {}, '2026-12-20T10:00:00.000Z');
    const b = file('Tester 2', signTurns('Tester 2', 'w', 3, 1), {}, '2026-12-20T11:00:00.000Z');
    const renamed = { ...a, startedAt: '2026-12-20T12:00:00.000Z' };
    const c = checkSessions([{ name: 'a.json', data: a }, { name: 'a copy.json', data: a }, { name: 'b.json', data: b }, { name: 'r.json', data: renamed }]);
    expect(c.sessions.map((s) => s.file)).toEqual(['a.json', 'b.json']);
    expect(c.rejected).toEqual([
      { file: 'a copy.json', reason: 'duplicate of a.json' },
      { file: 'r.json', reason: 'duplicate of a.json' },
    ]);
  });
});

describe('pooling maths', () => {
  // Tester 1: Water 5/5, Pain 3/5; 1 of 3 rest accepted, 0 of 3 junk.
  // Tester 2: Water 2/5, Pain 2/5; 0 of 3 rest, 2 of 3 junk. Two sessions (good + dim light).
  // tester 2 (lower case) is the same person as Tester 2.
  const t1 = file('Tester 1', [...signTurns('Tester 1', 'w', 5, 5, 800), ...signTurns('Tester 1', 'p', 5, 3, 1200), ...nonSign('rest', 3, 1, 'Tester 1'), ...nonSign('junk', 3, 0, 'Tester 1')]);
  const t2a = file('Tester 2', [...signTurns('Tester 2', 'w', 5, 2, 1500), ...nonSign('rest', 3, 0, 'Tester 2')]);
  const t2b = file('tester 2', [...signTurns('tester 2', 'p', 5, 2, 2000), ...nonSign('junk', 3, 2, 'tester 2'), { kind: 'sign', prompted: 'tester 2-p', recognised: null, candidates: [], ms: null, skipped: true }], { condition: 'Dim light' });
  const p = poolFiles([{ name: 't1.json', data: t1 }, { name: 't2a.json', data: t2a }, { name: 't2b.json', data: t2b }], new Date('2026-12-21T00:00:00Z'));

  it('pools tries from every file', () => {
    expect(p.people).toBe(2);
    expect(p.sessions).toHaveLength(3);
    expect(p.overall.signTries).toBe(20);
    expect(p.overall.top1).toEqual(rateOf(12, 20));
    const w = wilson(12, 20)!;
    expect(p.overall.top1.low).toBeCloseTo(w[0], 10);
    expect(p.overall.top1.high).toBeCloseTo(w[1], 10);
    expect(p.overall.skipped).toBe(1);
    // Every miss still has the prompted sign second in its candidates.
    expect(p.overall.top3.k).toBe(20);
    expect(p.overall.wrongSign + p.overall.missed).toBe(8);
  });

  it('counts false accepts on resting and random movement separately and together', () => {
    expect(p.overall.rest).toMatchObject({ k: 1, n: 6 });
    expect(p.overall.junk).toMatchObject({ k: 2, n: 6 });
    expect(p.overall.nonSign).toMatchObject({ k: 3, n: 12 });
  });

  it('groups per person (same label, any case) and shows the spread', () => {
    const [a, b] = p.perPerson;
    expect(a).toMatchObject({ name: 'Tester 1', sessions: 1, signTries: 10, top1: { k: 8, n: 10 } });
    expect(b).toMatchObject({ name: 'Tester 2', sessions: 2, signTries: 10, top1: { k: 4, n: 10 } });
    expect(p.spread.top1).toMatchObject({ people: 2, min: 0.4, max: 0.8, lowest: 'Tester 2', highest: 'Tester 1' });
    expect(p.spread.top1.median).toBeCloseTo(0.6);
  });

  it('pools signs by their word, since taught ids differ per person', () => {
    const water = p.perSign.find((s) => s.label === 'Water')!;
    const pain = p.perSign.find((s) => s.label === 'Pain')!;
    expect(water).toMatchObject({ people: 2, top1: { k: 7, n: 10 } });
    expect(pain).toMatchObject({ people: 2, top1: { k: 5, n: 10 } });
  });

  it('builds one confusion table and a median time', () => {
    const { rows, cols, counts } = p.confusion;
    const at = (r: string, c: string) => counts[rows.indexOf(r)][cols.indexOf(c)];
    expect(at('sign:water', 'sign:water')).toBe(7);
    expect(at('junk', 'sign:water')).toBe(2);
    expect(at('rest', '__none__')).toBe(5);
    expect(counts.flat().reduce((a, b) => a + b, 0)).toBe(32);
    // Correct times: 5×800, 3×1200, 2×1500, 2×2000 → median of 12 = (1200+1200)/2.
    expect(p.overall.medianMs).toBe(1200);
  });

  it('splits by condition and input', () => {
    expect(p.byCondition.map((g) => [g.name, g.sessions])).toEqual([['Good light', 2], ['Dim light', 1]]);
    expect(p.byInput).toHaveLength(1);
  });

  it('writes an honest summary and markdown', () => {
    expect(p.summary).toContain('Tested on 2 people (3 sessions, hand camera): 12 of 20 sign tries recognised correctly (60%');
    expect(p.summary).toContain('Per person: lowest 40%, median 60%, highest 80%.');
    expect(p.summary).toContain('Non-signs wrongly accepted: 3 of 12');
    expect(p.conformal).toBeNull();
    const md = pooledMarkdown(p);
    expect(md).toContain('| Tester 2 | 2 | 10 | 4/10 · 40%');
    expect(md).toContain('| Water | 2 | 7/10 · 70%');
  });

  it('reports no usable sessions plainly', () => {
    const q = poolFiles([{ name: 'bad.json', data: 'nope' }]);
    expect(q.sessions).toHaveLength(0);
    expect(q.summary).toBe('No usable sessions.');
    expect(q.files.rejected).toHaveLength(1);
  });
});

describe('leave one person out', () => {
  /** A person with sign turns scoring `s` on the prompted sign and 1.5 elsewhere, and non-sign turns. */
  function person(tester: string, signScores: number[], noneMins: number[]): { tester: string; trials: PoolTrial[] } {
    const trials: PoolTrial[] = [
      ...signScores.map((s) => ({ kind: 'sign' as const, prompted: 'a', recognised: null, candidates: [], closeness: null, ms: null, scores: { a: s, b: 1.5 }, ruleId: null })),
      ...noneMins.map((m) => ({ kind: 'junk' as const, prompted: null, recognised: null, candidates: [], closeness: null, ms: null, scores: { a: m, b: m + 1 }, ruleId: null })),
    ];
    return { tester, trials };
  }
  const steps = (from: number, n: number, step: number) => Array.from({ length: n }, (_, i) => +(from + i * step).toFixed(4));

  it('calibrates each fold only on the other people', () => {
    const a = person('A', steps(0.1, 10, 0.05), steps(1.2, 10, 0.1));
    const b = person('B', steps(0.2, 10, 0.05), steps(1.1, 10, 0.1));
    const c = person('C', steps(0.15, 12, 0.05), steps(1.3, 12, 0.1));
    const r = leaveOnePersonOut([a, b, c], 0.1)!;
    expect(r.people).toBe(3);
    const fa = r.folds.find((f) => f.tester === 'A')!;
    expect(fa.calSign).toBe(22); // B + C sign turns
    expect(fa.calNone).toBe(22);
    expect(fa.ready).toBe(true);
    // A's sign turns are covered iff score ≤ the quantile of B and C's sign scores.
    const q = conformalQuantile([...b.trials, ...c.trials].filter((t) => t.kind === 'sign').map((t) => t.scores!.a), 0.1);
    expect(fa.covered).toBe(a.trials.filter((t) => t.kind === 'sign' && t.scores!.a <= q).length);
    expect(fa.signTurns + fa.nonSignTurns).toBe(20);
    expect(r.coverage.n).toBe(32);
    expect(r.falseYes.n).toBe(64);
  });

  it('shows when one person does not match the others', () => {
    const good = (t: string) => person(t, steps(0.1, 12, 0.03), steps(1.5, 12, 0.05));
    // Odd scores high on their prompted sign: calibrated on the others, few of their signs are covered.
    const odd = person('Odd', steps(0.9, 12, 0.05), steps(1.5, 12, 0.05));
    const r = leaveOnePersonOut([good('A'), good('B'), odd], 0.1)!;
    const f = r.folds.find((x) => x.tester === 'Odd')!;
    expect(f.covered / f.signTurns).toBeLessThan(0.5);
    expect(r.coverageSpread.lowest).toBe('Odd');
  });

  it('counts a wrong add and a non-sign add as false yes', () => {
    // Held-out C: one sign turn where b scores best and alone in the set, one junk turn close to a.
    const cal = (t: string) => person(t, steps(0.1, 10, 0.02), steps(2, 10, 0.1));
    const c: { tester: string; trials: PoolTrial[] } = {
      tester: 'C',
      trials: [
        { kind: 'sign', prompted: 'a', recognised: null, candidates: [], closeness: null, ms: null, scores: { a: 1.4, b: 0.1 }, ruleId: 'b' },
        { kind: 'junk', prompted: null, recognised: null, candidates: [], closeness: null, ms: null, scores: { a: 0.1, b: 1.4 }, ruleId: 'a' },
      ],
    };
    const r = leaveOnePersonOut([cal('A'), cal('B'), c], 0.1)!;
    const f = r.folds.find((x) => x.tester === 'C')!;
    expect(f).toMatchObject({ wrongAdds: 1, nonSignAdds: 1, falseYes: 2, accepts: 2 });
  });

  it('leaves out folds with too little calibration from the others', () => {
    const r = leaveOnePersonOut([person('A', [0.1, 0.2], [1.5]), person('B', [0.1, 0.3], [1.5])], 0.05)!;
    expect(minCalibration(0.05)).toBe(19);
    expect(r.notReady).toEqual(['A', 'B']);
    expect(r.coverage.n).toBe(0);
  });

  it('needs at least two people with scores', () => {
    expect(leaveOnePersonOut([person('A', [0.1], [1.5])], 0.1)).toBeNull();
  });

  it('runs from files when sessions carry scores', () => {
    const mk = (tester: string, base: number, start: string) =>
      file(tester, [
        ...Array.from({ length: 12 }, (_, i) => ({ kind: 'sign' as const, prompted: `${tester}-w`, recognised: `${tester}-w`, candidates: [`${tester}-w`], ms: 900, scores: { [`${tester}-w`]: base + i * 0.02, [`${tester}-p`]: 1.6 }, ruleId: `${tester}-w` })),
        ...Array.from({ length: 12 }, (_, i) => ({ kind: 'junk' as const, scores: { [`${tester}-w`]: 1.2 + i * 0.05, [`${tester}-p`]: 2 }, ruleId: null })),
      ], {}, start);
    const p = poolFiles([
      { name: 'a.json', data: mk('A', 0.1, '2026-12-20T10:00:00.000Z') },
      { name: 'b.json', data: mk('B', 0.12, '2026-12-20T11:00:00.000Z') },
      { name: 'c.json', data: mk('C', 0.11, '2026-12-20T12:00:00.000Z') },
    ]);
    expect(p.conformal?.map((c) => c.alpha)).toEqual([0.1, 0.05, 0.02]);
    const c10 = p.conformal![0];
    expect(c10.people).toBe(3);
    expect(c10.folds.every((f) => f.calSign === 24)).toBe(true);
    // Pooled ids: every person's "Water" is one sign, so the held-out prompted sign is in the scores.
    expect(c10.coverage.n).toBe(36);
    expect(pooledMarkdown(p)).toContain('leave one person out');
  });
});

describe('attachScores', () => {
  const line = (k: number) => Array.from({ length: 20 }, (_, i) => Array.from({ length: 9 }, (_, d) => 0.3 + i * k * (d % 3 ? 0.5 : 1)));
  const templates = [
    { id: 'a', samples: [resample(line(0.01)), resample(line(0.011)), resample(line(0.012))] },
    { id: 'b', samples: [resample(line(-0.02)), resample(line(-0.021))] },
  ];
  it('adds rounded strictness-free scores and the old rule answer, and leaves skipped turns', () => {
    const results: TrialResult[] = [
      { kind: 'sign', prompted: 'a', recognised: 'a', candidates: ['a'], closeness: 1, ms: 500, seq: resample(line(0.0105)) },
      { kind: 'rest', prompted: null, recognised: null, candidates: [], closeness: null, ms: null, skipped: true, seq: resample(line(0.0105)) },
      { kind: 'junk', prompted: null, recognised: null, candidates: [], closeness: null, ms: null },
    ];
    const out = attachScores(results, templates, 1.5);
    expect(Object.keys(out[0].scores!)).toEqual(['a', 'b']);
    expect(out[0].scores!.a).toBeLessThan(out[0].scores!.b);
    expect(out[0].scores!.a).toBe(Math.round(out[0].scores!.a * 1e4) / 1e4);
    expect(out[0].ruleId).toBe('a');
    // Strictness changes only the rule's answer, never the scores.
    expect(attachScores(results, templates, 0.5)[0].scores).toEqual(out[0].scores);
    expect(out[1]).toBe(results[1]);
    expect(out[2]).toBe(results[2]);
    expect(attachScores(results, [])).toBe(results);
  });
});
