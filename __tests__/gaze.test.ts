import {
  accuracyLevel, applyGazeModel, BlinkSelect, blinkAmount, calibrationQuality, calibrationTargets, CHECK_TARGETS, checkError,
  distToRect, DriftCorrector, Dwell, ema, eyeAspectRatio, eyeReading, F, fitGazeModel, forwardGaze, gazeFeatures, headGain,
  headPose, irisInEye, irisRatio, isGazeModel, IRIS, K_H, median, medianFeatures, modelError, OneEuro, OneEuro2D, planePoint,
  robustMean, snapReach, snapTarget, solve, EYE, type GazeModel, type P2, type P3, type Target,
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

  it('drops outlier frames before averaging a dot', () => {
    const s = [[1, 10], [1.02, 10.2], [0.98, 9.8], [1.01, 10.1], [0.99, 9.9], [5, -40]];
    const m = robustMean(s);
    expect(m[0]).toBeCloseTo(1, 2);
    expect(m[1]).toBeCloseTo(10, 1);
    expect(robustMean([])).toEqual([]);
  });

  it('recovers a known eyes → screen mapping from 9 dots, off the dots too', () => {
    const dots = calibrationTargets(9);
    const m = fitGazeModel(dots.map((d) => forwardGaze(d)), dots, { lambda: 0 })!;
    expect(m.rms).toBeLessThan(1e-6);
    for (const p of [{ x: 0.23, y: 0.61 }, { x: 0.8, y: 0.15 }, ...CHECK_TARGETS]) {
      const q = applyGazeModel(m, forwardGaze(p));
      expect(q.x).toBeCloseTo(p.x, 5);
      expect(q.y).toBeCloseTo(p.y, 5);
    }
    expect(isGazeModel(m)).toBe(true);
    expect(isGazeModel({ ...m, wx: [1] })).toBe(false);
    expect(isGazeModel({ ...m, version: 1 })).toBe(false);
  });

  it('learns a curved mapping with the second-order fit, chosen by leave-one-out', () => {
    const dots = calibrationTargets(9);
    // Iris gain that grows towards the edges (a curved real-world response).
    const curved = (p: P2) => {
      const f = forwardGaze(p);
      f[F.h] *= 1 + 2.5 * f[F.h] * f[F.h] * 40;
      f[F.v] *= 1 + 2.5 * f[F.v] * f[F.v] * 40;
      return f;
    };
    const auto = fitGazeModel(dots.map(curved), dots)!;
    const affine = fitGazeModel(dots.map(curved), dots, { order: 1 })!;
    expect(auto.order).toBe(2);
    expect(auto.loo).toBeLessThan(affine.loo);
    const err = (m: typeof auto) => CHECK_TARGETS.reduce((s, p) => {
      const q = applyGazeModel(m, curved(p));
      return s + Math.hypot(q.x - p.x, q.y - p.y);
    }, 0) / CHECK_TARGETS.length;
    expect(err(auto)).toBeLessThan(err(affine));
  });

  it('stays accurate with noisy iris readings and robust per-dot averaging', () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const dots = calibrationTargets(9);
    const feats = dots.map((d) => robustMean(Array.from({ length: 20 }, () => {
      const f = forwardGaze(d);
      f[F.h] += rnd() * 0.01;
      f[F.v] += rnd() * 0.01;
      return f;
    })));
    const m = fitGazeModel(feats, dots)!;
    expect(calibrationQuality(m.rms)).toBe('good');
    const pts = CHECK_TARGETS.map((t) => ({ t, samples: Array.from({ length: 20 }, () => {
      const f = forwardGaze(t);
      f[F.h] += rnd() * 0.01;
      return f;
    }) }));
    expect(accuracyLevel(checkError(m, pts)!)).toBe('good');
  });

  it('fits 5 dots (affine only)', () => {
    const dots = calibrationTargets(5);
    const m = fitGazeModel(dots.map((d) => forwardGaze(d)), dots);
    expect(m).not.toBeNull();
    expect(m!.order).toBe(1);
    expect(m!.rms).toBeLessThan(0.01);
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

describe('eye reading from the face mesh', () => {
  const mesh = (irisAt: (e: 'a' | 'b') => P2, aspect = 1) => {
    const lm: P3[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
    const put = (i: number, x: number, y: number) => { lm[i] = { x: x / aspect, y }; };
    put(EYE.a.cornerL, 0.3, 0.5); put(EYE.a.cornerR, 0.4, 0.5); put(EYE.a.top, 0.35, 0.485); put(EYE.a.bottom, 0.35, 0.515);
    put(EYE.b.cornerL, 0.6, 0.5); put(EYE.b.cornerR, 0.7, 0.5); put(EYE.b.top, 0.65, 0.485); put(EYE.b.bottom, 0.65, 0.515);
    for (const e of ['a', 'b'] as const) {
      const c = irisAt(e);
      const [i0, ...rim] = IRIS[e];
      put(i0, c.x, c.y);
      // Rim points around the centre: their mean is the centre.
      [[0.01, 0], [-0.01, 0], [0, 0.01], [0, -0.01]].forEach(([dx, dy], k) => put(rim[k], c.x + dx, c.y + dy));
    }
    return lm;
  };
  it('reads iris offsets in eye widths, picture-right and down positive, both eyes averaged', () => {
    const r = eyeReading(mesh((e) => (e === 'a' ? { x: 0.37, y: 0.505 } : { x: 0.67, y: 0.505 })), 1)!;
    expect(r.h).toBeCloseTo(0.2);
    expect(r.v).toBeCloseTo(0.05);
    expect(r.open).toBeCloseTo(0.3);
    expect(eyeReading(mesh(() => ({ x: 0, y: 0 })).slice(0, 470))).toBeNull();
  });
  it('corrects for a non-square camera picture', () => {
    const r = eyeReading(mesh((e) => (e === 'a' ? { x: 0.37, y: 0.505 } : { x: 0.67, y: 0.505 }), 4 / 3), 4 / 3)!;
    expect(r.h).toBeCloseTo(0.2);
    expect(r.v).toBeCloseTo(0.05);
  });
  it('reads head turn and position from the transformation matrix', () => {
    const th = 0.3;
    const m = [Math.cos(th), 0, -Math.sin(th), 0, 0, 1, 0, 0, Math.sin(th), 0, Math.cos(th), 0, 2, -3, -45, 1];
    const p = headPose(m);
    expect(p.yaw).toBeCloseTo(th);
    expect(p.pitch).toBeCloseTo(0);
    expect([p.tx, p.ty, p.tz]).toEqual([2, -3, -45]);
    expect(headPose(null).yaw).toBe(0);
    expect(gazeFeatures({ h: 1, v: 2, open: 3 }, p)[F.open]).toBe(3);
  });
});

describe('head-decoupled gaze', () => {
  const dots = calibrationTargets(9);
  // The person's own iris gain differs from the built-in prior, as it will in real life.
  const kh = K_H * 0.85, kv = 0.27;
  const still = (p: P2) => forwardGaze(p, {}, kh, kv);
  const moved = { yaw: 0.12, pitch: -0.08, tx: 4, ty: -2, tz: -55 };
  const meanErr = (m: GazeModel, read: (p: P2) => number[]) => CHECK_TARGETS.reduce((s, p) => {
    const q = applyGazeModel(m, read(p));
    return s + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0) / CHECK_TARGETS.length;
  // Iris-only (the old way without usable head terms): drop everything the head tells us.
  const irisOnly = (f: number[]) => f.map((v, j) => (j === F.h || j === F.v || j === F.open ? v : j === F.tz ? -50 : 0));

  it('keeps the gaze point still when the head turns and shifts but the eyes stay on one spot', () => {
    const a = planePoint(forwardGaze({ x: 0.3, y: 0.6 }));
    const b = planePoint(forwardGaze({ x: 0.3, y: 0.6 }, moved));
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
  });

  it('cuts the error from head movement after a still-head calibration', () => {
    const m = fitGazeModel(dots.map(still), dots)!;
    const base = fitGazeModel(dots.map((d) => irisOnly(still(d))), dots)!;
    expect(meanErr(m, still)).toBeLessThan(5e-3);
    const withHead = meanErr(m, (p) => forwardGaze(p, moved, kh, kv));
    const without = meanErr(base, (p) => irisOnly(forwardGaze(p, moved, kh, kv)));
    expect(without).toBeGreaterThan(0.15);
    expect(withHead).toBeLessThan(without * 0.3);
  });

  it('the head check measures the person’s own eye gain, removing what is left', () => {
    const sweep = Array.from({ length: 60 }, (_, i) => forwardGaze({ x: 0.5, y: 0.5 }, {
      yaw: 0.15 * Math.sin(i / 6), pitch: 0.1 * Math.sin(i / 4), tx: 2 * Math.cos(i / 9), tz: -50,
    }, kh, kv));
    const g = headGain(sweep);
    expect(g.moved).toBe(true);
    expect(g.kx).toBeCloseTo(K_H / kh, 1);
    expect(g.ky).toBeCloseTo(0.3 / kv, 1);
    const prior = fitGazeModel(dots.map(still), dots)!;
    const tuned = fitGazeModel(dots.map(still), dots, { kx: g.kx, ky: g.ky })!;
    const read = (p: P2) => forwardGaze(p, moved, kh, kv);
    expect(meanErr(tuned, read)).toBeLessThan(meanErr(prior, read) * 0.5);
    expect(meanErr(tuned, read)).toBeLessThan(0.01);
  });

  it('learns a head turn reported the other way round', () => {
    const flip = (f: number[]) => { f[F.yaw] = -f[F.yaw]; return f; };
    const sweep = Array.from({ length: 60 }, (_, i) => flip(forwardGaze({ x: 0.5, y: 0.5 }, { yaw: 0.15 * Math.sin(i / 6), tz: -50 })));
    // Flipping yaw is the same as flipping the eye term's sign relative to it.
    expect(headGain(sweep).kx).toBeLessThan(0);
  });

  it('keeps the priors when the head did not move or the eyes wandered', () => {
    const still9 = Array.from({ length: 30 }, () => forwardGaze({ x: 0.5, y: 0.5 }));
    expect(headGain(still9)).toEqual({ kx: 1, ky: 1, moved: false });
    let s = 5;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const wander = Array.from({ length: 60 }, (_, i) => forwardGaze({ x: 0.5 + 0.4 * rnd(), y: 0.5 }, { yaw: 0.15 * Math.sin(i / 6), tz: -50 }));
    expect(headGain(wander).kx).toBe(1);
  });
});

describe('accuracy readout', () => {
  it('measures the check dots as a share of screen width', () => {
    const dots = calibrationTargets(9);
    const m = fitGazeModel(dots.map((d) => forwardGaze(d)), dots)!;
    // Readings that land 5% of the width to the right of each check dot.
    const off = CHECK_TARGETS.map((t) => ({ t, samples: Array.from({ length: 5 }, () => forwardGaze({ x: t.x + 0.05, y: t.y })) }));
    expect(checkError(m, off)!).toBeCloseTo(0.05, 3);
    expect(checkError(m, [])).toBeNull();
    expect(accuracyLevel(0.05)).toBe('good');
    expect(accuracyLevel(0.1)).toBe('fair');
    expect(accuracyLevel(0.2)).toBe('poor');
    expect(modelError({ ...m, error: 0.07 })).toBe(0.07);
    expect(modelError(m)).toBe(m.loo);
  });
});

describe('smoothing removes jitter', () => {
  it('One Euro cuts fixation jitter by more than two thirds', () => {
    let s = 9;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const f = new OneEuro2D(0.6, 1.2);
    const raw: number[] = [], out: number[] = [];
    for (let i = 0; i < 300; i++) {
      const x = 0.5 + rnd() * 0.03;
      const p = f.filter({ x, y: 0.5 }, i * 33);
      if (i > 30) { raw.push(x); out.push(p.x); }
    }
    const sd = (xs: number[]) => {
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
    };
    expect(sd(out)).toBeLessThan(sd(raw) / 3);
  });
});

describe('snapping to the Look board', () => {
  // Look board: 3 × 2 big tiles, 80 px apart, on a 1280 × 800 screen.
  const tiles: Target[] = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    tiles.push({ id: `${r}${c}`, left: 20 + c * 427, top: 150 + r * 300, right: 367 + c * 427, bottom: 370 + r * 300 });
  }
  it('picks the intended tile despite a pointer that misses it', () => {
    const reach = snapReach(1280, 800, 0.1, true);
    // 60 px off the tile into the gap, nearer the intended tile.
    expect(snapTarget({ x: 407, y: 260 }, tiles, reach)!.id).toBe('00');
    expect(snapTarget({ x: 425, y: 400 }, tiles, reach)!.id).toBe('01');
    expect(snapTarget({ x: 640, y: 50 }, tiles, reach)!.id).toBe('01');
  });
  it('reaches further when the measured error is larger, but not across the whole screen', () => {
    expect(snapReach(1280, 800, 0.02)).toBeCloseTo(96);
    expect(snapReach(1280, 800, 0.15)).toBeCloseTo(280);
    expect(snapReach(1280, 800, 0.02, true)).toBeCloseTo(160);
    expect(snapReach(1280, 800, 0.9)).toBeCloseTo(280);
  });
});

describe('drift correction', () => {
  it('learns a steady offset from choices and stays capped', () => {
    const d = new DriftCorrector(0.25, 0.08);
    const target = { x: 0.5, y: 0.5 };
    const bias = { x: -0.06, y: 0.03 };
    let before = 0, after = 0;
    for (let i = 0; i < 12; i++) {
      const p = d.apply({ x: target.x + bias.x, y: target.y + bias.y });
      if (i === 0) before = Math.hypot(p.x - target.x, p.y - target.y);
      after = Math.hypot(p.x - target.x, p.y - target.y);
      d.learn(p, target);
    }
    expect(after).toBeLessThan(before * 0.1);
    d.reset();
    for (let i = 0; i < 50; i++) d.learn({ x: 0.3, y: 0.5 }, { x: 0.5, y: 0.5 });
    expect(Math.hypot(d.offset.x, d.offset.y)).toBeLessThanOrEqual(0.08 + 1e-12);
    d.reset();
    d.learn({ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 });
    expect(d.offset).toEqual({ x: 0, y: 0 });
  });
});
