// Patient-type presets: one tap sets the app's existing settings to fit a kind of patient
// (on a ventilator, after a stroke, ALS, after surgery, a child, at home). A preset only
// changes how the app looks and responds: button size and pressing, which screen and board
// open first, eye pointing, carer questions, the input warning. It adds no medical feature
// and is not a diagnosis or treatment. The carer sees every change before applying it and
// can undo it. Pure functions; the caller owns storage.

import type { Activation, PatientType, Settings, StartBoard, StartTab } from './settings';
import { normalizeSettings } from './settings';
import type { Lang, Text } from './vocab';
import type { WatchdogMinutes } from './watchdog';

export type PresetId = Exclude<PatientType, 'custom'>;

/** The settings a preset sets. Every preset gives a value for each, so switching leaves nothing behind. */
export interface PresetValues {
  activation: Activation;
  dwellMs: number;
  debounceMs: number;
  scale: number;
  strictness: number;
  learnFromUse: boolean;
  gaze: boolean;
  gazeDwellMs: number;
  lookHalves: boolean;
  listen: boolean;
  watchdogMin: WatchdogMinutes;
  startTab: StartTab;
  startBoard: StartBoard;
}

export type PresetKey = keyof PresetValues;

export const PRESET_KEYS: PresetKey[] = [
  'startTab', 'startBoard', 'scale', 'activation', 'dwellMs', 'debounceMs', 'strictness',
  'learnFromUse', 'gaze', 'gazeDwellMs', 'lookHalves', 'listen', 'watchdogMin',
];

export interface Preset {
  id: PresetId;
  name: Text;
  /** What the preset sets up, in one or two lines. */
  summary: Text;
  /** What it does not change, or what to keep in mind. */
  note?: Text;
  values: PresetValues;
}

const t = (en: string, hi: string, ta: string): Text => ({ en, hi, ta });

export const PRESETS: Preset[] = [
  {
    id: 'icu-vent',
    name: t('Ventilated ICU', 'वेंटिलेटर पर (आईसीयू)', 'வென்டிலேட்டரில் (ஐசியு)'),
    summary: t(
      'Cannot speak because of a breathing tube. Opens on Yes, No and Help, with the Needs board first. The nurse is warned sooner if the input stops.',
      'साँस की नली के कारण बोल नहीं सकते। हाँ, नहीं और मदद वाली स्क्रीन पहले खुलती है, ज़रूरतों का बोर्ड पहले। इनपुट रुकने पर नर्स को जल्दी चेतावनी मिलती है।',
      'சுவாசக் குழாயால் பேச முடியாது. ஆம், இல்லை, உதவி உள்ள திரை முதலில் திறக்கும்; தேவைகள் பலகை முதலில். உள்ளீடு நின்றால் நர்ஸுக்கு விரைவில் எச்சரிக்கை.',
    ),
    values: {
      startTab: 'talk', startBoard: 'needs', scale: 1.2, activation: 'release', dwellMs: 900, debounceMs: 500,
      strictness: 0.8, learnFromUse: true, gaze: false, gazeDwellMs: 1000, lookHalves: false, listen: true, watchdogMin: 2,
    },
  },
  {
    id: 'stroke',
    name: t('Stroke with speech loss', 'स्ट्रोक, बोलने में कठिनाई', 'பக்கவாதம், பேச்சு இழப்பு'),
    summary: t(
      'For aphasia: big Yes and No come first, buttons are larger, and a carer’s question gets three simple replies.',
      'वाचाघात (अफ़ेज़िया) के लिए: बड़े हाँ और नहीं सबसे पहले, बटन बड़े, और देखभालकर्ता के सवाल पर तीन आसान जवाब।',
      'அஃபேசியாவுக்கு: பெரிய ஆம், இல்லை முதலில்; பொத்தான்கள் பெரியவை; பராமரிப்பாளர் கேள்விக்கு மூன்று எளிய பதில்கள்.',
    ),
    note: t(
      'For fewer, bigger picture tiles, use the Look screen: five a page, and two big halves at a time. Touch works there too.',
      'कम और बड़ी तस्वीरों के लिए देखें स्क्रीन इस्तेमाल करें: हर पेज पर पाँच, और एक बार में दो बड़े हिस्से। वहाँ छूकर भी चुन सकते हैं।',
      'குறைவான, பெரிய படங்களுக்கு பார் திரையைப் பயன்படுத்துங்கள்: ஒரு பக்கத்தில் ஐந்து, ஒரே நேரத்தில் இரண்டு பெரிய பாதிகள். அங்கும் தொட்டுத் தேர்ந்தெடுக்கலாம்.',
    ),
    values: {
      startTab: 'talk', startBoard: 'needs', scale: 1.4, activation: 'release', dwellMs: 900, debounceMs: 600,
      strictness: 0.8, learnFromUse: true, gaze: false, gazeDwellMs: 1000, lookHalves: true, listen: true, watchdogMin: 5,
    },
  },
  {
    id: 'als',
    name: t('ALS / motor neurone disease', 'एएलएस / मोटर न्यूरॉन रोग', 'ஏஎல்எஸ் / மோட்டார் நியூரான் நோய்'),
    summary: t(
      'Eye pointing is the main input and the app opens on the Look screen, with a longer look time. Hold-still pressing with a longer hold for touch or the glove.',
      'आँखों से इशारा मुख्य इनपुट है और ऐप देखें स्क्रीन पर खुलता है, देखने का समय लंबा। छूने या दस्ताने के लिए रुककर दबाना, लंबे समय तक।',
      'கண் சுட்டல் முக்கிய உள்ளீடு; செயலி பார் திரையில் திறக்கும், பார்க்கும் நேரம் நீளமானது. தொடுதல் அல்லது கையுறைக்கு அசையாமல் நீண்ட நேரம் பிடித்தல்.',
    ),
    note: t(
      'This adapts as ability changes: learn from use stays on, and ability drift tracking is always on, so the Signs screen shows when a sign is getting harder. Look at this patient type again when ability changes.',
      'यह क्षमता बदलने के साथ ढलता है: इस्तेमाल से सीखना चालू रहता है, और क्षमता में बदलाव की निगरानी हमेशा चालू है, इसलिए इशारे स्क्रीन बताती है कि कौन सा इशारा कठिन हो रहा है। क्षमता बदलने पर यह प्रकार फिर से देखें।',
      'திறன் மாறும்போது இது ஏற்றுக்கொள்ளும்: பயன்பாட்டிலிருந்து கற்றல் இயக்கத்தில் இருக்கும், திறன் மாற்றக் கண்காணிப்பு எப்போதும் இயக்கத்தில், அதனால் எந்தச் சைகை கடினமாகிறது என்று சைகைகள் திரை காட்டும். திறன் மாறும்போது இந்த வகையை மீண்டும் பாருங்கள்.',
    ),
    values: {
      startTab: 'look', startBoard: 'needs', scale: 1.3, activation: 'dwell', dwellMs: 1500, debounceMs: 600,
      strictness: 0.8, learnFromUse: true, gaze: true, gazeDwellMs: 1300, lookHalves: false, listen: true, watchdogMin: 5,
    },
  },
  {
    id: 'post-op',
    name: t('After surgery', 'सर्जरी के बाद', 'அறுவை சிகிச்சைக்குப் பிறகு'),
    summary: t(
      'Short stay: opens on the Boards screen with the Pain board first. Standard buttons.',
      'कम दिनों का ठहराव: बोर्ड स्क्रीन पर खुलता है, दर्द का बोर्ड पहले। सामान्य बटन।',
      'குறுகிய தங்கல்: பலகைகள் திரையில் திறக்கும், வலி பலகை முதலில். வழக்கமான பொத்தான்கள்.',
    ),
    values: {
      startTab: 'boards', startBoard: 'pain', scale: 1.1, activation: 'release', dwellMs: 900, debounceMs: 350,
      strictness: 1, learnFromUse: true, gaze: false, gazeDwellMs: 1000, lookHalves: false, listen: false, watchdogMin: 5,
    },
  },
  {
    id: 'child',
    name: t('Children', 'बच्चे', 'குழந்தைகள்'),
    summary: t(
      'Opens on the Look screen: five big picture tiles a page, two halves at a time. The biggest buttons, and presses that forgive slips.',
      'देखें स्क्रीन पर खुलता है: हर पेज पर पाँच बड़ी तस्वीरें, एक बार में दो हिस्से। सबसे बड़े बटन, और फिसलने पर माफ़ करने वाला दबाना।',
      'பார் திரையில் திறக்கும்: ஒரு பக்கத்தில் ஐந்து பெரிய படங்கள், ஒரே நேரத்தில் இரண்டு பாதிகள். மிகப் பெரிய பொத்தான்கள், தவறி அழுத்தினாலும் பொறுக்கும்.',
    ),
    note: t(
      'The words stay the same: there is no separate word list for children.',
      'शब्द वही रहते हैं: बच्चों के लिए अलग शब्द सूची नहीं है।',
      'சொற்கள் அப்படியே இருக்கும்: குழந்தைகளுக்குத் தனிச் சொல் பட்டியல் இல்லை.',
    ),
    values: {
      startTab: 'look', startBoard: 'needs', scale: 1.6, activation: 'release', dwellMs: 900, debounceMs: 600,
      strictness: 0.8, learnFromUse: true, gaze: false, gazeDwellMs: 1000, lookHalves: true, listen: false, watchdogMin: 5,
    },
  },
  {
    id: 'home',
    name: t('Home care', 'घर पर देखभाल', 'வீட்டுப் பராமரிப்பு'),
    summary: t(
      'For a family carer at home: the carer’s questions get three replies, buttons are larger, and the Needs board comes first.',
      'घर पर परिवार के देखभालकर्ता के लिए: देखभालकर्ता के सवाल पर तीन जवाब, बड़े बटन, और ज़रूरतों का बोर्ड पहले।',
      'வீட்டில் குடும்பப் பராமரிப்பாளருக்கு: பராமரிப்பாளர் கேள்விக்கு மூன்று பதில்கள், பெரிய பொத்தான்கள், தேவைகள் பலகை முதலில்.',
    ),
    note: t(
      'Some screens still say “nurse”: at home, the family carer uses them the same way.',
      'कुछ स्क्रीन पर अब भी “नर्स” लिखा है: घर पर परिवार का देखभालकर्ता उन्हें उसी तरह इस्तेमाल करता है।',
      'சில திரைகளில் இன்னும் “நர்ஸ்” என்று இருக்கும்: வீட்டில் குடும்பப் பராமரிப்பாளர் அவற்றை அதே போலப் பயன்படுத்தலாம்.',
    ),
    values: {
      startTab: 'talk', startBoard: 'needs', scale: 1.2, activation: 'release', dwellMs: 900, debounceMs: 400,
      strictness: 0.9, learnFromUse: true, gaze: false, gazeDwellMs: 1000, lookHalves: false, listen: true, watchdogMin: 5,
    },
  },
];

export const CUSTOM_NAME = t('Custom', 'अपनी पसंद', 'தனிப்பயன்');

export function getPreset(id: PresetId): Preset {
  return PRESETS.find((p) => p.id === id)!;
}

export interface PresetChange {
  key: PresetKey;
  from: Settings[PresetKey];
  to: Settings[PresetKey];
}

/** What applying the preset would change now, in PRESET_KEYS order. Empty when already set. */
export function presetChanges(s: Settings, id: PresetId): PresetChange[] {
  const v = getPreset(id).values;
  return PRESET_KEYS.filter((k) => s[k] !== v[k]).map((k) => ({ key: k, from: s[k], to: v[k] }));
}

/** The previous values to restore with undoPreset. */
export type PresetUndo = Partial<Pick<Settings, PresetKey | 'patientType'>>;

/** Settings with the preset applied, and what to restore to undo it. */
export function applyPreset(s: Settings, id: PresetId): { next: Settings; undo: PresetUndo } {
  const undo: PresetUndo = { patientType: s.patientType };
  for (const k of PRESET_KEYS) (undo as Record<string, unknown>)[k] = s[k];
  return { next: normalizeSettings({ ...s, ...getPreset(id).values, patientType: id }), undo };
}

/** Put back what a preset changed. Other settings changed since are kept. */
export function undoPreset(s: Settings, undo: PresetUndo): Settings {
  return normalizeSettings({ ...s, ...undo });
}

/** True when a valid undo snapshot (e.g. read back from storage). */
export function isPresetUndo(v: unknown): v is PresetUndo {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const allowed: string[] = [...PRESET_KEYS, 'patientType'];
  return Object.keys(v).every((k) => allowed.includes(k));
}

/** A preset was chosen but its settings have been changed by hand since. */
export function presetEdited(s: Settings): boolean {
  return s.patientType !== 'custom' && presetChanges(s, s.patientType).length > 0;
}

// ───────── words for the "this will change" list ─────────

const LABELS: Record<PresetKey, Text> = {
  startTab: t('Opens on', 'पहले खुलने वाली स्क्रीन', 'முதலில் திறக்கும் திரை'),
  startBoard: t('Board shown first', 'पहले दिखने वाला बोर्ड', 'முதலில் காட்டும் பலகை'),
  scale: t('Button size', 'बटन का आकार', 'பொத்தான் அளவு'),
  activation: t('How buttons are pressed', 'बटन कैसे दबते हैं', 'பொத்தான்களை அழுத்தும் முறை'),
  dwellMs: t('Hold time', 'दबाए रखने का समय', 'பிடிக்கும் நேரம்'),
  debounceMs: t('Ignore repeat presses for', 'दोबारा दबाना अनदेखा करें', 'மீண்டும் அழுத்துவதைப் புறக்கணிக்கும் நேரம்'),
  strictness: t('Sign recognition', 'इशारों की पहचान', 'சைகை அறிதல்'),
  learnFromUse: t('Learn from use', 'इस्तेमाल से सीखना', 'பயன்பாட்டிலிருந்து கற்றல்'),
  gaze: t('Look to choose (eye pointing)', 'देखकर चुनें (आँखों से इशारा)', 'பார்த்துத் தேர்ந்தெடு (கண் சுட்டல்)'),
  gazeDwellMs: t('Look time', 'देखते रहने का समय', 'பார்க்கும் நேரம்'),
  lookHalves: t('Two big halves on the Look screen', 'देखें स्क्रीन पर दो बड़े हिस्से', 'பார் திரையில் இரண்டு பெரிய பாதிகள்'),
  listen: t('Carer asks: suggest replies', 'देखभालकर्ता पूछे: जवाब सुझाएँ', 'பராமரிப்பாளர் கேட்டால்: பதில்கள் பரிந்துரை'),
  watchdogMin: t('Warn the carer when the input stops', 'इनपुट रुकने पर देखभालकर्ता को चेतावनी', 'உள்ளீடு நின்றால் பராமரிப்பாளருக்கு எச்சரிக்கை'),
};

const TABS: Record<StartTab, Text> = {
  talk: t('Talk (Yes, No, Help)', 'बात (हाँ, नहीं, मदद)', 'பேசு (ஆம், இல்லை, உதவி)'),
  look: t('Look', 'देखें', 'பார்'),
  boards: t('Boards', 'बोर्ड', 'பலகைகள்'),
};

const BOARD_NAMES: Record<StartBoard, Text> = {
  needs: t('Needs', 'ज़रूरतें', 'தேவைகள்'),
  pain: t('Pain', 'दर्द', 'வலி'),
  feel: t('Feelings', 'भावनाएँ', 'உணர்வுகள்'),
  talk: t('Talk', 'बातचीत', 'பேச்சு'),
  type: t('Type', 'लिखें', 'எழுது'),
};

const PRESS: Record<Activation, Text> = {
  release: t('on lift', 'उँगली उठाने पर', 'விரலை எடுக்கும்போது'),
  tap: t('on touch', 'छूते ही', 'தொட்டவுடன்'),
  dwell: t('hold still', 'रुककर दबाए रखें', 'அசையாமல் பிடித்தல்'),
};

const ON = t('on', 'चालू', 'இயக்கம்');
const OFF = t('off', 'बंद', 'நிறுத்தம்');
const SEC = t('s', 'सेकंड', 'வினாடி');
const MIN = t('min', 'मिनट', 'நிமிடம்');
const LENIENT = t('lenient', 'नरम', 'தளர்வு');
const BALANCED = t('balanced', 'संतुलित', 'சமநிலை');
const STRICT = t('strict', 'सख़्त', 'கண்டிப்பு');

/** A preset setting's name in the chosen language. */
export function settingLabel(key: PresetKey, lang: Lang): string {
  return LABELS[key][lang];
}

/** A preset setting's value as words, in the chosen language. */
export function settingValue(key: PresetKey, value: Settings[PresetKey], lang: Lang): string {
  switch (key) {
    case 'startTab': return TABS[value as StartTab][lang];
    case 'startBoard': return BOARD_NAMES[value as StartBoard][lang];
    case 'activation': return PRESS[value as Activation][lang];
    case 'scale': return `${Math.round((value as number) * 100)}%`;
    case 'dwellMs':
    case 'debounceMs':
    case 'gazeDwellMs': return `${((value as number) / 1000).toFixed(key === 'debounceMs' ? 2 : 1)} ${SEC[lang]}`;
    case 'strictness': {
      const v = value as number;
      return (v < 0.9 ? LENIENT : v > 1.2 ? STRICT : BALANCED)[lang];
    }
    case 'watchdogMin': return value ? `${value as number} ${MIN[lang]}` : OFF[lang];
    default: return (value ? ON : OFF)[lang];
  }
}
