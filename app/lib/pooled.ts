// Team accuracy: pool several accuracy-test sessions (accuracy.ts sessionJson downloads)
// from different people into one measured result.
//
// Every number here comes from the trials in the files: nothing is estimated or filled in.
// Sessions are checked first (shape, real person, tester label, no duplicates); only a
// tester label is kept about the person. The pooled result gives overall top-1 / top-3,
// false accepts on "do nothing" and "random movement" turns, per-sign, per-person and
// per-condition accuracy, the median time and a pooled confusion table, each rate with a
// 95% Wilson range, plus the person-level spread (lowest / median / highest person) so one
// good tester cannot hide the others.
//
// When sessions carry conformal scores (per-trial nonconformity scores, see conformal.ts),
// the false-yes limit is checked across people with leave-one-person-out calibration:
// calibrate on everyone else's turns, test on the held-out person's turns. That is the
// honest cross-person check of the guarantee, which only promises anything when new
// signs are made like the calibration ones.
//
// Pure TypeScript, unit-tested in __tests__/pooled.test.ts.

import { median, NONE, scoreTrials, wilson, type TestSign, type TrialKind, type TrialResult } from './accuracy';
import { calibrate, decideSet, FALSE_YES_LEVELS, noneScore, predictionSet } from './conformal';
import { classify, type Template } from './recognizer';

// ───────────── session metadata (also used when a session is downloaded) ─────────────

export type InputType = 'hand camera' | 'glove' | 'eyes' | 'unknown';

/** The app's input kinds (profiles.ts InputKind) in the words used in the files. */
export function inputTypeOf(kind: string | null | undefined): InputType {
  if (kind === 'hand' || kind === 'hand camera') return 'hand camera';
  if (kind === 'glove') return 'glove';
  if (kind === 'face' || kind === 'eyes') return 'eyes';
  return 'unknown';
}

/** Older files only say "the hand camera" etc. */
function inputTypeFromText(text: unknown): InputType {
  if (typeof text !== 'string') return 'unknown';
  if (/hand camera/i.test(text)) return 'hand camera';
  if (/glove/i.test(text)) return 'glove';
  if (/face camera|eyes|gaze/i.test(text)) return 'eyes';
  return 'unknown';
}

/** A coarse device label from a user-agent string, e.g. "Chrome 131 on Windows". No full UA is kept. */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return 'unknown device';
  const v = (re: RegExp) => ua.match(re)?.[1];
  let browser = 'Browser';
  let ver: string | undefined;
  if ((ver = v(/Edg(?:A|iOS)?\/(\d+)/))) browser = 'Edge';
  else if ((ver = v(/(?:OPR|Opera)\/(\d+)/))) browser = 'Opera';
  else if ((ver = v(/SamsungBrowser\/(\d+)/))) browser = 'Samsung Internet';
  else if ((ver = v(/(?:Firefox|FxiOS)\/(\d+)/))) browser = 'Firefox';
  else if ((ver = v(/(?:Chrome|CriOS)\/(\d+)/))) browser = 'Chrome';
  else if (/Safari\//.test(ua) && (ver = v(/Version\/(\d+)/))) browser = 'Safari';
  let os = 'unknown OS';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  return `${browser}${ver ? ` ${ver}` : ''} on ${os}`;
}

export const DEFAULT_TESTER = 'Tester 1';
export const MAX_LABEL = 40;

/** A tester label: trimmed, single spaces, at most 40 characters. Empty when nothing usable. */
export function cleanLabel(s: unknown): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) : '';
}

// ───────────── reading and checking files ─────────────

export interface PoolTrial extends TrialResult {
  /** Conformal nonconformity score per taught sign (0 = perfect, 1 = at the edge), if recorded. */
  scores?: Record<string, number>;
  /** What the old reject rule accepted for this movement, if recorded. */
  ruleId?: string | null;
}

export interface PoolSession {
  file: string;
  tester: string;
  /** Lower-case tester label: the same person across files. */
  testerKey: string;
  startedAt: string;
  date: string;
  input: InputType;
  condition: string;
  device: string;
  appVersion: string;
  strictness: number | null;
  signs: TestSign[];
  trials: PoolTrial[];
}

export type ParseResult = { ok: true; session: PoolSession } | { ok: false; file: string; reason: string };

const KINDS: TrialKind[] = ['sign', 'rest', 'junk'];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strOrNull = (v: unknown) => v === null || typeof v === 'string';
const numOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v));

function trialProblem(t: unknown): string | null {
  if (!isObj(t)) return 'not an object';
  if (!KINDS.includes(t.kind as TrialKind)) return 'unknown kind';
  if (!strOrNull(t.prompted) || !strOrNull(t.recognised)) return 'bad prompted / recognised';
  if (t.kind === 'sign' && typeof t.prompted !== 'string') return 'sign turn without a prompted sign';
  if (!Array.isArray(t.candidates) || !t.candidates.every((c) => typeof c === 'string')) return 'bad candidates';
  if (!numOrNull(t.ms) || (typeof t.ms === 'number' && t.ms < 0)) return 'bad time';
  if (t.skipped !== undefined && typeof t.skipped !== 'boolean') return 'bad skipped flag';
  if (t.scores !== undefined && t.scores !== null) {
    if (!isObj(t.scores) || !Object.values(t.scores).every((x) => typeof x === 'number' && Number.isFinite(x))) return 'bad conformal scores';
  }
  if (t.ruleId !== undefined && !strOrNull(t.ruleId)) return 'bad rule answer';
  return null;
}

/** Check one downloaded session and keep only what pooling needs (tester label, no other personal data). */
export function parseSession(raw: unknown, file: string): ParseResult {
  const bad = (reason: string): ParseResult => ({ ok: false, file, reason });
  if (!isObj(raw)) return bad('not a GestureTalk accuracy file');
  if ('gesturetalkAccuracyPooled' in raw) return bad('already a pooled result, not a session');
  if (raw.gesturetalkAccuracy !== 1) return bad('not a GestureTalk accuracy file');
  if (raw.simulated === true) return bad('simulated run (demo glove), not a real person');
  if (raw.people !== undefined && raw.people !== 1) return bad('more than one person in one session');
  const tester = cleanLabel(raw.tester);
  if (!tester) return bad('no tester label (download it again from the updated app, or add "tester": "Tester 2")');
  if (typeof raw.startedAt !== 'string' || Number.isNaN(Date.parse(raw.startedAt))) return bad('missing or bad start time');
  if (!Array.isArray(raw.signs) || !raw.signs.every((s) => isObj(s) && typeof s.id === 'string' && typeof s.label === 'string')) return bad('bad sign list');
  if (!Array.isArray(raw.trials) || raw.trials.length === 0) return bad('no trials');
  for (let i = 0; i < raw.trials.length; i++) {
    const p = trialProblem(raw.trials[i]);
    if (p) return bad(`trial ${i + 1}: ${p}`);
  }
  const trials: PoolTrial[] = (raw.trials as Record<string, unknown>[]).map((t) => {
    const out: PoolTrial = {
      kind: t.kind as TrialKind,
      prompted: (t.prompted as string | null) ?? null,
      recognised: (t.recognised as string | null) ?? null,
      candidates: t.candidates as string[],
      closeness: null,
      ms: (t.ms as number | null) ?? null,
      skipped: t.skipped === true,
    };
    if (isObj(t.scores) && Object.keys(t.scores).length) out.scores = { ...(t.scores as Record<string, number>) };
    if (t.ruleId !== undefined) out.ruleId = t.ruleId as string | null;
    return out;
  });
  if (!trials.some((t) => !t.skipped)) return bad('every trial was skipped');
  const signs = (raw.signs as TestSign[]).map((s) => ({ id: s.id, label: s.label }));
  const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : raw.startedAt.slice(0, 10);
  return {
    ok: true,
    session: {
      file,
      tester,
      testerKey: tester.toLowerCase(),
      startedAt: raw.startedAt,
      date,
      input: raw.inputType !== undefined ? inputTypeOf(raw.inputType as string) : inputTypeFromText(raw.input),
      condition: cleanLabel(raw.condition) || 'not stated',
      device: cleanLabel(raw.device) || 'unknown device',
      appVersion: cleanLabel(raw.appVersion) || 'unknown',
      strictness: typeof raw.strictness === 'number' ? raw.strictness : null,
      signs,
      trials,
    },
  };
}

const fingerprint = (s: PoolSession) => JSON.stringify(s.trials.map((t) => [t.kind, t.prompted, t.recognised, t.ms, t.skipped]));

export interface Checked {
  sessions: PoolSession[];
  rejected: { file: string; reason: string }[];
}

/** Parse every file and drop malformed ones and duplicates (same start time, or the same trials). */
export function checkSessions(files: { name: string; data: unknown }[]): Checked {
  const sessions: PoolSession[] = [];
  const rejected: Checked['rejected'] = [];
  for (const f of files) {
    const r = parseSession(f.data, f.name);
    if (!r.ok) {
      rejected.push({ file: r.file, reason: r.reason });
      continue;
    }
    const s = r.session;
    const twin = sessions.find((o) => o.startedAt === s.startedAt || fingerprint(o) === fingerprint(s));
    if (twin) {
      rejected.push({ file: s.file, reason: `duplicate of ${twin.file}` });
      continue;
    }
    sessions.push(s);
  }
  return { sessions, rejected };
}

// ───────────── pooling ─────────────

/** A count with its share and 95% Wilson range. */
export interface Rate {
  k: number;
  n: number;
  rate: number | null;
  low: number | null;
  high: number | null;
}

export function rateOf(k: number, n: number): Rate {
  const w = wilson(k, n);
  return { k, n, rate: n ? k / n : null, low: w ? w[0] : null, high: w ? w[1] : null };
}

export interface Spread {
  /** People with at least one turn of this kind. */
  people: number;
  min: number | null;
  median: number | null;
  max: number | null;
  /** Tester with the lowest / highest value. */
  lowest: string | null;
  highest: string | null;
}

function spreadOf(rows: { tester: string; value: number | null }[]): Spread {
  const ok = rows.filter((r): r is { tester: string; value: number } => r.value !== null);
  if (!ok.length) return { people: 0, min: null, median: null, max: null, lowest: null, highest: null };
  const sorted = [...ok].sort((a, b) => a.value - b.value);
  return {
    people: ok.length,
    min: sorted[0].value,
    median: median(ok.map((r) => r.value)),
    max: sorted[sorted.length - 1].value,
    lowest: sorted[0].tester,
    highest: sorted[sorted.length - 1].tester,
  };
}

export interface GroupScore {
  /** Tester label, condition or input type. */
  name: string;
  sessions: number;
  signTries: number;
  top1: Rate;
  top3: Rate;
  nonSign: Rate;
  medianMs: number | null;
}

export interface SignRow {
  key: string;
  label: string;
  /** People who tried this sign. */
  people: number;
  top1: Rate;
}

export interface Overall {
  signTries: number;
  top1: Rate;
  top3: Rate;
  wrongSign: number;
  missed: number;
  /** Non-sign turns wrongly accepted as a sign (rest and junk together). */
  nonSign: Rate;
  rest: Rate;
  junk: Rate;
  medianMs: number | null;
  skipped: number;
}

export interface LopoFold {
  tester: string;
  /** Calibration examples from the other people. */
  calSign: number;
  calNone: number;
  ready: boolean;
  noneReady: boolean;
  signTurns: number;
  nonSignTurns: number;
  /** Sign turns whose prediction set held the prompted sign. */
  covered: number;
  /** Turns where a wrong sign was added, or a sign was added on a non-sign. */
  falseYes: number;
  wrongAdds: number;
  nonSignAdds: number;
  /** Turns the app would have added alone / asked "did you mean" / refused. */
  accepts: number;
  confirms: number;
  refused: number;
}

export interface LopoResult {
  alpha: number;
  /** People with usable conformal turns. */
  people: number;
  /** Folds with enough calibration from the others (the rest are listed, not counted). */
  folds: LopoFold[];
  notReady: string[];
  /** Over sign turns of the counted folds. Target: at least 1 − α. */
  coverage: Rate;
  /** Over all turns of the counted folds. Target: at most α. */
  falseYes: Rate;
  wrongSignAdded: Rate;
  nonSignAdded: Rate;
  /** Coverage per held-out person: lowest / median / highest. */
  coverageSpread: Spread;
}

export interface Pooled {
  gesturetalkAccuracyPooled: 1;
  createdAt: string;
  files: { used: string[]; rejected: { file: string; reason: string }[] };
  people: number;
  sessions: { file: string; tester: string; date: string; input: InputType; condition: string; device: string; appVersion: string; trials: number }[];
  overall: Overall;
  /** Per-person spread so one good tester cannot hide the others. */
  spread: { top1: Spread; nonSign: Spread };
  perPerson: GroupScore[];
  perSign: SignRow[];
  byCondition: GroupScore[];
  byInput: GroupScore[];
  confusion: { rows: string[]; cols: string[]; labels: Record<string, string>; counts: number[][] };
  /** Leave-one-person-out check of the false-yes limit; null when sessions carry no conformal scores. */
  conformal: LopoResult[] | null;
  notes: string[];
  summary: string;
}

/** A pooled sign key: built-in signs by id, taught signs by their word (ids differ per person). */
function signKey(id: string, labels: Map<string, string>): string {
  if (id.startsWith('builtin:')) return id;
  const label = labels.get(id);
  return label ? `sign:${label.trim().toLowerCase()}` : `id:${id}`;
}

/** The session's trials with sign ids turned into pooled keys. */
function keyedTrials(s: PoolSession, labelOf: Map<string, string>): PoolTrial[] {
  const labels = new Map(s.signs.map((x) => [x.id, x.label]));
  for (const x of s.signs) {
    const k = signKey(x.id, labels);
    if (!labelOf.has(k)) labelOf.set(k, x.label.trim() || x.id);
  }
  const key = (id: string | null) => (id === null ? null : signKey(id, labels));
  return s.trials.map((t) => {
    const out: PoolTrial = { ...t, prompted: key(t.prompted), recognised: key(t.recognised), candidates: t.candidates.map((c) => signKey(c, labels)) };
    if (t.scores) out.scores = Object.fromEntries(Object.entries(t.scores).map(([id, v]) => [signKey(id, labels), v]));
    if (t.ruleId !== undefined) out.ruleId = key(t.ruleId);
    return out;
  });
}

function groupScore(name: string, sessions: number, trials: PoolTrial[]): GroupScore {
  const m = scoreTrials(trials, []);
  return { name, sessions, signTries: m.signTrials, top1: rateOf(m.correct, m.signTrials), top3: rateOf(m.top3Hits, m.signTrials), nonSign: rateOf(m.falseAccepts, m.nonSignTrials), medianMs: m.medianMs };
}

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}

/** Turns usable for the conformal check: not skipped, with scores, and (for signs) a score for the prompted sign. */
function conformalTurns(trials: PoolTrial[]): PoolTrial[] {
  return trials.filter((t) => !t.skipped && t.scores && (t.kind !== 'sign' || (t.prompted !== null && t.prompted in t.scores)));
}

/**
 * Leave-one-person-out: for each person, calibrate the false-yes limit on everyone else's
 * turns (sign turns: score of the prompted sign; non-sign turns: the "not a sign" score),
 * then judge that person's turns with the same rules the app uses (conformal.ts decideSet).
 */
export function leaveOnePersonOut(people: { tester: string; trials: PoolTrial[] }[], alpha: number): LopoResult | null {
  const usable = people.map((p) => ({ tester: p.tester, turns: conformalTurns(p.trials) })).filter((p) => p.turns.length > 0);
  if (usable.length < 2) return null;
  const folds: LopoFold[] = [];
  const notReady: string[] = [];
  for (const held of usable) {
    const others = usable.filter((p) => p !== held).flatMap((p) => p.turns);
    const cal = {
      sign: others.filter((t) => t.kind === 'sign').map((t) => t.scores![t.prompted!]),
      none: others.filter((t) => t.kind !== 'sign').map((t) => noneScore(t.scores!)),
    };
    const c = calibrate(cal, alpha);
    const f: LopoFold = {
      tester: held.tester, calSign: c.nSign, calNone: c.nNone, ready: c.ready, noneReady: c.noneReady,
      signTurns: 0, nonSignTurns: 0, covered: 0, falseYes: 0, wrongAdds: 0, nonSignAdds: 0, accepts: 0, confirms: 0, refused: 0,
    };
    if (!c.ready) {
      notReady.push(held.tester);
      folds.push(f);
      continue;
    }
    for (const t of held.turns) {
      const set = predictionSet(t.scores!, c);
      const d = decideSet(set, t.ruleId ?? null);
      if (d.kind === 'accept') f.accepts++;
      else if (d.kind === 'confirm') f.confirms++;
      else f.refused++;
      if (t.kind === 'sign') {
        f.signTurns++;
        if (set.signs.includes(t.prompted!)) f.covered++;
        if (d.kind === 'accept' && d.id !== t.prompted) f.wrongAdds++;
      } else {
        f.nonSignTurns++;
        if (d.kind === 'accept') f.nonSignAdds++;
      }
    }
    f.falseYes = f.wrongAdds + f.nonSignAdds;
    folds.push(f);
  }
  const counted = folds.filter((f) => f.ready);
  const sum = (g: (f: LopoFold) => number) => counted.reduce((a, f) => a + g(f), 0);
  return {
    alpha,
    people: usable.length,
    folds,
    notReady,
    coverage: rateOf(sum((f) => f.covered), sum((f) => f.signTurns)),
    falseYes: rateOf(sum((f) => f.falseYes), sum((f) => f.signTurns + f.nonSignTurns)),
    wrongSignAdded: rateOf(sum((f) => f.wrongAdds), sum((f) => f.signTurns)),
    nonSignAdded: rateOf(sum((f) => f.nonSignAdds), sum((f) => f.nonSignTurns)),
    coverageSpread: spreadOf(counted.map((f) => ({ tester: f.tester, value: f.signTurns ? f.covered / f.signTurns : null }))),
  };
}

const ALPHAS = FALSE_YES_LEVELS.filter((a) => a > 0);

/** Pool checked sessions into one result. `now` is the creation time (kept out for tests). */
export function poolSessions(checked: Checked, now: Date = new Date()): Pooled {
  const { sessions, rejected } = checked;
  const labelOf = new Map<string, string>();
  const keyed = sessions.map((s) => ({ s, trials: keyedTrials(s, labelOf) }));
  const all = keyed.flatMap((k) => k.trials);

  // Pooled sign list in first-seen order, so per-sign rows follow the tests.
  const signs: TestSign[] = [...labelOf].map(([id, label]) => ({ id, label }));
  const m = scoreTrials(all, signs);
  const done = all.filter((t) => !t.skipped);
  const rest = done.filter((t) => t.kind === 'rest');
  const junk = done.filter((t) => t.kind === 'junk');
  const accepted = (ts: PoolTrial[]) => ts.filter((t) => t.recognised !== null).length;

  const byPerson = groupBy(keyed, (k) => k.s.testerKey);
  const perPerson = [...byPerson.values()].map((g) => groupScore(g[0].s.tester, g.length, g.flatMap((k) => k.trials)));
  const byCondition = [...groupBy(keyed, (k) => k.s.condition.toLowerCase()).values()].map((g) => groupScore(g[0].s.condition, g.length, g.flatMap((k) => k.trials)));
  const byInput = [...groupBy(keyed, (k) => k.s.input).values()].map((g) => groupScore(g[0].s.input, g.length, g.flatMap((k) => k.trials)));

  const perSign: SignRow[] = m.perSign.map((p) => ({
    key: p.id,
    label: p.label,
    people: [...byPerson.values()].filter((g) => g.some((k) => k.trials.some((t) => !t.skipped && t.kind === 'sign' && t.prompted === p.id))).length,
    top1: rateOf(p.correct, p.tries),
  })).filter((r) => r.top1.n > 0);

  const peopleTrials = [...byPerson.values()].map((g) => ({ tester: g[0].s.tester, trials: g.flatMap((k) => k.trials) }));
  const hasScores = all.some((t) => t.scores);
  const conformal = hasScores ? ALPHAS.flatMap((a) => leaveOnePersonOut(peopleTrials, a) ?? []) : null;

  const labels: Record<string, string> = Object.fromEntries([...labelOf, ['rest', 'Resting'], ['junk', 'Random movement'], [NONE, 'Not sure / nothing']]);
  for (const id of m.confusion.cols) if (!(id in labels)) labels[id] = id.replace(/^(id:|builtin:)/, '');

  const notes = [
    'Every number comes from the trials in the files listed; nothing is estimated.',
    'The 95% ranges treat every try as independent. Tries from the same person are not, so with few people the person spread matters more than the range.',
    'Healthy team members, not patients; not a clinical validation.',
  ];
  if (hasScores && conformal && !conformal.length) notes.push('Conformal check needs conformal scores from at least two people.');

  const p: Pooled = {
    gesturetalkAccuracyPooled: 1,
    createdAt: now.toISOString(),
    files: { used: sessions.map((s) => s.file), rejected },
    people: byPerson.size,
    sessions: sessions.map((s) => ({ file: s.file, tester: s.tester, date: s.date, input: s.input, condition: s.condition, device: s.device, appVersion: s.appVersion, trials: s.trials.length })),
    overall: {
      signTries: m.signTrials,
      top1: rateOf(m.correct, m.signTrials),
      top3: rateOf(m.top3Hits, m.signTrials),
      wrongSign: m.wrong,
      missed: m.missed,
      nonSign: rateOf(m.falseAccepts, m.nonSignTrials),
      rest: rateOf(accepted(rest), rest.length),
      junk: rateOf(accepted(junk), junk.length),
      medianMs: m.medianMs,
      skipped: m.skipped,
    },
    spread: {
      top1: spreadOf(perPerson.map((g) => ({ tester: g.name, value: g.top1.rate }))),
      nonSign: spreadOf(perPerson.map((g) => ({ tester: g.name, value: g.nonSign.rate }))),
    },
    perPerson,
    perSign,
    byCondition,
    byInput,
    confusion: { rows: m.confusion.rows, cols: m.confusion.cols, labels, counts: m.confusion.counts },
    conformal,
    notes,
    summary: '',
  };
  p.summary = pooledSummary(p);
  return p;
}

/** Check and pool in one step. */
export function poolFiles(files: { name: string; data: unknown }[], now?: Date): Pooled {
  return poolSessions(checkSessions(files), now);
}

// ───────────── words ─────────────

export const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
export const rangeText = (r: Rate) => (r.low === null || r.high === null ? '' : `${pct(r.low)}–${pct(r.high)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** A plain block to quote. Always states people, sessions and tries. */
export function pooledSummary(p: Pooled): string {
  const o = p.overall;
  if (!p.sessions.length) return 'No usable sessions.';
  const inputs = list([...new Set(p.sessions.map((s) => s.input))]);
  const lines: string[] = [];
  let head = `Tested on ${plural(p.people, 'person', 'people')} (${plural(p.sessions.length, 'session')}, ${inputs}): `;
  head += o.signTries
    ? `${o.top1.k} of ${o.signTries} sign tries recognised correctly (${pct(o.top1.rate)}; 95% range ${rangeText(o.top1)}).`
    : 'no sign tries completed.';
  lines.push(head);
  const s = p.spread.top1;
  if (s.people > 1) lines.push(`Per person: lowest ${pct(s.min)}, median ${pct(s.median)}, highest ${pct(s.max)}.`);
  if (o.signTries) lines.push(`Right sign in the top 3: ${o.top3.k} of ${o.signTries} (${pct(o.top3.rate)}).`);
  if (o.nonSign.n) {
    lines.push(`Non-signs wrongly accepted: ${o.nonSign.k} of ${o.nonSign.n} (${pct(o.nonSign.rate)}; resting ${o.rest.k}/${o.rest.n}, random movement ${o.junk.k}/${o.junk.n}).`);
  }
  if (o.medianMs !== null) lines.push(`Median ${(o.medianMs / 1000).toFixed(1)} s from prompt to a correct recognition.`);
  const c = p.conformal?.find((r) => Math.abs(r.alpha - 0.05) < 1e-9 && r.folds.some((f) => f.ready));
  if (c) {
    lines.push(
      `False-yes limit 5%, calibrated on the other people and tested on each held-out person: right sign in the set ${c.coverage.k} of ${c.coverage.n} (${pct(c.coverage.rate)}), false yes ${c.falseYes.k} of ${c.falseYes.n} (${pct(c.falseYes.rate)}).`,
    );
  }
  lines.push('Healthy team members, not patients.');
  return lines.join(' ');
}

const ms = (x: number | null) => (x === null ? '–' : `${(x / 1000).toFixed(1)} s`);
const cell = (r: Rate) => (r.n ? `${r.k}/${r.n} · ${pct(r.rate)} (${rangeText(r)})` : '–');

/** A short markdown report for the command line and the README. */
export function pooledMarkdown(p: Pooled): string {
  const out: string[] = ['## Team accuracy (pooled)', '', p.summary, ''];
  out.push(`Files used: ${p.files.used.length}; rejected: ${p.files.rejected.length}.`);
  for (const r of p.files.rejected) out.push(`- rejected ${r.file}: ${r.reason}`);
  out.push('', '| Person | Sessions | Sign tries | Top-1 (95% range) | Top-3 | Non-signs accepted | Median time |', '|---|---|---|---|---|---|---|');
  for (const g of p.perPerson) out.push(`| ${g.name} | ${g.sessions} | ${g.signTries} | ${cell(g.top1)} | ${cell(g.top3)} | ${cell(g.nonSign)} | ${ms(g.medianMs)} |`);
  if (p.byCondition.length > 1) {
    out.push('', '| Condition | Sessions | Top-1 (95% range) | Non-signs accepted |', '|---|---|---|---|');
    for (const g of p.byCondition) out.push(`| ${g.name} | ${g.sessions} | ${cell(g.top1)} | ${cell(g.nonSign)} |`);
  }
  out.push('', '| Sign | People | Top-1 (95% range) |', '|---|---|---|');
  for (const s of p.perSign) out.push(`| ${s.label} | ${s.people} | ${cell(s.top1)} |`);
  if (p.conformal?.length) {
    out.push('', 'False-yes limit, leave one person out (calibrate on the others, test on the held-out person):', '', '| Limit | People tested | Right sign in set (target ≥ 1−α) | False yes (target ≤ α) |', '|---|---|---|---|');
    for (const c of p.conformal) {
      const tested = c.folds.filter((f) => f.ready).length;
      out.push(`| ${Math.round(c.alpha * 100)}% | ${tested} of ${c.people}${c.notReady.length ? ` (too little calibration: ${c.notReady.join(', ')})` : ''} | ${cell(c.coverage)} | ${cell(c.falseYes)} |`);
    }
  }
  out.push('', ...p.notes.map((n) => `- ${n}`));
  return out.join('\n');
}

// ───────────── adding conformal scores to a session before download ─────────────

/**
 * Per-trial conformal scores (strictness-free, as conformal.ts uses them) and the old
 * rule's answer at the session's strictness, for turns with a movement and taught signs.
 * Scores are rounded to 4 decimals; the movement itself is not kept.
 */
export function attachScores(results: TrialResult[], templates: Template[], strictness = 1): TrialResult[] {
  const list = templates.filter((t) => t.samples.length > 0);
  if (!list.length) return results;
  return results.map((r) => {
    if (r.skipped || !r.seq) return r;
    const m = classify(r.seq, list, strictness);
    if (!m.scores) return r;
    const scores = Object.fromEntries(Object.entries(m.scores).map(([id, v]) => [id, Math.round(v * 1e4) / 1e4]));
    return { ...r, scores, ruleId: m.id };
  });
}
