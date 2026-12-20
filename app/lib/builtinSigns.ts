// Built-in hand-camera signs: a small library of hospital signs that work with no teaching.
// Each is a still hand shape read from the 21 MediaPipe hand points with simple geometry:
// distances measured in palm lengths (so it does not matter how near the camera the hand is)
// and finger reach (so a tilted hand still reads the same). Signs a person teaches add to
// these, and a taught sign with the same words replaces the built-in one for that person.

import type { Point } from './camera';
import type { ShapeId } from './handShapes';
import type { Sign, SignAction } from './profiles';

export type PoseId = ShapeId;

export interface BuiltinSign {
  id: string;
  pose: PoseId;
  /** How to make it, in plain words. */
  how: string;
  output: string;
  hi: string;
  ta: string;
  action: SignAction;
  instant: boolean;
  urgent: boolean;
  /** How long the shape is held before it counts. */
  holdMs: number;
}

const HOLD = 700;

export const BUILTINS: BuiltinSign[] = [
  { id: 'yes', pose: 'thumbUp', how: 'Thumb up, other fingers closed', output: 'Yes', hi: 'हाँ', ta: 'ஆம்', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'no', pose: 'thumbDown', how: 'Thumb down, other fingers closed', output: 'No', hi: 'नहीं', ta: 'இல்லை', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'help', pose: 'open', how: 'Open hand, all fingers spread, held still', output: 'Help! I need someone now', hi: 'मदद! मुझे अभी किसी की ज़रूरत है', ta: 'உதவி! எனக்கு உடனே யாராவது வேண்டும்', action: 'help', instant: true, urgent: true, holdMs: 1500 },
  { id: 'pain', pose: 'fist', how: 'Closed fist, thumb tucked', output: 'I am in pain', hi: 'मुझे दर्द हो रहा है', ta: 'எனக்கு வலிக்கிறது', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'water', pose: 'three', how: 'Three fingers up (index, middle, ring)', output: 'water', hi: 'पानी', ta: 'தண்ணீர்', action: 'say', instant: false, urgent: false, holdMs: HOLD },
  { id: 'toilet', pose: 'pinky', how: 'Only the little finger up', output: 'toilet', hi: 'शौचालय', ta: 'கழிவறை', action: 'say', instant: false, urgent: false, holdMs: HOLD },
  { id: 'nurse', pose: 'callMe', how: 'Thumb and little finger out, like a phone', output: 'please call the nurse', hi: 'कृपया नर्स को बुलाइए', ta: 'தயவுசெய்து நர்ஸைக் கூப்பிடுங்கள்', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'family', pose: 'two', how: 'Index and middle finger up (V)', output: 'please call my family', hi: 'कृपया मेरे परिवार को बुलाइए', ta: 'தயவுசெய்து என் குடும்பத்தைக் கூப்பிடுங்கள்', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'wait', pose: 'point', how: 'Only the index finger up', output: 'wait, one moment', hi: 'रुकिए, एक पल', ta: 'கொஞ்சம் பொறுங்கள்', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'okay', pose: 'ok', how: 'Thumb and index make a circle, other fingers up', output: 'I am okay', hi: 'मैं ठीक हूँ', ta: 'நான் நலமாக இருக்கிறேன்', action: 'say', instant: true, urgent: false, holdMs: HOLD },
  { id: 'food', pose: 'bunched', how: 'All fingertips together, like bringing food to the mouth', output: 'food', hi: 'खाना', ta: 'சாப்பாடு', action: 'say', instant: false, urgent: false, holdMs: HOLD },
];

export function builtinOutput(b: BuiltinSign, lang: string): string {
  return lang === 'hi' ? b.hi : lang === 'ta' ? b.ta : b.output;
}

/** The built-in sign as a Sign the translator can add to the sentence. It has no samples. */
export function builtinAsSign(b: BuiltinSign, lang: string): Sign {
  return { id: 'builtin:' + b.id, output: builtinOutput(b, lang), action: b.action, instant: b.instant, urgent: b.urgent, samples: [], createdAt: 0 };
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * The built-ins still in force for a person: one whose words match a sign they have taught
 * (with examples) is left out, so their own way of making it wins.
 */
export function activeBuiltins(taught: Pick<Sign, 'output' | 'samples'>[], lang: string): BuiltinSign[] {
  const own = new Set(taught.filter((s) => s.samples.length > 0).map((s) => norm(s.output)));
  return BUILTINS.filter((b) => !own.has(norm(builtinOutput(b, lang))) && !own.has(norm(b.output)));
}

// ───────── reading the hand shape ─────────

const FINGERS: [number, number, number][] = [
  // [knuckle (MCP), middle joint (PIP), tip] for index, middle, ring, little
  [5, 6, 8],
  [9, 10, 12],
  [13, 14, 16],
  [17, 18, 20],
];

type State = 'up' | 'down' | '?';

/**
 * The thresholds the shape rules use, in palm lengths or ratios. They are kept in one place so
 * a benchmark can measure them on public data and tune them on a training split only.
 */
export interface RuleParams {
  /** A finger is up when its tip is at least this far from its knuckle… */
  upReach: number;
  /** …and its tip is this much further from the wrist than its middle joint. */
  upOut: number;
  /** A finger is down when its tip is this close to its knuckle… */
  downReach: number;
  /** …or its tip is no further from the wrist than this times its middle joint. */
  downOut: number;
  thumbOutGap: number;
  thumbOutReach: number;
  /** A thumb must be this long to point up or down. */
  thumbLongReach: number;
  /** How straight up or down the thumb must point (vertical share of its direction). */
  thumbDirCos: number;
  bunchMax: number;
  bunchTipsOut: number;
  okPinch: number;
  /** A fist whose thumb is held further than this from the index knuckle is not a fist. */
  fistThumbGapMax: number;
  /** An open hand needs the thumb at least this far from the index tip. */
  openPinchMin: number;
}

/** Thresholds the live app uses: the hand-set values behind the measured webcam result. */
export const DEFAULT_RULES: Readonly<RuleParams> = Object.freeze({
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
});

// Candidate thresholds: nine values moved one grid step by tuning on the TUNE half of the
// synthetic-hand benchmark (npm run benchmark:synth, docs/benchmark-synthetic.json), kept only if
// no false accept or wrong sign rose. Synthetic hands, not people: they become the default only
// after the team accuracy test on real webcams agrees (docs/TEAM_ACCURACY_TEST.md).
export const SYNTH_TUNED_RULES: Readonly<RuleParams> = Object.freeze({
  upReach: 0.42,
  upOut: 1.15,
  downReach: 0.26,
  downOut: 0.95,
  thumbOutGap: 0.45,
  thumbOutReach: 0.4,
  thumbLongReach: 0.45,
  thumbDirCos: 0.75,
  bunchMax: 0.32,
  bunchTipsOut: 0.9,
  okPinch: 0.3,
  fistThumbGapMax: 0.5,
  openPinchMin: 0.5,
});

export interface HandReading {
  fingers: State[]; // index, middle, ring, little
  thumbOut: boolean;
  /** Thumb tip to index knuckle, in palm lengths. */
  thumbGap: number;
  /** -1 thumb points down, 1 up, 0 neither. */
  thumbDir: -1 | 0 | 1;
  pinch: number; // thumb tip to index tip, in palm lengths
  bunch: number; // how far the furthest fingertip is from the fingertips' middle, in palm lengths
  /** How far the fingertips' middle is from the wrist, in palm lengths. */
  tipsOut: number;
}

/** Reads finger states from hand points. x is scaled by the picture's width/height so distances are true. */
export function readHand(lm: Point[], aspect = 4 / 3, k: RuleParams = DEFAULT_RULES): HandReading | null {
  if (!lm || lm.length < 21) return null;
  const p = lm.map((q) => ({ x: q.x * aspect, y: q.y }));
  const d = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y);
  const palm = d(0, 9);
  if (!(palm > 1e-4)) return null;
  const fingers = FINGERS.map(([m, pip, t]): State => {
    const reach = d(m, t) / palm;
    const out = d(0, t) / Math.max(1e-6, d(0, pip));
    if (reach >= k.upReach && out >= k.upOut) return 'up';
    if (reach <= k.downReach || out < k.downOut) return 'down';
    return '?';
  });
  const thumbReach = d(2, 4) / palm;
  const thumbGap = d(4, 5) / palm;
  const thumbOut = thumbGap >= k.thumbOutGap && thumbReach >= k.thumbOutReach;
  const vy = (p[4].y - p[2].y) / Math.max(1e-6, d(2, 4));
  // Up or down only when the thumb is long and its tip reaches past every finger along the
  // thumb's own line (so a tilted thumbs-up still counts).
  const len = Math.max(1e-6, d(2, 4));
  const ux = (p[4].x - p[2].x) / len, uy = (p[4].y - p[2].y) / len;
  const along = (q: { x: number; y: number }) => (q.x - p[2].x) * ux + (q.y - p[2].y) * uy;
  const pastFingers = [6, 7, 8, 10, 11, 12, 14, 15, 16, 18, 19, 20].every((i) => along(p[i]) < along(p[4]));
  const long = thumbReach >= k.thumbLongReach && pastFingers;
  const thumbDir: -1 | 0 | 1 = long && vy < -k.thumbDirCos ? 1 : long && vy > k.thumbDirCos ? -1 : 0;
  const tips = [4, 8, 12, 16, 20].map((i) => p[i]);
  const cx = tips.reduce((s, q) => s + q.x, 0) / 5, cy = tips.reduce((s, q) => s + q.y, 0) / 5;
  const bunch = Math.max(...tips.map((q) => Math.hypot(q.x - cx, q.y - cy))) / palm;
  const tipsOut = Math.hypot(cx - p[0].x, cy - p[0].y) / palm;
  return { fingers, thumbOut, thumbGap, thumbDir, pinch: d(4, 8) / palm, bunch, tipsOut };
}

/** The built-in hand shape the points show, or null when it is none of them or unclear. */
export function classifyPose(lm: Point[], aspect = 4 / 3, k: RuleParams = DEFAULT_RULES): PoseId | null {
  const r = readHand(lm, aspect, k);
  if (!r) return null;
  const [i, m, g, l] = r.fingers;
  const up = (s: State) => s === 'up';
  const down = (s: State) => s === 'down';
  if (r.bunch < k.bunchMax && r.tipsOut >= k.bunchTipsOut) return 'bunched';
  if (r.pinch < k.okPinch && up(m) && up(g) && up(l)) return 'ok';
  if (r.fingers.every(down)) {
    if (r.thumbDir === 1) return 'thumbUp';
    if (r.thumbDir === -1) return 'thumbDown';
    // A fist's thumb often rests across the fingers; only a thumb held well away is not a fist.
    return r.thumbGap >= k.fistThumbGapMax ? null : 'fist';
  }
  if (r.thumbDir !== 0) return null;
  if (up(i) && up(m) && up(g) && up(l)) return r.pinch >= k.openPinchMin ? 'open' : null;
  if (up(i) && up(m) && up(g) && down(l)) return 'three';
  if (up(i) && up(m) && down(g) && down(l)) return 'two';
  if (up(i) && down(m) && down(g) && down(l)) return 'point';
  if (down(i) && down(m) && down(g) && up(l)) return r.thumbOut ? 'callMe' : 'pinky';
  return null;
}

// ───────── turning a held shape into a sign ─────────

export interface BuiltinLive {
  /** The built-in the hand is showing now, if any. */
  sign: BuiltinSign | null;
  /** 0..1 of the hold time. */
  progress: number;
  /** True after a sign was given, until the hand relaxes. */
  done: boolean;
}

const STABLE_FRAMES = 3;
const REARM_MS = 300;
const GAP_MS = 250;

/**
 * Watches the hand shape over time. A shape counts once it has been held still for its hold
 * time; the same or another shape then counts again only after the hand has shown no shape
 * (relaxed or out of view) for a moment, so one held shape never repeats.
 */
export class BuiltinDetector {
  private cand: PoseId | null = null;
  private candRun = 0;
  private seen: PoseId | null = null;
  private since = 0;
  private fired = false;
  private noneSince: number | null = null;
  private lastAt = -Infinity;
  live: BuiltinLive = { sign: null, progress: 0, done: false };

  constructor(
    private signs: () => BuiltinSign[],
    /** Rule thresholds; a benchmark can pass others to compare. */
    private rules: RuleParams = DEFAULT_RULES,
  ) {}

  reset() {
    this.cand = null;
    this.candRun = 0;
    this.seen = null;
    this.fired = false;
    this.noneSince = null;
    this.live = { sign: null, progress: 0, done: false };
  }

  /** Feed one camera reading (null = no hand). Returns a sign when one is given. */
  push(lm: Point[] | null, now: number, aspect = 4 / 3): BuiltinSign | null {
    if (now - this.lastAt > GAP_MS) {
      // The hand left the picture or the camera stalled: start afresh.
      this.reset();
    }
    this.lastAt = now;
    const list = this.signs();
    const pose = lm ? classifyPose(lm, aspect, this.rules) : null;
    const usable = pose && list.some((b) => b.pose === pose) ? pose : null;
    if (usable === this.cand) this.candRun++;
    else {
      this.cand = usable;
      this.candRun = 1;
    }
    if (this.candRun < STABLE_FRAMES) return this.tick(now, list);
    // The shape changed for real.
    if (this.cand !== this.seen) {
      this.seen = this.cand;
      this.since = now;
      // A shape straight after a given one still needs the hand to relax first.
      this.noneSince = this.cand ? null : now;
    }
    if (!this.seen && this.noneSince !== null && now - this.noneSince >= REARM_MS) this.fired = false;
    return this.tick(now, list);
  }

  private tick(now: number, list: BuiltinSign[]): BuiltinSign | null {
    const sign = this.seen ? list.find((b) => b.pose === this.seen) ?? null : null;
    if (!sign) {
      this.live = { sign: null, progress: 0, done: this.fired };
      return null;
    }
    const progress = Math.min(1, (now - this.since) / sign.holdMs);
    if (!this.fired && progress >= 1) {
      this.fired = true;
      this.live = { sign, progress: 1, done: true };
      return sign;
    }
    this.live = { sign, progress: this.fired ? 1 : progress, done: this.fired };
    return null;
  }
}
