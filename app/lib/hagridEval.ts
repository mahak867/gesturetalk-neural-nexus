// Measuring the built-in hand signs on HaGRID, a public photo set of many thousands of people.
//
// HaGRID v2 (github.com/hukenovs/hagrid, CC BY-SA 4.0 variant) gives, for every photo, each
// hand's gesture label, its box, the person's id and the 21 MediaPipe hand points. Each hand's
// points go through the same rule code the app uses (classifyPose), one still photo at a time.
// The app also needs the shape held still for a moment, which a single photo cannot test.
// Everything here is pure so it can be unit-tested; scripts/benchmark-hagrid.bench.ts reads
// the files and writes docs/benchmark-hagrid.json.

import { wilson } from './accuracy';
import { classifyPose, DEFAULT_RULES, type PoseId, type RuleParams } from './builtinSigns';
import type { Point } from './camera';

/** What a HaGRID class should give: one of our shapes, a refusal, or left out of the count. */
export type Expect = PoseId | 'refuse' | 'skip';

/**
 * HaGRID classes matched to our built-ins by meaning and hand shape. Classes whose hand shape is
 * the same as one of ours but whose meaning is not (mute: index finger at the lips) or that are
 * unclear (point: index aimed at the camera) are left out rather than counted either way.
 */
export const HAGRID_MAP: Record<string, Expect> = {
  like: 'thumbUp', // yes
  dislike: 'thumbDown', // no
  palm: 'open', // help
  stop: 'open',
  stop_inverted: 'open',
  fist: 'fist', // pain
  three: 'three', // water (index, middle, ring)
  little_finger: 'pinky', // toilet
  call: 'callMe', // call the nurse
  peace: 'two', // call my family
  peace_inverted: 'two',
  two_up: 'two',
  two_up_inverted: 'two',
  one: 'point', // wait
  ok: 'ok', // I am okay
  // Same hand shape as one of ours, different or unclear meaning: not counted.
  mute: 'skip',
  point: 'skip',
  three3: 'skip',
  // Everything else must give no sign.
  no_gesture: 'refuse',
  four: 'refuse',
  rock: 'refuse',
  three2: 'refuse',
  three_gun: 'refuse',
  thumb_index: 'refuse',
  thumb_index2: 'refuse',
  middle_finger: 'refuse',
  grabbing: 'refuse',
  grip: 'refuse',
  hand_heart: 'refuse',
  hand_heart2: 'refuse',
  holy: 'refuse',
  take_picture: 'refuse',
  timeout: 'refuse',
  xsign: 'refuse',
};

/** Built-in shapes HaGRID has no class for, so this benchmark cannot measure them. */
export const UNTESTED: PoseId[] = (['open', 'fist', 'thumbUp', 'thumbDown', 'point', 'two', 'three', 'pinky', 'callMe', 'ok', 'bunched'] as PoseId[]).filter(
  (p) => !Object.values(HAGRID_MAP).includes(p),
);

export interface HandSample {
  image: string;
  user: string;
  label: string;
  lm: Point[];
}

interface HagridRecord {
  bboxes?: number[][];
  labels?: string[];
  user_id?: string;
  hand_landmarks?: number[][][];
}

const inBox = (b: number[], q: Point) => q.x >= b[0] && q.x <= b[0] + b[2] && q.y >= b[1] && q.y <= b[1] + b[3];

/**
 * Turns one HaGRID annotation file ({ imageId: record }) into hands. Each set of points is
 * given the label of the box that holds most of its points, so the two lists need not be in
 * the same order; hands with no points (MediaPipe found none) or no clear box are dropped.
 */
export function parseHagrid(file: Record<string, HagridRecord>): HandSample[] {
  const out: HandSample[] = [];
  for (const [image, r] of Object.entries(file)) {
    const boxes = r.bboxes ?? [], labels = r.labels ?? [];
    for (const raw of r.hand_landmarks ?? []) {
      if (!Array.isArray(raw) || raw.length < 21) continue;
      const lm = raw.slice(0, 21).map(([x, y]) => ({ x, y, z: 0 }));
      if (lm.some((q) => !Number.isFinite(q.x) || !Number.isFinite(q.y))) continue;
      let best = -1, bestIn = 0;
      boxes.forEach((b, i) => {
        const n = lm.filter((q) => inBox(b, q)).length;
        if (n > bestIn) [best, bestIn] = [i, n];
      });
      if (best < 0 || bestIn < 15 || !labels[best]) continue;
      out.push({ image, user: r.user_id ?? image, label: labels[best], lm });
    }
  }
  return out;
}

/** Small seeded random number generator (mulberry32), so a run can be repeated exactly. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Up to perClass hands of each label, drawn at random with a fixed seed. */
export function stratified(samples: HandSample[], perClass: number, seed = 1): HandSample[] {
  const by = new Map<string, HandSample[]>();
  for (const s of samples) by.set(s.label, [...(by.get(s.label) ?? []), s]);
  const rnd = seeded(seed);
  const out: HandSample[] = [];
  for (const label of [...by.keys()].sort()) {
    const xs = by.get(label)!.slice();
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    out.push(...xs.slice(0, perClass));
  }
  return out;
}

export const NONE = 'none';

export interface Rate {
  k: number;
  n: number;
  rate: number | null;
  ci95: [number, number] | null;
}

const rate = (k: number, n: number): Rate => ({ k, n, rate: n ? k / n : null, ci95: wilson(k, n) });

export interface HagridReport {
  /** Correct shape on hands of the matched classes (all target classes together). */
  top1: Rate;
  /** Mean of the per-shape accuracies, so a big class does not drown a small one. */
  balancedAccuracy: number | null;
  perSign: Record<string, Rate & { wrong: number; refused: number }>;
  /** Any sign given for a hand that should give none. */
  falseAccept: Rate;
  falseAcceptNoGesture: Rate;
  falseAcceptOtherGestures: Rate;
  perRefuseClass: Record<string, Rate>;
  /** Rows: HaGRID class; columns: what the rules said. */
  confusion: Record<string, Record<string, number>>;
  people: number;
  hands: number;
}

export type Classifier = (lm: Point[]) => PoseId | null;

export const rulesClassifier = (aspect: number, k: RuleParams = DEFAULT_RULES): Classifier => (lm) => classifyPose(lm, aspect, k);

export function evaluate(samples: HandSample[], classify: Classifier, map: Record<string, Expect> = HAGRID_MAP): HagridReport {
  const confusion: Record<string, Record<string, number>> = {};
  const sign: Record<string, { n: number; k: number; wrong: number; refused: number }> = {};
  const refuse: Record<string, { n: number; k: number }> = {};
  const people = new Set<string>();
  let hands = 0;
  for (const s of samples) {
    const want = map[s.label];
    if (!want || want === 'skip') continue;
    hands++;
    people.add(s.user);
    const got = classify(s.lm);
    const row = (confusion[s.label] ??= {});
    row[got ?? NONE] = (row[got ?? NONE] ?? 0) + 1;
    if (want === 'refuse') {
      const c = (refuse[s.label] ??= { n: 0, k: 0 });
      c.n++;
      if (got) c.k++;
    } else {
      const c = (sign[want] ??= { n: 0, k: 0, wrong: 0, refused: 0 });
      c.n++;
      if (got === want) c.k++;
      else if (got) c.wrong++;
      else c.refused++;
    }
  }
  const perSign: HagridReport['perSign'] = {};
  for (const [id, c] of Object.entries(sign).sort()) perSign[id] = { ...rate(c.k, c.n), wrong: c.wrong, refused: c.refused };
  const perRefuseClass: Record<string, Rate> = {};
  for (const [id, c] of Object.entries(refuse).sort()) perRefuseClass[id] = rate(c.k, c.n);
  const sum = (xs: { n: number; k: number }[]) => xs.reduce((a, c) => ({ n: a.n + c.n, k: a.k + c.k }), { n: 0, k: 0 });
  const all = sum(Object.values(sign));
  const fa = sum(Object.values(refuse));
  const ng = refuse.no_gesture ?? { n: 0, k: 0 };
  const accs = Object.values(perSign).map((r) => r.rate!).filter((x) => x !== null);
  return {
    top1: rate(all.k, all.n),
    balancedAccuracy: accs.length ? accs.reduce((a, b) => a + b, 0) / accs.length : null,
    perSign,
    falseAccept: rate(fa.k, fa.n),
    falseAcceptNoGesture: rate(ng.k, ng.n),
    falseAcceptOtherGestures: rate(fa.k - ng.k, fa.n - ng.n),
    perRefuseClass,
    confusion,
    people: people.size,
    hands,
  };
}

/** Each rule threshold and the values a tuning run may try for it. */
export const RULE_SEARCH: Record<keyof RuleParams, number[]> = {
  upReach: [0.3, 0.34, 0.38, 0.42, 0.46],
  upOut: [1.0, 1.05, 1.1, 1.15, 1.2],
  downReach: [0.22, 0.26, 0.3, 0.34],
  downOut: [0.9, 0.95, 1.0, 1.05],
  thumbOutGap: [0.35, 0.4, 0.45, 0.5, 0.55],
  thumbOutReach: [0.3, 0.35, 0.4, 0.45],
  thumbLongReach: [0.4, 0.45, 0.5, 0.55, 0.6],
  thumbDirCos: [0.55, 0.65, 0.75, 0.85],
  bunchMax: [0.2, 0.24, 0.28, 0.32],
  bunchTipsOut: [0.8, 0.9, 1.0, 1.1],
  okPinch: [0.2, 0.25, 0.3, 0.35, 0.4],
  fistThumbGapMax: [0.5, 0.6, 0.7, 0.8],
  openPinchMin: [0.3, 0.35, 0.4, 0.45, 0.5],
};

/**
 * Tunes the thresholds on a TRAINING split by coordinate search: one threshold at a time, keep
 * the value with the best balanced accuracy whose false-accept rate is no worse than the
 * starting rules'. Never call this with test data.
 */
export function tuneRules(train: HandSample[], aspect: number, start: RuleParams = DEFAULT_RULES, rounds = 2): { params: RuleParams; trainBefore: HagridReport; trainAfter: HagridReport } {
  const trainBefore = evaluate(train, rulesClassifier(aspect, start));
  const faCap = trainBefore.falseAccept.rate ?? 0;
  let best = { ...start };
  let bestScore = trainBefore.balancedAccuracy ?? 0;
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    for (const key of Object.keys(RULE_SEARCH) as (keyof RuleParams)[]) {
      for (const v of RULE_SEARCH[key]) {
        if (v === best[key]) continue;
        const cand = { ...best, [key]: v };
        const rep = evaluate(train, rulesClassifier(aspect, cand));
        const score = rep.balancedAccuracy ?? 0;
        if ((rep.falseAccept.rate ?? 0) <= faCap + 1e-9 && score > bestScore + 1e-4) {
          best = cand;
          bestScore = score;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return { params: best, trainBefore, trainAfter: evaluate(train, rulesClassifier(aspect, best)) };
}
