'use client';

import { useMemo, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { bodyPainSentence, regionLabel, type RegionId } from '../lib/bodymap/regions';
import { PAIN_LEVELS, painSentence, pick, type Lang, type Text } from '../lib/vocab';
import { BodyMap } from './BodyMap';
import { Icon } from './Icon';
import { Key } from './Key';

/** Short names for the six steps (the full words are in vocab.ts and are what is spoken). */
const SHORT: Record<number, Text> = {
  0: { en: 'No pain', hi: 'दर्द नहीं', ta: 'வலி இல்லை' },
  2: { en: 'A little', hi: 'थोड़ा', ta: 'கொஞ்சம்' },
  4: { en: 'Some', hi: 'कुछ', ta: 'ஓரளவு' },
  6: { en: 'A lot', hi: 'ज़्यादा', ta: 'அதிகம்' },
  8: { en: 'Very bad', hi: 'बहुत ज़्यादा', ta: 'ரொம்ப அதிகம்' },
  10: { en: 'Worst', hi: 'असहनीय', ta: 'தாங்க முடியவில்லை' },
};

/** What kind of pain (optional). NATIVE-SPEAKER CHECK NEEDED for the Tamil and Hindi. */
const KINDS: { id: string; name: Text; say: Text }[] = [
  { id: 'sharp', name: { en: 'Sharp', hi: 'चुभन', ta: 'குத்துது' }, say: { en: 'It is sharp.', hi: 'चुभने वाला दर्द है।', ta: 'குத்துகிறது.' } },
  { id: 'burning', name: { en: 'Burning', hi: 'जलन', ta: 'எரியுது' }, say: { en: 'It is burning.', hi: 'जलन हो रही है।', ta: 'எரிகிறது.' } },
  { id: 'aching', name: { en: 'Aching', hi: 'टीस', ta: 'வலிக்குது' }, say: { en: 'It is aching.', hi: 'टीस उठ रही है।', ta: 'வலிக்கிறது.' } },
  { id: 'throbbing', name: { en: 'Throbbing', hi: 'धड़कन जैसा', ta: 'துடிக்குது' }, say: { en: 'It is throbbing.', hi: 'धड़कन जैसा दर्द है।', ta: 'துடிக்கிறது.' } },
];

const band = (level: number) => [...PAIN_LEVELS].reverse().find((l) => l.level <= level) ?? PAIN_LEVELS[0];
const fontFor = (l: Lang) => (l === 'ta' ? 'f-ta' : l === 'hi' ? 'f-hi' : '');

/** How much, where (on the body map) and what kind; then speak it or tell the nurse. */
export function PainBoard() {
  const { settings, say, allowActivation, history } = useApp();
  const lang = settings.lang;
  const [level, setLevel] = useState<number | null>(null);
  const [part, setPart] = useState<RegionId | undefined>();
  const [earlier, setEarlier] = useState<RegionId | undefined>();
  const [kind, setKind] = useState<string | null>(null);
  const others = (['ta', 'hi', 'en'] as const).filter((l) => l !== lang);

  const sentence = (l: Lang) => {
    if (level == null) return null;
    const base = part ? bodyPainSentence(l, level, part) : painSentence(l, level);
    const k = KINDS.find((x) => x.id === kind);
    return { text: k && level > 0 ? `${base.text}. ${k.say[l]}` : base.text, urgent: base.urgent };
  };
  const now = sentence(lang);
  const last = useMemo(() => history.find((h) => /\(\d+\/10\)/.test(h.text)), [history]);
  const exact = level == null ? [] : [-1, 0, 1, 2].map((d) => band(level).level + d).filter((n) => n >= 0 && n <= 10);

  const speakIt = (urgent: boolean) => {
    if (!now) return;
    say(now.text, { urgent });
    if (part) setEarlier(part);
    setPart(undefined);
    setLevel(null);
    setKind(null);
  };

  return (
    <div className="pain">
      <section aria-label="How bad is it" className="card pain-lv">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="eyebrow">1 · {pick(lang, { en: 'How bad is it?', hi: 'कितना दर्द है?', ta: 'எவ்வளவு வலி?' })}</span>
          {level != null && (
            <div role="group" aria-label="Exact number" className="flex items-center gap-2">
              <span className="eyebrow max-[899px]:hidden">Exact</span>
              {exact.map((n) => (
                <button key={n} type="button" className="pain-ex" aria-pressed={n === level} aria-label={`Exactly ${n} out of 10`} onClick={() => setLevel(n)}>{n}</button>
              ))}
            </div>
          )}
        </div>
        <div className="pain-lvs">
          {PAIN_LEVELS.map((l) => {
            const on = level != null && band(level).level === l.level;
            return (
              <Key
                key={l.level}
                label={`${l.level} out of 10, ${l.text[lang]}`}
                pressed={on}
                className={`pain-l ${on ? 'on' : ''}`}
                onActivate={() => setLevel(l.level)}
              >
                <span className="flex items-start justify-between">
                  <b className="pain-n">{on && level != null ? level : l.level}</b>
                  <span className="pain-meter" aria-hidden>
                    {[0, 1, 2, 3, 4].map((k) => <i key={k} className={k < Math.round(l.level / 2) ? 'f' : ''} />)}
                  </span>
                </span>
                <span className="block">
                  <span lang={lang} className={`pain-w ${fontFor(lang)}`}>{SHORT[l.level][lang]}</span>
                  <span lang={others[0]} className={`pain-o ${fontFor(others[0])}`}>{SHORT[l.level][others[0]]}</span>
                </span>
              </Key>
            );
          })}
        </div>
      </section>

      <section aria-label="Where does it hurt" className="card pain-where">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="eyebrow">2 · {pick(lang, { en: 'Where? (optional)', hi: 'कहाँ? (वैकल्पिक)', ta: 'எங்கே? (விருப்பம்)' })}</span>
          <span className="eyebrow max-[899px]:hidden">Tap or look{part ? ` · ${regionLabel(part, lang)}` : ''}</span>
        </div>
        <BodyMap
          lang={lang}
          selected={part ? [part] : []}
          previous={earlier ? [earlier] : []}
          dwellMs={settings.activation === 'dwell' ? settings.dwellMs : undefined}
          onSelect={(id) => {
            if (!allowActivation()) return;
            navigator.vibrate?.(25);
            setPart((p) => (p === id ? undefined : id));
          }}
        />
      </section>

      <section aria-label="Will say" className="card pain-say">
        <div className="flex items-center justify-between gap-2">
          <span className="eyebrow">Will say</span>
          {level != null && <span className={`tag ${level >= 6 ? 'tag--alarm' : 'tag--sig'}`}>{level} out of 10</span>}
        </div>
        {now ? (
          <div aria-live="polite">
            <p lang={lang} className={`pain-big ${fontFor(lang)}`}>{now.text}</p>
            {others.map((l, k) => (
              <p key={l} lang={l} className={`${k ? 'pain-tr2' : 'pain-tr'} ${fontFor(l)}`}>{sentence(l)?.text}</p>
            ))}
          </div>
        ) : (
          <p className="pain-big text-[var(--ink-3)]">{pick(lang, { en: 'Pick how bad it is first.', hi: 'पहले बताइए दर्द कितना है।', ta: 'முதலில் எவ்வளவு வலி என்று தேர்ந்தெடுங்கள்.' })}</p>
        )}

        <span className="eyebrow mt-1">3 · {pick(lang, { en: 'What kind? (optional)', hi: 'कैसा दर्द? (वैकल्पिक)', ta: 'எப்படிப்பட்ட வலி? (விருப்பம்)' })}</span>
        <div className="pain-kinds">
          {KINDS.map((k) => (
            <Key key={k.id} label={k.name[lang]} pressed={kind === k.id} className={`pain-k ${kind === k.id ? 'on' : ''}`} onActivate={() => setKind((x) => (x === k.id ? null : k.id))}>
              <span lang={lang} className={fontFor(lang)}>{k.name[lang]}</span>
              <span lang={others[0]} className={`pain-k-o ${fontFor(others[0])}`}>{k.name[others[0]]}</span>
            </Key>
          ))}
        </div>

        {last && (
          <p className="pain-last">
            <Icon name="w-history" className="shrink-0 text-[18px] text-[var(--ink-2)]" />
            <span className="min-w-0">
              Last report <span className="mono">{new Date(last.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span> · {last.text}
            </span>
          </p>
        )}

        <div className="pain-acts">
          <Key label="Tell the nurse now" variant="no" className="pain-act" onActivate={() => speakIt(true)}>
            <Icon name="w-carer" /> {pick(lang, { en: 'Tell nurse', hi: 'नर्स को बताएँ', ta: 'நர்ஸிடம் சொல்' })}
          </Key>
          <Key label="Speak pain report" variant="yes" className="pain-act pain-act--speak" onActivate={() => speakIt(!!now?.urgent)}>
            <Icon name="w-speak" /> {pick(lang, { en: 'Speak', hi: 'बोलें', ta: 'பேசு' })}
          </Key>
        </div>
      </section>
    </div>
  );
}
