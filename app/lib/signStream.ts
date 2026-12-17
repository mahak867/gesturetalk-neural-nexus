// The live path from feature frames to signs, shared by Talk and by the tests:
// a Segmenter that starts clean whenever the input drops out (the hand left the
// camera picture, or the glove lost its link), ignores the first moments after it
// comes back while tracking settles, and keeps a best guess for the sign being made.

import { classify, Segmenter, type SegmenterPhase, type Seq } from './recognizer';

export interface LiveGuess {
  signId: string;
  /** 0..1, how close the sign so far is to that taught sign. */
  closeness: number;
}

/** Frames ignored after the input comes back, while the tracking settles. */
export const WARMUP_FRAMES = 12;
/** A gap this long between frames means the hand left the picture (or the glove dropped out). */
export const GAP_MS = 200;
const GUESS_EVERY_MS = 250;

export interface SignTemplate {
  id: string;
  samples: Seq[];
}

export class SignStream {
  private seg: Segmenter;
  private lastAt = -Infinity;
  private warm = 0;
  private guessAt = -Infinity;
  guess: LiveGuess | null = null;

  constructor(private rest: number[], private templates: () => SignTemplate[] = () => []) {
    this.seg = new Segmenter(rest);
  }

  get phase(): SegmenterPhase {
    return this.warm > 0 ? 'rest' : this.seg.phase;
  }
  get busy(): boolean {
    return this.warm > 0 ? false : this.seg.busy;
  }
  get holdProgress(): number {
    return this.warm > 0 ? 0 : this.seg.holdProgress;
  }

  /** One feature frame at time `now` (ms). Returns a finished sign's frames, or null. */
  push(x: number[], now: number): Seq | null {
    if (now - this.lastAt > GAP_MS) {
      this.seg = new Segmenter(this.rest);
      this.warm = WARMUP_FRAMES;
      this.guess = null;
    }
    this.lastAt = now;
    if (this.warm > 0) {
      this.warm--;
      return null;
    }
    const out = this.seg.push(x);
    if (this.seg.phase !== 'active') this.guess = null;
    else if (now - this.guessAt > GUESS_EVERY_MS && this.seg.current.length >= 8) {
      this.guessAt = now;
      const list = this.templates().filter((t) => t.samples.length > 0);
      const m = list.length ? classify(this.seg.current, list) : null;
      this.guess = m?.closest ? { signId: m.closest, closeness: Math.round(Math.max(0, 1 - m.distance / m.limit) * 100) / 100 } : null;
    }
    return out;
  }
}
