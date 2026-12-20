'use client';

import { useSyncExternalStore } from 'react';
import { useApp } from '../hooks/useApp';
import { readDeviceHints, suggestLite, type DeviceHints } from '../lib/liteMode';
import { pick } from '../lib/vocab';

const TITLE = { en: 'Lite mode for this phone?', hi: 'इस फ़ोन के लिए लाइट मोड?', ta: 'இந்த போனுக்கு லைட் மோட்?' };
const BODY = {
  en: 'Smaller, slower camera picture, face camera only for eye pointing, and no 3D glove. It may run more smoothly here. You can change it in Settings.',
  hi: 'कैमरे की तस्वीर छोटी और धीमी, चेहरे का कैमरा सिर्फ़ आँख से चुनने के लिए, और 3D दस्ताना नहीं। इस फ़ोन पर यह ज़्यादा आसानी से चल सकता है। सेटिंग्स में बदल सकते हैं।',
  ta: 'கேமரா படம் சிறியதாகவும் மெதுவாகவும், முகக் கேமரா கண்ணால் தேர்வு செய்ய மட்டும், 3D கையுறை இல்லை. இந்த போனில் சீராக ஓடக்கூடும். அமைப்புகளில் மாற்றலாம்.',
};
const ON = { en: 'Turn on Lite mode', hi: 'लाइट मोड चालू करें', ta: 'லைட் மோடை இயக்கு' };
const NO = { en: 'Not now', hi: 'अभी नहीं', ta: 'இப்போது வேண்டாம்' };
const FOR_CARER = { en: 'For the carer to choose.', hi: 'देखभाल करने वाले के चुनने के लिए।', ta: 'பராமரிப்பாளர் தேர்வு செய்ய.' };

let hints: DeviceHints | null = null;
const readHints = () => (hints ??= readDeviceHints());
const noSubscribe = () => () => {};

/**
 * Offers Lite mode once on a low-end phone (4 or fewer cores, or 3 GB or less memory).
 * Nothing changes until the carer taps Turn on. Eye pointing ignores it (data-gaze-ui).
 */
export function LiteSuggest() {
  const { settings, setSettings } = useApp();
  const device = useSyncExternalStore(noSubscribe, readHints, () => null);
  if (!device || !suggestLite(device, settings)) return null;
  const lang = settings.lang;
  const what = [device.cores != null && `${device.cores} CPU cores`, device.memoryGb != null && `about ${device.memoryGb} GB memory`].filter(Boolean).join(', ');
  return (
    <aside data-gaze-ui role="status" aria-live="polite" className="card mb-4 grid gap-2 border-l-4 border-l-[var(--accent)] px-4 py-3">
      <b>{pick(lang, TITLE)}</b>
      <span className="text-[0.9em] text-[var(--ink-2)]">
        {pick(lang, BODY)} {what && <span className="text-[var(--muted)]">({what})</span>}
      </span>
      <span className="flex flex-wrap gap-2">
        <button type="button" className="btn btn--ink" onClick={() => setSettings({ liteMode: true, liteAsked: true })}>{pick(lang, ON)}</button>
        <button type="button" className="btn" onClick={() => setSettings({ liteAsked: true })}>{pick(lang, NO)}</button>
      </span>
      <span className="text-[0.8em] text-[var(--muted)]">{pick(lang, FOR_CARER)}</span>
    </aside>
  );
}
