// Accuracy test: a short, honest measurement of how well signs are recognised.
//
// The person is prompted with each sign several times in a random order, plus a few
// "relax, do nothing" and "make a movement that isn't a sign" trials. The app records what
// the recogniser said each time, then reports top-1 / top-3 accuracy, how often non-signs
// were wrongly accepted, per-sign accuracy, a confusion table and the median time to answer.
// Everything here is pure so the numbers can be unit-tested.

/** A sign that can be tested: a taught sign, or a built-in one (id starting "builtin:"). */
export interface TestSign {
  id: string;
  label: string;
}

export type TrialKind = 'sign' | 'rest' | 'junk';

export interface PlannedTrial {
  kind: TrialKind;
  /** The prompted sign, for 'sign' trials. */
  signId?: string;
}

export interface PlanOptions {
  /** Tries per sign. */
  perSign?: number;
  /** "Keep your hand relaxed" trials. */
  rest?: number;
  /** "Make a movement that isn't one of your signs" trials. */
  junk?: number;
}

export const DEFAULT_PLAN: Required<PlanOptions> = { perSign: 5, rest: 3, junk: 3 };

export interface TrialResult {
  kind: TrialKind;
  /** Prompted sign id (null for rest / junk trials). */
  prompted: string | null;
  /** The sign the app accepted, or null for "not sure" or no answer in time. */
  recognised: string | null;
  /** Up to three candidate ids, best first, whether accepted or not (for top-3). */
  candidates: string[];
  /** How close the nearest sign came, 0..1, if the app answered. */
  closeness: number | null;
  /** Milliseconds from "Go" to the app's answer; null when it gave none in time. */
  ms: number | null;
  /** The tester skipped this trial (e.g. distracted). Left out of every number. */
  skipped?: boolean;
  /** The movement seen, resampled, for the conformal comparison (kept off the download). */
  seq?: number[][];
  /** Conformal score per taught sign (0 = perfect, 1 = at the edge), for the team check (pooled.ts). */
  scores?: Record<string, number>;
  /** What the old reject rule accepted for this movement (pooled.ts). */
  ruleId?: string | null;
}

export type Outcome = 'correct' | 'wrong' | 'missed' | 'refused' | 'false-accept' | 'skipped';

export function outcomeOf(t: TrialResult): Outcome {
  if (t.skipped) return 'skipped';
  if (t.kind === 'sign') {
    if (t.recognised === null) return 'missed';
    return t.recognised === t.prompted ? 'correct' : 'wrong';
  }
  return t.recognised === null ? 'refused' : 'false-accept';
}

/** Is this outcome what we wanted? */
export const isGood = (o: Outcome) => o === 'correct' || o === 'refused';

const keyOf = (t: PlannedTrial) => (t.kind === 'sign' ? `s:${t.signId}` : t.kind);

/**
 * Can `counts` be laid out with no two equal keys next to each other, not starting with `last`?
 * A key can fill at most every other slot: ceil(R/2) of them, or floor(R/2) if it may not go first.
 */
function feasible(counts: Map<string, number>, last: string | null): boolean {
  let r = 0;
  for (const c of counts.values()) r += c;
  for (const [k, c] of counts) if (c > (k === last ? Math.floor(r / 2) : Math.ceil(r / 2))) return false;
  return true;
}

/**
 * A balanced, shuffled prompt list: every sign `perSign` times, plus rest and junk trials,
 * with no trial kind (or sign) twice in a row whenever that is possible.
 */
export function planTrials(signs: TestSign[], opts: PlanOptions = {}, rng: () => number = Math.random): PlannedTrial[] {
  const o = { ...DEFAULT_PLAN, ...opts };
  const pool = new Map<string, { trial: PlannedTrial; n: number }>();
  const ids = [...new Set(signs.map((s) => s.id))];
  for (const id of ids) if (o.perSign > 0) pool.set(`s:${id}`, { trial: { kind: 'sign', signId: id }, n: o.perSign });
  if (o.rest > 0) pool.set('rest', { trial: { kind: 'rest' }, n: o.rest });
  if (o.junk > 0) pool.set('junk', { trial: { kind: 'junk' }, n: o.junk });

  const out: PlannedTrial[] = [];
  let last: string | null = null;
  for (;;) {
    const live = [...pool.entries()].filter(([, v]) => v.n > 0);
    if (!live.length) break;
    const counts = new Map(live.map(([k, v]) => [k, v.n]));
    // Prefer keys that differ from the last one and keep the rest arrangeable.
    let choices = live.filter(([k]) => {
      if (k === last) return false;
      counts.set(k, counts.get(k)! - 1);
      const ok = feasible(counts, k);
      counts.set(k, counts.get(k)! + 1);
      return ok;
    });
    if (!choices.length) choices = live.filter(([k]) => k !== last);
    if (!choices.length) choices = live; // only one kind left: a repeat cannot be avoided
    const total = choices.reduce((a, [, v]) => a + v.n, 0);
    let r = rng() * total;
    let pick = choices[choices.length - 1];
    for (const c of choices) {
      r -= c[1].n;
      if (r < 0) { pick = c; break; }
    }
    pick[1].n--;
    out.push({ ...pick[1].trial });
    last = pick[0];
  }
  return out;
}

/** True if two neighbouring trials prompt the same thing. */
export function hasImmediateRepeat(plan: PlannedTrial[]): boolean {
  return plan.some((t, i) => i > 0 && keyOf(t) === keyOf(plan[i - 1]));
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** 95% Wilson score interval for k successes out of n: honest error bars for small tests. */
export function wilson(k: number, n: number): [number, number] | null {
  if (n <= 0) return null;
  const z = 1.96, p = k / n, z2 = z * z;
  const den = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

export const NONE = '__none__';

export interface SignScore {
  id: string;
  label: string;
  tries: number;
  correct: number;
  /** 0..1, or null when the sign was never tried. */
  accuracy: number | null;
}

export interface Metrics {
  signTrials: number;
  correct: number;
  /** Prompted sign was accepted. */
  top1: number | null;
  top1Range: [number, number] | null;
  /** Prompted sign was among the three closest candidates (accepted or not). */
  top3Hits: number;
  top3: number | null;
  /** A different sign was accepted. */
  wrong: number;
  /** "Not sure", or no answer in time. */
  missed: number;
  nonSignTrials: number;
  restTrials: number;
  junkTrials: number;
  falseAccepts: number;
  /** Share of non-sign trials correctly refused. */
  rejectionRate: number | null;
  /** Share of non-sign trials wrongly accepted as a sign. */
  falseAcceptRate: number | null;
  /** Median ms from "Go" to a correct recognition. */
  medianMs: number | null;
  skipped: number;
  perSign: SignScore[];
  /** Rows: each sign id, then 'rest' and 'junk'. Columns: each sign id, then NONE. */
  confusion: { rows: string[]; cols: string[]; counts: number[][] };
}

const rate = (k: number, n: number) => (n ? k / n : null);

export function scoreTrials(results: TrialResult[], signs: TestSign[]): Metrics {
  const done = results.filter((t) => !t.skipped);
  const signT = done.filter((t) => t.kind === 'sign');
  const nonT = done.filter((t) => t.kind !== 'sign');
  const correct = signT.filter((t) => t.recognised === t.prompted).length;
  const wrong = signT.filter((t) => t.recognised !== null && t.recognised !== t.prompted).length;
  const top3Hits = signT.filter((t) => t.prompted !== null && (t.recognised === t.prompted || t.candidates.slice(0, 3).includes(t.prompted))).length;
  const falseAccepts = nonT.filter((t) => t.recognised !== null).length;
  const times = signT.filter((t) => t.recognised === t.prompted && t.ms !== null).map((t) => t.ms as number);

  // Signs in the prompt list, plus any sign the recogniser answered with that wasn't listed.
  const ids = signs.map((s) => s.id);
  for (const t of done) for (const id of [t.prompted, t.recognised]) if (id && !ids.includes(id)) ids.push(id);

  const perSign: SignScore[] = signs.map((s) => {
    const mine = signT.filter((t) => t.prompted === s.id);
    const ok = mine.filter((t) => t.recognised === s.id).length;
    return { id: s.id, label: s.label, tries: mine.length, correct: ok, accuracy: rate(ok, mine.length) };
  });

  const rows = [...ids, 'rest', 'junk'];
  const cols = [...ids, NONE];
  const counts = rows.map(() => cols.map(() => 0));
  for (const t of done) {
    const r = rows.indexOf(t.kind === 'sign' ? (t.prompted ?? '') : t.kind);
    const c = cols.indexOf(t.recognised ?? NONE);
    if (r >= 0 && c >= 0) counts[r][c]++;
  }

  return {
    signTrials: signT.length,
    correct,
    top1: rate(correct, signT.length),
    top1Range: wilson(correct, signT.length),
    top3Hits,
    top3: rate(top3Hits, signT.length),
    wrong,
    missed: signT.length - correct - wrong,
    nonSignTrials: nonT.length,
    restTrials: nonT.filter((t) => t.kind === 'rest').length,
    junkTrials: nonT.filter((t) => t.kind === 'junk').length,
    falseAccepts,
    rejectionRate: rate(nonT.length - falseAccepts, nonT.length),
    falseAcceptRate: rate(falseAccepts, nonT.length),
    medianMs: median(times),
    skipped: results.length - done.length,
    perSign,
    confusion: { rows, cols, counts },
  };
}

export interface Session {
  startedAt: number;
  endedAt?: number;
  /** How the signs were read, e.g. "the hand camera". */
  input: string;
  /** True when the signs came from the simulated demo glove, not a real person. */
  simulated?: boolean;
  /** People who signed in this session (one session = one person). */
  people: number;
  /** Recognition strictness setting at the time. */
  strictness?: number;
  plan: Required<PlanOptions>;
  signs: TestSign[];
  trials: PlannedTrial[];
  results: TrialResult[];
  /** The tester's team label, e.g. "Tester 2". Never a patient's name. */
  tester?: string;
  /** Test condition, e.g. "good light" or "dim light". */
  condition?: string;
  /** Input type in plain words: "hand camera", "glove" or "eyes". */
  inputType?: string;
  /** Coarse browser and system, e.g. "Chrome 131 on Windows". */
  device?: string;
  /** App version (package version, plus git commit when known). */
  appVersion?: string;
}

const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A short plain-text block to paste into an abstract. Always states the sample size. */
export function summaryText(s: Session, m: Metrics = scoreTrials(s.results, s.signs)): string {
  const tested = new Set(s.results.filter((t) => t.kind === 'sign' && !t.skipped).map((t) => t.prompted)).size;
  const tries = tested ? Math.round(m.signTrials / tested) : 0;
  const even = tested > 0 && m.perSign.filter((p) => p.tries > 0).every((p) => p.tries === tries);
  const who = s.simulated ? 'Simulated run (demo glove, not a real person)' : `Tested on ${plural(s.people, 'person', 'people')}`;
  const shape = even ? `${plural(tested, 'sign')} × ${plural(tries, 'try', 'tries')}` : `${plural(tested, 'sign')}, ${plural(m.signTrials, 'try', 'tries')} in all`;
  const lines: string[] = [];
  let head = `${who} using ${s.input}, ${shape}: `;
  if (m.signTrials) {
    const r = m.top1Range;
    head += `${m.correct} of ${m.signTrials} recognised correctly (${pct(m.top1)}${r ? `; 95% range ${pct(r[0])}–${pct(r[1])}` : ''}).`;
  } else head += 'no sign tries completed.';
  lines.push(head);
  if (m.signTrials) {
    lines.push(`Right sign among the top 3 guesses: ${m.top3Hits} of ${m.signTrials} (${pct(m.top3)}). Wrong sign accepted: ${m.wrong}; "not sure" or no answer: ${m.missed}.`);
  }
  if (m.nonSignTrials) {
    lines.push(`Non-signs (${m.restTrials} resting, ${m.junkTrials} random movements): ${m.falseAccepts} of ${m.nonSignTrials} wrongly accepted as a sign (${pct(m.falseAcceptRate)}).`);
  }
  if (m.medianMs !== null) lines.push(`Median ${secs(m.medianMs)} from prompt to a correct recognition.`);
  if (m.skipped) lines.push(`${plural(m.skipped, 'trial')} skipped and left out.`);
  if (s.strictness !== undefined) lines.push(`Recognition strictness ${s.strictness.toFixed(1)}; one session, ${new Date(s.startedAt).toISOString().slice(0, 10)}.`);
  return lines.join(' ');
}

/** The full record for download. */
export function sessionJson(s: Session) {
  const m = scoreTrials(s.results, s.signs);
  return {
    gesturetalkAccuracy: 1,
    appVersion: s.appVersion ?? null,
    tester: s.tester ?? null,
    condition: s.condition ?? null,
    date: new Date(s.startedAt).toISOString().slice(0, 10),
    startedAt: new Date(s.startedAt).toISOString(),
    endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
    input: s.input,
    inputType: s.inputType ?? null,
    device: s.device ?? null,
    simulated: !!s.simulated,
    people: s.people,
    strictness: s.strictness ?? null,
    plan: s.plan,
    signs: s.signs,
    trials: s.results.map((r, i) => {
      const t = { ...r };
      delete t.seq; // movement data stays on the device
      return { n: i + 1, ...t, outcome: outcomeOf(r) };
    }),
    metrics: m,
    summary: summaryText(s, m),
  };
}
