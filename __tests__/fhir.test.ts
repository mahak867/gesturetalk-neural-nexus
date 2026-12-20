import { fhirFileName, GT_SYSTEM, handoffToFhir, stableUuid, type Bundle, type FhirResource } from '../app/lib/fhir';
import type { WardEntry } from '../app/lib/wardLog';

const H = 3600_000;
const now = new Date(2026, 11, 20, 8, 0).getTime();
const bed = { unit: 'Neuro ICU', bed: '14', name: 'Ravi', age: '67', notes: '', nurse: 'Priya' };
const history = [
  { text: 'Water please', at: now - 1 * H },
  { text: 'I have bad pain in my back (7/10)', at: now - 2 * H, urgent: true },
  { text: 'Help! I need someone now', at: now - 3 * H, urgent: true },
  { text: 'Too old', at: now - 30 * H },
];
const ward: WardEntry[] = [
  { kind: 'attention', at: now - 4 * H, errors: 3, unclear: 1, positive: true, note: 'RASS 0' },
  { kind: 'pain-cue', at: now - 5 * H, level: 6, confirmed: 'yes' },
  { kind: 'alarm', at: now - 3 * H, message: 'Help! I need someone now', acknowledgedAt: now - 3 * H + 100_000 },
  { kind: 'alarm', at: now - 1 * H, message: 'Call the nurse' },
  { kind: 'fatigue', at: now - 2 * H, suggestion: 'bigger tiles', accepted: true },
  { kind: 'pain-cue', at: now - 40 * H, level: 9, confirmed: 'no' },
];

const ID_RE = /^[A-Za-z0-9\-.]{1,64}$/;
const UUID_RE = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const OBS_STATUS = ['registered', 'preliminary', 'final', 'amended', 'corrected', 'cancelled', 'entered-in-error', 'unknown'];
const QR_STATUS = ['in-progress', 'completed', 'amended', 'entered-in-error', 'stopped'];

/** Every coding anywhere in the bundle. */
function codings(x: unknown): { system?: string; code?: string }[] {
  if (Array.isArray(x)) return x.flatMap(codings);
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    return [...(Array.isArray(o.coding) ? (o.coding as { system?: string; code?: string }[]) : []), ...Object.values(o).flatMap(codings)];
  }
  return [];
}

/** Structural R4 checks for the resource types this export makes. */
function checkResource(r: FhirResource) {
  expect(r.id).toMatch(ID_RE);
  if (r.resourceType === 'Observation') {
    expect(OBS_STATUS).toContain(r.status);
    expect(r.code.text || r.code.coding?.length).toBeTruthy();
    const eff = r.effectiveDateTime ?? r.effectivePeriod?.start;
    expect(eff).toMatch(DATETIME_RE);
    if (r.effectivePeriod?.end) expect(Date.parse(r.effectivePeriod.end)).toBeGreaterThanOrEqual(Date.parse(r.effectivePeriod.start));
    // value[x]: at most one
    expect(['valueString', 'valueInteger', 'valueBoolean'].filter((k) => k in r).length).toBeLessThanOrEqual(1);
    r.component?.forEach((c) => {
      expect(c.code.text || c.code.coding?.length).toBeTruthy();
      expect(['valueInteger', 'valueString', 'valueBoolean', 'valueQuantity', 'valueDateTime'].filter((k) => k in c)).toHaveLength(1);
    });
    r.note?.forEach((n) => expect(n.text).toBeTruthy());
  } else if (r.resourceType === 'QuestionnaireResponse') {
    expect(QR_STATUS).toContain(r.status);
    expect(r.authored).toMatch(DATETIME_RE);
    expect(r.item.length).toBeGreaterThan(0);
    r.item.forEach((it) => {
      expect(it.linkId).toBeTruthy();
      it.answer?.forEach((a) => expect(Object.keys(a)).toHaveLength(1));
    });
    expect(new Set(r.item.map((i) => i.linkId)).size).toBe(r.item.length);
  } else {
    expect(r.resourceType).toBe('Patient');
  }
}

describe('FHIR R4 export of the handoff', () => {
  const bundle: Bundle = handoffToFhir({ hours: 12, now, history, ward, bed });

  it('is a collection Bundle with a timestamp and unique urn:uuid full URLs', () => {
    expect(bundle.resourceType).toBe('Bundle');
    expect(bundle.type).toBe('collection');
    expect(bundle.timestamp).toMatch(DATETIME_RE);
    expect(bundle.id).toMatch(ID_RE);
    bundle.entry.forEach((e) => expect(e.fullUrl).toMatch(UUID_RE));
    expect(new Set(bundle.entry.map((e) => e.fullUrl)).size).toBe(bundle.entry.length);
    expect(new Set(bundle.entry.map((e) => e.resource.id)).size).toBe(bundle.entry.length);
  });

  it('every resource passes the R4 required-field checks', () => {
    bundle.entry.forEach((e) => checkResource(e.resource));
  });

  it('keeps only the period and has the expected resources', () => {
    const types = bundle.entry.map((e) => e.resource.resourceType);
    expect(types.filter((t) => t === 'Patient')).toHaveLength(1);
    expect(types.filter((t) => t === 'QuestionnaireResponse')).toHaveLength(1);
    // 3 messages + 2 alarms + 1 pain cue + 1 fatigue
    expect(types.filter((t) => t === 'Observation')).toHaveLength(7);
    expect(JSON.stringify(bundle)).not.toContain('Too old');
  });

  it('uses only GestureTalk local codes: no LOINC or SNOMED', () => {
    const cs = codings(bundle);
    expect(cs.length).toBeGreaterThan(0);
    cs.forEach((c) => expect(c.system).toBe(GT_SYSTEM));
    expect(JSON.stringify(bundle)).not.toMatch(/loinc|snomed/i);
  });

  it('records HELP alarms with acknowledgement and wait, and leaves unanswered ones preliminary', () => {
    const alarms = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType === 'Observation' && r.code.coding?.[0].code === 'help-alarm');
    expect(alarms).toHaveLength(2);
    const [answered, open] = alarms as Extract<FhirResource, { resourceType: 'Observation' }>[];
    expect(answered.status).toBe('final');
    expect(answered.component?.find((c) => c.code.coding?.[0].code === 'time-to-acknowledge')?.valueQuantity).toEqual({ value: 100, unit: 's' });
    expect(open.status).toBe('preliminary');
    expect(open.effectivePeriod?.end).toBeUndefined();
  });

  it('carries the self-reported pain level and the attention result', () => {
    const msg = bundle.entry.map((e) => e.resource).find((r) => r.resourceType === 'Observation' && r.valueString?.includes('7/10'));
    expect(msg && 'component' in msg && msg.component?.find((c) => c.code.coding?.[0].code === 'self-reported-pain-level')?.valueInteger).toBe(7);
    const qr = bundle.entry.map((e) => e.resource).find((r) => r.resourceType === 'QuestionnaireResponse');
    expect(qr && 'item' in qr && qr.item.find((i) => i.linkId === 'inattention-positive')?.answer).toEqual([{ valueBoolean: true }]);
  });

  it('links resources to the patient, but never exports sample bed details as a patient', () => {
    const pat = bundle.entry.find((e) => e.resource.resourceType === 'Patient')!;
    bundle.entry.filter((e) => e.resource.resourceType !== 'Patient').forEach((e) => {
      expect((e.resource as { subject?: { reference: string } }).subject?.reference).toBe(pat.fullUrl);
    });
    const sample = handoffToFhir({ hours: 12, now, history, ward, bed, bedSample: true });
    expect(sample.entry.some((e) => e.resource.resourceType === 'Patient')).toBe(false);
    expect(JSON.stringify(sample)).not.toContain('"subject"');
  });

  it('is stable for the same data, and empty periods still make a valid Bundle', () => {
    expect(handoffToFhir({ hours: 12, now, history, ward, bed })).toEqual(bundle);
    const empty = handoffToFhir({ hours: 8, now, history: [], ward: [] });
    expect(empty).toMatchObject({ resourceType: 'Bundle', type: 'collection', entry: [] });
    expect(stableUuid('a')).not.toBe(stableUuid('b'));
    expect(fhirFileName(now)).toBe('gesturetalk-handoff-2026-12-20T0800.fhir.json');
  });
});
