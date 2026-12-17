'use client';

import { useEffect, useRef } from 'react';
import { useGlove } from './useGlove';
import { activeFingers, features } from '../lib/sensors';
import type { SegmenterPhase, Seq } from '../lib/recognizer';
import { SignStream, type LiveGuess } from '../lib/signStream';
import type { Profile } from '../lib/profiles';

export type { LiveGuess };
export interface LiveRef {
  features: number[] | null;
  busy: boolean;
  holdProgress: number;
  button: boolean;
  phase: SegmenterPhase;
  /** Best match for the sign being made right now (null at rest or with nothing taught). */
  guess: LiveGuess | null;
  /** When the last frame arrived (performance.now()), to tell a hand in view from one that left. */
  at: number;
}

/**
 * Turns the glove's frame stream into sign segments using the profile's
 * calibration. Translation and recording both use this, so a sign is captured
 * exactly the same way when it is taught and when it is used.
 */
export function useSegments(profile: Profile | null, onSegment: (seg: Seq) => void, enabled = true) {
  const { subscribe } = useGlove();
  const live = useRef<LiveRef>({ features: null, busy: false, holdProgress: 0, button: false, phase: 'rest', guess: null, at: 0 });
  const cb = useRef(onSegment);
  useEffect(() => {
    cb.current = onSegment;
  }, [onSegment]);

  const cal = profile?.calibration;
  const rest = profile?.rest;
  const signs = profile?.signs;
  const signsRef = useRef(signs);
  useEffect(() => {
    signsRef.current = signs;
  }, [signs]);

  useEffect(() => {
    if (!enabled || !cal || !rest) return;
    const active = activeFingers(cal);
    const stream = new SignStream(rest, () => (signsRef.current ?? []).map((s) => ({ id: s.id, samples: s.samples })));
    return subscribe((f) => {
      const now = performance.now();
      const x = features(f, cal, active);
      const out = stream.push(x, now);
      live.current = { features: x, busy: stream.busy, holdProgress: stream.holdProgress, button: f.button, phase: stream.phase, guess: stream.guess, at: now };
      if (out) cb.current(out);
    });
  }, [subscribe, enabled, cal, rest]);

  return live;
}
