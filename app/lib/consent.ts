// Consent before GestureTalk is used with a patient, written with India's Digital Personal
// Data Protection Act 2023 (DPDP) in mind: a plain notice in the patient's language, a clear
// yes from the patient or from a family member / nominee on their behalf, a local record of
// who agreed, when and to which notice, and withdrawal that erases everything.
// Everything here stays in this browser; nothing is sent anywhere. This is not legal advice.

import type { Lang } from './vocab';
import { APP_PREFIX, appKeys, clearPatientData } from './privacy';

export const CONSENT_KEY = 'gt.consent.v1';

/** Bump when the notice text changes in meaning: everyone is asked again. */
export const NOTICE_VERSION = '1';

type Words = { en: string; hi: string; ta: string };

/** The notice, shown before first use. Short points, plain words. */
export const NOTICE: { title: Words; points: Words[]; voluntary: Words } = {
  title: {
    en: 'Before we start: how GestureTalk keeps this patient’s information',
    hi: 'शुरू करने से पहले: GestureTalk इस मरीज़ की जानकारी कैसे रखता है',
    ta: 'தொடங்கும் முன்: இந்த நோயாளியின் தகவலை GestureTalk எப்படி வைத்திருக்கிறது',
  },
  points: [
    {
      en: 'What is kept: the patient’s recorded signs, the messages they say, the bedside log (checks, pain cues, HELP alarm times), calibration and bed details.',
      hi: 'क्या रखा जाता है: मरीज़ के रिकॉर्ड किए इशारे, उनके कहे संदेश, बेडसाइड लॉग (जाँच, दर्द के संकेत, मदद अलार्म के समय), कैलिब्रेशन और बिस्तर की जानकारी।',
      ta: 'என்ன வைக்கப்படுகிறது: நோயாளியின் பதிவு செய்த சைகைகள், அவர் சொன்ன செய்திகள், படுக்கை பதிவு (சோதனைகள், வலி குறிப்புகள், உதவி அலார நேரங்கள்), அளவீடு மற்றும் படுக்கை விவரங்கள்.',
    },
    {
      en: 'Where: only in this browser on this device. GestureTalk has no account and no server, and uploads nothing. Camera video is never recorded.',
      hi: 'कहाँ: सिर्फ़ इसी डिवाइस के इस ब्राउज़र में। GestureTalk का कोई खाता या सर्वर नहीं है, और यह कुछ भी अपलोड नहीं करता। कैमरे का वीडियो कभी रिकॉर्ड नहीं होता।',
      ta: 'எங்கே: இந்த சாதனத்தின் இந்த உலாவியில் மட்டும். GestureTalk-க்கு கணக்கும் சர்வரும் இல்லை, எதையும் பதிவேற்றாது. கேமரா வீடியோ ஒருபோதும் பதிவு செய்யப்படாது.',
    },
    {
      en: 'Why: only to help the patient talk with their nurse and family, and to help the nurse at the bedside.',
      hi: 'क्यों: सिर्फ़ मरीज़ को अपनी नर्स और परिवार से बात करने में, और नर्स को बिस्तर के पास मदद करने के लिए।',
      ta: 'ஏன்: நோயாளி தன் செவிலியர் மற்றும் குடும்பத்துடன் பேச உதவவும், படுக்கை அருகே செவிலியருக்கு உதவவும் மட்டுமே.',
    },
    {
      en: 'Two extras are off unless a carer turns them on: “Carer asks” may use the browser’s speech service, and AI suggestions use the AI server set up by whoever runs this app.',
      hi: 'दो अतिरिक्त सुविधाएँ तब तक बंद रहती हैं जब तक देखभालकर्ता इन्हें चालू न करे: “देखभालकर्ता पूछे” ब्राउज़र की वाणी सेवा का उपयोग कर सकता है, और एआई सुझाव इस ऐप को चलाने वाले के एआई सर्वर का उपयोग करते हैं।',
      ta: 'இரண்டு கூடுதல் வசதிகள் பராமரிப்பாளர் இயக்கும் வரை அணைந்திருக்கும்: “பராமரிப்பாளர் கேட்கிறார்” உலாவியின் பேச்சு சேவையைப் பயன்படுத்தலாம், AI பரிந்துரைகள் இந்த செயலியை இயக்குபவர் அமைத்த AI சர்வரைப் பயன்படுத்துகின்றன.',
    },
    {
      en: 'Your choices: see or download everything (Settings, Consent and your data), and withdraw consent at any time, which erases it all from this device.',
      hi: 'आपके विकल्प: सब कुछ देखें या डाउनलोड करें (सेटिंग्स, सहमति और आपका डेटा), और कभी भी सहमति वापस लें, जिससे इस डिवाइस से सब मिट जाता है।',
      ta: 'உங்கள் தேர்வுகள்: அனைத்தையும் பார்க்கலாம் அல்லது பதிவிறக்கலாம் (அமைப்புகள், ஒப்புதல் மற்றும் உங்கள் தரவு), எப்போது வேண்டுமானாலும் ஒப்புதலைத் திரும்பப் பெறலாம், அப்போது இந்த சாதனத்திலிருந்து அனைத்தும் அழிக்கப்படும்.',
    },
    {
      en: 'Questions or complaints: ask the nurse in charge or the hospital’s data protection contact.',
      hi: 'सवाल या शिकायत: प्रभारी नर्स या अस्पताल के डेटा सुरक्षा संपर्क से पूछें।',
      ta: 'கேள்விகள் அல்லது புகார்கள்: பொறுப்பு செவிலியரிடம் அல்லது மருத்துவமனையின் தரவு பாதுகாப்பு தொடர்பாளரிடம் கேளுங்கள்.',
    },
  ],
  voluntary: {
    en: 'Agreeing is a free choice. If you say no, GestureTalk saves nothing about this patient.',
    hi: 'सहमति देना आपकी मर्ज़ी है। अगर आप मना करते हैं, तो GestureTalk इस मरीज़ के बारे में कुछ भी सेव नहीं करता।',
    ta: 'ஒப்புக்கொள்வது உங்கள் விருப்பம். நீங்கள் மறுத்தால், GestureTalk இந்த நோயாளியைப் பற்றி எதையும் சேமிக்காது.',
  },
};

/** Who can agree on the patient's behalf. */
export const RELATIONSHIPS = ['spouse', 'parent', 'child', 'sibling', 'guardian', 'other'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const RELATIONSHIP_WORDS: Record<Relationship, Words> = {
  spouse: { en: 'Husband or wife', hi: 'पति या पत्नी', ta: 'கணவர் அல்லது மனைவி' },
  parent: { en: 'Parent', hi: 'माता या पिता', ta: 'பெற்றோர்' },
  child: { en: 'Son or daughter', hi: 'बेटा या बेटी', ta: 'மகன் அல்லது மகள்' },
  sibling: { en: 'Brother or sister', hi: 'भाई या बहन', ta: 'சகோதரன் அல்லது சகோதரி' },
  guardian: { en: 'Legal guardian', hi: 'कानूनी अभिभावक', ta: 'சட்டப்பூர்வ பாதுகாவலர்' },
  other: { en: 'Other family member or nominee', hi: 'अन्य परिवारजन या नामित व्यक्ति', ta: 'மற்ற குடும்ப உறுப்பினர் அல்லது நியமிக்கப்பட்டவர்' },
};

export const isRelationship = (v: unknown): v is Relationship => (RELATIONSHIPS as readonly unknown[]).includes(v);

export type ConsentBy = 'patient' | 'nominee';

export interface ConsentRecord {
  by: ConsentBy;
  /** Only when a nominee agreed. */
  relationship?: Relationship;
  /** Optional name of the nominee. */
  name?: string;
  /** When, in ms since 1970. */
  at: number;
  /** Which notice was shown. */
  notice: string;
  /** The language the notice was shown in. */
  lang: Lang;
}

export const MAX_NAME = 60;

export type ConsentInput =
  | { by: 'patient'; lang: Lang }
  | { by: 'nominee'; relationship: Relationship; name?: string; lang: Lang };

/** Build the record to save. Throws when a nominee has no relationship. */
export function makeConsent(input: ConsentInput, now: number = Date.now()): ConsentRecord {
  if (input.by === 'patient') return { by: 'patient', at: now, notice: NOTICE_VERSION, lang: input.lang };
  if (!isRelationship(input.relationship)) throw new Error('A nominee needs a relationship to the patient');
  const name = (input.name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return { by: 'nominee', relationship: input.relationship, ...(name ? { name } : {}), at: now, notice: NOTICE_VERSION, lang: input.lang };
}

export function isConsent(v: unknown): v is ConsentRecord {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  if (typeof c.at !== 'number' || !Number.isFinite(c.at) || typeof c.notice !== 'string') return false;
  if (c.lang !== 'en' && c.lang !== 'hi' && c.lang !== 'ta') return false;
  if (c.by === 'patient') return true;
  if (c.by !== 'nominee' || !isRelationship(c.relationship)) return false;
  return c.name === undefined || typeof c.name === 'string';
}

/** True when there is a valid consent to the current notice. */
export function consentCurrent(c: unknown): c is ConsentRecord {
  return isConsent(c) && c.notice === NOTICE_VERSION;
}

/** One line for Settings, e.g. "Given by: Husband or wife (Ravi), 20 Dec 2026, 10:04, notice v1". */
export function describeConsent(c: ConsentRecord, locale = 'en-IN'): string {
  const who = c.by === 'patient' ? 'The patient' : `${RELATIONSHIP_WORDS[c.relationship!].en}${c.name ? ` (${c.name})` : ''}, on the patient’s behalf`;
  const when = new Date(c.at).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `${who}, ${when}, notice v${c.notice}`;
}

type ReadStore = Pick<Storage, 'length' | 'key' | 'getItem'>;

export interface DataExport {
  app: 'GestureTalk';
  exportedAt: string;
  noticeVersion: string;
  note: string;
  /** Every GestureTalk key in this browser, with its stored value. */
  data: Record<string, unknown>;
}

/** Everything GestureTalk stored in this browser, as one object (for "Export all data"). */
export function exportAllData(store: ReadStore | undefined = globalThis.localStorage, now: number = Date.now()): DataExport {
  const data: Record<string, unknown> = {};
  if (store) {
    for (const k of appKeys(store).sort()) {
      let raw: string | null = null;
      try {
        raw = store.getItem(k);
      } catch {
        continue;
      }
      if (raw == null) continue;
      try {
        data[k] = JSON.parse(raw);
      } catch {
        data[k] = raw;
      }
    }
  }
  return {
    app: 'GestureTalk',
    exportedAt: new Date(now).toISOString(),
    noticeVersion: NOTICE_VERSION,
    note: `Everything GestureTalk stored in this browser (keys starting "${APP_PREFIX}"). Keep this file as safely as a patient record.`,
    data,
  };
}

export function exportFileName(now: number = Date.now()): string {
  return `gesturetalk-patient-data-${new Date(now).toISOString().slice(0, 10)}.json`;
}

/** Withdraw consent: erase every GestureTalk key (the consent record too). Returns the keys removed. */
export function withdrawConsent(store?: Pick<Storage, 'length' | 'key' | 'removeItem'>): string[] {
  return clearPatientData(store ?? globalThis.localStorage);
}
