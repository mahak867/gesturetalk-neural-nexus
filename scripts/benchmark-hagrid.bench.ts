// Built-in hand signs measured on HaGRID v2, a public photo set of many people.
//
// Needs the annotations-only download (annotations.zip from github.com/hukenovs/hagrid, no
// images), unzipped outside the repo, with train/ and test/ folders of <class>.json files.
// Run:  HAGRID_DIR=/path/to/annotations npm run benchmark:hagrid
// Options (env): HAGRID_PER_CLASS (hands per class, default 3000), HAGRID_SEED (default 7),
//                HAGRID_ASPECT (photo width/height, default 9/16), HAGRID_TUNE=1 (tune on train).
// Writes docs/benchmark-hagrid.json. Skipped when HAGRID_DIR is not set.
// Single still photos of healthy volunteers: not patients, and no still-hold check.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RULES, type RuleParams } from '../app/lib/builtinSigns';
import { evaluate, HAGRID_MAP, parseHagrid, rulesClassifier, stratified, tuneRules, UNTESTED, type HandSample } from '../app/lib/hagridEval';

const DIR = process.env.HAGRID_DIR;
const PER = Number(process.env.HAGRID_PER_CLASS ?? 3000);
const SEED = Number(process.env.HAGRID_SEED ?? 7);
const ASPECT = Number(process.env.HAGRID_ASPECT ?? 9 / 16);
const TUNE = process.env.HAGRID_TUNE === '1';

function load(split: string, seed: number): HandSample[] {
  const dir = join(DIR!, split);
  if (!existsSync(dir)) throw new Error(`no ${split}/ folder in ${DIR}`);
  const out: HandSample[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    const cls = f.replace(/\.json$/, '');
    if (!(cls in HAGRID_MAP) || HAGRID_MAP[cls] === 'skip') continue;
    const hands = parseHagrid(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    // Sample per class as each file is read, so memory stays small.
    out.push(...stratified(hands, PER, seed));
  }
  // Hands of one label (no_gesture above all) turn up in many files: cap each label once more.
  return stratified(out, PER, seed);
}

const pct = (x: number | null) => (x === null ? '-' : (100 * x).toFixed(1) + '%');
const ci = (c: [number, number] | null) => (c ? `[${pct(c[0])}, ${pct(c[1])}]` : '');

it.skipIf(!DIR)('HaGRID benchmark', { timeout: 60 * 60 * 1000 }, () => {
  const test = load('test', SEED);
  let params: RuleParams = { ...DEFAULT_RULES };
  let tuning: unknown = null;
  if (TUNE) {
    const train = load('train', SEED + 1);
    const t = tuneRules(train, ASPECT);
    params = t.params;
    const changed = Object.fromEntries(Object.entries(params).filter(([k, v]) => v !== DEFAULT_RULES[k as keyof RuleParams]));
    tuning = { trainHands: train.length, changed, trainBefore: { top1: t.trainBefore.top1, falseAccept: t.trainBefore.falseAccept }, trainAfter: { top1: t.trainAfter.top1, falseAccept: t.trainAfter.falseAccept } };
  }
  const rules = evaluate(test, rulesClassifier(ASPECT, DEFAULT_RULES));
  const tuned = TUNE ? evaluate(test, rulesClassifier(ASPECT, params)) : null;
  // The photos' width/height is not in the annotations, so show how much it matters.
  const aspectSensitivity = [9 / 16, 3 / 4, 1, 4 / 3, 16 / 9].map((a) => {
    const r = evaluate(test, rulesClassifier(a, DEFAULT_RULES));
    return { aspect: +a.toFixed(4), top1: r.top1.rate, falseAccept: r.falseAccept.rate };
  });
  const out = {
    generated: new Date().toISOString(),
    dataset: 'HaGRID v2 annotations (MediaPipe hand landmarks), github.com/hukenovs/hagrid, licence CC BY-SA 4.0 variant',
    split: 'official test split (people not in train); tuning, if any, used the train split only',
    sampling: { perClass: PER, seed: SEED },
    aspect: ASPECT,
    note: 'Single still photos of healthy volunteers, read with the app’s own rule code (classifyPose). Not patients; the app’s still-hold check is not tested.',
    map: HAGRID_MAP,
    untestedSigns: UNTESTED,
    rules,
    tuned: tuned ? { params, tuning, test: tuned } : null,
    aspectSensitivity,
  };
  writeFileSync('docs/benchmark-hagrid.json', JSON.stringify(out, null, 2) + '\n');
  const show = (name: string, r: typeof rules) => {
    console.log(`\n${name}: ${r.hands} hands, ${r.people} people`);
    console.log(`top-1 ${pct(r.top1.rate)} ${ci(r.top1.ci95)} (n=${r.top1.n}), balanced ${pct(r.balancedAccuracy)}`);
    console.log(`false accept ${pct(r.falseAccept.rate)} ${ci(r.falseAccept.ci95)} (no_gesture ${pct(r.falseAcceptNoGesture.rate)}, other gestures ${pct(r.falseAcceptOtherGestures.rate)})`);
    console.table(Object.fromEntries(Object.entries(r.perSign).map(([k, v]) => [k, { n: v.n, acc: pct(v.rate), ci95: ci(v.ci95), wrong: v.wrong, refused: v.refused }])));
  };
  show('Rules as shipped', rules);
  if (tuned) show('Rules tuned on train', tuned);
  console.table(aspectSensitivity);
});
