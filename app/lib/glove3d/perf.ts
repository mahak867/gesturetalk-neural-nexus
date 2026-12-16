// Decides whether the 3D view is running smoothly enough to keep, from the time between
// consecutive rendered frames.

export interface FrameMonitorOptions {
  /** Ignore the first frames while shaders compile and the page settles. */
  warmupMs?: number;
  /** Judge over at least this much continuous rendering. */
  windowMs?: number;
  /** A median frame interval above this is "poor" (40 ms ≈ 25 fps). */
  budgetMs?: number;
  /** Intervals longer than this are pauses (tab hidden, nothing to draw), not slow frames. */
  gapMs?: number;
}

export type FrameVerdict = 'measuring' | 'ok' | 'poor';

export class FrameMonitor {
  private readonly warmupMs: number;
  private readonly windowMs: number;
  private readonly budgetMs: number;
  private readonly gapMs: number;
  private start = -1;
  private last = -1;
  private samples: number[] = [];
  private span = 0;
  verdict: FrameVerdict = 'measuring';

  constructor(o: FrameMonitorOptions = {}) {
    this.warmupMs = o.warmupMs ?? 1500;
    this.windowMs = o.windowMs ?? 2500;
    this.budgetMs = o.budgetMs ?? 40;
    this.gapMs = o.gapMs ?? 250;
  }

  /** Record that a frame was rendered at time `now` (ms). Returns the current verdict. */
  frame(now: number): FrameVerdict {
    if (this.start < 0) this.start = now;
    const prev = this.last;
    this.last = now;
    if (this.verdict !== 'measuring' || prev < 0 || now - this.start < this.warmupMs) return this.verdict;
    const dt = now - prev;
    if (dt <= 0 || dt > this.gapMs) return this.verdict;
    this.samples.push(dt);
    this.span += dt;
    if (this.span >= this.windowMs && this.samples.length >= 20) {
      this.verdict = median(this.samples) > this.budgetMs ? 'poor' : 'ok';
    }
    return this.verdict;
  }

  /** Median and 95th percentile frame interval so far, ms. */
  stats(): { median: number; p95: number; frames: number } {
    return { median: median(this.samples), p95: percentile(this.samples, 0.95), frames: this.samples.length };
  }
}

export function percentile(xs: readonly number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

export const median = (xs: readonly number[]) => percentile(xs, 0.5);
