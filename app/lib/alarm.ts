// HELP alarm escalation and its record for the handoff.
//
// While a HELP alarm is up, the chime keeps sounding and the message is spoken again
// every ALARM_REPEAT_MS. After ALARM_ESCALATE_MS with no carer answer, the alarm turns
// louder and more urgent. Raised and acknowledged times go to the ward log so the
// handoff can say how long HELP waited. Pure functions.

import type { WardEntry } from './wardLog';

export const ALARM_REPEAT_MS = 30_000;
export const ALARM_ESCALATE_MS = 120_000;

export type AlarmStage = 'normal' | 'escalated';

export function alarmStage(raisedAt: number, now: number): AlarmStage {
  return now - raisedAt >= ALARM_ESCALATE_MS ? 'escalated' : 'normal';
}

/** True when the spoken message is due again (every ALARM_REPEAT_MS after it was raised). */
export function repeatDue(raisedAt: number, lastSpokenAt: number, now: number): boolean {
  if (now - raisedAt < ALARM_REPEAT_MS) return false;
  return now - lastSpokenAt >= ALARM_REPEAT_MS;
}

/** "1 min 40 s", "45 s", "3 min". */
export function formatWait(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  if (!min) return `${sec} s`;
  return sec ? `${min} min ${sec} s` : `${min} min`;
}

type AlarmEntry = Extract<WardEntry, { kind: 'alarm' }>;

export interface AlarmStats {
  raised: number;
  acknowledged: number;
  /** Raised and never acknowledged on this device (still up, or the app was closed). */
  unanswered: number;
  /** Longest raise-to-acknowledge time among acknowledged alarms, ms; null if none. */
  longestWaitMs: number | null;
  medianWaitMs: number | null;
  /** Acknowledged alarms that waited long enough to turn louder. */
  escalated: number;
}

export function alarmStats(entries: WardEntry[]): AlarmStats {
  const alarms = entries.filter((e): e is AlarmEntry => e.kind === 'alarm');
  const waits = alarms.flatMap((a) => (a.acknowledgedAt != null && a.acknowledgedAt >= a.at ? [a.acknowledgedAt - a.at] : [])).sort((a, b) => a - b);
  const mid = waits.length >> 1;
  return {
    raised: alarms.length,
    acknowledged: waits.length,
    unanswered: alarms.length - waits.length,
    longestWaitMs: waits.length ? waits[waits.length - 1] : null,
    medianWaitMs: waits.length ? (waits.length % 2 ? waits[mid] : (waits[mid - 1] + waits[mid]) / 2) : null,
    escalated: waits.filter((w) => w >= ALARM_ESCALATE_MS).length,
  };
}

/** One handoff line, e.g. "HELP alarm raised 3 times, longest wait 1 min 40 s before a carer answered." */
export function alarmLine(s: AlarmStats): string | null {
  if (!s.raised) return null;
  const parts = [`HELP alarm raised ${s.raised} ${s.raised === 1 ? 'time' : 'times'}`];
  if (s.longestWaitMs != null) parts.push(`longest wait ${formatWait(s.longestWaitMs)} before a carer answered`);
  if (s.medianWaitMs != null && s.acknowledged >= 3) parts.push(`median ${formatWait(s.medianWaitMs)}`);
  if (s.unanswered) parts.push(`${s.unanswered} not acknowledged on this device`);
  return `${parts.join(', ')}.`;
}
