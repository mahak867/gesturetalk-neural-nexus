// Bedside attention check, modelled on the CAM-ICU (Confusion Assessment Method for the ICU).
// Source: SCCM CAM-ICU flowsheet,
// https://www.sccm.org/getmedia/f9be2a60-e5a3-4e23-afff-b128e2857421/Delirium-CAM-ICU-flowsheet.pdf
//
// The standard Feature 2 test asks the patient to squeeze the examiner's hand on each "A" in
// S-A-V-E-A-H-A-A-R-T. Here the patient answers with their own "yes" sign instead (the built-in
// thumb up, their taught Yes, or a deliberate long blink for eye-pointing users), or the nurse
// marks each response. This adaptation has NOT been validated: it assists the nurse's screen and
// is never a diagnosis. Results are labelled "screen positive / negative", never "delirium".
//
// Pure logic only (no React, no browser APIs), so all of it is unit-tested.

import type { Text } from './vocab';
import type { WardEntry } from './wardLog';

// ───────── Feature 2: inattention (letters test) ─────────

export const LETTERS = ['S', 'A', 'V', 'E', 'A', 'H', 'A', 'A', 'R', 'T'] as const;
/** About one letter every 3 seconds, as in the flowsheet. */
export const LETTER_MS = 3000;
/** A response this soon after the next letter starts still belongs to the letter before (recognition lag). */
export const RESPONSE_LAG_MS = 500;

/** What the patient did on one letter. */
export type LetterResponse = 'yes' | 'none' | 'unclear';

export interface LetterScore {
  letter: string;
  response: LetterResponse;
  /** Missed an A, or signed yes on another letter. Unclear letters are never errors. */
  error: boolean;
}

export type F2Verdict = 'positive' | 'negative' | 'unclear';

export interface F2Result {
  letters: LetterScore[];
  errors: number;
  unclear: number;
  /** Inattention present: more than 2 errors (flowsheet). */
  positive: boolean;
  /**
   * 'unclear' when errors alone are 0-2 but the unread letters could push it past 2,
   * so the result cannot be trusted: repeat the check, or let the nurse mark it.
   */
  verdict: F2Verdict;
}

export function scoreLetters(responses: LetterResponse[]): F2Result {
  const letters = LETTERS.map((letter, i) => {
    const response = responses[i] ?? 'none';
    const isA = letter === 'A';
    const error = response === 'unclear' ? false : isA ? response !== 'yes' : response === 'yes';
    return { letter, response, error };
  });
  const errors = letters.filter((l) => l.error).length;
  const unclear = letters.filter((l) => l.response === 'unclear').length;
  const positive = errors > 2;
  const verdict: F2Verdict = positive ? 'positive' : errors + unclear > 2 ? 'unclear' : 'negative';
  return { letters, errors, unclear, positive, verdict };
}

/** Something the app (or the nurse) saw during the letters, at time `t` (ms). */
export interface ResponseEvent {
  t: number;
  kind: 'yes' | 'unclear';
}

/**
 * Turn timed events into one response per letter. Letter i is shown from start + i*period.
 * An event belongs to the latest letter that began at least `lagMs` before it, so a sign made
 * at the end of a letter and read a moment later still counts for that letter. A clear yes
 * outranks an unclear reading of the same letter; repeats count once.
 */
export function assignResponses(events: ResponseEvent[], start: number, periodMs = LETTER_MS, lagMs = RESPONSE_LAG_MS): LetterResponse[] {
  const out: LetterResponse[] = LETTERS.map(() => 'none');
  for (const e of events) {
    if (e.t < start) continue; // before the first letter
    const i = Math.min(LETTERS.length - 1, Math.max(0, Math.floor((e.t - start - lagMs) / periodMs)));
    if (e.kind === 'yes') out[i] = 'yes';
    else if (out[i] === 'none') out[i] = 'unclear';
  }
  return out;
}

/** Nurse correction after the run: tap a letter to step through yes → none → unclear. */
export function cycleResponse(r: LetterResponse): LetterResponse {
  return r === 'yes' ? 'none' : r === 'none' ? 'unclear' : 'yes';
}

// ───────── reading the patient's signs ─────────

const norm = (s: string) => s.trim().toLowerCase().replace(/[.!?।]/g, '');
const YES_WORDS = new Set(['yes', 'haan', 'han', 'हाँ', 'हां', 'ஆம்', 'ஆமாம்']);
const NO_WORDS = new Set(['no', 'nahin', 'nahi', 'नहीं', 'இல்லை']);

export type Signal = 'yes' | 'no' | 'other' | 'unclear';

/**
 * What a recognised sign means for the check. `sign` null means the app saw a movement it
 * could not read. Built-in thumb up / down, or any taught sign that says Yes / No, counts.
 */
export function readSignal(sign: { id: string; output: string } | null): Signal {
  if (!sign) return 'unclear';
  if (sign.id === 'builtin:yes' || YES_WORDS.has(norm(sign.output))) return 'yes';
  if (sign.id === 'builtin:no' || NO_WORDS.has(norm(sign.output))) return 'no';
  return 'other';
}

/** During the letters, only a yes is a "squeeze"; anything else seen is an unclear reading. */
export function letterEvent(signal: Signal, t: number): ResponseEvent {
  return { t, kind: signal === 'yes' ? 'yes' : 'unclear' };
}

// ───────── Feature 4: disorganised thinking ─────────

export type YesNo = 'yes' | 'no' | 'none';

export interface F4Question {
  id: string;
  answer: 'yes' | 'no';
  text: Text;
}

/**
 * CAM-ICU Set A questions (flowsheet). The Hindi and Tamil use kilo for the pound question,
 * an adaptation that a clinician should confirm.
 * NATIVE-SPEAKER CHECK NEEDED for the Hindi and especially the Tamil wording.
 */
export const F4_QUESTIONS: F4Question[] = [
  { id: 'stone', answer: 'no', text: { en: 'Will a stone float on water?', hi: 'क्या पत्थर पानी पर तैरेगा?', ta: 'கல் தண்ணீரில் மிதக்குமா?' } },
  { id: 'fish', answer: 'yes', text: { en: 'Are there fish in the sea?', hi: 'क्या समुद्र में मछलियाँ होती हैं?', ta: 'கடலில் மீன்கள் இருக்கின்றனவா?' } },
  { id: 'pound', answer: 'no', text: { en: 'Does one pound weigh more than two pounds?', hi: 'क्या एक किलो, दो किलो से ज़्यादा भारी होता है?', ta: 'ஒரு கிலோ, இரண்டு கிலோவை விட அதிக எடையா?' } },
  { id: 'hammer', answer: 'yes', text: { en: 'Can you use a hammer to pound a nail?', hi: 'क्या हथौड़े से कील ठोकी जा सकती है?', ta: 'சுத்தியலால் ஆணி அடிக்க முடியுமா?' } },
];

/** The one-step command (flowsheet). The nurse shows two fingers and watches. */
export const F4_COMMAND: { show: Text; other: Text; oneArm: Text } = {
  show: { en: 'Hold up this many fingers.', hi: 'इतनी उंगलियाँ उठाइए।', ta: 'இத்தனை விரல்களைத் தூக்குங்கள்.' },
  other: { en: 'Now do the same thing with the other hand.', hi: 'अब दूसरे हाथ से भी ऐसा ही कीजिए।', ta: 'இப்போது மற்ற கையால் அதையே செய்யுங்கள்.' },
  oneArm: { en: 'Add one more finger.', hi: 'एक और उंगली उठाइए।', ta: 'இன்னும் ஒரு விரலைச் சேர்த்துக் காட்டுங்கள்.' },
};

export interface F4Result {
  errors: number;
  /** Disorganised thinking present: more than 1 error (flowsheet). */
  positive: boolean;
}

/** Each wrong or missing answer is an error, and so is a command not fully done. */
export function scoreF4(answers: YesNo[], commandDone: boolean): F4Result {
  const wrong = F4_QUESTIONS.filter((q, i) => answers[i] !== q.answer).length;
  const errors = wrong + (commandDone ? 0 : 1);
  return { errors, positive: errors > 1 };
}

// ───────── combined CAM-ICU logic ─────────

export const RASS_LEVELS = [4, 3, 2, 1, 0, -1, -2, -3, -4, -5] as const;
export const RASS_LABEL: Record<number, string> = {
  4: 'Combative', 3: 'Very agitated', 2: 'Agitated', 1: 'Restless', 0: 'Alert and calm',
  [-1]: 'Drowsy', [-2]: 'Light sedation', [-3]: 'Moderate sedation', [-4]: 'Deep sedation', [-5]: 'Unarousable',
};

export interface CamInput {
  /** Feature 1: acute change or fluctuating course (nurse). null = not answered yet. */
  f1: boolean | null;
  f2: F2Result | null;
  /** Feature 3 comes from the RASS (-5..+4). */
  rass: number | null;
  f4: F4Result | null;
}

export type CamStatus = 'positive' | 'negative' | 'not-assessable' | 'incomplete';

export interface CamResult {
  status: CamStatus;
  /** Shown to the nurse. Never says "delirium". */
  label: string;
  /** Why, in one line. */
  reason: string;
  /** The next thing the nurse should do, when the result is incomplete. */
  next?: 'rass' | 'f1' | 'f2' | 'f4';
}

export const POSITIVE_LABEL = 'Screen positive — tell the doctor';
export const NEGATIVE_LABEL = 'Screen negative';

const pos = (reason: string): CamResult => ({ status: 'positive', label: POSITIVE_LABEL, reason });
const neg = (reason: string): CamResult => ({ status: 'negative', label: NEGATIVE_LABEL, reason });
const todo = (next: CamResult['next'], reason: string): CamResult => ({ status: 'incomplete', label: 'Not finished', reason, next });

/** Flowsheet order: RASS gate, then F1 → F2 → F3 (RASS ≠ 0) → F4. Positive = F1 and F2 and (F3 or F4). */
export function camIcu({ f1, f2, rass, f4 }: CamInput): CamResult {
  if (rass == null) return todo('rass', 'Record the RASS first.');
  if (rass <= -4) return { status: 'not-assessable', label: 'Cannot screen now', reason: `RASS ${rass}: too sedated to assess. Check again later.` };
  if (f1 == null) return todo('f1', 'Answer Feature 1 (acute change or fluctuation).');
  if (!f1) return neg('No acute change or fluctuation (Feature 1 absent).');
  if (!f2) return todo('f2', 'Run the letters check (Feature 2).');
  if (f2.verdict === 'unclear') return todo('f2', `Letters not readable enough (${f2.errors} errors, ${f2.unclear} unclear). Repeat, or mark by hand.`);
  if (!f2.positive) return neg(`Attention intact: ${f2.errors} error${f2.errors === 1 ? '' : 's'} on the letters (0-2).`);
  if (rass !== 0) return pos(`Features 1 and 2 present, and RASS ${rass > 0 ? '+' : ''}${rass} (Feature 3).`);
  if (!f4) return todo('f4', 'RASS is 0: ask the four questions and the command (Feature 4).');
  return f4.positive
    ? pos(`Features 1, 2 and 4 present (${f4.errors} errors on questions and command).`)
    : neg(`Features 1 and 2 present, RASS 0, thinking organised (${f4.errors} error${f4.errors === 1 ? '' : 's'}).`);
}

/** The short note saved with the bedside log entry. */
export function wardNote(input: CamInput, result: CamResult): string {
  const parts = [
    input.rass == null ? null : `RASS ${input.rass > 0 ? '+' : ''}${input.rass}`,
    input.f1 == null ? null : `F1 ${input.f1 ? 'yes' : 'no'}`,
    input.f4 ? `F4 ${input.f4.errors} err` : null,
    result.label,
  ];
  return parts.filter(Boolean).join('; ');
}

/** The bedside log entry for a finished check (Feature 2 is required). */
export function attentionEntry(input: CamInput & { f2: F2Result }, at = Date.now()): WardEntry {
  const { f2 } = input;
  return { kind: 'attention', at, errors: f2.errors, unclear: f2.unclear, positive: f2.positive, note: wardNote(input, camIcu(input)) };
}

// ───────── demo runs (for judges with no camera) ─────────

export interface DemoRun {
  id: 'clean' | 'misses';
  title: string;
  /** Scripted events: letter index and ms after that letter starts. */
  events: { letter: number; at: number; kind: 'yes' | 'unclear' }[];
  f1: boolean;
  rass: number;
  f4: YesNo[];
  command: boolean;
}

export const DEMO_RUNS: DemoRun[] = [
  {
    id: 'clean',
    title: 'Clean run',
    events: [1, 4, 6, 7].map((letter) => ({ letter, at: 900, kind: 'yes' as const })),
    f1: true,
    rass: 0,
    f4: ['no', 'yes', 'no', 'yes'],
    command: true,
  },
  {
    id: 'misses',
    title: 'Run with misses',
    events: [
      { letter: 1, at: 1000, kind: 'yes' },
      { letter: 5, at: 1200, kind: 'yes' }, // yes on H
      { letter: 6, at: 800, kind: 'yes' },
      { letter: 8, at: 1100, kind: 'unclear' }, // a movement the app could not read
    ], // misses the A at letters 4 and 7
    f1: true,
    rass: 0,
    f4: ['yes', 'yes', 'no', 'none'],
    command: false,
  },
];

// ───────── instructions ─────────

/** NATIVE-SPEAKER CHECK NEEDED: the Tamil (and Hindi) wording has not been reviewed by a native speaker. */
export const INSTRUCTIONS: Record<'letters' | 'yesSign' | 'questions' | 'lettersNote', Text> = {
  letters: {
    en: 'I am going to read you ten letters. Whenever you hear the letter A, make your yes sign. Do not sign for any other letter.',
    hi: 'आपको दस अक्षर पढ़कर सुनाए जाएँगे। जब भी आप "ए" अक्षर सुनें, अपना "हाँ" का इशारा करें। किसी और अक्षर पर इशारा न करें।',
    ta: 'நான் உங்களுக்குப் பத்து எழுத்துகளைப் படிப்பேன். "ஏ" என்ற எழுத்தைக் கேட்கும் போதெல்லாம் உங்கள் "ஆம்" சைகையைச் செய்யுங்கள். வேறு எந்த எழுத்துக்கும் சைகை செய்ய வேண்டாம்.',
  },
  yesSign: {
    en: 'Your yes sign: thumb up, your own Yes sign, or a long blink if you use your eyes.',
    hi: 'आपका "हाँ" का इशारा: अंगूठा ऊपर, आपका अपना "हाँ" इशारा, या आँखों से चलाते हैं तो लंबी पलक।',
    ta: 'உங்கள் "ஆம்" சைகை: கட்டைவிரல் மேலே, உங்கள் சொந்த "ஆம்" சைகை, அல்லது கண்களால் பயன்படுத்தினால் நீண்ட கண் சிமிட்டல்.',
  },
  questions: {
    en: 'Answer each question with your yes or no sign.',
    hi: 'हर सवाल का जवाब अपने "हाँ" या "नहीं" के इशारे से दीजिए।',
    ta: 'ஒவ்வொரு கேள்விக்கும் உங்கள் "ஆம்" அல்லது "இல்லை" சைகையால் பதில் சொல்லுங்கள்.',
  },
  lettersNote: {
    en: 'The letters are English letters. If the patient does not read English letters, use your hospital’s translated CAM-ICU instead.',
    hi: 'अक्षर अंग्रेज़ी के हैं। अगर मरीज़ अंग्रेज़ी अक्षर नहीं जानते, तो अस्पताल का अनूदित CAM-ICU इस्तेमाल करें।',
    ta: 'எழுத்துகள் ஆங்கில எழுத்துகள். நோயாளிக்கு ஆங்கில எழுத்துகள் தெரியாவிட்டால், மருத்துவமனையின் மொழிபெயர்த்த CAM-ICU-வைப் பயன்படுத்துங்கள்.',
  },
};
