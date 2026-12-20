// Built-in vocabulary. Every phrase keeps a fixed position on its board so
// people can build motor memory ("motor planning") — a core principle of
// good AAC design. Never reorder these arrays at runtime.

export type Lang = 'en' | 'hi' | 'ta';

export const LANGS: { id: Lang; label: string; bcp47: string; name: string }[] = [
  { id: 'en', label: 'English', bcp47: 'en-IN', name: 'English' },
  { id: 'hi', label: 'हिन्दी', bcp47: 'hi-IN', name: 'Hindi' },
  // Tamil wording needs a native speaker's check before clinical use.
  { id: 'ta', label: 'தமிழ்', bcp47: 'ta-IN', name: 'Tamil' },
];

export const isLang = (v: unknown): v is Lang => v === 'en' || v === 'hi' || v === 'ta';

export type Text = Record<Lang, string>;

/** UI text in the chosen language, falling back to English where a translation is missing. */
export function pick(lang: Lang, t: { en: string; hi?: string; ta?: string }): string {
  return t[lang] ?? t.en;
}

export interface Phrase {
  id: string;
  icon: string;
  text: Text;
  /** Urgent phrases also trigger the attention alert. */
  urgent?: boolean;
}

export interface Board {
  id: string;
  icon: string;
  title: Text;
  phrases: Phrase[];
}

const p = (id: string, icon: string, en: string, hi: string, ta: string, urgent = false): Phrase => ({
  id,
  icon,
  text: { en, hi, ta },
  urgent,
});

export const BOARDS: Board[] = [
  {
    id: 'needs',
    icon: '🙋',
    title: { en: 'Needs', hi: 'ज़रूरतें', ta: 'தேவைகள்' },
    phrases: [
      p('nurse', '🛎️', 'Please call the nurse', 'कृपया नर्स को बुलाइए', 'தயவுசெய்து நர்ஸைக் கூப்பிடுங்கள்', true),
      p('cant-breathe', '😮‍💨', 'I can’t breathe well', 'मुझे साँस लेने में दिक्कत है', 'எனக்கு மூச்சு விடச் சிரமமாக இருக்கிறது', true),
      p('water', '💧', 'I want water', 'मुझे पानी चाहिए', 'எனக்குத் தண்ணீர் வேண்டும்'),
      p('toilet', '🚻', 'I need the toilet', 'मुझे शौचालय जाना है', 'நான் கழிவறைக்குப் போக வேண்டும்'),
      p('suction', '🫁', 'I need suction', 'मुझे सक्शन चाहिए', 'எனக்கு சக்ஷன் வேண்டும்'),
      p('reposition', '🛏️', 'Please move me', 'कृपया मेरी करवट बदलिए', 'தயவுசெய்து என்னைத் திருப்பிப் படுக்க வையுங்கள்'),
      p('cold', '🥶', 'I am cold', 'मुझे ठंड लग रही है', 'எனக்குக் குளிர்கிறது'),
      p('hot', '🥵', 'I am hot', 'मुझे गर्मी लग रही है', 'எனக்குப் புழுக்கமாக இருக்கிறது'),
      p('sleep', '😴', 'I want to sleep', 'मैं सोना चाहता/चाहती हूँ', 'நான் தூங்க வேண்டும்'),
      p('light', '💡', 'Light on / off, please', 'कृपया बत्ती जलाइए / बुझाइए', 'தயவுசெய்து விளக்கைப் போடுங்கள் / அணையுங்கள்'),
      p('glasses', '👓', 'I need my glasses', 'मुझे मेरा चश्मा चाहिए', 'எனக்கு என் கண்ணாடி வேண்டும்'),
      p('phone', '📱', 'I want my phone', 'मुझे मेरा फ़ोन चाहिए', 'எனக்கு என் போன் வேண்டும்'),
    ],
  },
  {
    id: 'feel',
    icon: '💬',
    title: { en: 'Feelings', hi: 'भावनाएँ', ta: 'உணர்வுகள்' },
    phrases: [
      p('scared', '😨', 'I am scared', 'मुझे डर लग रहा है', 'எனக்குப் பயமாக இருக்கிறது'),
      p('sick', '🤢', 'I feel sick', 'मेरा जी मिचला रहा है', 'எனக்குக் குமட்டலாக இருக்கிறது'),
      p('dizzy', '😵‍💫', 'I feel dizzy', 'मुझे चक्कर आ रहे हैं', 'எனக்குத் தலை சுற்றுகிறது'),
      p('tired', '🥱', 'I am tired', 'मैं थक गया/गई हूँ', 'நான் சோர்வாக இருக்கிறேன்'),
      p('better', '🙂', 'I feel better', 'मैं बेहतर महसूस कर रहा/रही हूँ', 'எனக்கு இப்போது பரவாயில்லை'),
      p('worse', '😣', 'I feel worse', 'मेरी तबीयत और खराब लग रही है', 'எனக்கு உடம்பு இன்னும் மோசமாக இருக்கிறது', true),
      p('lonely', '🫂', 'Please stay with me', 'कृपया मेरे पास रहिए', 'தயவுசெய்து என்னுடன் இருங்கள்'),
      p('frustrated', '😤', 'I am frustrated', 'मैं परेशान हूँ', 'எனக்கு எரிச்சலாக இருக்கிறது'),
      p('thanks', '🙏', 'Thank you', 'धन्यवाद', 'நன்றி'),
    ],
  },
  {
    id: 'talk',
    icon: '🗣️',
    title: { en: 'Conversation', hi: 'बातचीत', ta: 'உரையாடல்' },
    phrases: [
      p('wait', '✋', 'Wait, I am still typing', 'रुकिए, मैं अभी लिख रहा/रही हूँ', 'காத்திருங்கள், நான் இன்னும் எழுதிக்கொண்டிருக்கிறேன்'),
      p('repeat', '🔁', 'Please say that again', 'कृपया फिर से कहिए', 'தயவுசெய்து மீண்டும் சொல்லுங்கள்'),
      p('dont-understand', '🤷', 'I don’t understand', 'मुझे समझ नहीं आया', 'எனக்குப் புரியவில்லை'),
      p('explain', '❓', 'What is happening to me?', 'मेरे साथ क्या हो रहा है?', 'எனக்கு என்ன ஆகிறது?'),
      p('family', '👨‍👩‍👧', 'Please call my family', 'कृपया मेरे परिवार को बुलाइए', 'தயவுசெய்து என் குடும்பத்தைக் கூப்பிடுங்கள்'),
      p('doctor', '🩺', 'I want to talk to the doctor', 'मुझे डॉक्टर से बात करनी है', 'நான் டாக்டரிடம் பேச வேண்டும்'),
      p('how-long', '⏳', 'How long will this take?', 'इसमें कितना समय लगेगा?', 'இதற்கு எவ்வளவு நேரம் ஆகும்?'),
      p('go-home', '🏠', 'When can I go home?', 'मैं घर कब जा सकता/सकती हूँ?', 'நான் எப்போது வீட்டுக்குப் போகலாம்?'),
      p('not-now', '⏸️', 'Not now, please', 'अभी नहीं, कृपया', 'இப்போது வேண்டாம், தயவுசெய்து'),
    ],
  },
];

/** Read out (as the description) on every tile that raises the alarm. */
export const ALERTS_NURSE: Text = { en: 'Alerts the nurse', hi: 'नर्स को सूचना जाती है', ta: 'நர்ஸுக்குத் தெரிவிக்கும்' };

/** Answers that must always be one tap away (ICU research: yes/no is used most). */
export const QUICK = {
  yes: p('yes', '👍', 'Yes', 'हाँ', 'ஆம்'),
  no: p('no', '👎', 'No', 'नहीं', 'இல்லை'),
  maybe: p('maybe', '🤔', 'I’m not sure', 'पता नहीं', 'தெரியவில்லை'),
  help: p('help', '🚨', 'Help! I need someone now', 'मदद! मुझे अभी किसी की ज़रूरत है', 'உதவி! எனக்கு உடனே யாராவது வேண்டும்', true),
};

/** `taIn` is the Tamil locative ("in my …"), which changes the word's ending. */
export const BODY_PARTS: { id: string; text: Text; taIn: string }[] = [
  { id: 'head', text: { en: 'head', hi: 'सिर', ta: 'தலை' }, taIn: 'தலையில்' },
  { id: 'throat', text: { en: 'throat', hi: 'गला', ta: 'தொண்டை' }, taIn: 'தொண்டையில்' },
  { id: 'chest', text: { en: 'chest', hi: 'छाती', ta: 'நெஞ்சு' }, taIn: 'நெஞ்சில்' },
  { id: 'stomach', text: { en: 'stomach', hi: 'पेट', ta: 'வயிறு' }, taIn: 'வயிற்றில்' },
  { id: 'back', text: { en: 'back', hi: 'पीठ', ta: 'முதுகு' }, taIn: 'முதுகில்' },
  { id: 'arm', text: { en: 'arm', hi: 'बाँह', ta: 'கை' }, taIn: 'கையில்' },
  { id: 'leg', text: { en: 'leg', hi: 'पैर', ta: 'கால்' }, taIn: 'காலில்' },
  { id: 'wound', text: { en: 'wound / drip site', hi: 'घाव / ड्रिप की जगह', ta: 'காயம் / டிரிப் போட்ட இடம்' }, taIn: 'காயத்தில் / டிரிப் போட்ட இடத்தில்' },
];

export const PAIN_LEVELS: { level: number; face: string; text: Text }[] = [
  { level: 0, face: '😀', text: { en: 'no pain', hi: 'कोई दर्द नहीं', ta: 'வலி இல்லை' } },
  { level: 2, face: '🙂', text: { en: 'a little pain', hi: 'थोड़ा दर्द', ta: 'கொஞ்சம் வலி' } },
  { level: 4, face: '😐', text: { en: 'some pain', hi: 'कुछ दर्द', ta: 'ஓரளவு வலி' } },
  { level: 6, face: '😟', text: { en: 'bad pain', hi: 'ज़्यादा दर्द', ta: 'அதிக வலி' } },
  { level: 8, face: '😣', text: { en: 'very bad pain', hi: 'बहुत ज़्यादा दर्द', ta: 'மிக அதிக வலி' } },
  { level: 10, face: '😭', text: { en: 'the worst pain', hi: 'असहनीय दर्द', ta: 'தாங்க முடியாத வலி' } },
];

/** Build the sentence spoken from the pain board. Level >= 6 is treated as urgent. */
export function painSentence(lang: Lang, level: number, partId?: string): { text: string; urgent: boolean } {
  // A number between the steps reads as the nearest step at or below it (7 → "bad pain"), but any pain above 0 is at least "a little".
  const lvl = [...PAIN_LEVELS].reverse().find((l) => l.level <= level && (l.level > 0 || level <= 0)) ?? PAIN_LEVELS[1];
  const part = BODY_PARTS.find((b) => b.id === partId);
  let text: string;
  if (lang === 'ta') {
    const where = part ? `என் ${part.taIn}` : 'எனக்கு';
    text = level === 0 ? `${where} வலி இல்லை (0/10)` : `${where} ${lvl.text.ta} இருக்கிறது (${level}/10)`;
  } else if (lang === 'hi') {
    text = part
      ? `मेरे ${part.text.hi} में ${lvl.text.hi} है (${level}/10)`
      : `मुझे ${lvl.text.hi} है (${level}/10)`;
  } else {
    text = part ? `I have ${lvl.text.en} in my ${part.text.en} (${level}/10)` : `I have ${lvl.text.en} (${level}/10)`;
  }
  return { text, urgent: level >= 6 };
}
