// Export the handoff period as a FHIR R4 Bundle (type "collection"), so a hospital
// system can take in what this device recorded. Pure functions.
//
// Codes: only plain text and GestureTalk's own system "urn:gesturetalk". No LOINC or
// SNOMED CT codes are used, because none has been mapped and checked for these items;
// a hospital that wants them should map these local codes itself.
//
// What goes in:
//  - each patient message            -> Observation (valueString), with the self-reported pain level when it has one
//  - each HELP alarm                 -> Observation (raised, acknowledged, wait in seconds)
//  - each face pain cue              -> Observation (cue level, patient's answer)
//  - each attention check            -> QuestionnaireResponse (errors, unclear, screen result)
//  - each fatigue suggestion         -> Observation
// It is device data for the nurse's review, not a clinical record or a diagnosis.

import type { WardEntry } from './wardLog';
import type { BedInfo, SaidItem } from './handoff';
import { HANDOFF_NOTE, painLevel } from './handoff';

export const GT_SYSTEM = 'urn:gesturetalk';

export interface FhirInput {
  hours: number;
  now: number;
  history: SaidItem[];
  ward: WardEntry[];
  bed?: BedInfo;
  /** Sample bed details are never exported as a patient. */
  bedSample?: boolean;
}

export interface Coding { system: string; code: string; display?: string }
export interface CodeableConcept { coding?: Coding[]; text?: string }
export interface Reference { reference: string; display?: string }
export interface Annotation { text: string }
export interface Quantity { value: number; unit: string }

export interface ObservationComponent {
  code: CodeableConcept;
  valueInteger?: number;
  valueString?: string;
  valueBoolean?: boolean;
  valueQuantity?: Quantity;
  valueDateTime?: string;
}

export interface Observation {
  resourceType: 'Observation';
  id: string;
  status: 'registered' | 'preliminary' | 'final' | 'amended';
  code: CodeableConcept;
  subject?: Reference;
  effectiveDateTime?: string;
  effectivePeriod?: { start: string; end?: string };
  valueString?: string;
  valueInteger?: number;
  valueBoolean?: boolean;
  component?: ObservationComponent[];
  note?: Annotation[];
}

export interface QuestionnaireResponseItem {
  linkId: string;
  text?: string;
  answer?: { valueInteger?: number; valueBoolean?: boolean; valueString?: string }[];
}

export interface QuestionnaireResponse {
  resourceType: 'QuestionnaireResponse';
  id: string;
  status: 'in-progress' | 'completed' | 'amended' | 'entered-in-error' | 'stopped';
  subject?: Reference;
  authored: string;
  item: QuestionnaireResponseItem[];
}

export interface Patient { resourceType: 'Patient'; id: string; name?: { text: string }[] }

export type FhirResource = Observation | QuestionnaireResponse | Patient;

export interface Bundle {
  resourceType: 'Bundle';
  id: string;
  meta: { tag: Coding[] };
  type: 'collection';
  timestamp: string;
  entry: { fullUrl: string; resource: FhirResource }[];
}

const iso = (ms: number) => new Date(ms).toISOString();
const code = (c: string, display: string): CodeableConcept => ({ coding: [{ system: GT_SYSTEM, code: c, display }], text: display });

/** FNV-1a 32-bit, for stable ids (the same data always gives the same Bundle). */
function fnv(s: string, seed: number): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A stable UUID-shaped string for a resource id, for urn:uuid: full URLs. */
export function stableUuid(key: string): string {
  const hex = [1, 2, 3, 4].map((seed) => fnv(key, seed).toString(16).padStart(8, '0')).join('');
  // Version 5-style nibble and RFC 4122 variant, so validators accept the shape.
  const h = `${hex.slice(0, 12)}5${hex.slice(13, 16)}${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17)}`;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const NOT_DIAGNOSIS = 'Recorded by GestureTalk on this device; a screening or communication aid, not a diagnosis.';

export function handoffToFhir(input: FhirInput): Bundle {
  const { hours, now } = input;
  const from = now - hours * 3600_000;
  const inPeriod = <T extends { at: number }>(xs: T[]) => xs.filter((x) => x.at >= from && x.at <= now).sort((a, b) => a.at - b.at);
  const entries: { fullUrl: string; resource: FhirResource }[] = [];
  const add = (r: FhirResource) => entries.push({ fullUrl: `urn:uuid:${stableUuid(r.id)}`, resource: r });

  let subject: Reference | undefined;
  const b = input.bed;
  if (b && !input.bedSample && (b.name || b.bed)) {
    const id = `gt-patient-${fnv(`${b.unit}|${b.bed}|${b.name}`, 0).toString(16)}`;
    const name = b.name.trim();
    add({ resourceType: 'Patient', id, ...(name ? { name: [{ text: name }] } : {}) });
    subject = { reference: entries[0].fullUrl, display: [name, b.unit, b.bed && `bed ${b.bed}`].filter(Boolean).join(', ') };
  }
  const subj = subject ? { subject } : {};

  inPeriod(input.history).forEach((h, i) => {
    const level = painLevel(h.text);
    add({
      resourceType: 'Observation',
      id: `gt-msg-${h.at}-${i}`,
      status: 'final',
      code: code('patient-message', 'Message from the patient (GestureTalk)'),
      ...subj,
      effectiveDateTime: iso(h.at),
      valueString: h.text,
      ...(level != null || h.urgent
        ? {
            component: [
              ...(level != null ? [{ code: code('self-reported-pain-level', 'Self-reported pain, 0-10'), valueInteger: level }] : []),
              ...(h.urgent ? [{ code: code('urgent', 'Marked urgent (HELP)'), valueBoolean: true }] : []),
            ],
          }
        : {}),
    });
  });

  inPeriod(input.ward).forEach((e, i) => {
    const id = `gt-${e.kind}-${e.at}-${i}`;
    if (e.kind === 'alarm') {
      const waitS = e.acknowledgedAt != null && e.acknowledgedAt >= e.at ? Math.round((e.acknowledgedAt - e.at) / 1000) : null;
      add({
        resourceType: 'Observation',
        id,
        status: e.acknowledgedAt != null ? 'final' : 'preliminary',
        code: code('help-alarm', 'HELP alarm raised by the patient'),
        ...subj,
        effectivePeriod: { start: iso(e.at), ...(e.acknowledgedAt != null ? { end: iso(e.acknowledgedAt) } : {}) },
        valueString: e.message,
        component: [
          { code: code('acknowledged', 'Acknowledged by a carer on this device'), valueBoolean: e.acknowledgedAt != null },
          ...(waitS != null ? [{ code: code('time-to-acknowledge', 'Time from raised to acknowledged'), valueQuantity: { value: waitS, unit: 's' } }] : []),
        ],
        ...(e.acknowledgedAt == null ? { note: [{ text: 'Not acknowledged on this device (still up, or the app was closed).' }] } : {}),
      });
    } else if (e.kind === 'pain-cue') {
      add({
        resourceType: 'Observation',
        id,
        status: 'final',
        code: code('face-pain-cue', 'Face pain cue, 0-10 (a cue, not a pain score)'),
        ...subj,
        effectiveDateTime: iso(e.at),
        valueInteger: e.level,
        component: [{ code: code('patient-confirmed-pain', 'Patient answer when asked about pain'), valueString: e.confirmed }],
        note: [{ text: NOT_DIAGNOSIS }],
      });
    } else if (e.kind === 'attention') {
      add({
        resourceType: 'QuestionnaireResponse',
        id,
        status: 'completed',
        ...subj,
        authored: iso(e.at),
        item: [
          { linkId: 'test', text: 'GestureTalk attention check (letters test, CAM-ICU feature 2 style screen)', answer: [{ valueString: NOT_DIAGNOSIS }] },
          { linkId: 'errors', text: 'Letters wrong', answer: [{ valueInteger: e.errors }] },
          { linkId: 'unclear', text: 'Letters the app could not read', answer: [{ valueInteger: e.unclear }] },
          { linkId: 'inattention-positive', text: 'Inattention screen positive (more than 2 errors)', answer: [{ valueBoolean: e.positive }] },
          ...(e.note ? [{ linkId: 'nurse-note', text: 'Nurse note', answer: [{ valueString: e.note }] }] : []),
        ],
      });
    } else if (e.kind === 'fatigue') {
      add({
        resourceType: 'Observation',
        id,
        status: 'final',
        code: code('fatigue-suggestion', 'Easier-setting suggestion when the patient seemed to tire'),
        ...subj,
        effectiveDateTime: iso(e.at),
        valueString: e.suggestion,
        component: [{ code: code('applied', 'Applied by the carer'), valueBoolean: e.accepted }],
      });
    }
  });

  return {
    resourceType: 'Bundle',
    id: `gt-handoff-${now}`,
    meta: { tag: [{ system: GT_SYSTEM, code: 'device-data', display: HANDOFF_NOTE }] },
    type: 'collection',
    timestamp: iso(now),
    entry: entries,
  };
}

/** File name for the download, e.g. gesturetalk-handoff-2026-12-20T0830.fhir.json */
export function fhirFileName(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `gesturetalk-handoff-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}.fhir.json`;
}
