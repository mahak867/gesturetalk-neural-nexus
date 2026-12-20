// Response-time report: how long the patient's requests waited before a nurse or carer
// answered. A request only helps if someone answers it, so the Nurse tab shows, per
// 8-hour shift, how many requests there were, the median and longest wait to
// acknowledgement, and how many were never acknowledged on this device.
//
// Requests come from the bedside log (wardLog.ts):
//  - HELP alarms ('alarm' entries, acknowledged with "I'm here" on the alarm). An alarm
//    whose words carry a pain level, e.g. "(8/10)", counts as pain.
//  - pain reports and needs ('request' entries, acknowledged with "Seen to").
// It measures this device only; it is not a ward-wide audit. Pure functions.

import type { WardEntry } from './wardLog';
import { formatWait } from './alarm';
import { BOARDS } from './vocab';

export type RequestKind = 'help' | 'pain' | 'need';

export interface PatientRequest {
  at: number;
  kind: RequestKind;
  message: string;
  acknowledgedAt?: number;
}

/** Phrases from the other boards that also ask someone to come or do something. */
const EXTRA_NEED_IDS = ['lonely', 'family', 'doctor'];

const NEED_TEXTS: Set<string> = new Set(
  BOARDS.flatMap((b) => b.phrases)
    .filter((p) => !p.urgent && (BOARDS[0].phrases.includes(p) || EXTRA_NEED_IDS.includes(p.id)))
    .flatMap((p) => [p.text.en, p.text.hi, p.text.ta]),
);

const PAIN_RE = /\((\d{1,2})\/10\)/;

/**
 * What kind of request a spoken, non-urgent message is: a pain report from the pain
 * board ("... (7/10)"), a need from the phrase boards (water, toilet, suction...), or null
 * for anything else (yes/no answers, conversation), which needs no acknowledgement.
 */
export function requestKind(text: string): 'pain' | 'need' | null {
  const t = text.trim();
  if (PAIN_RE.test(t)) return 'pain';
  if (NEED_TEXTS.has(t)) return 'need';
  return null;
}

/** All requests in the log, oldest first. */
export function requestsFromLog(entries: WardEntry[]): PatientRequest[] {
  return entries
    .flatMap((e): PatientRequest[] => {
      if (e.kind === 'alarm') {
        return [{ at: e.at, kind: PAIN_RE.test(e.message) ? 'pain' : 'help', message: e.message, acknowledgedAt: e.acknowledgedAt }];
      }
      if (e.kind === 'request') return [{ at: e.at, kind: e.need, message: e.message, acknowledgedAt: e.acknowledgedAt }];
      return [];
    })
    .sort((a, b) => a.at - b.at);
}

/** Pain and need requests still waiting for "Seen to" (HELP alarms are answered on the alarm itself). */
export function openRequests(entries: WardEntry[]): PatientRequest[] {
  return requestsFromLog(entries.filter((e) => e.kind === 'request' && e.acknowledgedAt == null));
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface ResponseStats {
  requests: number;
  byKind: Record<RequestKind, number>;
  acknowledged: number;
  /** Never acknowledged on this device (still waiting, or the app was closed). */
  unanswered: number;
  medianWaitMs: number | null;
  longestWaitMs: number | null;
}

export function responseStats(reqs: PatientRequest[]): ResponseStats {
  const acked = reqs.filter((r) => r.acknowledgedAt != null);
  // A clock change can put the answer before the request; count it as answered but leave its wait out.
  const waits = acked.flatMap((r) => (r.acknowledgedAt! >= r.at ? [r.acknowledgedAt! - r.at] : []));
  return {
    requests: reqs.length,
    byKind: {
      help: reqs.filter((r) => r.kind === 'help').length,
      pain: reqs.filter((r) => r.kind === 'pain').length,
      need: reqs.filter((r) => r.kind === 'need').length,
    },
    acknowledged: acked.length,
    unanswered: reqs.length - acked.length,
    medianWaitMs: median(waits),
    longestWaitMs: waits.length ? Math.max(...waits) : null,
  };
}

export const SHIFT_HOURS = 8;
/** Default first shift start (local time): 06-14, 14-22, 22-06. */
export const DEFAULT_SHIFT_START_HOUR = 6;

/** Start (ms) of the 8-hour shift that contains `at`, in local time. */
export function shiftStart(at: number, startHour = DEFAULT_SHIFT_START_HOUR): number {
  const d = new Date(at);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Walk from the previous day's start so times before startHour fall in last night's shift.
  for (let k = 0; k < 2 * (24 / SHIFT_HOURS) + 1; k++) {
    const from = new Date(day - 86_400_000).setHours(startHour + k * SHIFT_HOURS, 0, 0, 0);
    const next = new Date(day - 86_400_000).setHours(startHour + (k + 1) * SHIFT_HOURS, 0, 0, 0);
    if (at >= from && at < next) return from;
  }
  return day;
}

export interface ShiftReport extends ResponseStats {
  from: number;
  to: number;
}

/**
 * Requests split into 8-hour shifts, newest shift first. Covers the last `shifts` shifts
 * up to `now`, including empty ones so a quiet shift still shows.
 */
export function shiftReports(reqs: PatientRequest[], now: number, shifts = 3, startHour = DEFAULT_SHIFT_START_HOUR): ShiftReport[] {
  const out: ShiftReport[] = [];
  let from = shiftStart(now, startHour);
  for (let i = 0; i < shifts; i++) {
    const to = new Date(from).setHours(new Date(from).getHours() + SHIFT_HOURS);
    const inShift = reqs.filter((r) => r.at >= from && r.at < to);
    out.push({ from, to, ...responseStats(inShift) });
    from = shiftStart(from - 1, startHour);
  }
  return out;
}

/**
 * One handoff line, e.g. "Requests answered: 6 (HELP 2, pain 1, needs 3); median wait
 * 1 min 10 s, longest 4 min; 1 not acknowledged on this device."
 */
export function responseLine(s: ResponseStats): string | null {
  if (!s.requests) return null;
  const kinds = [
    s.byKind.help && `HELP ${s.byKind.help}`,
    s.byKind.pain && `pain ${s.byKind.pain}`,
    s.byKind.need && `needs ${s.byKind.need}`,
  ].filter(Boolean);
  const parts = [`Patient requests: ${s.requests} (${kinds.join(', ')})`];
  if (s.medianWaitMs != null && s.longestWaitMs != null) parts.push(`median wait to a carer's answer ${formatWait(s.medianWaitMs)}, longest ${formatWait(s.longestWaitMs)}`);
  if (s.unanswered) parts.push(`${s.unanswered} not acknowledged on this device`);
  return `${parts.join('; ')}.`;
}
