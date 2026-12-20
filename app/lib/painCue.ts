// Face pain cue: a nudge for the nurse when a patient who cannot sign may be grimacing.
//
// Method. The Prkachin-Solomon Pain Intensity (PSPI) scores pain-related facial action
// units (FACS AUs) as
//     PSPI = AU4 + max(AU6, AU7) + max(AU9, AU10) + AU43
// with AU4/6/7/9/10 on the FACS 0-5 intensity scale and AU43 (eyes closed) 0 or 1, so
// PSPI runs 0..16 (Prkachin & Solomon 2008, "The structure, reliability and validity of
// pain expression", Pain 139(2):267-274).
//
// Here the AUs are NOT coded by a trained FACS coder. They are approximated from
// MediaPipe Face Landmarker blendshape scores (0..1), which are a learned approximation of
// facial movements loosely aligned with FACS AUs:
//     AU4 brow lowerer      <- browDownLeft/Right
//     AU6 cheek raiser      <- cheekSquintLeft/Right
//     AU7 lid tightener     <- eyeSquintLeft/Right
//     AU9 nose wrinkler     <- noseSneerLeft/Right
//     AU10 upper lip raiser <- mouthUpperUpLeft/Right
//     AU43 eyes closed      <- eyeBlinkLeft/Right, only when held (a normal blink is not AU43)
// Each score is taken relative to the patient's own resting face (median + MAD over ~5 s),
// smoothed over time, and a cue is raised only when it stays high for a while.
//
// The result is a CUE to ask the patient, not a pain score and not a diagnosis. Its
// mapping to 0-10 is a heuristic and has not been validated against patient-reported pain.

export type Blendshapes = Record<string, number>;

/** The continuous AU channels read from blendshapes, in order. AU43 is handled separately. */
export const AU_KEYS = ['au4', 'au6', 'au7', 'au9', 'au10'] as const;
export type AuKey = (typeof AU_KEYS)[number];

const BLENDSHAPES: Record<AuKey, [string, string]> = {
  au4: ['browDownLeft', 'browDownRight'],
  au6: ['cheekSquintLeft', 'cheekSquintRight'],
  au7: ['eyeSquintLeft', 'eyeSquintRight'],
  au9: ['noseSneerLeft', 'noseSneerRight'],
  au10: ['mouthUpperUpLeft', 'mouthUpperUpRight'],
};

export const clamp01 = (x: number) => (x > 1 ? 1 : x < 0 || Number.isNaN(x) ? 0 : x);
const mean2 = (s: Blendshapes, [a, b]: [string, string]) => (clamp01(s[a] ?? 0) + clamp01(s[b] ?? 0)) / 2;

/** Raw AU activations 0..1 from blendshape scores (both sides averaged), plus eye closure. */
export function rawActionUnits(s: Blendshapes): Record<AuKey, number> & { closure: number } {
  return {
    au4: mean2(s, BLENDSHAPES.au4),
    au6: mean2(s, BLENDSHAPES.au6),
    au7: mean2(s, BLENDSHAPES.au7),
    au9: mean2(s, BLENDSHAPES.au9),
    au10: mean2(s, BLENDSHAPES.au10),
    closure: mean2(s, ['eyeBlinkLeft', 'eyeBlinkRight']),
  };
}

// ---------------------------------------------------------------- baseline

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Median absolute deviation, scaled by 1.4826 so it estimates a standard deviation for normal noise. */
export function mad(xs: number[], med = median(xs)): number {
  return 1.4826 * median(xs.map((x) => Math.abs(x - med)));
}

export interface ChannelBaseline { median: number; mad: number }
export interface Baseline {
  au: Record<AuKey, ChannelBaseline>;
  closure: ChannelBaseline;
  samples: number;
  /** True when the face moved a lot while resting; the nurse may want to capture it again. */
  unsteady: boolean;
}

/** MAD above this on any channel means the resting face was not steady. */
export const UNSTEADY_MAD = 0.12;
/** Shortest resting capture, ms, and fewest frames. */
export const BASELINE_MS = 5000;
export const BASELINE_MIN_SAMPLES = 30;

/**
 * Robust resting level per channel: median and MAD, so a few blinks, a cough or a brief
 * grimace during the 5 s do not move the baseline (they are outliers to a median).
 */
export function computeBaseline(samples: Blendshapes[]): Baseline {
  const raws = samples.map(rawActionUnits);
  const ch = (k: AuKey | 'closure'): ChannelBaseline => {
    const xs = raws.map((r) => r[k]);
    const m = median(xs);
    return { median: m, mad: mad(xs, m) };
  };
  const au = Object.fromEntries(AU_KEYS.map((k) => [k, ch(k)])) as Record<AuKey, ChannelBaseline>;
  const closure = ch('closure');
  const unsteady = AU_KEYS.some((k) => au[k].mad > UNSTEADY_MAD);
  return { au, closure, samples: samples.length, unsteady };
}

/** A neutral baseline (all zero), for tests and before a capture exists. */
export const ZERO_BASELINE: Baseline = computeBaseline([{}]);

/** Collects resting frames for BASELINE_MS and then gives the baseline. */
export class BaselineCapture {
  private samples: Blendshapes[] = [];
  private start: number | null = null;
  constructor(public durationMs = BASELINE_MS, public minSamples = BASELINE_MIN_SAMPLES) {}

  push(s: Blendshapes | null, tMs: number) {
    if (!s) return; // no face this frame: wait for it rather than count it
    this.start ??= tMs;
    this.samples.push(s);
  }
  progress(tMs: number): number {
    if (this.start == null) return 0;
    return Math.min(1, (tMs - this.start) / this.durationMs, this.samples.length / this.minSamples);
  }
  done(tMs: number) { return this.progress(tMs) >= 1; }
  result(): Baseline | null {
    return this.samples.length >= this.minSamples ? computeBaseline(this.samples) : null;
  }
  reset() { this.samples = []; this.start = null; }
}

// ---------------------------------------------------------------- scoring

/** Movement must clear the resting level by k robust SDs, and at least by this floor. */
export const NOISE_K = 3;
export const NOISE_FLOOR = 0.05;
/** A movement this far above the deadband reads as full intensity (FACS 5). Heuristic. */
export const FULL_SPAN = 0.45;
/** Eye closure (blendshape) above resting by this much counts as closed... */
export const CLOSED_ABOVE = 0.35;
/** ...and must be held this long to count as AU43, so ordinary blinks (100-400 ms) do not. */
export const AU43_HOLD_MS = 500;

/** One AU's 0..5 intensity from its raw value relative to the patient's resting level. */
export function auIntensity(raw: number, b: ChannelBaseline): number {
  const dead = b.median + Math.max(NOISE_FLOOR, NOISE_K * b.mad);
  const excess = raw - dead;
  if (excess <= 0) return 0;
  const span = Math.max(0.1, Math.min(FULL_SPAN, 1 - dead));
  return 5 * clamp01(excess / span);
}

export interface AuIntensities { au4: number; au6: number; au7: number; au9: number; au10: number; au43: 0 | 1 }

/** PSPI from AU intensities (AU4/6/7/9/10 on 0..5, AU43 0/1): 0..16. Prkachin & Solomon 2008. */
export function pspi(a: AuIntensities): number {
  return a.au4 + Math.max(a.au6, a.au7) + Math.max(a.au9, a.au10) + a.au43;
}

/** PSPI at or above this maps to the top of the 0-10 cue scale. Heuristic, not validated. */
export const PSPI_FULL = 10;

/** Monotonic map from PSPI (0..16) to a 0-10 pain CUE level, one decimal. */
export function cueLevel(p: number): number {
  return Math.round(clamp01(p / PSPI_FULL) * 100) / 10;
}

// ---------------------------------------------------------------- detector

export interface PainCueOptions {
  /** Cue level (0-10) that counts as high. */
  threshold: number;
  /** How long the smoothed level must stay at or above threshold before a cue, ms. */
  sustainMs: number;
  /** No new cue for this long after one, ms. */
  cooldownMs: number;
  /** Smoothing time constant for the level (exponential, time-aware), ms. */
  tauMs: number;
  /** A gap longer than this (face lost) restarts the sustain timer, ms. */
  maxGapMs: number;
}

export const DEFAULT_CUE: PainCueOptions = { threshold: 4, sustainMs: 2000, cooldownMs: 60_000, tauMs: 400, maxGapMs: 1000 };

/** Nurse-facing sensitivity presets (cue threshold on the 0-10 scale). */
export const SENSITIVITY = { high: 3, normal: 4, low: 5.5 } as const;
export type Sensitivity = keyof typeof SENSITIVITY;

export interface CueReading {
  t: number;
  /** Null when no face was seen this frame. */
  aus: AuIntensities | null;
  pspi: number;
  /** Instant level before smoothing. */
  raw: number;
  /** Smoothed 0-10 cue level. */
  level: number;
  /** 0..1 of the way to a cue (time held above threshold / sustainMs). */
  progress: number;
  /** True on the one frame where a cue is raised. */
  cue: boolean;
  /** True while a recent cue blocks new ones. */
  coolingDown: boolean;
}

/**
 * Turns a stream of blendshape frames into a smoothed cue level and occasional cues.
 * A cue fires once the smoothed level has stayed at or above the threshold for sustainMs;
 * then no cue for cooldownMs, and the level must also drop below the threshold first.
 */
export class PainCueDetector {
  private level: number | null = null;
  private lastT: number | null = null;
  private aboveSince: number | null = null;
  private closedSince: number | null = null;
  private lastCue = -Infinity;
  private armed = true;
  readonly opts: PainCueOptions;

  constructor(public baseline: Baseline, opts: Partial<PainCueOptions> = {}) {
    this.opts = { ...DEFAULT_CUE, ...opts };
  }

  setThreshold(t: number) { this.opts.threshold = t; }

  /** Instant AU intensities for one frame; tracks how long the eyes have been closed. */
  intensities(s: Blendshapes, tMs: number): AuIntensities {
    const r = rawActionUnits(s);
    const b = this.baseline;
    const closed = r.closure >= Math.min(0.95, b.closure.median + CLOSED_ABOVE);
    if (!closed) this.closedSince = null;
    else this.closedSince ??= tMs;
    const au43 = this.closedSince != null && tMs - this.closedSince >= AU43_HOLD_MS ? 1 : 0;
    return {
      au4: auIntensity(r.au4, b.au.au4),
      au6: auIntensity(r.au6, b.au.au6),
      au7: auIntensity(r.au7, b.au.au7),
      au9: auIntensity(r.au9, b.au.au9),
      au10: auIntensity(r.au10, b.au.au10),
      au43,
    };
  }

  push(s: Blendshapes | null, tMs: number): CueReading {
    const o = this.opts;
    const gap = this.lastT == null ? Infinity : tMs - this.lastT;
    const coolingDown = tMs - this.lastCue < o.cooldownMs;
    if (!s) {
      // No face: let the level fall back to zero and restart the timers.
      this.aboveSince = null;
      this.closedSince = null;
      if (gap > o.maxGapMs) this.level = null;
      this.lastT = tMs;
      return { t: tMs, aus: null, pspi: 0, raw: 0, level: this.level ?? 0, progress: 0, cue: false, coolingDown };
    }
    if (gap > o.maxGapMs) {
      this.level = null;
      this.aboveSince = null;
    }
    const aus = this.intensities(s, tMs);
    const p = pspi(aus);
    const raw = cueLevel(p);
    const alpha = this.level == null ? 1 : 1 - Math.exp(-Math.max(0, gap) / o.tauMs);
    this.level = this.level == null ? raw : this.level + alpha * (raw - this.level);
    this.lastT = tMs;

    const above = this.level >= o.threshold;
    if (!above) {
      this.aboveSince = null;
      this.armed = true;
    } else this.aboveSince ??= tMs;

    const held = this.aboveSince == null ? 0 : tMs - this.aboveSince;
    let cue = false;
    if (above && this.armed && !coolingDown && held >= o.sustainMs) {
      cue = true;
      this.lastCue = tMs;
      this.armed = false;
    }
    const progress = this.armed && !coolingDown ? Math.min(1, held / o.sustainMs) : 0;
    return { t: tMs, aus, pspi: p, raw, level: Math.round(this.level * 10) / 10, progress, cue, coolingDown: cue || coolingDown };
  }

  /** Start the cooldown now (e.g. after the nurse already asked). */
  snooze(tMs: number) { this.lastCue = tMs; this.armed = false; }

  reset() {
    this.level = null;
    this.lastT = null;
    this.aboveSince = null;
    this.closedSince = null;
    this.lastCue = -Infinity;
    this.armed = true;
  }
}

// ---------------------------------------------------------------- demo trace

/** Small deterministic noise in -1..1 from a number (no Math.random, so the demo and tests repeat). */
export function noise(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** A relaxed face: tiny resting values, jitter, and a natural blink about every 4 s. */
export function neutralFace(tMs: number, jitter = 0.03): Blendshapes {
  const f = Math.floor(tMs / 33);
  const j = (k: number) => clamp01(0.06 + jitter * noise(f * 7 + k));
  const blinking = tMs % 4000 < 150;
  const blink = blinking ? 0.9 : clamp01(0.08 + 0.03 * noise(f * 7 + 99));
  return {
    browDownLeft: j(1), browDownRight: j(2),
    cheekSquintLeft: j(3), cheekSquintRight: j(4),
    eyeSquintLeft: j(5), eyeSquintRight: j(6),
    noseSneerLeft: j(7), noseSneerRight: j(8),
    mouthUpperUpLeft: j(9), mouthUpperUpRight: j(10),
    eyeBlinkLeft: blink, eyeBlinkRight: blink,
  };
}

/** Grimace strength 0..1 over the scripted grimace: 1 s ramp up, 4 s hold, 1 s ease off. */
export function grimaceEnvelope(dt: number): number {
  if (dt < 0 || dt > 6000) return 0;
  if (dt < 1000) return dt / 1000;
  if (dt < 5000) return 1;
  return 1 - (dt - 5000) / 1000;
}

/**
 * Scripted demo frame: a relaxed face, and from `grimaceAt` a pain grimace (brows down,
 * eyes squeezed, nose wrinkled, upper lip raised). Works with no camera.
 */
export function demoFrame(tMs: number, grimaceAt: number | null): Blendshapes {
  const s = neutralFace(tMs);
  const g = grimaceAt == null ? 0 : grimaceEnvelope(tMs - grimaceAt);
  if (g <= 0) return s;
  const add = (k: string, v: number) => { s[k] = clamp01(s[k] + g * v); };
  add('browDownLeft', 0.62); add('browDownRight', 0.6);
  add('eyeSquintLeft', 0.55); add('eyeSquintRight', 0.55);
  add('cheekSquintLeft', 0.45); add('cheekSquintRight', 0.45);
  add('noseSneerLeft', 0.42); add('noseSneerRight', 0.4);
  add('mouthUpperUpLeft', 0.3); add('mouthUpperUpRight', 0.3);
  return s;
}

/** A long deliberate blink (yes) for the demo: eyes closed from `at` for 1 s. */
export function demoBlink(tMs: number, at: number | null): number {
  return at != null && tMs >= at && tMs - at < 1000 ? 0.95 : 0.08;
}
