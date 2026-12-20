// Scoring the built-in sign rules on SYNTHETIC hands (app/lib/synthHand.ts).
//
// Still conditions read one picture per hand with classifyPose; stream conditions feed 2.5 s of
// frames through the app's own BuiltinDetector (hold time, steadiness, re-arming), so a sign
// only counts if the app would really have given it. Everything is seeded and pure; the
// script scripts/benchmark-synth.bench.ts runs it and writes docs/benchmark-synthetic.json.

import { wilson } from './accuracy';
import { BuiltinDetector, BUILTINS, classifyPose, DEFAULT_RULES, type PoseId, type RuleParams } from './builtinSigns';
import type { Point } from './camera';
import { shapePose } from './handShapes';
import { RULE_SEARCH, seeded } from './hagridEval';
import { drawScene, POSES, refuseScene, signScene, streamScene, type Condition, type Frame, type HandBuild, type RefuseKind } from './synthHand';

export interface Item {
  expect: PoseId | null;
  kind: PoseId | RefuseKind;
  pair?: [PoseId, PoseId];
  aspect: number;
  lm?: Point[];
  frames?: Frame[];
}

/** Refusal kinds tried under a condition: a slow change between shapes only makes sense as a stream. */
export const refuseKinds = (c: Condition): RefuseKind[] => (c.tremor ? ['relaxed', 'halfway', 'transition'] : ['relaxed', 'halfway']);

/** The hands of one condition, drawn from a seed: perSign of each shape, perRefuse of each refusal kind. */
export function* makeItems(c: Condition, persons: HandBuild[], seed: number, perSign: number, perRefuse: number): Generator<Item> {
  const r = seeded(seed);
  const person = () => persons[Math.floor(r() * persons.length)];
  const out = (s: ReturnType<typeof signScene>): Item => {
    const base = { expect: s.expect, kind: s.kind, pair: s.pair, aspect: s.view.aspect };
    return c.tremor ? { ...base, frames: streamScene(s, c, r) } : { ...base, lm: drawScene(s, c, r) };
  };
  for (const p of POSES) for (let i = 0; i < perSign; i++) yield out(signScene(r, c, person(), p));
  for (const k of refuseKinds(c)) for (let i = 0; i < perRefuse; i++) yield out(refuseScene(r, c, person(), k));
}

/** What the rules make of one item: the shape given (first one, for a stream), or null. */
export function readItem(it: Item, rules: RuleParams = DEFAULT_RULES): { got: PoseId | null; all: PoseId[] } {
  if (it.lm) {
    const g = classifyPose(it.lm, it.aspect, rules);
    return { got: g, all: g ? [g] : [] };
  }
  const det = new BuiltinDetector(() => BUILTINS, rules);
  const all: PoseId[] = [];
  for (const f of it.frames ?? []) {
    const s = det.push(f.lm, f.t, it.aspect);
    if (s) all.push(s.pose);
  }
  return { got: all[0] ?? null, all };
}

export interface Rate {
  k: number;
  n: number;
  rate: number | null;
  ci95: [number, number] | null;
}
const rate = (k: number, n: number): Rate => ({ k, n, rate: n ? k / n : null, ci95: wilson(k, n) });

export interface SynthReport {
  /** Correct shape, all shapes together. */
  top1: Rate;
  balancedAccuracy: number | null;
  /** A shape read as a different sign: the harmful error. */
  wrongSign: Rate;
  perSign: Record<string, Rate & { wrong: number; refused: number }>;
  /** Any sign given for a hand that should give none (for a transition: a sign that is neither end). */
  falseAccept: Rate;
  perRefuse: Record<string, Rate>;
  /** Half-way hands read as a third shape, neither of the two they lie between. */
  halfwayThirdSign: Rate | null;
  /** Rows: the hand shown; columns: what the rules gave ("none" = no sign). */
  confusion: Record<string, Record<string, number>>;
}

export function score(items: Iterable<Item>, rules: RuleParams = DEFAULT_RULES): SynthReport {
  const confusion: Record<string, Record<string, number>> = {};
  const sign: Record<string, { n: number; k: number; wrong: number; refused: number }> = {};
  const ref: Record<string, { n: number; k: number }> = {};
  let third: { n: number; k: number } | null = null;
  for (const it of items) {
    const { got, all } = readItem(it, rules);
    const row = (confusion[it.kind] ??= {});
    if (it.expect) {
      row[got ?? 'none'] = (row[got ?? 'none'] ?? 0) + 1;
      const c = (sign[it.expect] ??= { n: 0, k: 0, wrong: 0, refused: 0 });
      c.n++;
      if (got === it.expect) c.k++;
      else if (got) c.wrong++;
      else c.refused++;
    } else {
      const bad = it.kind === 'transition' ? all.find((p) => !it.pair?.includes(p)) ?? null : got;
      const col = bad ?? (it.kind === 'transition' && all.length ? 'either end' : 'none');
      row[col] = (row[col] ?? 0) + 1;
      const c = (ref[it.kind] ??= { n: 0, k: 0 });
      c.n++;
      if (bad) c.k++;
      if (it.kind === 'halfway') {
        // Read as neither of the two shapes it lies between: the worse kind of false accept.
        const t = (third ??= { n: 0, k: 0 });
        t.n++;
        if (bad && !it.pair?.includes(bad)) t.k++;
      }
    }
  }
  const perSign: SynthReport['perSign'] = {};
  for (const p of POSES) if (sign[p]) perSign[p] = { ...rate(sign[p].k, sign[p].n), wrong: sign[p].wrong, refused: sign[p].refused };
  const perRefuse: Record<string, Rate> = {};
  for (const [k, c] of Object.entries(ref)) perRefuse[k] = rate(c.k, c.n);
  const th = third as { n: number; k: number } | null;
  const all = Object.values(sign).reduce((a, c) => ({ n: a.n + c.n, k: a.k + c.k, w: a.w + c.wrong }), { n: 0, k: 0, w: 0 });
  const fa = Object.values(ref).reduce((a, c) => ({ n: a.n + c.n, k: a.k + c.k }), { n: 0, k: 0 });
  const accs = Object.values(perSign).map((r) => r.rate ?? 0);
  return {
    top1: rate(all.k, all.n),
    balancedAccuracy: accs.length ? accs.reduce((a, b) => a + b, 0) / accs.length : null,
    wrongSign: rate(all.w, all.n),
    perSign,
    falseAccept: rate(fa.k, fa.n),
    perRefuse,
    halfwayThirdSign: th ? rate(th.k, th.n) : null,
    confusion,
  };
}

/**
 * The app's own drawn guide hands (handShapes.ts) must still read as themselves, upright and
 * tilted, nearer and further, slightly shaky, as the unit tests check.
 */
export function referenceShapesHold(k: RuleParams): boolean {
  for (const id of POSES) {
    const pts = shapePose(id);
    if (classifyPose(pts, 1, k) !== id) return false;
    for (const deg of [-25, 0, 25])
      for (const scale of [0.5, 1.2]) {
        let s = deg + 99;
        const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
        const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a), j = 0.004 * scale;
        const moved = pts.map((p) => {
          const x = p.x - 0.5, y = p.y - 0.5;
          return { x: 0.55 + scale * (x * c - y * sn) + j * rnd(), y: 0.5 + scale * (x * sn + y * c) + j * rnd(), z: 0 };
        });
        if (classifyPose(moved, 1, k) !== id) return false;
      }
  }
  return true;
}

/**
 * The tuning score of one report: balanced accuracy, minus the harmful errors (a sign read as
 * another sign, a resting hand given a sign, a half-way hand read as a third sign).
 */
export function safetyScore(r: SynthReport): number {
  return (r.balancedAccuracy ?? 0) - (r.wrongSign.rate ?? 0) - (r.perRefuse.relaxed?.rate ?? 0) - (r.halfwayThirdSign?.rate ?? 0);
}

/**
 * Tunes thresholds on TUNE sets only, one at a time (coordinate search): keep a value only if
 * the mean safety score over the sets rises and neither false accepts nor wrong signs rise at
 * all, in any set, no threshold moves more than maxStep grid steps from where it started, and
 * the guard still holds (by default: the app's own drawn guide shapes still read right).
 * Never call this with TEST hands.
 */
export function tuneSynth(
  sets: Item[][],
  start: RuleParams = DEFAULT_RULES,
  opts: { search?: Record<keyof RuleParams, number[]>; maxStep?: number; rounds?: number; guard?: (k: RuleParams) => boolean } = {},
) {
  const { search = RULE_SEARCH, maxStep = 1, rounds = 3, guard = referenceShapesHold } = opts;
  const evalAll = (k: RuleParams) => sets.map((s) => score(s, k));
  const before = evalAll(start);
  const mean = (rs: SynthReport[]) => rs.reduce((a, r) => a + safetyScore(r), 0) / rs.length;
  let best = { ...start };
  let bestScore = mean(before);
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (const key of Object.keys(search) as (keyof RuleParams)[]) {
      // Stay within maxStep grid steps of the starting value: synthetic hands are a model, so
      // small moves only.
      const grid = search[key];
      const home = grid.reduce((bi, v, i) => (Math.abs(v - start[key]) < Math.abs(grid[bi] - start[key]) ? i : bi), 0);
      for (const v of grid.slice(Math.max(0, home - maxStep), home + maxStep + 1)) {
        if (v === best[key]) continue;
        const cand = { ...best, [key]: v };
        if (!guard(cand)) continue;
        const rs = evalAll(cand);
        const safe = rs.every((r, i) => r.falseAccept.k <= before[i].falseAccept.k && r.wrongSign.k <= before[i].wrongSign.k);
        const sc = mean(rs);
        if (safe && sc > bestScore + 1e-4) {
          best = cand;
          bestScore = sc;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return { params: best, before, after: evalAll(best) };
}
