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
    }
  | {
      kind: 'alarm';
      /** When the HELP alarm was raised. */
      at: number;
      /** The urgent message shown on the alarm. */
      message: string;
      /** When a carer tapped "I'm here"; missing while unanswered (or if the app closed first). */
      acknowledgedAt?: number;
      /** True once it waited long enough to turn louder (alarm.ts ALARM_ESCALATE_MS). */
      escalated?: boolean;
    }
  | {
      kind: 'request';
      /** When the patient asked (pain report or a need such as water or the toilet). */
      at: number;
      need: 'pain' | 'need';
      /** The words the patient sent. */
      message: string;
      /** When a nurse or carer marked it "Seen to"; missing while unanswered. */
      acknowledgedAt?: number;
    };

export const WARD_LOG_KEY = 'gt.wardLog.v1';
export const WARD_LOG_MAX = 500;

const isEntries = (v: unknown): v is WardEntry[] => Array.isArray(v);

/** Fired on window after the log changes, so open screens (Nurse tab, waiting chip) refresh. */
export const WARD_LOG_EVENT = 'gt-wardlog';

function store(next: WardEntry[]): WardEntry[] {
  save(WARD_LOG_KEY, next);
  try {
    globalThis.dispatchEvent?.(new Event(WARD_LOG_EVENT));
  } catch {
    /* no window (tests, server) */
  }
  return next;
}

export function loadWardLog(): WardEntry[] {
  return load<WardEntry[]>(WARD_LOG_KEY, [], isEntries);
}

export function addWardEntry(entry: WardEntry): WardEntry[] {
  return store([...loadWardLog(), entry].slice(-WARD_LOG_MAX));
}

/** Entries within the last `hours` hours, newest first. */
export function recentWardEntries(hours: number, now = Date.now(), log = loadWardLog()): WardEntry[] {
  const since = now - hours * 3600_000;
  return log.filter((e) => e.at >= since).sort((a, b) => b.at - a.at);
}

/** Mark HELP alarms raised at these times as acknowledged (and, if so, escalated). */
export function acknowledgeAlarms(raisedAt: number[], acknowledgedAt: number, escalatedAt: number[] = []): WardEntry[] {
  const open = new Set(raisedAt);
  const loud = new Set(escalatedAt);
  const next = loadWardLog().map((e) =>
    e.kind === 'alarm' && open.has(e.at) && e.acknowledgedAt == null
      ? { ...e, acknowledgedAt, ...(loud.has(e.at) ? { escalated: true } : {}) }
      : e,
  );
  return store(next);
}

/** Mark pain and need requests made at these times as seen to by a nurse or carer. */
export function acknowledgeRequests(madeAt: number[], acknowledgedAt: number): WardEntry[] {
  const open = new Set(madeAt);
  const next = loadWardLog().map((e) =>
    e.kind === 'request' && open.has(e.at) && e.acknowledgedAt == null ? { ...e, acknowledgedAt } : e,
  );
  return store(next);
}
