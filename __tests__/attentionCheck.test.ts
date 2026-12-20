import {
  assignResponses, attentionEntry, camIcu, cycleResponse, DEMO_RUNS, F4_QUESTIONS, INSTRUCTIONS, LETTER_MS, LETTERS, letterEvent,
  NEGATIVE_LABEL, POSITIVE_LABEL, readSignal, RESPONSE_LAG_MS, scoreF4, scoreLetters, wardNote,
  type F2Result, type LetterResponse,
} from '../app/lib/attentionCheck';

const A_IDX = [1, 4, 6, 7];
const perfect = (): LetterResponse[] => LETTERS.map((l) => (l === 'A' ? 'yes' : 'none'));

describe('letters (CAM-ICU feature 2)', () => {
  it('is the SAVEAHAART sequence with four As', () => {
    expect(LETTERS.join('')).toBe('SAVEAHAART');
    expect(LETTERS.map((l, i) => (l === 'A' ? i : -1)).filter((i) => i >= 0)).toEqual(A_IDX);
  });

  it('scores a perfect run as 0 errors, negative', () => {
    expect(scoreLetters(perfect())).toMatchObject({ errors: 0, unclear: 0, positive: false, verdict: 'negative' });
  });

  it('counts missed As and yes on other letters as errors; positive only above 2', () => {
    const r = perfect();
    r[1] = 'none';
    r[4] = 'none';
    expect(scoreLetters(r)).toMatchObject({ errors: 2, positive: false, verdict: 'negative' });
    r[0] = 'yes'; // yes on S
    expect(scoreLetters(r)).toMatchObject({ errors: 3, positive: true, verdict: 'positive' });
  });

  it('never counts unclear letters as errors, but flags a result they could flip', () => {
    const r = perfect();
    r[1] = 'none';
    r[2] = 'unclear';
    r[3] = 'unclear';
    const s = scoreLetters(r);
    expect(s).toMatchObject({ errors: 1, unclear: 2, positive: false, verdict: 'unclear' });
    expect(s.letters[2].error).toBe(false);
  });

  it('treats a run with no answers at all as 4 errors (every A missed)', () => {
    expect(scoreLetters([])).toMatchObject({ errors: 4, positive: true });
  });

  it('assigns timed events to letters, allowing for recognition lag', () => {
    const start = 10_000;
    const ev = [
      { t: start + 1 * LETTER_MS + 1000, kind: 'yes' as const }, // during A (1)
      { t: start + 5 * LETTER_MS + RESPONSE_LAG_MS - 50, kind: 'yes' as const }, // just after A (4) ended: still A
      { t: start + 6 * LETTER_MS + 900, kind: 'unclear' as const },
      { t: start + 6 * LETTER_MS + 1500, kind: 'yes' as const }, // yes outranks unclear on the same letter
      { t: start - 100, kind: 'yes' as const }, // before the start: ignored
      { t: start + 99 * LETTER_MS, kind: 'unclear' as const }, // after the end: last letter
    ];
    expect(assignResponses(ev, start)).toEqual(['none', 'yes', 'none', 'none', 'yes', 'none', 'yes', 'none', 'none', 'unclear']);
  });

  it('cycles a nurse correction through yes, none, unclear', () => {
    expect(cycleResponse('yes')).toBe('none');
    expect(cycleResponse('none')).toBe('unclear');
    expect(cycleResponse('unclear')).toBe('yes');
  });
});

describe('reading signs', () => {
  it('reads built-in and taught yes / no signs in every language', () => {
    expect(readSignal({ id: 'builtin:yes', output: 'ஆம்' })).toBe('yes');
    expect(readSignal({ id: 's1', output: 'Yes.' })).toBe('yes');
    expect(readSignal({ id: 's2', output: 'हाँ' })).toBe('yes');
    expect(readSignal({ id: 'builtin:no', output: 'No' })).toBe('no');
    expect(readSignal({ id: 's3', output: 'இல்லை' })).toBe('no');
    expect(readSignal({ id: 'builtin:water', output: 'water' })).toBe('other');
    expect(readSignal(null)).toBe('unclear');
  });
  it('only a yes is a response during the letters', () => {
    expect(letterEvent('yes', 5).kind).toBe('yes');
    expect(letterEvent('no', 5).kind).toBe('unclear');
    expect(letterEvent('other', 5).kind).toBe('unclear');
  });
});

describe('feature 4', () => {
  it('uses the four set A questions with their answers', () => {
    expect(F4_QUESTIONS.map((q) => q.answer)).toEqual(['no', 'yes', 'no', 'yes']);
    for (const q of F4_QUESTIONS) expect(q.text.hi && q.text.ta && q.text.en).toBeTruthy();
  });
  it('counts wrong or missing answers and an undone command; positive above 1', () => {
    expect(scoreF4(['no', 'yes', 'no', 'yes'], true)).toEqual({ errors: 0, positive: false });
    expect(scoreF4(['yes', 'yes', 'no', 'yes'], true)).toEqual({ errors: 1, positive: false });
    expect(scoreF4(['yes', 'yes', 'no', 'none'], true)).toEqual({ errors: 2, positive: true });
    expect(scoreF4(['no', 'yes', 'no', 'yes'], false)).toEqual({ errors: 1, positive: false });
  });
});

describe('combined CAM-ICU logic', () => {
  const f2pos = scoreLetters(LETTERS.map(() => 'none')) as F2Result;
  const f2neg = scoreLetters(perfect());
  const f4pos = scoreF4(['yes', 'no', 'yes', 'no'], false);
  const f4neg = scoreF4(['no', 'yes', 'no', 'yes'], true);

  it('asks for RASS first and stops when too sedated', () => {
    expect(camIcu({ f1: true, f2: f2pos, rass: null, f4: null })).toMatchObject({ status: 'incomplete', next: 'rass' });
    expect(camIcu({ f1: true, f2: f2pos, rass: -4, f4: null }).status).toBe('not-assessable');
    expect(camIcu({ f1: true, f2: f2pos, rass: -5, f4: null }).status).toBe('not-assessable');
  });
  it('is negative without feature 1 or feature 2', () => {
    expect(camIcu({ f1: false, f2: null, rass: 0, f4: null }).status).toBe('negative');
    expect(camIcu({ f1: true, f2: f2neg, rass: 2, f4: null }).status).toBe('negative');
  });
  it('is positive with F1, F2 and RASS not 0, without needing F4', () => {
    const r = camIcu({ f1: true, f2: f2pos, rass: -2, f4: null });
    expect(r).toMatchObject({ status: 'positive', label: POSITIVE_LABEL });
  });
  it('needs F4 when RASS is 0, then follows it', () => {
    expect(camIcu({ f1: true, f2: f2pos, rass: 0, f4: null })).toMatchObject({ status: 'incomplete', next: 'f4' });
    expect(camIcu({ f1: true, f2: f2pos, rass: 0, f4: f4pos }).status).toBe('positive');
    expect(camIcu({ f1: true, f2: f2pos, rass: 0, f4: f4neg })).toMatchObject({ status: 'negative', label: NEGATIVE_LABEL });
  });
  it('asks for a repeat when unread letters make feature 2 uncertain', () => {
    const unsure = scoreLetters(['none', 'yes', 'unclear', 'unclear', 'yes', 'none', 'yes', 'yes', 'none', 'unclear']);
    expect(camIcu({ f1: true, f2: unsure, rass: 0, f4: null })).toMatchObject({ status: 'incomplete', next: 'f2' });
  });
  it('never says delirium', () => {
    const all = [
      camIcu({ f1: true, f2: f2pos, rass: 1, f4: null }),
      camIcu({ f1: true, f2: f2pos, rass: 0, f4: f4neg }),
      camIcu({ f1: true, f2: f2pos, rass: -5, f4: null }),
      camIcu({ f1: null, f2: null, rass: 0, f4: null }),
    ];
    for (const r of all) expect(`${r.label} ${r.reason}`.toLowerCase()).not.toContain('delirium');
  });
  it('writes a short note for the bedside log', () => {
    const input = { f1: true, f2: f2pos, rass: 2, f4: null };
    expect(wardNote(input, camIcu(input))).toBe(`RASS +2; F1 yes; ${POSITIVE_LABEL}`);
    expect(attentionEntry(input, 42)).toEqual({ kind: 'attention', at: 42, errors: 10 - 6, unclear: 0, positive: true, note: `RASS +2; F1 yes; ${POSITIVE_LABEL}` });
  });
});

describe('demo runs', () => {
  const play = (id: string) => {
    const run = DEMO_RUNS.find((r) => r.id === id)!;
    const start = 0;
    const ev = run.events.map((e) => ({ t: start + e.letter * LETTER_MS + e.at, kind: e.kind }));
    const f2 = scoreLetters(assignResponses(ev, start));
    const f4 = scoreF4(run.f4, run.command);
    return { f2, result: camIcu({ f1: run.f1, f2, rass: run.rass, f4 }) };
  };
  it('the clean run scores 0 errors and screens negative', () => {
    const { f2, result } = play('clean');
    expect(f2).toMatchObject({ errors: 0, unclear: 0 });
    expect(result.status).toBe('negative');
  });
  it('the run with misses scores 3 errors, 1 unclear and screens positive', () => {
    const { f2, result } = play('misses');
    expect(f2).toMatchObject({ errors: 3, unclear: 1, positive: true });
    expect(result.status).toBe('positive');
  });
});

it('has instructions in all three languages', () => {
  for (const t of Object.values(INSTRUCTIONS)) expect(t.en && t.hi && t.ta).toBeTruthy();
});
