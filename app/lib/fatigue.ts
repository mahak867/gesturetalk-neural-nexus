// Tiring within the day. drift.ts watches signs change over weeks; this watches the last
// 30-60 minutes. When looking-to-choose gets less accurate or slower, or signs come out
// further from how they were taught, the app suggests an easier setup: a longer dwell,
// bigger tiles, or choosing between two big halves. The carer decides; nothing is applied
// by itself. Pure functions; the caller keeps the samples (in memory only).

export type FatigueSample =
  | {
      kind: 'gaze';
      at: number;
      /** Distance from the eye pointer to the centre of the chosen button, as a share of the screen diagonal. */
      error: number;
      /** Time from first resting on a button to choosing (ms). */
      ms: number;
    }
  | {
      kind: 'sign';
      at: number;
      /** Distance to the sign's taught examples / its reject limit (0 = perfect, 1 = edge of refusal). */
      ratio: number;
      accepted: boolean;
    };

export type FatigueSuggestion = 'longer dwell' | 'bigger tiles' | 'yes/no halves';
export const FATIGUE_SUGGESTIONS: FatigueSuggestion[] = ['longer dwell', 'bigger tiles', 'yes/no halves'];

export interface FatigueOptions {
  /** Look back this far (minutes). */
  windowMin?: number;
  /** The most recent part compared against the rest (minutes). */
  recentMin?: number;
  /** Fewest samples on each side before judging. */
  minEach?: number;
}

export interface FatigueSignal {
  baseline: number;
  recent: number;
  nBase: number;
  nRecent: number;
  worse: boolean;
}

export interface FatigueReading {
  gazeError: FatigueSignal | null;
  chooseMs: FatigueSignal | null;
  signRatio: FatigueSignal | null;
  signMisses: FatigueSignal | null;
  suggestion: FatigueSuggestion | null;
  /** Plain-language reasons, for the banner and the log. */
  reasons: string[];
}

// Thresholds: the recent part must be worse by both a share and an absolute amount,
// so a few noisy picks do not trigger a suggestion.
export const LIMITS = {
  gazeError: { factor: 1.3, abs: 0.015 },
  chooseMs: { factor: 1.3, abs: 400 },
  signRatio: { abs: 0.15 },
  signMisses: { abs: 0.2 },
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function signal(base: number[], recent: number[], minEach: number, worse: (b: number, r: number) => boolean): FatigueSignal | null {
  if (base.length < minEach || recent.length < minEach) return null;
  const b = mean(base), r = mean(recent);
  return { baseline: b, recent: r, nBase: base.length, nRecent: recent.length, worse: worse(b, r) };
}

export function assessFatigue(samples: FatigueSample[], now: number, opts: FatigueOptions = {}): FatigueReading {
  const { windowMin = 45, recentMin = 15, minEach = 5 } = opts;
  const from = now - windowMin * 60_000;
  const split = now - recentMin * 60_000;
  const inWin = samples.filter((s) => s.at >= from && s.at <= now);
  const gaze = inWin.filter((s): s is Extract<FatigueSample, { kind: 'gaze' }> => s.kind === 'gaze');
  // Movements nowhere near a sign (refused at twice the limit or more) are other movements.
  const signs = inWin.filter((s): s is Extract<FatigueSample, { kind: 'sign' }> => s.kind === 'sign' && Number.isFinite(s.ratio) && s.ratio >= 0 && (s.accepted || s.ratio < 2));
  const parts = <T extends { at: number }>(xs: T[]) => [xs.filter((x) => x.at < split), xs.filter((x) => x.at >= split)] as const;
  const [gB, gR] = parts(gaze);
  const [sB, sR] = parts(signs);

  const gazeError = signal(gB.map((g) => g.error), gR.map((g) => g.error), minEach,
    (b, r) => r >= b * LIMITS.gazeError.factor && r - b >= LIMITS.gazeError.abs);
  const chooseMs = signal(gB.map((g) => g.ms), gR.map((g) => g.ms), minEach,
    (b, r) => r >= b * LIMITS.chooseMs.factor && r - b >= LIMITS.chooseMs.abs);
  const signRatio = signal(sB.map((s) => Math.min(s.ratio, 2)), sR.map((s) => Math.min(s.ratio, 2)), minEach,
    (b, r) => r - b >= LIMITS.signRatio.abs);
  const signMisses = signal(sB.map((s) => (s.accepted ? 0 : 1)), sR.map((s) => (s.accepted ? 0 : 1)), minEach,
    (b, r) => r - b >= LIMITS.signMisses.abs);

  const reasons: string[] = [];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  if (gazeError?.worse) reasons.push(`Eye pointing is less accurate (off by ${pct(gazeError.recent)} of the screen, was ${pct(gazeError.baseline)})`);
  if (chooseMs?.worse) reasons.push(`Choosing with the eyes is slower (${(chooseMs.recent / 1000).toFixed(1)} s, was ${(chooseMs.baseline / 1000).toFixed(1)} s)`);
  if (signMisses?.worse) reasons.push(`More signs are not understood (${pct(signMisses.recent)}, was ${pct(signMisses.baseline)})`);
  if (signRatio?.worse) reasons.push('Signs are further from how they were taught');

  const signsWorse = !!(signMisses?.worse || signRatio?.worse);
  const n = [gazeError?.worse, chooseMs?.worse, signsWorse].filter(Boolean).length;
  let suggestion: FatigueSuggestion | null = null;
  if (signsWorse || n >= 2) suggestion = 'yes/no halves';
  else if (gazeError?.worse) suggestion = 'bigger tiles';
  else if (chooseMs?.worse) suggestion = 'longer dwell';
  return { gazeError, chooseMs, signRatio, signMisses, suggestion, reasons };
}

/**
 * Offer a suggestion only if the carer has not answered the same one in the last
 * `cooldownMin` minutes (so a "not now" is respected).
 */
export function shouldOffer(s: FatigueSuggestion | null, answered: Partial<Record<FatigueSuggestion, number>>, now: number, cooldownMin = 30): boolean {
  if (!s) return false;
  const last = answered[s];
  return last == null || now - last >= cooldownMin * 60_000;
}

/** Keep only samples from the last `keepMin` minutes. */
export function trimSamples(samples: FatigueSample[], now: number, keepMin = 60): FatigueSample[] {
  return samples.filter((s) => s.at >= now - keepMin * 60_000);
}
