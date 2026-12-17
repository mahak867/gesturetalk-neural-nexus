// A profile is one person: their calibration and their personal sign vocabulary.
// Several patients can share a ward tablet, so profiles are switchable and
// exportable (backup, or move to a new device).

import { DEFAULT_CALIBRATION, type Calibration } from './sensors';
import type { Seq } from './recognizer';
import { isLang, type Lang } from './vocab';

export type SignAction = 'say' | 'speak' | 'delete' | 'clear' | 'help' | 'next' | 'select';

export interface Sign {
  id: string;
  /** What appears in the sentence, e.g. "water" or "I need the toilet". */
  output: string;
  action: SignAction;
  /** Speak immediately when recognised (good for whole phrases and yes/no). */
  instant: boolean;
  urgent: boolean;
  samples: Seq[]; // resampled feature sequences
  createdAt: number;
}

/** What a person's calibration and signs were made with. They do not carry over between inputs. */
export type InputKind = 'glove' | 'hand' | 'face';

export const INPUT_NAMES: Record<InputKind, string> = { glove: 'the glove', hand: 'the hand camera', face: 'the face camera' };

/** The input in use now, from the connection's source and camera mode. */
export function inputKind(source: string, cameraMode: string | null): InputKind | null {
  if (source === 'ble' || source === 'demo') return 'glove';
  if (source === 'camera') return cameraMode === 'face' ? 'face' : 'hand';
  return null;
}

/**
 * True when the person was calibrated with a different input than the one connected now,
 * e.g. signs taught with the glove but the hand camera is on. Older profiles that don't
 * record their input are never flagged.
 */
export function inputMismatch(p: Pick<Profile, 'calibrated' | 'input'> | null | undefined, now: InputKind | null): boolean {
  return !!p?.calibrated && !!p.input && !!now && p.input !== now;
}

export interface Profile {
  id: string;
  name: string;
  lang: Lang;
  calibration: Calibration;
  calibrated: boolean;
  /** The input used to calibrate (and so to teach the signs). Missing on older profiles. */
  input?: InputKind;
  /** Feature vector of the relaxed hand — the segmenter's rest pose. */
  rest: number[];
  signs: Sign[];
}

export const SAMPLES_PER_SIGN = 4;
/** Most examples kept per sign; the oldest go first. */
export const MAX_SAMPLES = 8;

/**
 * A sign's examples after a recording. Practice adds to the examples (oldest dropped past
 * MAX_SAMPLES). Re-recording replaces them: the sign is now made differently, and keeping the
 * old way would leave it matching how it used to be made.
 */
export function mergeSamples<T>(old: T[], fresh: T[], replace: boolean): T[] {
  return replace ? fresh.slice(-MAX_SAMPLES) : [...old, ...fresh].slice(-MAX_SAMPLES);
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newProfile(name: string, lang: Lang = 'en'): Profile {
  return {
    id: uid(),
    name: name.trim() || 'Patient',
    lang,
    calibration: { relaxed: [...DEFAULT_CALIBRATION.relaxed], bent: [...DEFAULT_CALIBRATION.bent] },
    calibrated: false,
    rest: [0, 0, 0, 0, 0, 0, 0, 1, 0],
    signs: [],
  };
}

/**
 * Suggested first vocabulary for hospital / ALS / stroke communication.
 * Ordered by need: control signs first so a person can always say yes, no
 * and call for help even with only three signs learned.
 */
export const STARTER_SIGNS: { output: string; hi: string; ta: string; action: SignAction; instant: boolean; urgent: boolean; tip: string }[] = [
  { output: 'Yes', hi: 'हाँ', ta: 'ஆம்', action: 'say', instant: true, urgent: false, tip: 'Something easy and quick, e.g. thumb up' },
  { output: 'No', hi: 'नहीं', ta: 'இல்லை', action: 'say', instant: true, urgent: false, tip: 'Clearly different from yes, e.g. wrist turn' },
  { output: 'Help! I need someone now', hi: 'मदद! मुझे अभी किसी की ज़रूरत है', ta: 'உதவி! எனக்கு உடனே யாராவது வேண்டும்', action: 'help', instant: true, urgent: true, tip: 'Something you never do by accident' },
  { output: 'I am in pain', hi: 'मुझे दर्द हो रहा है', ta: 'எனக்கு வலிக்கிறது', action: 'say', instant: true, urgent: false, tip: '' },
  { output: 'water', hi: 'पानी', ta: 'தண்ணீர்', action: 'say', instant: false, urgent: false, tip: '' },
  { output: 'toilet', hi: 'शौचालय', ta: 'கழிவறை', action: 'say', instant: false, urgent: false, tip: '' },
  { output: 'please call the nurse', hi: 'कृपया नर्स को बुलाइए', ta: 'தயவுசெய்து நர்ஸைக் கூப்பிடுங்கள்', action: 'say', instant: true, urgent: false, tip: '' },
  { output: 'thank you', hi: 'धन्यवाद', ta: 'நன்றி', action: 'say', instant: true, urgent: false, tip: '' },
  { output: '(speak sentence)', hi: '(वाक्य बोलें)', ta: '(வாக்கியத்தைச் சொல்)', action: 'speak', instant: false, urgent: false, tip: 'Says everything signed so far' },
  { output: '(delete last)', hi: '(पिछला हटाएँ)', ta: '(கடைசியை நீக்கு)', action: 'delete', instant: false, urgent: false, tip: 'Undo a wrong sign' },
];

/** A starter sign's words in the person's language. */
export function starterOutput(s: { output: string; hi: string; ta: string }, lang: Lang): string {
  return lang === 'hi' ? s.hi : lang === 'ta' ? s.ta : s.output;
}

// ───────── validation for stored / imported data ─────────

const isNumArr = (v: unknown, len?: number): v is number[] =>
  Array.isArray(v) && (len == null || v.length === len) && v.every((n) => typeof n === 'number' && Number.isFinite(n));

function isSeq(v: unknown): v is Seq {
  return Array.isArray(v) && v.length > 0 && v.length <= 200 && v.every((f) => isNumArr(f, 9));
}

function isSign(v: unknown): v is Sign {
  const s = v as Sign;
  return (
    !!s && typeof s.id === 'string' && typeof s.output === 'string' && s.output.length <= 200 &&
    ['say', 'speak', 'delete', 'clear', 'help', 'next', 'select'].includes(s.action) &&
    typeof s.instant === 'boolean' && typeof s.urgent === 'boolean' &&
    Array.isArray(s.samples) && s.samples.length <= 20 && s.samples.every(isSeq)
  );
}

export function isProfile(v: unknown): v is Profile {
  const p = v as Profile;
  return (
    !!p && typeof p.id === 'string' && typeof p.name === 'string' && isLang(p.lang) &&
    !!p.calibration && isNumArr(p.calibration.relaxed, 5) && isNumArr(p.calibration.bent, 5) &&
    typeof p.calibrated === 'boolean' && isNumArr(p.rest, 9) &&
    (p.input === undefined || p.input === 'glove' || p.input === 'hand' || p.input === 'face') &&
    Array.isArray(p.signs) && p.signs.length <= 300 && p.signs.every(isSign)
  );
}

export function isProfileList(v: unknown): v is Profile[] {
  return Array.isArray(v) && v.every(isProfile);
}

// ───────── sentence building ─────────

export interface Token {
  text: string;
  signId?: string;
}

/** Join signed words into readable text: capitalise, avoid doubled spaces/punctuation. */
export function sentenceText(tokens: Token[]): string {
  const s = tokens.map((t) => t.text.trim()).filter(Boolean).join(' ').replace(/\s+([?.!,])/g, '$1');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}
