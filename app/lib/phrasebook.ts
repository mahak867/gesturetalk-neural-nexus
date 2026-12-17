// Look up a sentence in all three languages, so the screen can show what a sign or a reply
// says in Tamil and Hindi beside the words the patient chose. Only known phrases are
// translated (the boards, the quick answers, the starter signs and a few common sign
// outputs); anything else is shown as it is, never machine-translated.
//
// NATIVE-SPEAKER CHECK NEEDED for the EXTRA phrases' Tamil and Hindi, as for vocab.ts.

import { STARTER_SIGNS } from './profiles';
import { BOARDS, QUICK, type Lang, type Text } from './vocab';

/** Short sign outputs that patients often teach, beyond the board phrases. */
const EXTRA: Text[] = [
  { en: 'I need water', ta: 'தண்ணீர் வேண்டும்', hi: 'मुझे पानी चाहिए' },
  { en: 'Water', ta: 'தண்ணீர்', hi: 'पानी' },
  { en: 'I’m in pain', ta: 'வலிக்கிறது', hi: 'दर्द हो रहा है' },
  { en: 'Pain', ta: 'வலிக்கிறது', hi: 'दर्द हो रहा है' },
  { en: 'Turn me', ta: 'என்னைத் திருப்புங்கள்', hi: 'मुझे करवट दिलाइए' },
  { en: 'Too cold', ta: 'குளிருது', hi: 'ठंड लग रही है' },
  { en: 'Call the nurse', ta: 'நர்ஸைக் கூப்பிடுங்கள்', hi: 'नर्स को बुलाइए' },
  { en: 'Wait a moment', ta: 'கொஞ்சம் இருங்கள்', hi: 'ज़रा रुकिए' },
  { en: 'Please', ta: 'தயவுசெய்து', hi: 'कृपया' },
];

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[.!?]+$/u, '').replace(/\s+/g, ' ').trim();

let index: Map<string, Text> | null = null;
function build(): Map<string, Text> {
  const all: Text[] = [
    ...BOARDS.flatMap((b) => b.phrases.map((p) => p.text)),
    ...Object.values(QUICK).map((p) => p.text),
    ...STARTER_SIGNS.filter((s) => s.action === 'say' || s.action === 'help').map((s) => ({ en: s.output, hi: s.hi, ta: s.ta })),
    ...EXTRA,
  ];
  const m = new Map<string, Text>();
  for (const t of all) for (const l of ['en', 'hi', 'ta'] as const) if (!m.has(norm(t[l]))) m.set(norm(t[l]), t);
  return m;
}

/** The phrase in all three languages, or null when it is not a known phrase. */
export function translations(text: string): Text | null {
  index ??= build();
  return index.get(norm(text)) ?? null;
}

/** The other two languages' wording, in a fixed order (Tamil, Hindi, English), skipping `lang`. */
export function otherLangs(text: string, lang: Lang): { lang: Lang; text: string }[] {
  const t = translations(text);
  if (!t) return [];
  return (['ta', 'hi', 'en'] as const).filter((l) => l !== lang && norm(t[l]) !== norm(text)).map((l) => ({ lang: l, text: t[l] }));
}
