// Shared bedside log for the Nurse screen. Each check writes its own entries here,
// and the handoff summary reads them. Stored on this device only.

import { load, save } from './storage';

export type WardEntry =
  | {
      kind: 'attention';
      at: number;
      /** Letters where the patient got it wrong (missed an A or signed yes on another letter). */
      errors: number;
      /** Letters the app could not read clearly enough to score. */
      unclear: number;
      /** Inattention (CAM-ICU feature 2) is positive when errors > 2. */
      positive: boolean;
      /** Optional nurse-entered context, e.g. RASS score. */
      note?: string;
    }
  | {
      kind: 'pain-cue';
      at: number;
      /** 0-10 style level from the face pain cue (a cue, not a clinical score). */
      level: number;
      /** Whether the patient confirmed the pain (blink or sign), denied it, or did not answer. */
      confirmed: 'yes' | 'no' | 'no-answer';
    }
  | {
      kind: 'fatigue';
      at: number;
      /** What the app suggested, e.g. 'longer dwell' or 'bigger tiles'. */
      suggestion: string;
      accepted: boolean;
    };

export const WARD_LOG_KEY = 'gt.wardLog.v1';
export const WARD_LOG_MAX = 500;

const isEntries = (v: unknown): v is WardEntry[] => Array.isArray(v);

export function loadWardLog(): WardEntry[] {
  return load<WardEntry[]>(WARD_LOG_KEY, [], isEntries);
}

export function addWardEntry(entry: WardEntry): WardEntry[] {
  const next = [...loadWardLog(), entry].slice(-WARD_LOG_MAX);
  save(WARD_LOG_KEY, next);
  return next;
}

/** Entries within the last `hours` hours, newest first. */
export function recentWardEntries(hours: number, now = Date.now(), log = loadWardLog()): WardEntry[] {
  const since = now - hours * 3600_000;
  return log.filter((e) => e.at >= since).sort((a, b) => b.at - a.at);
}
