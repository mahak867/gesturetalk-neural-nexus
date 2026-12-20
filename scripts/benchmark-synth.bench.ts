// Built-in hand signs measured on SYNTHETIC hands (app/lib/synthHand.ts): a kinematic hand
// model, not people and not patients. Fixed seeds, so every run gives the same numbers.
// Run:  npm run benchmark:synth      Writes docs/benchmark-synthetic.json.
//
// Two disjoint pools of synthetic people: TUNE (seed A) may be used to adjust thresholds;
// TEST (seed B, other hand proportions) is only ever measured. The rules as they were before
// this benchmark existed are kept below, so "before" and "after" can always be compared.
import { writeFileSync } from 'node:fs';
import { SYNTH_TUNED_RULES as DEFAULT_RULES, type RuleParams } from '../app/lib/builtinSigns';
import { makeItems, score, tuneSynth, type Item, type SynthReport } from '../app/lib/synthEval';
import { CONDITIONS, people } from '../app/lib/synthHand';

/** DEFAULT_RULES before any synthetic tuning (as shipped up to this benchmark). */
const RULES_BEFORE: RuleParams = {
  upReach: 0.38,
  upOut: 1.1,
  downReach: 0.3,
  downOut: 1.0,
  thumbOutGap: 0.45,
  thumbOutReach: 0.4,
  thumbLongReach: 0.5,
  thumbDirCos: 0.75,
  bunchMax: 0.28,
  bunchTipsOut: 1.0,
  okPinch: 0.3,
  fistThumbGapMax: 0.6,
  openPinchMin: 0.45,
};

const SEED_A = 1001; // TUNE people and hands
const SEED_B = 2002; // TEST people and hands
const PEOPLE = 60;
const PER_TEST = 500; // hands per sign and per refusal kind, per condition
const PER_TUNE = 150;
const TUNE_ON = ['clean', 'rotation', 'yawPitch', 'weak', 'occlusion', 'noise5', 'realistic'];

const pct = (x: number | null | undefined) => (x == null ? '-' : (100 * x).toFixed(1) + '%');
const ci = (c: [number, number] | null | undefined) => (c ? `[${pct(c[0])}, ${pct(c[1])}]` : '');
const brief = (r: SynthReport) => ({
  top1: r.top1,
  balancedAccuracy: r.balancedAccuracy,
  wrongSign: r.wrongSign,
  falseAccept: r.falseAccept,
  perRefuse: r.perRefuse,
  halfwayThirdSign: r.halfwayThirdSign,
  perSign: r.perSign,
  confusion: r.confusion,
});

it('synthetic-hand benchmark', { timeout: 30 * 60 * 1000 }, () => {
  // Tune on TUNE (still pictures only; the stream conditions reuse the same per-frame rule).
  const tunePeople = people(SEED_A, PEOPLE);
  const sets: Item[][] = TUNE_ON.map((id) => {
    const i = CONDITIONS.findIndex((c) => c.id === id);
    return [...makeItems(CONDITIONS[i], tunePeople, SEED_A + 100 * (i + 1), PER_TUNE, PER_TUNE)];
  });
  const tune = tuneSynth(sets, RULES_BEFORE);
  const changed = Object.fromEntries(Object.entries(tune.params).filter(([k, v]) => v !== RULES_BEFORE[k as keyof RuleParams]).map(([k, v]) => [k, { from: RULES_BEFORE[k as keyof RuleParams], to: v }]));
  const shipped = Object.fromEntries(Object.entries(DEFAULT_RULES).filter(([k, v]) => v !== RULES_BEFORE[k as keyof RuleParams]).map(([k, v]) => [k, { from: RULES_BEFORE[k as keyof RuleParams], to: v }]));

  // Measure on TEST, before and after.
  const testPeople = people(SEED_B, PEOPLE);
  const sameRules = Object.keys(shipped).length === 0;
  const conditions = CONDITIONS.map((c, i) => {
    const seed = SEED_B + 100 * (i + 1);
    const before = score(makeItems(c, testPeople, seed, PER_TEST, PER_TEST), RULES_BEFORE);
    const after = sameRules ? before : score(makeItems(c, testPeople, seed, PER_TEST, PER_TEST), DEFAULT_RULES);
    return { id: c.id, label: c.label, mode: c.tremor ? 'stream (BuiltinDetector, 2.5 s at 30 fps)' : 'still (classifyPose)', settings: c, before: brief(before), after: brief(after) };
  });

  const out = {
    label: 'SYNTHETIC HANDS: kinematic model, not real people, not patients',
    generator: 'app/lib/synthHand.ts',
    method:
      'Forward kinematics of a 21-point hand (MediaPipe order) with per-joint flexion angles; random hand proportions (each finger and thumb ±15%, ±5% per bone, palm width ±15%), left or right hand, perspective projection at 5 picture shapes (4:3, 16:9, 3:4, 9:16, 1:1) with the true shape passed to the rules, hand size 10-28% of picture height. Every hand has ±5° natural joint variation. OK and bunched fingertips and the thumb resting on curled fingers are solved per hand. Should-refuse hands: random resting hands, hands half-way (40-60%) between two built-in shapes, and (streams only) slow 2.5 s changes from one shape to another, where a sign that is neither end counts as a false accept.',
    seeds: { tune: SEED_A, test: SEED_B, peoplePerSplit: PEOPLE },
    sampling: { perSignPerCondition: PER_TEST, perRefuseKindPerCondition: PER_TEST, tunePerSign: PER_TUNE },
    rulesBefore: RULES_BEFORE,
    rulesAfter: { ...DEFAULT_RULES },
    tuning: {
      split: 'TUNE people only (seed A); TEST people (seed B) were never used to choose a value',
      conditions: TUNE_ON,
      rule: 'coordinate search over the same value grid as the HaGRID tuner; a value is kept only if the mean safety score (balanced accuracy minus wrong-sign rate, resting-hand false-accept rate and half-way third-sign rate) rises, and false accepts and wrong signs do not rise in any tuning condition',
      found: changed,
      shipped,
      tuneBefore: tune.before.map((r, i) => ({ condition: TUNE_ON[i], top1: r.top1.rate, wrongSign: r.wrongSign.rate, relaxedFalseAccept: r.perRefuse.relaxed?.rate, falseAccept: r.falseAccept.rate })),
      tuneAfter: tune.after.map((r, i) => ({ condition: TUNE_ON[i], top1: r.top1.rate, wrongSign: r.wrongSign.rate, relaxedFalseAccept: r.perRefuse.relaxed?.rate, falseAccept: r.falseAccept.rate })),
    },
    limits:
      'Synthetic hands are not patients: no real skin, lighting, motion blur, MediaPipe tracking errors, contractures, spasticity or swelling. Poses follow the shapes as the app describes them; real people make them in more ways. Use these numbers to compare rule versions and find weak spots, never as clinical accuracy.',
    conditions,
  };
  writeFileSync('docs/benchmark-synthetic.json', JSON.stringify(out, null, 2) + '\n');

  console.log('\nSYNTHETIC hands, TEST split. Tuning found:', JSON.stringify(changed), 'shipped:', JSON.stringify(shipped));
  console.table(
    Object.fromEntries(
      conditions.map((c) => [
        c.id,
        {
          'top-1 before': `${pct(c.before.top1.rate)} ${ci(c.before.top1.ci95)}`,
          'top-1 after': `${pct(c.after.top1.rate)} ${ci(c.after.top1.ci95)}`,
          'wrong before': pct(c.before.wrongSign.rate),
          'wrong after': pct(c.after.wrongSign.rate),
          'FA before': pct(c.before.falseAccept.rate),
          'FA after': pct(c.after.falseAccept.rate),
        },
      ]),
    ),
  );
});
