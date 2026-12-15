import {
  applyGazeModel, BlinkSelect, blinkAmount, calibrationQuality, calibrationTargets, distToRect, Dwell, ema,
  eyeAspectRatio, fitGazeModel, irisInEye, irisRatio, isGazeModel, median, medianFeatures, OneEuro, OneEuro2D,
  snapTarget, solve, EYE, type P3, type Target,
} from '../app/lib/gaze';

describe('iris position', () => {
  it('is 0,0 when the iris is centred and ±0.5 at the corners', () => {
    const l = { x: 0, y: 0 }, r = { x: 2, y: 0 };
    expect(irisInEye(l, r, { x: 1, y: 0 })).toEqual({ h: 0, v: 0 });
    expect(irisInEye(l, r, { x: 2, y: 0 }).h).toBeCloseTo(0.5);
    expect(irisInEye(l, r, { x: 0, y: 0 }).h).toBeCloseTo(-0.5);
    expect(irisInEye(l, r, { x: 1, y: 0.4 }).v).toBeCloseTo(0.2);
  });
  it('does not change when the head tilts (rotation invariant)', () => {
    const a = irisInEye({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1.4, y: 0.2 });
    const c = Math.cos(0.5), s = Math.sin(0.5);
    const rot = (p: { x: number; y: number }) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y });
    const b = irisInEye(rot({ x: 0, y: 0 }), rot({ x: 2, y: 0 }), rot({ x: 1.4, y: 0.2 }));
    expect(b.h).toBeCloseTo(a.h);
    expect(b.v).toBeCloseTo(a.v);
  });
  it('averages both eyes from a 478-point mesh and needs iris points', () => {
    const lm: P3[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
    lm[EYE.a.cornerL] = { x: 0, y: 0 }; lm[EYE.a.cornerR] = { x: 1, y: 0 }; lm[EYE.a.iris] = { x: 0.7, y: 0 };
    lm[EYE.b.cornerL] = { x: 2, y: 0 }; lm[EYE.b.cornerR] = { x: 3, y: 0 }; lm[EYE.b.iris] = { x: 2.6, y: 0 };
    expect(irisRatio(lm)!.h).toBeCloseTo(0.15);
    expect(irisRatio(lm.slice(0, 468))).toBeNull();
  });
});

describe('blink amount', () => {
  it('uses blendshapes, else eye aspect ratio', () => {
    expect(blinkAmount({ eyeBlinkLeft: 0.8, eyeBlinkRight: 0.6 }, null)).toBeCloseTo(0.7);
    expect(blinkAmount({}, 0.3)).toBe(0);
    expect(blinkAmount({}, 0.1)).toBe(1);
    expect(blinkAmount({}, null)).toBe(0);
  });
  it('computes EAR', () => {
    const open = [{ x: 0, y: 0 }, { x: 1, y: -0.3 }, { x: 2, y: -0.3 }, { x: 3, y: 0 }, { x: 2, y: 0.3 }, { x: 1, y: 0.3 }];
    expect(eyeAspectRatio(open)).toBeCloseTo(0.2);
  });
});

describe('calibration', () => {
  it('places 5 and 9 dots inside the margin, centre first', () => {
    for (const n of [5, 9] as const) {
      const t = calibrationTargets(n, 0.1);
      expect(t).toHaveLength(n);
      expect(t[0]).toEqual({ x: 0.5, y: 0.5 });
      t.forEach((p) => { expect(p.x).toBeGreaterThanOrEqual(0.1); expect(p.y).toBeLessThanOrEqual(0.9); });
    }
  });
  it('takes medians so a stray sample does not move the dot', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(medianFeatures([[1, 10], [2, 20], [99, -99]])).toEqual([2, 10]);
  });
  it('solves linear systems', () => {
    expect(solve([[2, 1], [1, 3]], [3, 5])!.map((v) => +v.toFixed(6))).toEqual([0.8, 1.4]);
    expect(solve([[1, 2], [2, 4]], [1, 2])).toBeNull();
  });

  // Ground truth: screen = A · features + b. The fit must recover it from the dots alone.
  const truth = (f: number[]) => ({ x: 0.5 + 2.5 * f[0] + 0.3 * f[2], y: 0.5 + 3 * f[1] - 0.2 * f[3] });
  const featuresFor = (n: 5 | 9, noise = 0, seed = 1) => {
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
    return calibrationTargets(n).map((t, i) => {
      // Head moves a little during calibration; iris does the rest.
      const yaw = 0.05 * Math.sin(i), pitch = 0.04 * Math.cos(i);
      const h = (t.x - 0.5 - 0.3 * yaw) / 2.5, v = (t.y - 0.5 + 0.2 * pitch) / 3;
      return [h + rnd(), v + rnd(), yaw, pitch];
    });
  };

  it('recovers an exact affine map (plain least squares, 9 dots)', () => {
    const f = featuresFor(9);
    const targets = f.map(truth);
    const m = fitGazeModel(f, targets, 0)!;
    expect(m.rms).toBeLessThan(1e-9);
    const p = applyGazeModel(m, [0.1, -0.05, 0.02, 0.01]);
    const q = truth([0.1, -0.05, 0.02, 0.01]);
    expect(p.x).toBeCloseTo(q.x, 6);
    expect(p.y).toBeCloseTo(q.y, 6);
    expect(isGazeModel(m)).toBe(true);
    expect(isGazeModel({ ...m, wx: [1] })).toBe(false);
  });
  it('stays accurate with noisy iris readings and a ridge penalty', () => {
    const f = featuresFor(9, 0.004);
    const m = fitGazeModel(f, calibrationTargets(9), 0.05)!;
    expect(calibrationQuality(m.rms)).toBe('good');
  });
  it('fits 5 dots with ridge even with 4 features (under-determined without it)', () => {
    const f = featuresFor(5);
    const m = fitGazeModel(f, calibrationTargets(5), 0.05);
    expect(m).not.toBeNull();
    expect(m!.rms).toBeLessThan(0.06);
  });
  it('refuses too few dots', () => {
    expect(fitGazeModel([[0, 0]], [{ x: 0, y: 0 }])).toBeNull();
    expect(calibrationQuality(0.2)).toBe('poor');
    expect(calibrationQuality(0.08)).toBe('fair');
  });
});

describe('smoothing', () => {
  it('One Euro keeps a still gaze steady', () => {
    const f = new OneEuro(1, 0.02);
    let out = 0;
    for (let i = 0; i < 60; i++) out = f.filter(100 + (i % 2 ? 6 : -6), i * 33);
    expect(Math.abs(out - 100)).toBeLessThan(3);
  });
  it('One Euro catches up with a jump quickly', () => {
    const f = new OneEuro2D(1, 0.05);
    for (let i = 0; i < 30; i++) f.filter({ x: 0, y: 0 }, i * 33);
    let p = { x: 0, y: 0 };
    for (let i = 30; i < 45; i++) p = f.filter({ x: 800, y: 400 }, i * 33);
    expect(p.x).toBeGreaterThan(700);
    expect(p.y).toBeGreaterThan(350);
  });
  it('EMA moves part of the way', () => {
    expect(ema(null, 5, 0.3)).toBe(5);
    expect(ema(0, 10, 0.3)).toBeCloseTo(3);
  });
});

describe('snapping', () => {
  const keys: Target[] = [
    { id: 'a', left: 0, top: 0, right: 100, bottom: 100 },
    { id: 'b', left: 120, top: 0, right: 220, bottom: 100 },
  ];
  it('picks the key under the pointer, or the nearest within reach', () => {
    expect(distToRect({ x: 50, y: 50 }, keys[0])).toBe(0);
    expect(snapTarget({ x: 50, y: 50 }, keys, 40)!.id).toBe('a');
    expect(snapTarget({ x: 118, y: 50 }, keys, 40)!.id).toBe('b');
    expect(snapTarget({ x: 400, y: 400 }, keys, 40)).toBeNull();
  });
  it('sticks to the current key near the border', () => {
    expect(snapTarget({ x: 112, y: 50 }, keys, 40, 'a')!.id).toBe('a');
    expect(snapTarget({ x: 112, y: 50 }, keys, 40, null)!.id).toBe('b');
  });
});

describe('dwell', () => {
  it('fires once after the dwell time and needs a fresh look to fire again', () => {
    const d = new Dwell(1000, 250);
    expect(d.update('a', 0).fire).toBe(false);
    expect(d.update('a', 500).progress).toBeCloseTo(0.5);
    expect(d.update('a', 1000).fire).toBe(true);
    expect(d.update('a', 2500).fire).toBe(false);
    d.update(null, 2600);
    d.update(null, 3000);
    d.update('a', 3100);
    expect(d.update('a', 4100).fire).toBe(true);
  });
  it('forgives short glances away but restarts on a new key', () => {
    const d = new Dwell(1000, 250);
    d.update('a', 0);
    d.update('a', 300);
    d.update(null, 400);
    d.update(null, 500);
    expect(d.update('a', 1000).fire).toBe(true);
    d.update('b', 1100);
    expect(d.update('a', 1200).progress).toBe(0);
  });
  it('accepts a per-target dwell (longer for emergency keys)', () => {
    const d = new Dwell(1000);
    d.update('help', 0);
    expect(d.update('help', 1000, 1500).fire).toBe(false);
    expect(d.update('help', 1500, 1500).fire).toBe(true);
  });
});

describe('blink select', () => {
  const run = (b: BlinkSelect, closedMs: number, start = 0) => {
    b.update(0, start);
    b.update(0.9, start + 10);
    b.update(0.9, start + 10 + closedMs / 2);
    return b.update(0.1, start + 10 + closedMs);
  };
  it('ignores natural blinks', () => {
    expect(run(new BlinkSelect(600, 2500), 250).fire).toBe(false);
  });
  it('fires on a deliberate long blink when the eyes reopen', () => {
    const r = run(new BlinkSelect(600, 2500), 800);
    expect(r.fire).toBe(true);
    expect(r.heldMs).toBe(800);
  });
  it('ignores resting with the eyes shut', () => {
    expect(run(new BlinkSelect(600, 2500), 5000).fire).toBe(false);
  });
  it('uses hysteresis so a half-closed eye does not flicker', () => {
    const b = new BlinkSelect(600, 2500, 0.55, 0.35);
    b.update(0.9, 0);
    expect(b.update(0.45, 300).closed).toBe(true);
    expect(b.update(0.45, 700).closed).toBe(true);
    expect(b.update(0.2, 900).fire).toBe(true);
  });
});
