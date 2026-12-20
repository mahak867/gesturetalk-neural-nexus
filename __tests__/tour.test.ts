import { classify, evaluate } from '../app/lib/recognizer';
import { applyGazeModel, BlinkSelect, calibrationQuality, Dwell } from '../app/lib/gaze';
import { signTrend } from '../app/lib/drift';
import { isProfile } from '../app/lib/profiles';
import { suggestReplies } from '../app/lib/replies';
import {
  AMBIGUOUS_SHAPE, blinkAt, CARER_QUESTIONS, demoProfile, demoRest, gazePath, recordShape, rng, sampleDriftDays,
  NURSE_ATTENTION_RUN, simulatedGazeModel, syntheticEye, TEACH_SAMPLES, TEACH_SHAPE, TOUR_SECONDS, TOUR_STEPS, tourKey, tourReducer, wantsTour,
  YES_SHAPE,
} from '../app/lib/tour';
import { DEMO_RUNS } from '../app/lib/attentionCheck';

describe('guided demo: steps and navigation', () => {
  it('has the nine judge steps in order and fits in under four minutes', () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(['why', 'teach', 'recognise', 'gaze', 'carer', 'languages', 'drift', 'nurse', 'privacy']);
    expect(TOUR_STEPS).toHaveLength(9);
    expect(TOUR_SECONDS).toBeGreaterThanOrEqual(150);
    expect(TOUR_SECONDS).toBeLessThan(240);
  });

  it('plays the Nurse screen step near the end, on the Nurse tab, honestly labelled', () => {
    const i = TOUR_STEPS.findIndex((s) => s.id === 'nurse');
    expect(i).toBe(TOUR_STEPS.length - 2);
    const nurse = TOUR_STEPS[i];
    expect(nurse.tab).toBe('ward');
    expect(nurse.title).toMatch(/^Nurse screen/);
    expect(nurse.caption).toMatch(/not a diagnosis/);
    expect(nurse.simulated).toMatch(/^Simulated: demo data/);
    expect(nurse.simulated).toMatch(/nothing from this step is saved/);
    expect(NURSE_ATTENTION_RUN).toBe('misses');
    expect(DEMO_RUNS.some((r) => r.id === NURSE_ATTENTION_RUN)).toBe(true);
  });

  it('every step plays on a tab the app has', () => {
    const appTabs = ['talk', 'look', 'carer', 'boards', 'signs', 'ward', 'history', 'settings'];
    for (const s of TOUR_STEPS) expect(appTabs).toContain(s.tab);
  });

  it('labels every scripted step as simulated or sample data', () => {
    for (const id of ['why', 'teach', 'recognise', 'gaze', 'carer', 'drift', 'nurse']) {
      expect(TOUR_STEPS.find((s) => s.id === id)!.simulated).toMatch(/^(Simulated|Sample data):/);
    }
  });

  it('moves with Next and Back, clamps, and finishes after the last step', () => {
    const open = { step: 0, open: true };
    expect(tourReducer(open, { type: 'back' })).toEqual(open);
    expect(tourReducer(open, { type: 'next' })).toEqual({ step: 1, open: true });
    expect(tourReducer({ step: 3, open: true }, { type: 'back' })).toEqual({ step: 2, open: true });
    expect(tourReducer(open, { type: 'goto', step: 99 })).toEqual({ step: TOUR_STEPS.length - 1, open: true });
    expect(tourReducer(open, { type: 'goto', step: -4 })).toEqual(open);
    expect(tourReducer({ step: TOUR_STEPS.length - 1, open: true }, { type: 'next' }).open).toBe(false);
    expect(tourReducer(open, { type: 'close' }).open).toBe(false);
    expect(tourReducer({ step: 2, open: false }, { type: 'next' })).toEqual({ step: 2, open: false });
  });

  it('reaches the Nurse step with Next, leaves it with Back or Next, and Esc ends it', () => {
    const at = TOUR_STEPS.findIndex((s) => s.id === 'nurse');
    let nav = { step: 0, open: true };
    for (let i = 0; i < at; i++) nav = tourReducer(nav, { type: 'next' });
    expect(TOUR_STEPS[nav.step].id).toBe('nurse');
    expect(TOUR_STEPS[tourReducer(nav, { type: 'back' }).step].id).toBe('drift');
    const after = tourReducer(nav, { type: 'next' });
    expect(after.open).toBe(true);
    expect(TOUR_STEPS[after.step].id).toBe('privacy');
    expect(tourReducer(after, { type: 'next' }).open).toBe(false);
    expect(tourReducer(nav, tourKey('Escape')!).open).toBe(false);
  });

  it('maps presenter keys and the ?tour=1 link', () => {
    expect(tourKey('Escape')).toEqual({ type: 'close' });
    expect(tourKey('ArrowRight')).toEqual({ type: 'next' });
    expect(tourKey('PageDown')).toEqual({ type: 'next' });
    expect(tourKey('ArrowLeft')).toEqual({ type: 'back' });
    expect(tourKey('a')).toBeNull();
    expect(wantsTour('?tour=1')).toBe(true);
    expect(wantsTour('?tour')).toBe(true);
    expect(wantsTour('?tour=0')).toBe(false);
    expect(wantsTour('')).toBe(false);
  });

  it('seeded randomness repeats', () => {
    const a = rng(42), b = rng(42);
    const xs = Array.from({ length: 5 }, a);
    expect(Array.from({ length: 5 }, b)).toEqual(xs);
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('guided demo: scripted signs run through the real recognizer', () => {
  const rest = demoRest();

  it('builds a valid demo profile with "Yes" pre-taught', () => {
    const p = demoProfile(rest);
    expect(isProfile(p)).toBe(true);
    expect(p.signs.find((s) => s.output === 'Yes')!.samples).toHaveLength(TEACH_SAMPLES);
  });

  it('three taught samples pass the self-test, then the sign is recognised and the in-between movement refused', () => {
    // Repeat to cover the simulator's random noise.
    for (let run = 0; run < 5; run++) {
      const templates = [
        { id: 'yes', samples: recordShape(YES_SHAPE, TEACH_SAMPLES, rest) },
        { id: 'water', samples: recordShape(TEACH_SHAPE, TEACH_SAMPLES, rest) },
      ];
      templates.forEach((t) => expect(t.samples).toHaveLength(TEACH_SAMPLES));
      const report = evaluate(templates);
      expect(report.water.correct).toBe(TEACH_SAMPLES);
      expect(classify(recordShape(TEACH_SHAPE, 1, rest)[0], templates).id).toBe('water');
      expect(classify(recordShape(YES_SHAPE, 1, rest)[0], templates).id).toBe('yes');
      const refused = classify(recordShape(AMBIGUOUS_SHAPE, 1, rest)[0], templates);
      expect(refused.id).toBeNull();
      expect(['water', 'yes']).toContain(refused.closest);
    }
  });
});

describe('guided demo: scripted eyes', () => {
  it('a simulated 9-dot calibration fits well and maps eye readings back to the screen', () => {
    const m = simulatedGazeModel();
    expect(calibrationQuality(m.rms)).toBe('good');
    const rand = rng(1);
    for (const p of [{ x: 0.2, y: 0.3 }, { x: 0.7, y: 0.6 }]) {
      const q = applyGazeModel(m, syntheticEye(p, rand));
      expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan(0.05);
    }
  });

  it('the path glides then fixates; reduced motion jumps straight there', () => {
    const to = { x: 0.3, y: 0.4 };
    const path = gazePath({ x: 0.5, y: 0.5 }, to, { moveMs: 450, holdMs: 1200 });
    expect(path[0].p.x).toBeCloseTo(0.5, 1);
    const last = path[path.length - 1].p;
    expect(Math.hypot(last.x - to.x, last.y - to.y)).toBeLessThan(0.01);
    const reduced = gazePath({ x: 0.5, y: 0.5 }, to, { reduced: true, holdMs: 300 });
    expect(Math.hypot(reduced[0].p.x - to.x, reduced[0].p.y - to.y)).toBeLessThan(0.01);
  });

  it('a fixation long enough fires dwell once; a short blink is ignored and a long one chooses', () => {
    const dwell = new Dwell(1000);
    const fires = gazePath({ x: 0.5, y: 0.5 }, { x: 0.3, y: 0.4 }, { moveMs: 0, holdMs: 2500 }).filter((k) => dwell.update('t', k.at).fire);
    expect(fires).toHaveLength(1);
    const run = (closedMs: number) => {
      const b = new BlinkSelect(600);
      return blinkAt({ x: 0.5, y: 0.5 }, 200, closedMs, closedMs + 600).some((k) => b.update(k.blink, k.at).fire);
    };
    expect(run(200)).toBe(false);
    expect(run(800)).toBe(true);
  });
});

describe('guided demo: carer questions and sample drift', () => {
  it('both scripted questions get three replies in their language', () => {
    for (const q of CARER_QUESTIONS) {
      const s = suggestReplies(q.text, q.lang);
      expect(s.intent).toBe('pain');
      expect(s.replies).toHaveLength(3);
      expect(s.replies[q.pick]).toBeDefined();
    }
    expect(suggestReplies(CARER_QUESTIONS[1].text, 'ta').replies[0].text).toMatch(/[஀-௿]/);
  });

  it('the drifting sample sign reads "harder" and the steady one does not', () => {
    const now = Date.UTC(2026, 11, 16, 12);
    const drift = sampleDriftDays(now, true);
    expect(drift).toHaveLength(14);
    expect(signTrend(drift).status).toBe('harder');
    expect(signTrend(sampleDriftDays(now, false)).status).toBe('steady');
    expect(sampleDriftDays(now, true)).toEqual(drift);
  });
});
