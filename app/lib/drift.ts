// Ability drift: is a sign getting harder for this person to make?
//
// With ALS, MS or after a stroke, movement changes over weeks. Every time a sign is
// recognised (or narrowly missed), we log how close the movement came to the person's
// own recorded examples, as a share of that sign's reject limit: 0 is a perfect match,
// 1 is the edge of being refused. Per sign and per day we keep only counts and sums,
// so the log stays tiny and holds no movement data. A rising trend means the sign is
// drifting away from how it was taught, and the Signs screen suggests practising it again
// before it starts failing. Pure functions; the caller owns storage.

export interface DayStat {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** Attempts counted (recognised + near misses). */
  n: number;
  /** Sum of distance / limit, each capped at MAX_RATIO. */
  ratioSum: number;
  /** Near misses: closest to this sign but refused. */
  misses: number;
}

/** Per sign id, oldest day first. */
export type SignLog = Record<string, DayStat[]>;

export const MAX_RATIO = 2;
export const KEEP_DAYS = 60;

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar day for a timestamp. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole days between two YYYY-MM-DD keys (b − a). */
export function daysBetween(a: string, b: string): number {
  const t = (k: string) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
  return Math.round((t(b) - t(a)) / 86_400_000);
}

/**
 * Add one attempt. `ratio` = distance / the sign's limit. Attempts that were nowhere near
 * the sign (ratio ≥ MAX_RATIO and refused) are ignored: they are probably other movements.
 */
export function logAttempt(log: SignLog, signId: string, ratio: number, accepted: boolean, at: number, keepDays = KEEP_DAYS): SignLog {
  if (!Number.isFinite(ratio) || ratio < 0) return log;
  if (!accepted && ratio >= MAX_RATIO) return log;
  const day = dayKey(at);
  const days = [...(log[signId] ?? [])];
  const last = days[days.length - 1];
  const r = Math.min(ratio, MAX_RATIO);
  if (last?.day === day) days[days.length - 1] = { ...last, n: last.n + 1, ratioSum: last.ratioSum + r, misses: last.misses + (accepted ? 0 : 1) };
  else days.push({ day, n: 1, ratioSum: r, misses: accepted ? 0 : 1 });
  const kept = days.filter((d) => daysBetween(d.day, day) < keepDays);
  return { ...log, [signId]: kept };
}

/** Drop the log of signs that no longer exist. */
export function pruneLog(log: SignLog, signIds: string[]): SignLog {
  const keep = new Set(signIds);
  return Object.fromEntries(Object.entries(log).filter(([id]) => keep.has(id)));
}

/** Start a sign's trend afresh (after it is re-recorded, old distances no longer apply). */
export function forgetSign(log: SignLog, signId: string): SignLog {
  if (!(signId in log)) return log;
  const { [signId]: _gone, ...rest } = log;
  void _gone;
  return rest;
}

export function isSignLog(v: unknown): v is SignLog {
  return (
    !!v && typeof v === 'object' && !Array.isArray(v) &&
    Object.values(v).every(
      (days) => Array.isArray(days) && days.every((d) => d && typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day) &&
        [d.n, d.ratioSum, d.misses].every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)),
    )
  );
}

export type DriftStatus = 'not-enough' | 'steady' | 'harder' | 'easier';

export interface Trend {
  status: DriftStatus;
  /** Mean closeness (distance / limit) over the last few days used, and before them. */
  recent: number;
  baseline: number;
  /** Least-squares change in daily mean per week. */
  perWeek: number;
  days: number;
  attempts: number;
  /** Share of recent attempts that were refused. */
  recentMissRate: number;
}

const mean = (days: DayStat[]) => {
  const n = days.reduce((s, d) => s + d.n, 0);
  return n ? days.reduce((s, d) => s + d.ratioSum, 0) / n : 0;
};

/**
 * Trend for one sign. Needs at least `minDays` days and `minAttempts` attempts.
 * "harder": the last `recentDays` days are clearly further from the taught examples
 * than before and still rising, or most recent attempts sit near the refuse edge.
 */
export function signTrend(days: DayStat[], opts: { minDays?: number; minAttempts?: number; recentDays?: number; delta?: number } = {}): Trend {
  const { minDays = 4, minAttempts = 12, recentDays = 3, delta = 0.15 } = opts;
  const attempts = days.reduce((s, d) => s + d.n, 0);
  const base: Trend = { status: 'not-enough', recent: 0, baseline: 0, perWeek: 0, days: days.length, attempts, recentMissRate: 0 };
  if (days.length < minDays || attempts < minAttempts) return base;
  const recentSet = days.slice(-recentDays);
  const earlier = days.slice(0, -recentDays);
  const recent = mean(recentSet);
  const baseline = mean(earlier);
  const recentN = recentSet.reduce((s, d) => s + d.n, 0);
  const recentMissRate = recentN ? recentSet.reduce((s, d) => s + d.misses, 0) / recentN : 0;
  // Least squares of daily means against day number.
  const xs = days.map((d) => daysBetween(days[0].day, d.day));
  const ys = days.map((d) => d.ratioSum / d.n);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const slope = sxx ? xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx : 0;
  const perWeek = slope * 7;
  let status: DriftStatus = 'steady';
  if ((recent - baseline >= delta && perWeek > 0) || recent >= 0.85 || recentMissRate >= 0.4) status = 'harder';
  else if (baseline - recent >= delta && perWeek < 0) status = 'easier';
  return { status, recent, baseline, perWeek, days: days.length, attempts, recentMissRate };
}

/** Daily mean closeness for the last `span` days up to `today` (null = no attempts that day), for a sparkline. */
export function dailySeries(days: DayStat[], today: string, span = 14): (number | null)[] {
  const byDay = new Map(days.map((d) => [d.day, d.ratioSum / d.n]));
  const out: (number | null)[] = [];
  const t = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  for (let i = span - 1; i >= 0; i--) {
    const d = new Date(t - i * 86_400_000);
    const k = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    out.push(byDay.get(k) ?? null);
  }
  return out;
}
