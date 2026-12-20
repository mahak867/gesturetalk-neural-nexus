import { describe, expect, it } from 'vitest';
import { classifyPose, DEFAULT_RULES } from '../app/lib/builtinSigns';
import { seeded } from '../app/lib/hagridEval';
import { makeItems, referenceShapesHold, score, tuneSynth } from '../app/lib/synthEval';
import {
  ASPECTS,
  AVERAGE_HAND,
  boneLengths,
  CONDITIONS,
  FRONT_VIEW,
  handPoints,
  lerpAngles,
  people,
  poseAngles,
  POSES,
  project,
  randomRelaxed,
  RELAXED,
  thumbRoll,
  weaken,
  type HandBuild,
} from '../app/lib/synthHand';

const front = (b: HandBuild, pose: (typeof POSES)[number], left = false, aspect = 1) => {
  const pts = handPoints(b, poseAngles(b, pose));
  const baseRollDeg = pose === 'thumbUp' ? thumbRoll(pts, left, -1) : pose === 'thumbDown' ? thumbRoll(pts, left, 1) : 0;
  return project(pts, { ...FRONT_VIEW, left, baseRollDeg, aspect });
};

describe('synthetic hand model', () => {
  it('gives 21 points in MediaPipe order', () => {
    const pts = handPoints(AVERAGE_HAND, poseAngles(AVERAGE_HAND, 'open'));
    expect(pts).toHaveLength(21);
    // Open hand: every fingertip further from the wrist than its middle joint, middle finger longest.
    const dist = (i: number) => Math.hypot(...pts[i]);
    for (const [pip, tip] of [[6, 8], [10, 12], [14, 16], [18, 20], [3, 4]]) expect(dist(tip)).toBeGreaterThan(dist(pip));
    expect(dist(12)).toBeGreaterThan(dist(8));
    expect(dist(12)).toBeGreaterThan(dist(20));
    // Palm length (wrist to middle knuckle) is about one unit.
    expect(dist(9)).toBeCloseTo(1, 1);
  });

  it('keeps every bone the same length whatever the pose', () => {
    const r = seeded(5);
    for (const b of [AVERAGE_HAND, ...people(3, 5)]) {
      const ref = boneLengths(handPoints(b, RELAXED));
      const poses = [...POSES.map((p) => poseAngles(b, p)), randomRelaxed(r), weaken(poseAngles(b, 'fist'), r), lerpAngles(poseAngles(b, 'ok'), poseAngles(b, 'two'), 0.5)];
      for (const a of poses) boneLengths(handPoints(b, a)).forEach((l, i) => expect(l, `bone ${i}`).toBeCloseTo(ref[i], 9));
    }
  });

  it('makes hands of different proportions, the same for the same seed', () => {
    const [a, b] = people(1, 2);
    expect(a.fingers[1][0]).not.toBe(b.fingers[1][0]);
    expect(people(1, 2)).toEqual([a, b]);
    for (const h of people(9, 50))
      h.fingers.forEach((f, i) => {
        const ratio = f.reduce((x, y) => x + y) / AVERAGE_HAND.fingers[i].reduce((x, y) => x + y);
        expect(ratio).toBeGreaterThan(0.8);
        expect(ratio).toBeLessThan(1.21);
      });
  });

  it('meets fingertips for OK and bunched, and rests the thumb on a fist', () => {
    for (const b of [AVERAGE_HAND, ...people(4, 5)]) {
      const ok = handPoints(b, poseAngles(b, 'ok'));
      expect(Math.hypot(ok[4][0] - ok[8][0], ok[4][1] - ok[8][1], ok[4][2] - ok[8][2])).toBeLessThan(0.08);
      const bu = handPoints(b, poseAngles(b, 'bunched'));
      for (const i of [8, 12, 16]) expect(Math.hypot(bu[4][0] - bu[i][0], bu[4][1] - bu[i][1])).toBeLessThan(0.35);
      const fist = handPoints(b, poseAngles(b, 'fist'));
      expect(Math.hypot(fist[4][0] - fist[6][0], fist[4][1] - fist[6][1])).toBeLessThan(0.4);
    }
  });

  it('reads every built-in shape right at zero noise, either hand, any picture shape', () => {
    for (const b of [AVERAGE_HAND, ...people(7, 3)])
      for (const pose of POSES)
        for (const left of [false, true])
          for (const aspect of ASPECTS) expect(classifyPose(front(b, pose, left, aspect), aspect), `${pose} ${left ? 'L' : 'R'} ${aspect}`).toBe(pose);
  });

  it('points a thumbs-up up and a thumbs-down down in the picture', () => {
    const up = front(AVERAGE_HAND, 'thumbUp'), down = front(AVERAGE_HAND, 'thumbDown');
    expect(up[4].y).toBeLessThan(up[2].y - 0.05);
    expect(down[4].y).toBeGreaterThan(down[2].y + 0.05);
  });

  it('gives no sign for a loosely bent resting hand', () => {
    const half = { ...RELAXED, fingers: RELAXED.fingers.map(() => ({ mcp: 35, pip: 45, dip: 25, spread: 0 })) };
    expect(classifyPose(project(handPoints(AVERAGE_HAND, half), FRONT_VIEW), 1)).toBeNull();
  });
});

describe('synthetic benchmark scoring', () => {
  const clean = CONDITIONS.find((c) => c.id === 'clean')!;
  const tremor = CONDITIONS.find((c) => c.id === 'tremorMild')!;

  it('scores still hands with intervals and a confusion table, repeatably', () => {
    const P = people(11, 10);
    const r = score(makeItems(clean, P, 5, 20, 20));
    expect(r.top1.n).toBe(20 * POSES.length);
    expect(r.top1.rate!).toBeGreaterThan(0.9);
    expect(r.top1.ci95![0]).toBeLessThan(r.top1.rate!);
    expect(r.perRefuse.relaxed.n).toBe(20);
    expect(r.confusion.open.open).toBeGreaterThan(15);
    expect(score(makeItems(clean, P, 5, 20, 20))).toEqual(r);
  });

  it('runs streams through the app’s own detector', () => {
    const r = score(makeItems(tremor, people(12, 5), 6, 3, 3));
    expect(r.top1.n).toBe(3 * POSES.length);
    expect(r.top1.rate!).toBeGreaterThan(0.8);
    expect(Object.keys(r.perRefuse).sort()).toEqual(['halfway', 'relaxed', 'transition']);
  });

  it('keeps the drawn guide shapes and never raises false accepts when tuning', () => {
    expect(referenceShapesHold(DEFAULT_RULES)).toBe(true);
    const sets = [[...makeItems(clean, people(13, 8), 7, 10, 10)]];
    const t = tuneSynth(sets, DEFAULT_RULES, { rounds: 1 });
    expect(referenceShapesHold(t.params)).toBe(true);
    expect(t.after[0].falseAccept.k).toBeLessThanOrEqual(t.before[0].falseAccept.k);
    expect(t.after[0].wrongSign.k).toBeLessThanOrEqual(t.before[0].wrongSign.k);
  });
});
