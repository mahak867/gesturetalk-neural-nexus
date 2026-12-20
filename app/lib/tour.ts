// The guided judge demo (?tour=1, or "Guided tour"): under four minutes, nine steps,
// paced by the presenter with Next / Back. Everything it shows runs on the real code
// (segmenter, DTW recognizer, self-test, gaze fit, One Euro smoothing, dwell and blink
// selection, carer replies, drift trend, the Nurse screen's checks and handoff), fed with
// scripted, simulated input: the demo glove, synthetic eye readings and the Nurse screen's
// own camera-free demos. It never turns on the camera or the microphone.
//
// This file is pure: step text, the step reducer, and the scripted input generators.
// The React side (app/components/Tour.tsx) plays the steps.

import { dayKey, type DayStat } from './drift';
import { calibrationTargets, F, fitGazeModel, forwardGaze, robustMean, type GazeFeatures, type GazeModel, type P2 } from './gaze';
import type { Profile, Sign } from './profiles';
import { resample, Segmenter, type Seq } from './recognizer';
import { features } from './sensors';
import { DemoGlove, SHAPES, SIM_CALIBRATION, type Shape } from './simulator';

export type TourTab = 'talk' | 'signs' | 'boards' | 'carer' | 'ward' | 'settings';

export type TourStepId = 'why' | 'teach' | 'recognise' | 'gaze' | 'carer' | 'languages' | 'drift' | 'nurse' | 'privacy';

export interface TourStep {
  id: TourStepId;
  title: string;
  /** What the audience reads. */
  caption: string;
  /** Screen the step plays on. */
  tab: TourTab;
  /** Shown as a "Simulated" note: what in this step is scripted rather than a real person. */
  simulated: string | null;
  /** Rough seconds to read and watch, for the ~3-minute budget. */
  seconds: number;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'why',
    title: 'For people who can’t speak: ICU, ALS, stroke',
    caption:
      'Picture boards are slow and need a carer watching. Eye-gaze devices cost ₹80,000 or more and are rarely on a ward. Sign gloves expect sign language and full hand control. GestureTalk learns whatever movement this person still has, and speaks for them.',
    tab: 'talk',
    simulated: 'Simulated: a demo glove with sensor noise and tremor stands in for a patient.',
    seconds: 20,
  },
  {
    id: 'teach',
    title: 'Teach a personal sign in 3 tries',
    caption:
      'The patient makes their own movement for “I need water” three times. Each try goes through the real segmenter, and a leave-one-out self-test scores how reliably the sign can be told apart.',
    tab: 'signs',
    simulated: 'Simulated: the demo glove performs a pointing hand.',
    seconds: 25,
  },
  {
    id: 'recognise',
    title: 'Recognised and spoken, or refused',
    caption:
      'A taught sign is matched by dynamic time warping and spoken at once. A movement halfway between two signs is refused, not guessed: in a hospital a false “yes” can do harm, a retry cannot.',
    tab: 'talk',
    simulated: 'Simulated: the demo glove performs two signs and one in-between movement.',
    seconds: 25,
  },
  {
    id: 'gaze',
    title: 'Look to choose: the eyes as a pointer',
    caption:
      'For someone who can only move their eyes, the front camera’s iris position is mapped to the screen and snapped to big buttons. Keep looking and the ring fills to choose. Or close the eyes on purpose for 0.6 s: normal blinks are ignored.',
    tab: 'boards',
    simulated: 'Simulated: scripted eye readings replace the face camera, which stays off.',
    seconds: 25,
  },
  {
    id: 'carer',
    title: 'Carer asks, patient answers in one move',
    caption:
      'The nurse asks out loud or types. GestureTalk works out what the question is about, offline, and offers three large answers in the patient’s language. One glance, blink, tap or sign picks one and it is spoken.',
    tab: 'carer',
    simulated: 'Simulated: the tour types the questions; the microphone stays off.',
    seconds: 25,
  },
  {
    id: 'languages',
    title: 'Tamil and Hindi boards, with voice',
    caption:
      'Every board, quick answer and reply exists in English, हिन्दी and தமிழ், spoken with the phone’s own Indian-language voice when one is installed, and always shown in large text.',
    tab: 'boards',
    simulated: null,
    seconds: 20,
  },
  {
    id: 'drift',
    title: 'Ability drift: catch a sign before it fails',
    caption:
      'With ALS or after a stroke, movement changes over weeks. Every attempt is logged as how close it came to the refuse limit. When a sign trends towards failing, the app says so and offers to re-record it the way it is made now.',
    tab: 'signs',
    simulated: 'Sample data: 14 seeded days, not a real patient’s log.',
    seconds: 20,
  },
  {
    id: 'nurse',
    title: 'Nurse screen: bedside checks and handoff',
    caption:
      'For the nurse: an attention check adapted from the CAM-ICU, answered with the patient’s own yes sign; a face pain cue that asks “Are you in pain?” when a grimace lasts; and an SBAR shift handoff that reaches the next nurse’s phone as an offline QR code. Screening aids for the nurse, not a diagnosis.',
    tab: 'ward',
    simulated: 'Simulated: demo data. A scripted letters run and a scripted face replace the patient and the camera; nothing from this step is saved to the bedside log.',
    seconds: 40,
  },
  {
    id: 'privacy',
    title: 'On the device, offline, on a phone',
    caption:
      'Recognition, gaze maths, replies and voices all run in the browser. No account, no cloud, no upload; after the first visit it works offline. A phone camera is enough: hand shapes, or face and eye movements. The ₹4,000 open-hardware glove is optional.',
    tab: 'settings',
    simulated: null,
    seconds: 20,
  },
];

export const TOUR_SECONDS = TOUR_STEPS.reduce((s, x) => s + x.seconds, 0);

// ---------------------------------------------------------------- step state

export interface TourNav {
  step: number;
  open: boolean;
}

export type TourAction = { type: 'next' } | { type: 'back' } | { type: 'goto'; step: number } | { type: 'close' };

/** Next on the last step finishes the tour; Back on the first stays put. */
export function tourReducer(s: TourNav, a: TourAction, count = TOUR_STEPS.length): TourNav {
  if (!s.open) return s;
  switch (a.type) {
    case 'next':
      return s.step >= count - 1 ? { ...s, open: false } : { ...s, step: s.step + 1 };
    case 'back':
      return { ...s, step: Math.max(0, s.step - 1) };
    case 'goto':
      return { ...s, step: Math.min(count - 1, Math.max(0, Math.round(a.step) || 0)) };
    case 'close':
      return { ...s, open: false };
  }
}

/** Presenter keys: arrows and a clicker's PageUp / PageDown move, Escape ends. */
export function tourKey(key: string): TourAction | null {
  if (key === 'Escape') return { type: 'close' };
  if (key === 'ArrowRight' || key === 'PageDown') return { type: 'next' };
  if (key === 'ArrowLeft' || key === 'PageUp') return { type: 'back' };
  return null;
}

/** `?tour=1` (or `?tour`) opens the tour on load. */
export function wantsTour(search: string): boolean {
  const v = new URLSearchParams(search).get('tour');
  return v === '' || v === '1' || v === 'true';
}

// ---------------------------------------------------------------- seeded randomness

/** Small seeded PRNG (mulberry32), so scripted data looks the same on every run. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- scripted signs

const shape = (id: string) => SHAPES.find((s) => s.id === id)!;

/** The movement the demo patient teaches for "I need water". */
export const TEACH_SHAPE = shape('point');
/** Pre-taught "Yes". */
export const YES_SHAPE = shape('thumb');
/**
 * Halfway between the pointing hand and the thumb-up: an unclear attempt. It is near
 * both taught signs and close enough to neither, so the recognizer must refuse it.
 */
export const AMBIGUOUS_SHAPE: Shape = {
  id: 'between',
  icon: '🤔',
  label: 'In-between movement',
  bend: [0.4, 0.5, 1, 1, 1],
  gravity: [0, 0.7, 0.7],
};

export const DEMO_PROFILE_NAME = 'Demo patient (tour)';
export const WATER_TEXT = 'I need water';
export const TEACH_SAMPLES = 3;

/** The relaxed hand's features on the demo glove: the rest pose calibration would measure. */
export function demoRest(): number[] {
  const g = new DemoGlove(() => {});
  for (let i = 0; i < 20; i++) g.next();
  const n = 40;
  const acc = Array(9).fill(0);
  for (let i = 0; i < n; i++) features(g.next(), SIM_CALIBRATION).forEach((v, j) => (acc[j] += v / n));
  return acc;
}

/**
 * Record `n` performances of a shape offline: demo glove → features → the real segmenter →
 * resample, exactly as the live app captures a sign. Used to pre-teach "Yes" and to top up
 * "I need water" if the presenter skips ahead mid-recording.
 */
export function recordShape(s: Shape, n: number, rest = demoRest()): Seq[] {
  const g = new DemoGlove(() => {});
  for (let i = 0; i < 30; i++) g.next();
  const seg = new Segmenter(rest);
  const out: Seq[] = [];
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    g.perform(s, 800 + ((i * 97) % 300));
    for (let k = 0; k < 160; k++) {
      const got = seg.push(features(g.next(), SIM_CALIBRATION));
      if (got) out.push(resample(got));
    }
  }
  return out.slice(0, n);
}

const demoSign = (id: string, output: string, samples: Seq[]): Sign => ({
  id, output, action: 'say', instant: true, urgent: false, samples, createdAt: 0,
});

/** The demo patient: the simulator's calibration, "Yes" pre-taught, "I need water" still to teach. */
export function demoProfile(rest = demoRest()): Profile {
  return {
    id: 'demo',
    name: DEMO_PROFILE_NAME,
    lang: 'en',
    calibration: { relaxed: [...SIM_CALIBRATION.relaxed], bent: [...SIM_CALIBRATION.bent] },
    calibrated: true,
    input: 'glove',
    rest,
    signs: [demoSign('yes', 'Yes', recordShape(YES_SHAPE, TEACH_SAMPLES, rest)), demoSign('water', WATER_TEXT, [])],
  };
}

// ---------------------------------------------------------------- scripted eyes

/**
 * Synthetic eye reading for someone looking at screen point p (0..1): the gaze forward
 * model (iris inside the eye, lids, a slightly restless head) plus sensor noise, so the real
 * calibration fit and filters see realistic numbers.
 */
export function syntheticEye(p: P2, rand: () => number, noise = 0.004): GazeFeatures {
  const n = () => (rand() - 0.5) * 2 * noise;
  const f = forwardGaze(p, { yaw: n() * 3, pitch: n() * 3, tx: n() * 50, ty: n() * 50, tz: -50 });
  f[F.h] += n();
  f[F.v] += n();
  f[F.open] += n();
  return f;
}

/** A simulated 9-dot calibration, fitted with the app's own least-squares gaze model. */
export function simulatedGazeModel(seed = 7): GazeModel {
  const rand = rng(seed);
  const dots = calibrationTargets(9);
  const feats = dots.map((d) => robustMean(Array.from({ length: 12 }, () => syntheticEye(d, rand))));
  return fitGazeModel(feats, dots)!;
}

export interface GazeKey {
  /** Ms from the start of the script. */
  at: number;
  /** Where the eyes look (0..1 of the screen). */
  p: P2;
  /** 0 open .. 1 closed. */
  blink: number;
}

/**
 * Eye positions over time: a quick saccade from `from` to `to` (ease-out over `moveMs`), then
 * a fixation with small involuntary jitter for `holdMs`. `reduced` jumps instead of gliding
 * (prefers-reduced-motion). Sampled at `hz`.
 */
export function gazePath(from: P2, to: P2, opts: { moveMs?: number; holdMs?: number; hz?: number; reduced?: boolean; seed?: number } = {}): GazeKey[] {
  const { moveMs = 450, holdMs = 1500, hz = 30, reduced = false, seed = 3 } = opts;
  const rand = rng(seed);
  const dt = 1000 / hz;
  const move = reduced ? 0 : moveMs;
  const out: GazeKey[] = [];
  for (let t = 0; t <= move + holdMs; t += dt) {
    const k = move ? Math.min(1, t / move) : 1;
    const e = 1 - (1 - k) ** 3;
    const j = () => (rand() - 0.5) * 0.008;
    out.push({ at: Math.round(t), p: { x: from.x + (to.x - from.x) * e + j(), y: from.y + (to.y - from.y) * e + j() }, blink: 0 });
  }
  return out;
}

/** Eyes held on `p`; closed from `startMs` for `closedMs`; open again until `endMs`. */
export function blinkAt(p: P2, startMs: number, closedMs: number, endMs: number, hz = 30): GazeKey[] {
  const dt = 1000 / hz;
  const out: GazeKey[] = [];
  for (let t = 0; t <= endMs; t += dt) out.push({ at: Math.round(t), p, blink: t >= startMs && t < startMs + closedMs ? 1 : 0 });
  return out;
}

// ---------------------------------------------------------------- carer questions

// ---------------------------------------------------------------- nurse screen

/** Which scripted attention-check run the tour plays: the one with misses, so the screen has something to flag. */
export const NURSE_ATTENTION_RUN = 'misses' as const;

/** The two typed questions, and which of the three replies the tour picks. */
export const CARER_QUESTIONS = [
  { lang: 'en' as const, text: 'Are you in pain?', pick: 2 },
  { lang: 'ta' as const, text: 'உங்களுக்கு வலிக்கிறதா?', pick: 0 },
];

// ---------------------------------------------------------------- sample drift data

/**
 * 14 days of seeded sample log for one sign, ending on `today`. Drifting: daily closeness
 * rises from about a third of the refuse limit to near it, with refusals in the last days,
 * as a sign made by weakening muscles would. Otherwise it stays steady.
 */
export function sampleDriftDays(today: number, drifting: boolean, seed = drifting ? 11 : 5): DayStat[] {
  const rand = rng(seed);
  const days: DayStat[] = [];
  for (let i = 13; i >= 0; i--) {
    const k = (13 - i) / 13;
    const n = 4 + Math.floor(rand() * 5);
    const level = drifting ? 0.32 + 0.55 * k ** 1.6 : 0.35 + (rand() - 0.5) * 0.08;
    const misses = drifting && k > 0.8 ? Math.round(n * 0.3) : 0;
    days.push({ day: dayKey(today - i * 86_400_000), n, ratioSum: +(level * n).toFixed(3), misses });
  }
  return days;
}
