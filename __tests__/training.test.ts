import { describe, it, expect, beforeEach } from 'vitest';
import {
  addRecord, cleanName, isCorrect, isRecordList, loadTraining, MAX_NAME, MAX_RECORDS, PASS_MARK, QUIZ, removeRecord,
  saveTraining, scoreQuiz, setInHandoff, TRAINING_KEY, TRAINING_STEPS, trainingDate, trainingHandoffLine, trainingMinutes,
  type TrainingRecord,
} from '../app/lib/training';
import { CLEARED_ITEMS, clearPatientData } from '../app/lib/privacy';

const right = () => QUIZ.map((q) => q.answer);
const wrongAt = (...idx: number[]) => QUIZ.map((q, i) => (idx.includes(i) ? (q.answer + 1) % q.options.length : q.answer));
const at = new Date(2026, 11, 20, 10, 30).getTime();

describe('training content', () => {
  it('has 6 to 8 steps covering every required topic', () => {
    expect(TRAINING_STEPS.length).toBeGreaterThanOrEqual(6);
    expect(TRAINING_STEPS.length).toBeLessThanOrEqual(8);
    expect(TRAINING_STEPS.map((s) => s.id)).toEqual(['input', 'place', 'teach', 'help', 'cues', 'handoff', 'privacy']);
  });

  it('fits in about five minutes', () => {
    expect(trainingMinutes()).toBeLessThanOrEqual(5);
  });

  it('has a 5-question quiz with one valid answer each, tied to a real step', () => {
    expect(QUIZ).toHaveLength(5);
    const ids = new Set(TRAINING_STEPS.map((s) => s.id));
    for (const q of QUIZ) {
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(q.options.length);
      expect(ids.has(q.step)).toBe(true);
    }
    expect(new Set(QUIZ.map((q) => q.id)).size).toBe(QUIZ.length);
    // The right answer is not always in the same place.
    expect(new Set(QUIZ.map((q) => q.answer)).size).toBeGreaterThan(1);
  });

  it('is in English, Hindi and Tamil throughout', () => {
    const texts = [
      ...TRAINING_STEPS.flatMap((s) => [s.title, s.where, ...s.points]),
      ...QUIZ.flatMap((q) => [q.question, q.why, ...q.options]),
    ];
    for (const t of texts) {
      expect(t.en.trim()).not.toBe('');
      expect(t.hi).toMatch(/[\u0900-\u097F]/);
      expect(t.ta).toMatch(/[\u0B80-\u0BFF]/);
    }
  });

  it('says the cues assist and do not diagnose', () => {
    const cues = TRAINING_STEPS.find((s) => s.id === 'cues')!;
    const all = cues.points.map((p) => p.en).join(' ');
    expect(all).toMatch(/not a pain score/);
    expect(all).toMatch(/not been validated/);
  });
});

describe('quiz scoring', () => {
  it('checks single answers', () => {
    expect(isCorrect(QUIZ[0], QUIZ[0].answer)).toBe(true);
    expect(isCorrect(QUIZ[0], (QUIZ[0].answer + 1) % 3)).toBe(false);
    expect(isCorrect(QUIZ[0], null)).toBe(false);
    expect(isCorrect(QUIZ[0], undefined)).toBe(false);
  });

  it('passes with all right', () => {
    const r = scoreQuiz(right());
    expect(r).toMatchObject({ correct: 5, total: 5, passed: true, missed: [], review: [] });
  });

  it('passes with exactly 4 of 5 (the pass mark)', () => {
    expect(PASS_MARK).toBe(4);
    const r = scoreQuiz(wrongAt(2));
    expect(r.correct).toBe(4);
    expect(r.passed).toBe(true);
    expect(r.missed).toEqual([QUIZ[2].id]);
  });

  it('fails with 3 of 5 and lists the steps to review in step order', () => {
    const r = scoreQuiz(wrongAt(4, 0));
    expect(r.correct).toBe(3);
    expect(r.passed).toBe(false);
    expect(r.review).toEqual(['help', 'privacy']);
  });

  it('counts unanswered questions as wrong', () => {
    expect(scoreQuiz([]).correct).toBe(0);
    const partial = right().slice(0, 3);
    const r = scoreQuiz(partial);
    expect(r.correct).toBe(3);
    expect(r.passed).toBe(false);
  });
});

describe('training records', () => {
  const pass = { correct: 5, total: 5, passed: true };
  const fail = { correct: 3, total: 5, passed: false };

  beforeEach(() => localStorage.clear());

  it('records a pass, not a fail or an empty name', () => {
    expect(addRecord([], 'Priya S', fail, { now: at, inHandoff: true })).toBeNull();
    expect(addRecord([], '   ', pass, { now: at, inHandoff: true })).toBeNull();
    const list = addRecord([], '  Priya   S ', pass, { now: at, inHandoff: true })!;
    expect(list).toEqual([{ name: 'Priya S', at, correct: 5, total: 5, inHandoff: true }]);
  });

  it('replaces the same name (case ignored), newest first, and caps the list', () => {
    let list: TrainingRecord[] = addRecord([], 'Anu', pass, { now: at, inHandoff: false })!;
    list = addRecord(list, 'R.K.', { correct: 4, total: 5, passed: true }, { now: at + 1, inHandoff: true })!;
    list = addRecord(list, 'anu', pass, { now: at + 2, inHandoff: true })!;
    expect(list.map((r) => r.name)).toEqual(['anu', 'R.K.']);
    for (let i = 0; i < MAX_RECORDS + 5; i++) list = addRecord(list, `N${i}`, pass, { now: at + i, inHandoff: false })!;
    expect(list).toHaveLength(MAX_RECORDS);
  });

  it('cleans and limits names', () => {
    expect(cleanName('  a \n b ')).toBe('a b');
    expect(cleanName('x'.repeat(100))).toHaveLength(MAX_NAME);
  });

  it('removes a record and toggles the handoff flag', () => {
    let list = addRecord([], 'Anu', pass, { now: at, inHandoff: true })!;
    list = setInHandoff(list, 'ANU', false);
    expect(list[0].inHandoff).toBe(false);
    expect(removeRecord(list, 'anu')).toEqual([]);
  });

  it('saves to and loads from this device, ignoring damaged data', () => {
    const list = addRecord([], 'Anu', pass, { now: at, inHandoff: true })!;
    saveTraining(list);
    expect(loadTraining()).toEqual(list);
    localStorage.setItem(TRAINING_KEY, JSON.stringify([{ name: 'x' }]));
    expect(loadTraining()).toEqual([]);
    localStorage.setItem(TRAINING_KEY, 'not json');
    expect(loadTraining()).toEqual([]);
    expect(isRecordList([])).toBe(true);
  });

  it('is erased by "Clear all patient data on this device"', () => {
    expect(CLEARED_ITEMS.map((x) => x.key)).toContain(TRAINING_KEY);
    const store = new Map<string, string>([[TRAINING_KEY, '[]'], ['other', '1']]);
    const fake = {
      get length() { return store.size; },
      key: (i: number) => [...store.keys()][i] ?? null,
      removeItem: (k: string) => { store.delete(k); },
    };
    expect(clearPatientData(fake)).toEqual([TRAINING_KEY]);
    expect(store.has('other')).toBe(true);
  });

  it('builds the handoff line only for records shown in the handoff', () => {
    expect(trainingDate(at)).toBe('2026-12-20');
    expect(trainingHandoffLine([])).toBeNull();
    let list = addRecord([], 'Anu', pass, { now: at, inHandoff: false })!;
    expect(trainingHandoffLine(list)).toBeNull();
    list = addRecord(list, 'R.K.', pass, { now: at, inHandoff: true })!;
    expect(trainingHandoffLine(list)).toBe('Trained in GestureTalk on this device: R.K. (2026-12-20).');
  });
});
