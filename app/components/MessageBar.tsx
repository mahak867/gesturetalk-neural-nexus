'use client';

import { useApp } from '../hooks/useApp';
import { ALERTS_NURSE, QUICK, pick } from '../lib/vocab';
import { Key } from './Key';
import { Icon } from './Icon';

export function MessageBar({ onShow }: { onShow: () => void }) {
  const { message, setMessage, say, settings } = useApp();
  const empty = !message.trim();

  return (
    <section aria-label="Message" className="card talk-sent msg-bar">
      <div className="lab">
        <span className="eyebrow">Message</span>
        <b>{pick(settings.lang, { en: 'Tap phrases to build it', hi: 'वाक्य जोड़ने के लिए छुएँ', ta: 'தொட்டுச் சேர்க்கவும்' })}</b>
      </div>
      <div className="talk-words">
        <output aria-live="polite" className="msg-out">
          {message || <span className="talk-empty">{pick(settings.lang, { en: 'Your message appears here…', hi: 'अपना संदेश यहाँ बनाइए…', ta: 'உங்கள் செய்தி இங்கே வரும்…' })}</span>}
        </output>
        <span className="end">
          <Key label="Delete last word" variant="ghost" className={`talk-tool ${empty ? 'key--dim' : ''}`} onActivate={() => setMessage((m) => m.trimEnd().replace(/\S+$/u, ''))}>
            <Icon name="w-undo" /> <span className="talk-tool-t">{pick(settings.lang, { en: 'Word', hi: 'शब्द', ta: 'சொல்' })}</span>
          </Key>
          <Key label="Clear message" variant="ghost" className={`talk-tool ${empty ? 'key--dim' : ''}`} onActivate={() => setMessage('')}>
            <Icon name="w-x" /> <span className="talk-tool-t">{pick(settings.lang, { en: 'Clear', hi: 'साफ़', ta: 'அழி' })}</span>
          </Key>
        </span>
      </div>
      <Key label="Show message to the other person" variant="no" className="talk-show" onActivate={onShow}>
        <Icon name="w-show" /> {pick(settings.lang, { en: 'Show', hi: 'दिखाएँ', ta: 'காட்டு' })}
      </Key>
      <Key label="Speak message" variant="yes" className="talk-speak" onActivate={() => say(message)}>
        <Icon name="w-speak" /> {pick(settings.lang, { en: 'Speak', hi: 'बोलें', ta: 'பேசு' })}
      </Key>
    </section>
  );
}

export function QuickBar() {
  const { say, settings } = useApp();
  const t = (k: keyof typeof QUICK) => QUICK[k].text[settings.lang];
  return (
    <nav aria-label="Quick answers" className="grid grid-cols-[1.3fr_1.3fr_1fr_1fr] gap-2">
      <Key label={t('yes')} variant="yes" className="flex items-center justify-center gap-2 py-4 text-[1.5em]" onActivate={() => say(t('yes'))}>
        <Icon name="thumbs-up" /> {t('yes')}
      </Key>
      <Key label={t('no')} variant="no" className="flex items-center justify-center gap-2 py-4 text-[1.5em]" onActivate={() => say(t('no'))}>
        <Icon name="thumbs-down" /> {t('no')}
      </Key>
      <Key label={t('maybe')} className="flex flex-col items-center gap-1 py-2 text-[0.85em] leading-tight" onActivate={() => say(t('maybe'))}>
        <Icon name="circle-help" className="text-[1.5em]" />
        {pick(settings.lang, { en: 'Not sure', hi: 'पता नहीं', ta: 'தெரியவில்லை' })}
      </Key>
      <Key label={t('help')} variant="urgent" description={pick(settings.lang, ALERTS_NURSE)} className="flex flex-col items-center gap-1 py-2 text-[0.95em]" onActivate={() => say(t('help'), { urgent: true })}>
        <Icon name="siren" className="text-[1.5em]" />
        {pick(settings.lang, { en: 'Help', hi: 'मदद', ta: 'உதவி' })}
      </Key>
    </nav>
  );
}
