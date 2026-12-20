import { describe, expect, it } from 'vitest';
import {
  auIntensity, BaselineCapture, computeBaseline, cueLevel, demoFrame, mad, median, neutralFace, noise, PainCueDetector,
  pspi, rawActionUnits, ZERO_BASELINE, type Blendshapes,
} from '../app/lib/painCue';

const FPS = 30;
const step = 1000 / FPS;

/** Runs a detector over frames from t0 to t1 and returns every reading. */
function run(d: PainCueDetector, frame: (t: number) => Blendshapes | null, t0: number, t1: number) {
  const out = [];
  for (let t = t0; t < t1; t += step) out.push(d.push(frame(t), t));
  return out;
}

function restingBaseline(from = 0) {
  const cap = new BaselineCapture();
  for (let t = from; !cap.done(t); t += step) cap.push(neutralFace(t), t);
  return cap.result()!;
}

/** Face held at a fixed grimace strength (0..1) on top of a relaxed face. */
const grimace = (g: number) => (t: number): Blendshapes => {
  const s = neutralFace(t);
  for (const k of ['browDownLeft', 'browDownRight', 'eyeSquintLeft', 'eyeSquintRight', 'noseSneerLeft', 'noseSneerRight']) s[k] += 0.6 * g;
  return s;
};

describe('PSPI from action units', () => {
  it('follows Prkachin & Solomon: AU4 + max(AU6,AU7) + max(AU9,AU10) + AU43', () => {
    expect(pspi({ au4: 2, au6: 1, au7: 3, au9: 4, au10: 0.5, au43: 1 })).toBe(2 + 3 + 4 + 1);
    expect(pspi({ au4: 5, au6: 5, au7: 5, au9: 5, au10: 5, au43: 1 })).toBe(16);
    expect(pspi({ au4: 0, au6: 0, au7: 0, au9: 0, au10: 0, au43: 0 })).toBe(0);
  });

  it('maps blendshapes to AUs by averaging both sides', () => {
    const r = rawActionUnits({ browDownLeft: 0.4, browDownRight: 0.2, noseSneerLeft: 2, eyeBlinkLeft: 1, eyeBlinkRight: 1 });
    expect(r.au4).toBeCloseTo(0.3);
    expect(r.au9).toBeCloseTo(0.5); // clamped to 1 then averaged with a missing 0
    expect(r.closure).toBe(1);
    expect(r.au10).toBe(0);
  });

  it('cue level is monotonic in PSPI and stays within 0-10', () => {
    let prev = -1;
    for (let p = 0; p <= 16; p += 0.25) {
      const l = cueLevel(p);
      expect(l).toBeGreaterThanOrEqual(prev);
      expect(l).toBeGreaterThanOrEqual(0);
      expect(l).toBeLessThanOrEqual(10);
      prev = l;
    }
    expect(cueLevel(0)).toBe(0);
    expect(cueLevel(16)).toBe(10);
  });

  it('AU intensity is monotonic in the raw value and zero inside the resting band', () => {
    const b = { median: 0.1, mad: 0.02 };
    expect(auIntensity(0.12, b)).toBe(0);
    let prev = -1;
    for (let x = 0; x <= 1; x += 0.02) {
      const v = auIntensity(x, b);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeLessThanOrEqual(5);
      prev = v;
    }
    expect(auIntensity(1, b)).toBe(5);
  });
});

describe('resting baseline', () => {
  it('median and MAD are robust to outliers', () => {
    expect(median([1, 2, 3, 100])).toBe(2.5);
    expect(mad([1, 1, 1, 1, 50])).toBe(0);
  });

  it('ignores blinks and a brief grimace during the 5 s capture', () => {
    const clean = computeBaseline(Array.from({ length: 150 }, (_, i) => neutralFace(i * step)));
    const spiky = computeBaseline(
      Array.from({ length: 150 }, (_, i) => (i % 10 === 0 ? demoFrame(0, -2000) : neutralFace(i * step))),
    );
    for (const k of ['au4', 'au7', 'au9'] as const) {
      expect(Math.abs(spiky.au[k].median - clean.au[k].median)).toBeLessThan(0.02);
    }
    expect(spiky.closure.median).toBeLessThan(0.2); // blinks did not raise resting closure
    expect(spiky.unsteady).toBe(false);
  });

  it('flags an unsteady capture when the face keeps moving', () => {
    const b = computeBaseline(Array.from({ length: 150 }, (_, i) => (i % 2 ? grimace(0.8)(i * step) : neutralFace(i * step))));
    expect(b.unsteady).toBe(true);
  });

  it('needs ~5 s and enough frames, and skips frames with no face', () => {
    const cap = new BaselineCapture(5000, 30);
    cap.push(null, 0);
    expect(cap.progress(0)).toBe(0);
    for (let t = 0; t < 4000; t += step) cap.push(neutralFace(t), t);
    expect(cap.done(4000)).toBe(false);
    for (let t = 4000; t <= 5100; t += step) cap.push(neutralFace(t), t);
    expect(cap.done(5100)).toBe(true);
    expect(cap.result()?.samples).toBeGreaterThanOrEqual(150);
  });

  it('scores relative to the patient: a face that rests with lowered brows is not in pain', () => {
    const frown = (t: number) => ({ ...neutralFace(t), browDownLeft: 0.45, browDownRight: 0.45 });
    const cap = new BaselineCapture();
    for (let t = 0; !cap.done(t); t += step) cap.push(frown(t), t);
    const d = new PainCueDetector(cap.result()!);
    const r = run(d, frown, 6000, 66_000);
    expect(r.some((x) => x.cue)).toBe(false);
    expect(Math.max(...r.map((x) => x.level))).toBeLessThan(1);
    // Without the personal baseline the same face reads higher.
    const z = new PainCueDetector(ZERO_BASELINE);
    expect(Math.max(...run(z, frown, 0, 3000).map((x) => x.level))).toBeGreaterThan(1.5);
  });
});

describe('cue timing', () => {
  it('raises no cue on a neutral, noisy face with natural blinks over 10 minutes', () => {
    const b = restingBaseline();
    const jittery = (t: number) => neutralFace(t, 0.045);
    const d = new PainCueDetector(b);
    const r = run(d, jittery, 6000, 606_000);
    expect(r.filter((x) => x.cue)).toHaveLength(0);
    expect(Math.max(...r.map((x) => x.level))).toBeLessThan(2);
  });

  it('a natural blink is not AU43; a held eye closure is', () => {
    const d = new PainCueDetector(restingBaseline());
    const closed = (t: number) => ({ ...neutralFace(t), eyeBlinkLeft: 0.95, eyeBlinkRight: 0.95 });
    const short = run(d, closed, 10_000, 10_200);
    expect(short.every((x) => x.aus?.au43 === 0)).toBe(true);
    const long = run(d, closed, 10_200, 11_000);
    expect(long.at(-1)?.aus?.au43).toBe(1);
  });

  it('needs the level held above threshold for the sustain time', () => {
    const d = new PainCueDetector(restingBaseline(), { sustainMs: 2000 });
    const brief = run(d, grimace(1), 6000, 7200); // 1.2 s grimace
    expect(brief.some((x) => x.cue)).toBe(false);
    run(d, neutralFace, 7200, 10_000);
    const held = run(d, grimace(1), 10_000, 14_000);
    const at = held.find((x) => x.cue);
    expect(at).toBeDefined();
    expect(at!.t - 10_000).toBeGreaterThanOrEqual(2000);
    expect(at!.t - 10_000).toBeLessThan(2800);
  });

  it('does not repeat a cue during the cooldown, then can cue again', () => {
    const d = new PainCueDetector(restingBaseline(), { cooldownMs: 60_000 });
    const first = run(d, grimace(1), 6000, 40_000);
    expect(first.filter((x) => x.cue)).toHaveLength(1); // a long grimace still raises one cue
    run(d, neutralFace, 40_000, 45_000);
    const during = run(d, grimace(1), 45_000, 55_000);
    expect(during.some((x) => x.cue)).toBe(false);
    expect(during.every((x) => x.coolingDown)).toBe(true);
    run(d, neutralFace, 55_000, 70_000);
    const after = run(d, grimace(1), 70_000, 75_000);
    expect(after.filter((x) => x.cue)).toHaveLength(1);
  });

  it('restarts the sustain timer when the face is lost', () => {
    const d = new PainCueDetector(restingBaseline());
    const frame = (t: number) => (t >= 7500 && t < 9000 ? null : grimace(1)(t));
    const r = run(d, frame, 6000, 10_500);
    expect(r.some((x) => x.cue)).toBe(false);
  });

  it('a stronger grimace gives a higher steady level', () => {
    const b = restingBaseline();
    const levels = [0.3, 0.5, 0.7, 1].map((g) => {
      const d = new PainCueDetector(b);
      return run(d, grimace(g), 6000, 9000).at(-1)!.level;
    });
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
    expect(levels[3]).toBeGreaterThan(levels[0]);
  });

  it('the scripted demo grimace raises the meter and one cue, the relaxed part none', () => {
    const b = restingBaseline();
    const d = new PainCueDetector(b);
    const relaxed = run(d, (t) => demoFrame(t, null), 6000, 20_000);
    expect(relaxed.some((x) => x.cue)).toBe(false);
    const g = run(d, (t) => demoFrame(t, 20_000), 20_000, 28_000);
    expect(Math.max(...g.map((x) => x.level))).toBeGreaterThanOrEqual(8);
    expect(g.filter((x) => x.cue)).toHaveLength(1);
  });

  it('noise is deterministic and bounded', () => {
    expect(noise(3)).toBe(noise(3));
    for (let i = 0; i < 500; i++) expect(Math.abs(noise(i))).toBeLessThanOrEqual(1);
  });
});
