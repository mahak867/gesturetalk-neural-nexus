'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { LANGS, type Lang } from '../lib/vocab';
import { save } from '../lib/storage';
import { CONSENT_KEY, NOTICE, RELATIONSHIPS, RELATIONSHIP_WORDS, isRelationship, makeConsent, MAX_NAME, type ConsentRecord, type Relationship } from '../lib/consent';

type Words = { en: string; hi: string; ta: string };
const W = {
  who: { en: 'Who is agreeing?', hi: 'सहमति कौन दे रहा है?', ta: 'யார் ஒப்புக்கொள்கிறார்?' },
  byPatient: { en: 'The patient', hi: 'मरीज़ स्वयं', ta: 'நோயாளியே' },
  byPatientHint: {
    en: 'They answer yes or no: by tap, by switch, or by a clear nod or blink that the carer then presses for them.',
    hi: 'वे हाँ या ना में जवाब देते हैं: छूकर, स्विच से, या साफ़ सिर हिलाकर या पलक झपकाकर, जिसे देखभालकर्ता उनके लिए दबाता है।',
    ta: 'அவர் ஆம் அல்லது இல்லை என்று பதில் சொல்கிறார்: தொட்டு, சுவிட்ச் மூலம், அல்லது தெளிவான தலையசைப்பு அல்லது கண் சிமிட்டல் மூலம், அதைப் பராமரிப்பாளர் அவருக்காக அழுத்துவார்.',
  },
  byNominee: { en: 'A family member or nominee, for the patient', hi: 'मरीज़ की ओर से परिवारजन या नामित व्यक्ति', ta: 'நோயாளிக்காக குடும்ப உறுப்பினர் அல்லது நியமிக்கப்பட்டவர்' },
  byNomineeHint: {
    en: 'Use this only when the patient cannot answer. Ask the patient again when they can.',
    hi: 'इसे तभी चुनें जब मरीज़ जवाब न दे सकें। जब वे दे सकें, तो उनसे फिर पूछें।',
    ta: 'நோயாளி பதில் சொல்ல முடியாதபோது மட்டும் இதைப் பயன்படுத்துங்கள். அவரால் முடியும்போது மீண்டும் கேளுங்கள்.',
  },
  ask: {
    en: 'Do you agree to use GestureTalk, with your information kept only on this device?',
    hi: 'क्या आप GestureTalk का उपयोग करने के लिए सहमत हैं, जिसमें आपकी जानकारी सिर्फ़ इसी डिवाइस पर रहेगी?',
    ta: 'உங்கள் தகவல் இந்த சாதனத்தில் மட்டும் வைக்கப்படும் வகையில் GestureTalk பயன்படுத்த ஒப்புக்கொள்கிறீர்களா?',
  },
  yes: { en: 'Yes, I agree', hi: 'हाँ, मैं सहमत हूँ', ta: 'ஆம், ஒப்புக்கொள்கிறேன்' },
  no: { en: 'No', hi: 'नहीं', ta: 'இல்லை' },
  relation: { en: 'Relationship to the patient', hi: 'मरीज़ से रिश्ता', ta: 'நோயாளியுடன் உறவு' },
  choose: { en: 'Choose…', hi: 'चुनें…', ta: 'தேர்ந்தெடுக்கவும்…' },
  name: { en: 'Your name (optional)', hi: 'आपका नाम (वैकल्पिक)', ta: 'உங்கள் பெயர் (விருப்பம்)' },
  agreeFor: { en: 'I agree on the patient’s behalf', hi: 'मैं मरीज़ की ओर से सहमत हूँ', ta: 'நோயாளியின் சார்பாக ஒப்புக்கொள்கிறேன்' },
  next: { en: 'Continue', hi: 'आगे बढ़ें', ta: 'தொடரவும்' },
  back: { en: 'Back', hi: 'वापस', ta: 'பின்செல்' },
  declined: {
    en: 'Not agreed. Nothing has been saved about this patient. Do not use GestureTalk with them on this device.',
    hi: 'सहमति नहीं मिली। इस मरीज़ के बारे में कुछ भी सेव नहीं हुआ। इस डिवाइस पर उनके साथ GestureTalk का उपयोग न करें।',
    ta: 'ஒப்புதல் இல்லை. இந்த நோயாளியைப் பற்றி எதுவும் சேமிக்கப்படவில்லை. இந்த சாதனத்தில் அவருடன் GestureTalk பயன்படுத்த வேண்டாம்.',
  },
  again: { en: 'Start again', hi: 'फिर से शुरू करें', ta: 'மீண்டும் தொடங்கு' },
  full: { en: 'Full privacy page', hi: 'पूरा गोपनीयता पेज', ta: 'முழு தனியுரிமைப் பக்கம்' },
  language: { en: 'Language', hi: 'भाषा', ta: 'மொழி' },
} satisfies Record<string, Words>;

type Step = 'notice' | 'who' | 'patient' | 'nominee' | 'declined';

/** The consent step shown before GestureTalk is used with a patient (lib/consent.ts). */
export function ConsentGate({ lang: startLang, onDone }: { lang: Lang; onDone: (c: ConsentRecord) => void }) {
  const [lang, setLang] = useState<Lang>(startLang);
  const [step, setStep] = useState<Step>('notice');
  const [relationship, setRelationship] = useState<Relationship | ''>('');
  const [name, setName] = useState('');
  const id = useId();
  const t = (w: Words) => w[lang];

  const agree = (c: ConsentRecord) => {
    save(CONSENT_KEY, c);
    onDone(c);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} className="overlay fixed inset-0 z-[60] overflow-y-auto bg-[var(--paper)] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto grid max-w-2xl gap-4">
        <div role="group" aria-label={t(W.language)} className="flex flex-wrap justify-end gap-2">
          {LANGS.map((l) => (
            <button key={l.id} type="button" lang={l.bcp47} className="chip" aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>{l.label}</button>
          ))}
        </div>
        <div lang={lang} className="card grid gap-4 p-5">
          <h1 id={`${id}-t`} className="h1">{t(NOTICE.title)}</h1>

          {step === 'notice' && (
            <>
              <ul className="grid list-disc gap-2 pl-5">
                {NOTICE.points.map((p) => <li key={p.en}>{t(p)}</li>)}
              </ul>
              <p className="font-semibold">{t(NOTICE.voluntary)}</p>
              <span className="flex flex-wrap items-center gap-3">
                <button type="button" data-scan className="btn btn--ink" onClick={() => setStep('who')}>{t(W.next)}</button>
                <Link className="underline" href="/privacy">{t(W.full)}</Link>
              </span>
            </>
          )}

          {step === 'who' && (
            <>
              <h2 className="text-xl font-semibold">{t(W.who)}</h2>
              <button type="button" data-scan className="key grid gap-1 p-4 text-left" onClick={() => setStep('patient')}>
                <span className="font-semibold">{t(W.byPatient)}</span>
                <span className="text-[0.9em] text-[var(--ink-2)]">{t(W.byPatientHint)}</span>
              </button>
              <button type="button" data-scan className="key grid gap-1 p-4 text-left" onClick={() => setStep('nominee')}>
                <span className="font-semibold">{t(W.byNominee)}</span>
                <span className="text-[0.9em] text-[var(--ink-2)]">{t(W.byNomineeHint)}</span>
              </button>
              <span><button type="button" className="btn" onClick={() => setStep('notice')}>{t(W.back)}</button></span>
            </>
          )}

          {step === 'patient' && (
            <>
              <p className="text-xl font-semibold">{t(W.ask)}</p>
              <span className="grid grid-cols-2 gap-3">
                <button type="button" data-scan className="key key--yes py-6 text-xl" onClick={() => agree(makeConsent({ by: 'patient', lang }))}>{t(W.yes)}</button>
                <button type="button" data-scan className="key key--no py-6 text-xl" onClick={() => setStep('declined')}>{t(W.no)}</button>
              </span>
              <span><button type="button" className="btn" onClick={() => setStep('who')}>{t(W.back)}</button></span>
            </>
          )}

          {step === 'nominee' && (
            <>
              <label className="grid gap-1">
                <span className="set-l">{t(W.relation)}</span>
                <select className="set-in" value={relationship} onChange={(e) => setRelationship(isRelationship(e.target.value) ? e.target.value : '')}>
                  <option value="">{t(W.choose)}</option>
                  {RELATIONSHIPS.map((r) => <option key={r} value={r}>{t(RELATIONSHIP_WORDS[r])}</option>)}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="set-l">{t(W.name)}</span>
                <input className="set-in" value={name} maxLength={MAX_NAME} autoComplete="off" onChange={(e) => setName(e.target.value)} />
              </label>
              <span className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn--ink"
                  disabled={!relationship}
                  onClick={() => { if (relationship) agree(makeConsent({ by: 'nominee', relationship, name, lang })); }}
                >
                  {t(W.agreeFor)}
                </button>
                <button type="button" className="btn" onClick={() => setStep('declined')}>{t(W.no)}</button>
                <button type="button" className="btn" onClick={() => setStep('who')}>{t(W.back)}</button>
              </span>
            </>
          )}

          {step === 'declined' && (
            <>
              <p role="status" className="font-semibold">{t(W.declined)}</p>
              <span><button type="button" data-scan className="btn" onClick={() => setStep('notice')}>{t(W.again)}</button></span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
