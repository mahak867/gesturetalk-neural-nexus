// Shift handoff in SBAR form (Situation, Background, Assessment, Recommendation), built
// only from what this device recorded: what the patient said, pain reports, HELP calls,
// the bedside checks in the ward log and signs that are getting harder to make.
// It assists the nurse's own handoff; it is not a clinical record or a diagnosis.
// Pure functions; the caller passes the data in.

import type { WardEntry } from './wardLog';
import type { SignLog } from './drift';
import { signTrend } from './drift';
import { ALARM_ESCALATE_MS, alarmLine, alarmStats, formatWait } from './alarm';
import { requestsFromLog, responseLine, responseStats } from './responseTimes';

export interface SaidItem { text: string; at: number; urgent?: boolean }
export interface BedInfo { unit: string; bed: string; name: string; age: string; notes: string; nurse: string }

export interface HandoffInput {
  hours: number;
  now: number;
  history: SaidItem[];
  ward: WardEntry[];
  /** Ability log for the active person, and sign names by id. */
  signLog?: SignLog;
  signNames?: Record<string, string>;
  bed?: BedInfo;
  /** True while the bed details are still the sample ones. */
  bedSample?: boolean;
}

export interface Handoff {
  from: number;
  to: number;
  hours: number;
  situation: string[];
  background: string[];
  assessment: string[];
  recommendation: string[];
  counts: { said: number; help: number; pain: number; painCues: number; attention: number; fatigue: number; harderSigns: number; alarms: number };
}

export const HANDOFF_PERIODS = [8, 12, 24] as const;
export const HANDOFF_NOTE = 'Made by GestureTalk from on-device data; check before acting.';

export const HEADINGS = {
  situation: { en: 'Situation', hi: 'स्थिति', ta: 'நிலைமை' },
  background: { en: 'Background', hi: 'पृष्ठभूमि', ta: 'பின்னணி' },
  assessment: { en: 'Assessment', hi: 'आकलन', ta: 'மதிப்பீடு' },
  recommendation: { en: 'Recommendation', hi: 'सुझाव', ta: 'பரிந்துரை' },
} as const;
export type SbarKey = keyof typeof HEADINGS;
export const SBAR_KEYS: SbarKey[] = ['situation', 'background', 'assessment', 'recommendation'];

const pad = (n: number) => String(n).padStart(2, '0');
/** Local 24-hour clock time. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Pain level from a spoken pain report such as "I have bad pain in my back (7/10)". */
export function painLevel(text: string): number | null {
  const m = /\((\d{1,2})\/10\)/.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 10 ? n : null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const quote = (s: string, max = 80) => `"${s.length > max ? `${s.slice(0, max - 3)}...` : s}"`;

export function buildHandoff(input: HandoffInput): Handoff {
  const { hours, now } = input;
  const from = now - hours * 3600_000;
  const inPeriod = <T extends { at: number }>(xs: T[]) => xs.filter((x) => x.at >= from && x.at <= now).sort((a, b) => a.at - b.at);

  const said = inPeriod(input.history);
  const pains = said.flatMap((h) => { const level = painLevel(h.text); return level == null ? [] : [{ ...h, level }]; });
  const help = said.filter((h) => h.urgent && painLevel(h.text) == null);
  const other = said.filter((h) => painLevel(h.text) == null && !h.urgent);
  const ward = inPeriod(input.ward);
  const cues = ward.filter((e): e is Extract<WardEntry, { kind: 'pain-cue' }> => e.kind === 'pain-cue');
  const checks = ward.filter((e): e is Extract<WardEntry, { kind: 'attention' }> => e.kind === 'attention');
  const fatigue = ward.filter((e): e is Extract<WardEntry, { kind: 'fatigue' }> => e.kind === 'fatigue');
  const alarms = alarmStats(ward);
  const names = input.signNames ?? {};
  const harder = Object.entries(input.signLog ?? {})
    .filter(([id]) => id in names || !input.signNames)
    .map(([id, days]) => ({ id, name: names[id] ?? id, t: signTrend(days) }))
    .filter((x) => x.t.status === 'harder');

  // Most repeated requests (exact same words), most first.
  const freq = new Map<string, number>();
  other.forEach((h) => freq.set(h.text, (freq.get(h.text) ?? 0) + 1));
  const repeated = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3);

  const situation: string[] = [];
  const b = input.bed;
  if (b) {
    const who = [b.name, b.age && `${b.age} y`].filter(Boolean).join(', ');
    const where = [b.unit, b.bed && `bed ${b.bed}`].filter(Boolean).join(', ');
    situation.push(`${[where, who].filter(Boolean).join(' - ')}${input.bedSample ? ' (sample bed details)' : ''}`);
  }
  situation.push(`Last ${hours} h (${clock(from)}-${clock(now)}): ${plural(said.length, 'message')} from the patient, ${plural(help.length, 'HELP call')}, ${plural(pains.length, 'pain report')}.`);
  if (help.length) situation.push(`HELP called at ${help.map((h) => clock(h.at)).join(', ')}.`);
  const alarmText = alarmLine(alarms);
  if (alarmText) situation.push(alarmText);
  const responseText = responseLine(responseStats(requestsFromLog(ward)));
  if (responseText) situation.push(responseText);
  if (pains.length) {
    const worst = pains.reduce((a, p) => (p.level > a.level ? p : a));
    const last = pains[pains.length - 1];
    situation.push(`Worst pain reported: ${worst.level}/10 at ${clock(worst.at)}; latest ${last.level}/10 at ${clock(last.at)} ${quote(last.text)}.`);
  }

  const background: string[] = [];
  if (b?.notes) background.push(`Notes: ${b.notes}`);
  if (b?.nurse) background.push(`Outgoing nurse: ${b.nurse}`);
  if (repeated.length) background.push(`Asked most: ${repeated.map(([t, n]) => `${quote(t, 40)} x${n}`).join(', ')}.`);
  const recent = other.slice(-3).reverse();
  if (recent.length) background.push(`Latest messages: ${recent.map((h) => `${clock(h.at)} ${quote(h.text, 50)}`).join('; ')}.`);
  if (!said.length) background.push('The patient sent no messages on this device in this period.');

  const assessment: string[] = [];
  if (pains.length >= 2) {
    const first = pains[0].level, last = pains[pains.length - 1].level;
    const trend = last > first ? 'rising' : last < first ? 'easing' : 'unchanged';
    assessment.push(`Pain reports ${trend}: ${pains.map((p) => p.level).join(' -> ')} (out of 10).`);
  }
  if (cues.length) {
    const yes = cues.filter((c) => c.confirmed === 'yes').length;
    const no = cues.filter((c) => c.confirmed === 'no').length;
    const top = Math.max(...cues.map((c) => c.level));
    assessment.push(`Face pain cue: ${plural(cues.length, 'check')}, highest cue ${top}/10; patient confirmed pain ${yes}x, denied ${no}x, no answer ${cues.length - yes - no}x. A cue, not a pain score.`);
  }
  if (checks.length) {
    const last = checks[checks.length - 1];
    const pos = checks.filter((c) => c.positive).length;
    assessment.push(`Attention check: ${plural(checks.length, 'run')}; latest at ${clock(last.at)} with ${plural(last.errors, 'error')}${last.unclear ? `, ${last.unclear} unclear` : ''}, ${last.positive ? 'inattention screen positive' : 'screen negative'}${last.note ? ` (${last.note})` : ''}. ${pos ? `${pos} positive in this period. ` : ''}A screening aid, not a delirium diagnosis.`);
  }
  if (harder.length) assessment.push(`Signs getting harder to make (over days): ${harder.map((h) => h.name).join(', ')}.`);
  if (fatigue.length) {
    assessment.push(`Tiring within the day: app suggested ${fatigue.map((f) => `${f.suggestion} at ${clock(f.at)}${f.accepted ? ' (carer applied)' : ' (not applied)'}`).join('; ')}.`);
  }
  if (!assessment.length) assessment.push('No bedside checks, pain cues or ability changes were recorded on this device in this period.');

  const recommendation: string[] = [];
  if (pains.length) {
    const last = pains[pains.length - 1];
    if (last.level >= 4) recommendation.push(`Reassess pain early in the shift (latest self-report ${last.level}/10 at ${clock(last.at)}).`);
  } else if (cues.some((c) => c.level >= 4 && c.confirmed !== 'no')) recommendation.push('Ask about pain directly: the face cue was raised and not denied.');
  if (alarms.longestWaitMs != null && alarms.longestWaitMs >= ALARM_ESCALATE_MS) {
    recommendation.push(`A HELP alarm waited ${formatWait(alarms.longestWaitMs)} before a carer answered: check it can be heard from where staff are.`);
  }
  if (help.length >= 2) recommendation.push(`Check what prompted ${help.length} HELP calls and keep the call button in reach.`);
  if (checks.some((c) => c.positive)) recommendation.push('Repeat the attention check and complete a full delirium assessment (e.g. CAM-ICU) by a trained assessor.');
  if (repeated.length) recommendation.push(`Follow up the repeated request: ${quote(repeated[0][0], 40)}.`);
  if (harder.length) recommendation.push(`Practise or re-record ${harder.map((h) => h.name).join(', ')} with the patient when rested.`);
  if (fatigue.some((f) => f.accepted)) recommendation.push('Keep the easier settings the carer applied; switch back once the patient is rested.');
  else if (fatigue.length) recommendation.push('Watch for tiring later in the day; offer rest or yes/no questions.');
  if (!said.length) recommendation.push("Check the device and camera are within the patient's reach and view.");
  if (!recommendation.length) recommendation.push('No follow-ups flagged from device data. Continue routine care.');

  return {
    from,
    to: now,
    hours,
    situation,
    background,
    assessment,
    recommendation,
    counts: { said: said.length, help: help.length, pain: pains.length, painCues: cues.length, attention: checks.length, fatigue: fatigue.length, harderSigns: harder.length, alarms: alarms.raised },
  };
}

/** Plain text for Copy, Print and QR. Headings in English with Hindi and Tamil. */
export function handoffText(h: Handoff, opts: { localHeadings?: boolean } = {}): string {
  const { localHeadings = true } = opts;
  const lines: string[] = [`GestureTalk shift handoff (SBAR), ${clock(h.from)}-${clock(h.to)}, last ${h.hours} h`];
  SBAR_KEYS.forEach((k) => {
    const hd = HEADINGS[k];
    lines.push('', `${k[0].toUpperCase()} - ${hd.en}${localHeadings ? ` / ${hd.hi} / ${hd.ta}` : ''}`);
    h[k].forEach((l) => lines.push(`- ${l}`));
  });
  lines.push('', HANDOFF_NOTE);
  return lines.join('\n');
}
