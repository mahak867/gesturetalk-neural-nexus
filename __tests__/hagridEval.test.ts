import { describe, expect, it } from 'vitest';
import { shapePose, type ShapeId } from '../app/lib/handShapes';
import { DEFAULT_RULES } from '../app/lib/builtinSigns';
import { evaluate, HAGRID_MAP, parseHagrid, rulesClassifier, seeded, stratified, tuneRules, UNTESTED, type HandSample } from '../app/lib/hagridEval';

/** A HaGRID-style record: one hand drawn from our own shape art, with a box around it. */
function record(user: string, label: string, shape: ShapeId, extra = 0) {
  const pts = shapePose(shape).map((p) => [p.x * 0.5 + 0.1 + extra, p.y * 0.5 + 0.1]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const box = [Math.min(...xs) - 0.01, Math.min(...ys) - 0.01, Math.max(...xs) - Math.min(...xs) + 0.02, Math.max(...ys) - Math.min(...ys) + 0.02];
  return { bboxes: [box], labels: [label], user_id: user, hand_landmarks: [pts] };
}

describe('HaGRID mapping', () => {
  it('covers every built-in it can and says which it cannot', () => {
    const targets = new Set(Object.values(HAGRID_MAP));
    for (const s of ['thumbUp', 'thumbDown', 'open', 'fist', 'three', 'pinky', 'callMe', 'two', 'point', 'ok']) expect(targets.has(s as ShapeId), s).toBe(true);
    expect(UNTESTED).toEqual(['bunched']);
    expect(HAGRID_MAP.no_gesture).toBe('refuse');
  });
});

describe('parseHagrid', () => {
  it('labels each hand by the box that holds it, whatever the order', () => {
    const a = record('u1', 'like', 'thumbUp');
    const b = record('u1', 'no_gesture', 'open', 0.4);
    const file = {
      img1: { bboxes: [b.bboxes[0], a.bboxes[0]], labels: ['no_gesture', 'like'], user_id: 'u1', hand_landmarks: [a.hand_landmarks[0], b.hand_landmarks[0]] },
      img2: { bboxes: [a.bboxes[0]], labels: ['like'], user_id: 'u2', hand_landmarks: [[]] },
    };
    const hands = parseHagrid(file);
    expect(hands.map((h) => h.label)).toEqual(['like', 'no_gesture']);
    expect(hands[0].lm).toHaveLength(21);
  });
});

describe('stratified', () => {
  it('caps each label and repeats with the same seed', () => {
    const xs: HandSample[] = Array.from({ length: 50 }, (_, i) => ({ image: 'i' + i, user: 'u' + i, label: i < 40 ? 'a' : 'b', lm: [] }));
    const s1 = stratified(xs, 5, 3), s2 = stratified(xs, 5, 3);
    expect(s1.filter((x) => x.label === 'a')).toHaveLength(5);
    expect(s1.filter((x) => x.label === 'b')).toHaveLength(5);
    expect(s1.map((x) => x.image)).toEqual(s2.map((x) => x.image));
    expect(seeded(1)()).toBe(seeded(1)());
  });
});

describe('evaluate', () => {
  const file: Record<string, ReturnType<typeof record>> = {};
  const pairs: [string, ShapeId][] = [['like', 'thumbUp'], ['dislike', 'thumbDown'], ['palm', 'open'], ['fist', 'fist'], ['three', 'three'], ['call', 'callMe'], ['peace', 'two'], ['one', 'point'], ['ok', 'ok'], ['little_finger', 'pinky']];
  pairs.forEach(([label, shape], i) => (file['s' + i] = record('p' + i, label, shape)));
  file.r1 = record('q1', 'rock', 'fist');
  file.r2 = record('q2', 'no_gesture', 'three');
  file.m = record('q3', 'mute', 'point');
  const hands = parseHagrid(file);

  it('scores right shapes, wrong shapes and false accepts with intervals', () => {
    const r = evaluate(hands, rulesClassifier(1));
    expect(r.top1).toMatchObject({ k: 10, n: 10, rate: 1 });
    expect(r.top1.ci95![0]).toBeGreaterThan(0.6);
    expect(r.falseAccept).toMatchObject({ k: 2, n: 2 });
    expect(r.falseAcceptNoGesture).toMatchObject({ k: 1, n: 1 });
    expect(r.confusion.rock).toEqual({ fist: 1 });
    expect(r.confusion.mute).toBeUndefined(); // left out, not counted either way
    expect(r.people).toBe(12);
    expect(r.balancedAccuracy).toBe(1);
  });

  it('tunes without raising false accepts', () => {
    const t = tuneRules(hands, 1, DEFAULT_RULES, 1);
    expect(t.trainAfter.falseAccept.rate!).toBeLessThanOrEqual(t.trainBefore.falseAccept.rate!);
    expect(t.trainAfter.balancedAccuracy!).toBeGreaterThanOrEqual(t.trainBefore.balancedAccuracy!);
  });
});
