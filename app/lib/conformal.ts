// A false-yes limit with a statistical guarantee: split conformal prediction on top of
// the personal recogniser (recognizer.ts).
//
// Every sign the person makes gets a nonconformity score per taught sign: its DTW
// distance divided by that sign's reject limit at normal strictness (0 = perfect match,
// 1 = at the edge). Held-out examples whose true sign is known give a calibration set
// of scores; the (n+1)-corrected quantile q of those scores turns any new movement into
// a prediction set, the signs whose score is ≤ q. If calibration and new signs are
// exchangeable (made the same way), the sign the person meant is in the set with
// probability ≥ 1 − α. The app only adds a sign on its own when the set is exactly that
// one sign, so a wrong sign is added at most α of the time.
//
// Non-signs (random movements, a hand drifting) get a separate, Mondrian-style group:
// the score for "not a sign" is −(smallest sign score), calibrated on accuracy-test
// "random movement" turns. With enough of those, a non-sign is accepted at most α of the
// time too, whatever the mix of signs and non-signs. Without them only the sign side is
// guaranteed, and a lone sign must also pass the old reject rule to be added.
//
// Rules: one sign in the set → add it; two or three → "did you mean" with those; none,
// or more than three → refuse. The guarantee is on average over signs and over time,
// not for each sign separately, and it holds only while new signs are made like the
// calibration examples (learned-from-use samples and a changing condition can weaken it).
//
// Pure TypeScript, unit-tested in __tests__/conformal.test.ts.

import { classify, dtw, limitFromSpread, type Seq, type Template } from './recognizer';
import { load, save } from './storage';

/** False-yes limits offered in Settings (0 = off). */
export const FALSE_YES_LEVELS = [0, 0.1, 0.05, 0.02] as const;
export type FalseYes = (typeof FALSE_YES_LEVELS)[number];
export const DEFAULT_FALSE_YES: FalseYes = 0.05;
export const isFalseYes = (v: unknown): v is FalseYes => FALSE_YES_LEVELS.includes(v as FalseYes);

/** Largest set shown as "did you mean"; bigger sets are refused. */
export const MAX_CONFIRM = 3;

const EPS = 1e-9;

/**
 * Smallest calibration size n for which the corrected quantile is finite, i.e. the
 * guarantee says something: n ≥ 1/α − 1 (19 examples for 5%, 9 for 10%, 49 for 2%).
 */
export function minCalibration(alpha: number): number {
  return Math.max(0, Math.ceil(1 / alpha - 1 - EPS));
}

/**
 * Split-conformal quantile with the finite-sample correction: the ⌈(n+1)(1−α)⌉-th
 * smallest score. Infinity when that rank is past n (calibration too small for α).
 */
export function conformalQuantile(scores: number[], alpha: number): number {
  const n = scores.length;
  const k = Math.ceil((n + 1) * (1 - alpha) - EPS);
  if (k > n) return Infinity;
  if (k < 1) return -Infinity;
  return [...scores].sort((a, b) => a - b)[k - 1];
}

/** Score for "this was not a sign": high when some taught sign is close. */
export function noneScore(scores: Record<string, number>): number {
  const v = Object.values(scores);
  return v.length ? -Math.min(...v) : -Infinity;
}

/** Per-sign scores of a movement against the taught signs. */
export function scoresOf(seg: Seq, templates: Template[]): Record<string, number> {
  const list = templates.filter((t) => t.samples.length > 0);
  return list.length ? (classify(seg, list).scores ?? {}) : {};
}

/**
 * Leave-one-out calibration from the taught samples: each sample's score against its
 * own sign with that sample left out (limit recomputed without it). Pairwise distances
 * are computed once per sign. Slightly conservative: live signs are matched against all
 * samples, so they tend to score a little lower than these.
 */
export function looScores(templates: Template[]): number[] {
  const out: number[] = [];
  for (const t of templates) {
    const n = t.samples.length;
    if (n < 2) continue;
    const d = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    let total = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        d[i][j] = d[j][i] = dtw(t.samples[i], t.samples[j]);
        total += d[i][j];
      }
    for (let i = 0; i < n; i++) {
      let near = Infinity;
      let row = 0;
      for (let j = 0; j < n; j++)
        if (j !== i) {
          near = Math.min(near, d[i][j]);
          row += d[i][j];
        }
      const pairs = ((n - 1) * (n - 2)) / 2;
      const limit = limitFromSpread(pairs > 0 ? (total - row) / pairs : null);
      out.push(near / limit);
    }
  }
  return out;
}

/** An accuracy-test turn kept for calibration: what was asked and the movement seen. */
export interface CalTrial {
  kind: 'sign' | 'rest' | 'junk';
  prompted: string | null;
  /** The movement, resampled (recognizer.resample). */
  seq: Seq;
}

export interface ScoredTrial {
  group: 'sign' | 'none';
  score: number;
}

/** A trial's calibration score, or null when it can't be used (e.g. a built-in sign). */
export function scoreTrial(t: CalTrial, templates: Template[], scores = scoresOf(t.seq, templates)): ScoredTrial | null {
  if (t.kind === 'sign') {
    const s = t.prompted ? scores[t.prompted] : undefined;
    return s === undefined ? null : { group: 'sign', score: s };
  }
  return Object.keys(scores).length ? { group: 'none', score: noneScore(scores) } : null;
}

export interface CalibrationSet {
  sign: number[];
  none: number[];
}

export function buildCalibration(templates: Template[], trials: CalTrial[] = []): CalibrationSet {
  const cal: CalibrationSet = { sign: looScores(templates), none: [] };
  for (const t of trials) {
    const s = scoreTrial(t, templates);
    if (s) cal[s.group].push(s.score);
  }
  return cal;
}

export interface Conformal {
  alpha: number;
  qSign: number;
  qNone: number;
  /** Calibration examples of real signs / of non-signs. */
  nSign: number;
  nNone: number;
  /** Examples needed for the guarantee at this α. */
  needed: number;
  /** Enough sign examples: the false-yes guarantee for taught signs holds. */
  ready: boolean;
  /** Enough non-sign examples: non-signs are covered by the guarantee too. */
  noneReady: boolean;
}

export function calibrate(cal: CalibrationSet, alpha: number): Conformal {
  const needed = minCalibration(alpha);
  const qSign = conformalQuantile(cal.sign, alpha);
  const qNone = conformalQuantile(cal.none, alpha);
  return {
    alpha,
    qSign,
    qNone,
    nSign: cal.sign.length,
    nNone: cal.none.length,
    needed,
    ready: Number.isFinite(qSign),
    noneReady: Number.isFinite(qNone),
  };
}

export interface PredictionSet {
  /** Signs in the set, best first. */
  signs: string[];
  /** "Not a sign" is in the set; null when non-signs aren't calibrated. */
  none: boolean | null;
}

export function predictionSet(scores: Record<string, number>, c: Conformal): PredictionSet {
  const signs = Object.entries(scores)
    .filter(([, s]) => s <= c.qSign)
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id);
  return { signs, none: c.noneReady ? noneScore(scores) <= c.qNone : null };
}

export type Decision =
  | { kind: 'accept'; id: string }
  | { kind: 'confirm'; ids: string[] }
  | { kind: 'refuse'; why: 'empty' | 'too-many' };

/**
 * One sign → accept; 2–3 → "did you mean"; none or more than 3 → refuse. A lone sign
 * with "not a sign" also plausible is a confirm. When non-signs aren't calibrated, a lone
 * sign is only accepted if the old reject rule (`oldAccept`) agrees, else confirmed:
 * that only ever turns adds into questions, so the sign guarantee still holds.
 */
export function decideSet(set: PredictionSet, oldAccept: string | null = null): Decision {
  const n = set.signs.length;
  if (n === 0) return { kind: 'refuse', why: 'empty' };
  if (n > MAX_CONFIRM) return { kind: 'refuse', why: 'too-many' };
  if (n === 1) {
    const id = set.signs[0];
    if (set.none === false || (set.none === null && oldAccept === id)) return { kind: 'accept', id };
  }
  return { kind: 'confirm', ids: set.signs };
}

const pct = (a: number) => `${Math.round(a * 1000) / 10}%`;

/** The guarantee in plain words, or why there isn't one yet. */
export function guaranteeText(c: Conformal): string {
  if (!c.ready) {
    return `Not enough examples yet for a ${pct(c.alpha)} false-yes guarantee: needs ${c.needed}, has ${c.nSign}. Teach more samples or run the accuracy test.`;
  }
  let t = `At most ${pct(c.alpha)} false yes, guaranteed on ${c.nSign} calibration examples`;
  t += c.noneReady
    ? `; non-sign movements accepted at most ${pct(c.alpha)} too, on ${c.nNone} examples.`
    : `. Non-sign movements are not covered yet (needs ${c.needed} random-movement turns from the accuracy test, has ${c.nNone}).`;
  return `${t} Holds on average while signs are made like the examples.`;
}

// ───────────── accuracy test: conformal vs the old rule ─────────────

export interface RuleTally {
  /** Taught-sign turns where a different sign was added. */
  wrong: number;
  /** Non-sign turns where a sign was added. */
  falseAccepts: number;
  /** Sign turns added correctly. */
  correct: number;
}

export interface Comparison {
  alpha: number;
  /** Turns with a movement and a known answer (taught sign or non-sign). */
  signTrials: number;
  nonSignTrials: number;
  old: RuleTally;
  conformal: RuleTally & {
    /** Turns that would have asked "did you mean", and how many of those listed the right sign. */
    confirms: number;
    confirmHits: number;
    refused: number;
  };
  /** Share of sign turns whose set held the prompted sign. */
  coverage: number | null;
  /** Share of non-sign turns whose set held "not a sign" (only when non-signs were calibrated). */
  noneCoverage: number | null;
  /** Smallest calibration used for any turn (taught samples + the other turns). */
  nSign: number;
  nNone: number;
  /** Every turn had enough calibration for the guarantee. */
  ready: boolean;
}

/**
 * Re-decides each accuracy-test turn under both rules. Each turn is judged with a
 * calibration that leaves that turn out (taught samples + all other turns), so it never
 * grades itself.
 */
export function compareRules(trials: CalTrial[], templates: Template[], alpha: number, strictness = 1): Comparison {
  const loo = looScores(templates);
  const list = templates.filter((t) => t.samples.length > 0);
  const rows = trials.flatMap((t) => {
    if (!list.length) return [];
    const m = classify(t.seq, list, strictness);
    const scored = scoreTrial(t, list, m.scores ?? {});
    return scored ? [{ t, m, scored }] : [];
  });
  const old: RuleTally = { wrong: 0, falseAccepts: 0, correct: 0 };
  const conf = { wrong: 0, falseAccepts: 0, correct: 0, confirms: 0, confirmHits: 0, refused: 0 };
  let covered = 0, noneCovered = 0, noneJudged = 0, signTrials = 0, nonSignTrials = 0;
  let ready = rows.length > 0, nSign = Infinity, nNone = Infinity;
  rows.forEach(({ t, m }, i) => {
    const others = rows.filter((_, k) => k !== i).map((r) => r.scored);
    const cal: CalibrationSet = { sign: [...loo, ...others.filter((s) => s.group === 'sign').map((s) => s.score)], none: others.filter((s) => s.group === 'none').map((s) => s.score) };
    const c = calibrate(cal, alpha);
    nSign = Math.min(nSign, c.nSign);
    nNone = Math.min(nNone, c.nNone);
    if (!c.ready) ready = false;
    const set = predictionSet(m.scores ?? {}, c);
    const d = decideSet(set, m.id);
    if (t.kind === 'sign') {
      signTrials++;
      if (set.signs.includes(t.prompted!)) covered++;
      if (m.id === t.prompted) old.correct++;
      else if (m.id) old.wrong++;
      if (d.kind === 'accept') {
        if (d.id === t.prompted) conf.correct++;
        else conf.wrong++;
      }
    } else {
      nonSignTrials++;
      if (set.none !== null) {
        noneJudged++;
        if (set.none) noneCovered++;
      }
      if (m.id) old.falseAccepts++;
      if (d.kind === 'accept') conf.falseAccepts++;
    }
    if (d.kind === 'confirm') {
      conf.confirms++;
      if (t.kind === 'sign' && d.ids.includes(t.prompted!)) conf.confirmHits++;
    } else if (d.kind === 'refuse') conf.refused++;
  });
  return {
    alpha,
    signTrials,
    nonSignTrials,
    old,
    conformal: conf,
    coverage: signTrials ? covered / signTrials : null,
    noneCoverage: noneJudged ? noneCovered / noneJudged : null,
    nSign: Number.isFinite(nSign) ? nSign : 0,
    nNone: Number.isFinite(nNone) ? nNone : 0,
    ready,
  };
}

// ───────────── stored accuracy-test turns (per person, this device only) ─────────────

const TRIALS_KEY = 'gt.conformalTrials';
/** Most recent turns kept per person. */
export const MAX_STORED_TRIALS = 150;

const isSeq = (v: unknown): v is Seq => Array.isArray(v) && v.every((r) => Array.isArray(r) && r.every((x) => typeof x === 'number'));
const isCalTrial = (v: unknown): v is CalTrial => {
  const t = v as CalTrial;
  return !!t && (t.kind === 'sign' || t.kind === 'rest' || t.kind === 'junk') && (t.prompted === null || typeof t.prompted === 'string') && isSeq(t.seq);
};
const isStore = (v: unknown): v is Record<string, CalTrial[]> =>
  !!v && typeof v === 'object' && Object.values(v).every((l) => Array.isArray(l) && l.every(isCalTrial));

export function loadCalTrials(profileId: string): CalTrial[] {
  return load(TRIALS_KEY, {}, isStore)[profileId] ?? [];
}

export function addCalTrials(profileId: string, trials: CalTrial[]): void {
  if (!trials.length) return;
  const all = load(TRIALS_KEY, {}, isStore);
  const round = (t: CalTrial): CalTrial => ({ ...t, seq: t.seq.map((r) => r.map((x) => Math.round(x * 1e4) / 1e4)) });
  all[profileId] = [...(all[profileId] ?? []), ...trials.map(round)].slice(-MAX_STORED_TRIALS);
  save(TRIALS_KEY, all);
}
