// "Hear the carer, suggest replies": what a doctor or carer just asked → three short
// answers the patient can pick with one tap, glance, blink or sign.
//
// Fully offline and instant on any phone: keyword intent matching in English, Hindi
// (Devanagari and romanised) and Tamil (script and romanised), mapped to answers from
// the existing vocabulary. Where several answers fit, words the patient has said before
// (prediction.ts's learned counts) come first.
//
// Answers are statements rather than bare yes/no wherever the question allows
// ("I'm breathing fine" instead of "Yes" to "Is it hard to breathe?"), because a yes
// to a negatively worded question is a classic source of misunderstanding at the bedside.
// Pure functions; the caller owns speech recognition and display.

import type { Learned } from './prediction';
import { BOARDS, BODY_PARTS, PAIN_LEVELS, QUICK, type Lang, type Text } from './vocab';

export type Intent =
  | 'painLevel' | 'painWhere' | 'pain' | 'breathing' | 'drink' | 'food' | 'toilet'
  | 'sleep' | 'temperature' | 'family' | 'feeling' | 'need' | 'yesno' | 'unknown';

export interface Reply {
  id: string;
  text: string;
}

export interface Suggestion {
  intent: Intent;
  replies: Reply[];
  /** A board that holds more answers for this question. */
  more?: 'pain' | 'needs';
}

const PAIN = /\b(pain|painful|hurts?|hurting|aches?|aching|sore|dard|vali|valikk\w*)\b|दर्द|வலி/i;
const RULES: { intent: Intent; re: RegExp }[] = [
  { intent: 'breathing', re: /\b(breath\w*|saa?ns|moochu|swaas)\b|साँस|सांस|श्वास|மூச்சு/i },
  { intent: 'drink', re: /\b(water|drink|thirsty|thirst|paa?ni|pyaas|thanni|tannir|juice|tea|chai)\b|पानी|प्यास|தண்ணீர்|தண்ணி|தாகம்|டீ|காபி/i },
  { intent: 'food', re: /\b(eat|eaten|food|hungry|meal|breakfast|lunch|dinner|khana|bhookh?|saapa?d\w*|pasi)\b|खाना|खाया|भूख|சாப்பா|சாப்பிட|பசி/i },
  { intent: 'toilet', re: /\b(toilet|bathroom|washroom|urine|urinate|pee|bedpan|stool|potty|motion)\b|शौचालय|टॉयलेट|बाथरूम|पेशाब|கழிவறை|பாத்ரூம்|சிறுநீர்/i },
  { intent: 'sleep', re: /\b(sleep|sleepy|tired|rest|neend|thookam|thoonga\w*)\b|नींद|सोना|सोएंगे|थक|தூக்க|தூங்க|சோர்வ/i },
  { intent: 'temperature', re: /\b(cold|hot|warm|blanket|fan|ac|thand|garmi|kambal|kulir|porvai)\b|ठंड|गर्मी|कंबल|पंखा|குளிர்|போர்வை|வெப்ப|ஃபேன்/i },
  { intent: 'family', re: /\b(family|wife|husband|son|daughter|mother|father|mom|dad|amma|appa|parivaar|beta|beti)\b|परिवार|बेटा|बेटी|पत्नी|पति|माँ|पिता|குடும்ப|மனைவி|கணவர்|மகன்|மகள்|அம்மா|அப்பா/i },
  { intent: 'feeling', re: /\b(how are you|how do you feel|how('re| are) you feeling|feeling|kaisa|kaisi|kaise|eppadi)\b|कैसा|कैसी|कैसे|எப்படி/i },
  { intent: 'need', re: /\b(need|want|anything|something|kuch|chahiye|venum|vendum|edhavadhu)\b|चाहिए|कुछ|வேண்டும்|வேணும்|ஏதாவது/i },
];
const HOW_MUCH = /\b(how (much|bad|severe|strong)|scale|rate|score|number|out of (10|ten)|(1|one) to (10|ten)|kitna|kitni|evvalavu)\b|कितना|कितनी|எவ்வளவு|ஒன்று முதல்/i;
const WHERE = /\b(where|which (part|side|place)|kahaa?n|kidhar|enge)\b|कहाँ|कहां|किधर|எங்கே|எந்த இடத்தில்/i;
const YES_NO = /^\s*(do|does|did|are|is|am|was|were|can|could|would|will|shall|should|have|has|may|any)\b|\bkya\b|क्या/i;
/** Tamil yes/no questions end a word in the interrogative -ஆ (வேண்டுமா, வந்தாரா); a few common nouns end that way too. */
const TA_NOT_QUESTION = new Set(['அம்மா', 'அப்பா', 'தாத்தா', 'பாட்டி', 'அக்கா', 'அண்ணா', 'மாமா', 'தம்பி', 'சரி']);
const tamilYesNo = (q: string) =>
  (q.match(/[\u0B80-\u0BFF]+/g) ?? []).some((w) => w.length >= 3 && w.endsWith('\u0BBE') && !TA_NOT_QUESTION.has(w));

/** Lower-case, collapse spaces. Keeps every script. */
const clean = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

/** What the carer is asking about, and whether it is a yes/no question. */
export function classifyQuestion(question: string): { intent: Intent; yesNo: boolean } {
  const q = clean(question);
  const yesNo = YES_NO.test(q) || tamilYesNo(q);
  if (!q) return { intent: 'unknown', yesNo: false };
  if (PAIN.test(q)) {
    if (HOW_MUCH.test(q)) return { intent: 'painLevel', yesNo };
    if (WHERE.test(q)) return { intent: 'painWhere', yesNo };
    return { intent: 'pain', yesNo };
  }
  for (const r of RULES) if (r.re.test(q)) return { intent: r.intent, yesNo };
  return { intent: yesNo ? 'yesno' : 'unknown', yesNo };
}

const T = (en: string, hi: string, ta: string): Text => ({ en, hi, ta });

/** Reply wordings not already on the boards. */
const R = {
  painYes: T('Yes, it hurts', 'हाँ, दर्द हो रहा है', 'ஆம், வலிக்கிறது'),
  painNo: T('No, no pain', 'नहीं, दर्द नहीं है', 'இல்லை, வலி இல்லை'),
  painLittle: T('A little', 'थोड़ा सा', 'கொஞ்சம்'),
  breatheOk: T('I’m breathing fine', 'मैं ठीक से साँस ले रहा/रही हूँ', 'நான் நன்றாக மூச்சு விடுகிறேன்'),
  breatheLittle: T('A little hard to breathe', 'साँस लेने में थोड़ी दिक्कत है', 'மூச்சு விடக் கொஞ்சம் சிரமம்'),
  noThanks: T('No, thank you', 'नहीं, धन्यवाद', 'வேண்டாம், நன்றி'),
  hungry: T('Yes, I am hungry', 'हाँ, मुझे भूख लगी है', 'ஆம், எனக்குப் பசிக்கிறது'),
  notTired: T('No, I’m not tired', 'नहीं, मैं थका/थकी नहीं हूँ', 'இல்லை, எனக்குச் சோர்வு இல்லை'),
  comfortable: T('I’m comfortable', 'मैं ठीक हूँ', 'எனக்கு வசதியாக இருக்கிறது'),
  yesPlease: T('Yes, please', 'हाँ, कृपया', 'ஆம், தயவுசெய்து'),
};

const phrase = (id: string) => BOARDS.flatMap((b) => b.phrases).find((p) => p.id === id)!;
const fromPhrase = (id: string, lang: Lang): Reply => ({ id, text: phrase(id).text[lang] });
const fromQuick = (k: keyof typeof QUICK, lang: Lang): Reply => ({ id: k, text: QUICK[k].text[lang] });
const fromR = (k: keyof typeof R, lang: Lang): Reply => ({ id: k, text: R[k][lang] });

/** "My chest hurts" in each language. */
export function hurtsIn(partId: string, lang: Lang): string {
  const part = BODY_PARTS.find((b) => b.id === partId) ?? BODY_PARTS[0];
  if (lang === 'hi') return `मेरे ${part.text.hi} में दर्द है`;
  if (lang === 'ta') return `என் ${part.taIn} வலிக்கிறது`;
  return `My ${part.text.en} hurts`;
}

/** Pain at a level as a reply, never raising the alarm: the carer is already there and asking. */
function painAt(level: number, lang: Lang): Reply {
  const l = PAIN_LEVELS.find((p) => p.level === level) ?? PAIN_LEVELS[0];
  const text = lang === 'hi' ? `${l.text.hi} (${level}/10)` : lang === 'ta' ? `${l.text.ta} (${level}/10)` : `${l.text.en[0].toUpperCase()}${l.text.en.slice(1)} (${level}/10)`;
  return { id: `pain-${level}`, text };
}

/** How often the patient has used any word of this text before (from prediction.ts). */
export function familiarity(text: string, learned: Learned): number {
  return (text.toLowerCase().match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? []).reduce((s, w) => s + (learned[w] ?? 0), 0);
}

/** Stable sort by familiarity: the default order wins ties. */
function byUse<T>(items: T[], text: (t: T) => string, learned: Learned): T[] {
  return items
    .map((it, i) => ({ it, i, n: familiarity(text(it), learned) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.it);
}

/** Three answers to the carer's question, in the patient's language. */
export function suggestReplies(question: string, lang: Lang, learned: Learned = {}): Suggestion {
  const { intent, yesNo } = classifyQuestion(question);
  const q = (k: keyof typeof QUICK) => fromQuick(k, lang);
  const ph = (id: string) => fromPhrase(id, lang);
  const r = (k: keyof typeof R) => fromR(k, lang);
  switch (intent) {
    case 'painLevel':
      return { intent, replies: [painAt(2, lang), painAt(6, lang), painAt(8, lang)], more: 'pain' };
    case 'painWhere': {
      const parts = byUse(['chest', 'stomach', 'head', 'back', 'leg', 'arm', 'throat', 'wound'], (id) => BODY_PARTS.find((b) => b.id === id)!.text[lang], learned);
      return { intent, replies: parts.slice(0, 3).map((id) => ({ id: `hurts-${id}`, text: hurtsIn(id, lang) })), more: 'pain' };
    }
    case 'pain':
      return { intent, replies: [r('painYes'), r('painNo'), r('painLittle')], more: 'pain' };
    case 'breathing':
      return { intent, replies: [r('breatheOk'), r('breatheLittle'), ph('cant-breathe')] };
    case 'drink':
      return { intent, replies: [ph('water'), r('noThanks'), ph('not-now')] };
    case 'food':
      return { intent, replies: [r('hungry'), r('noThanks'), ph('not-now')] };
    case 'toilet':
      return { intent, replies: [ph('toilet'), r('noThanks'), ph('not-now')] };
    case 'sleep':
      return { intent, replies: [ph('sleep'), r('notTired'), ph('not-now')] };
    case 'temperature':
      return { intent, replies: [ph('cold'), ph('hot'), r('comfortable')] };
    case 'family':
      return { intent, replies: [ph('family'), r('yesPlease'), ph('not-now')] };
    case 'feeling':
      return { intent, replies: byUse([ph('better'), ph('worse'), ph('tired'), ph('scared'), ph('sick')], (x) => x.text, learned).slice(0, 3) };
    case 'need': {
      const needs = byUse(['water', 'toilet', 'reposition', 'suction', 'sleep', 'glasses', 'phone'].map(ph), (x) => x.text, learned);
      return { intent, replies: yesNo ? [needs[0], r('noThanks'), needs[1]] : needs.slice(0, 3), more: 'needs' };
    }
    case 'yesno':
      return { intent, replies: [q('yes'), q('no'), q('maybe')] };
    default:
      return { intent, replies: [q('yes'), q('no'), ph('repeat')] };
  }
}
