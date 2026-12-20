'use client';

import { useApp } from '../hooks/useApp';
import { answerFatigue, useFatigueOffer } from '../hooks/useFatigue';
import { fatigueReasons, type FatigueSuggestion } from '../lib/fatigue';
import { pick, type Text } from '../lib/vocab';
import { addWardEntry } from '../lib/wardLog';

const TITLE: Record<FatigueSuggestion, { en: string; hi: string; ta: string }> = {
  'longer dwell': { en: 'Give more time to choose?', hi: 'चुनने के लिए ज़्यादा समय दें?', ta: 'தேர்வு செய்ய அதிக நேரம் தரவா?' },
  'bigger tiles': { en: 'Make buttons bigger?', hi: 'बटन बड़े करें?', ta: 'பொத்தான்களைப் பெரிதாக்கவா?' },
  'yes/no halves': { en: 'Switch to two big halves?', hi: 'दो बड़े हिस्सों में बदलें?', ta: 'இரண்டு பெரிய பாதிகளுக்கு மாற்றவா?' },
};

const DWELL: Text = { en: 'Dwell', hi: 'रुकने का समय', ta: 'நிறுத்தும் நேரம்' };
const SIZE: Text = { en: 'Size', hi: 'आकार', ta: 'அளவு' };
const HALVES: Text = {
  en: 'Look to choose shows two big tiles; pick a half, then pick again',
  hi: '“देखकर चुनें” में दो बड़ी टाइलें दिखेंगी; पहले एक हिस्सा चुनें, फिर दोबारा चुनें',
  ta: '“பார்த்துத் தேர்வு” இரண்டு பெரிய கட்டங்களைக் காட்டும்; ஒரு பாதியைத் தேர்ந்தெடுத்து, பிறகு மீண்டும் தேர்ந்தெடுங்கள்',
};
const TIRING: Text = { en: 'The patient may be tiring.', hi: 'मरीज़ शायद थक रहे हैं।', ta: 'நோயாளி சோர்வடைந்திருக்கலாம்.' };
const APPLY: Text = { en: 'Apply', hi: 'लागू करें', ta: 'பயன்படுத்து' };
const NOT_NOW: Text = { en: 'Not now', hi: 'अभी नहीं', ta: 'இப்போது வேண்டாம்' };
const NOT_CLINICAL: Text = {
  en: 'A suggestion from on-device use, not a clinical sign. Carer decides.',
  hi: 'यह इस डिवाइस के इस्तेमाल से मिला सुझाव है, कोई चिकित्सीय संकेत नहीं। फ़ैसला देखभाल करने वाले का है।',
  ta: 'இது இந்தச் சாதனப் பயன்பாட்டிலிருந்து வந்த பரிந்துரை, மருத்துவ அறிகுறி அல்ல. பராமரிப்பாளரே முடிவு செய்வார்.',
};

/**
 * A gentle suggestion for the carer when the patient seems to be tiring within the day.
 * Nothing changes unless the carer taps Apply. The buttons carry no data-scan, so the
 * patient's eye pointer or switch cannot answer it.
 */
export function FatigueBanner({ openLook }: { openLook: () => void }) {
  const offer = useFatigueOffer();
  const { settings, setSettings } = useApp();
  if (!offer) return null;
  // Already at the largest dwell or size: the next easier step is two halves.
  let s = offer.suggestion;
  if (s === 'bigger tiles' && settings.scale >= 1.6) s = 'yes/no halves';
  if (s === 'longer dwell' && settings.gazeDwellMs >= 1500 && settings.dwellMs >= 3000) s = 'yes/no halves';
  const what =
    s === 'longer dwell' ? `${pick(settings.lang, DWELL)} ${(settings.gazeDwellMs / 1000).toFixed(2)} s → ${(Math.min(1500, settings.gazeDwellMs + 250) / 1000).toFixed(2)} s`
    : s === 'bigger tiles' ? `${pick(settings.lang, SIZE)} ${Math.round(settings.scale * 100)}% → ${Math.round(Math.min(1.6, settings.scale + 0.15) * 100)}%`
    : pick(settings.lang, HALVES);

  const answer = (applied: boolean) => {
    if (applied) {
      if (s === 'longer dwell') setSettings({ gazeDwellMs: Math.min(1500, settings.gazeDwellMs + 250), dwellMs: Math.min(3000, settings.dwellMs + 300) });
      else if (s === 'bigger tiles') setSettings({ scale: Math.min(1.6, Math.round((settings.scale + 0.15) * 100) / 100) });
      else { setSettings({ lookHalves: true }); openLook(); }
    }
    addWardEntry({ kind: 'fatigue', at: Date.now(), suggestion: s, accepted: applied });
    answerFatigue(offer.suggestion, applied);
  };

  return (
    <aside data-gaze-ui role="status" aria-live="polite" className="card mb-4 grid gap-2 border-l-4 border-l-[var(--accent)] px-4 py-3">
      <b>{pick(settings.lang, TITLE[s])}</b>
      <span className="text-[0.9em] text-[var(--ink-2)]">
        {fatigueReasons(offer.reading, settings.lang).join('. ')}. {pick(settings.lang, TIRING)} {what}.
      </span>
      <span className="flex flex-wrap gap-2">
        <button type="button" className="btn btn--ink" onClick={() => answer(true)}>{pick(settings.lang, APPLY)}</button>
        <button type="button" className="btn" onClick={() => answer(false)}>{pick(settings.lang, NOT_NOW)}</button>
      </span>
      <span className="text-[0.8em] text-[var(--muted)]">{pick(settings.lang, NOT_CLINICAL)}</span>
    </aside>
  );
}
