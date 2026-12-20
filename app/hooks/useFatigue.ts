'use client';

// In-memory store for within-day fatigue samples (never saved, nothing leaves the device).
// The eye pointer and the sign reader call recordFatigue; the banner reads the offer.

import { useSyncExternalStore } from 'react';
import { assessFatigue, shouldOffer, trimSamples, type FatigueReading, type FatigueSample, type FatigueSuggestion } from '../lib/fatigue';

/** `reasons` is English (for the log); `reading` lets the banner word them in the carer's language. */
export interface FatigueOffer { suggestion: FatigueSuggestion; reasons: string[]; reading: FatigueReading }

let samples: FatigueSample[] = [];
let offer: FatigueOffer | null = null;
let answered: Partial<Record<FatigueSuggestion, number>> = {};
let lastCheck = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function recordFatigue(s: FatigueSample): void {
  samples = [...trimSamples(samples, s.at), s];
  // Re-check at most every 5 s: the windows are tens of minutes long.
  if (s.at - lastCheck < 5000) return;
  lastCheck = s.at;
  const r = assessFatigue(samples, s.at);
  const next = shouldOffer(r.suggestion, answered, s.at) && r.suggestion ? { suggestion: r.suggestion, reasons: r.reasons, reading: r } : null;
  if (next?.suggestion !== offer?.suggestion) {
    offer = next;
    emit();
  }
}

/** The carer answered: remember it (cooldown) and, if applied, start a fresh baseline. */
export function answerFatigue(s: FatigueSuggestion, applied: boolean, at = Date.now()): void {
  answered = { ...answered, [s]: at };
  if (applied) samples = [];
  offer = null;
  emit();
}

/** For tests and the guided demo. */
export function resetFatigue(): void {
  samples = [];
  offer = null;
  answered = {};
  lastCheck = 0;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export function useFatigueOffer(): FatigueOffer | null {
  return useSyncExternalStore(subscribe, () => offer, () => null);
}
