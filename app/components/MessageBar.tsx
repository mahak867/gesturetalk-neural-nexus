'use client';

import { useApp } from '../hooks/useApp';
import { QUICK, pick } from '../lib/vocab';
import { Key } from './Key';
import { Icon } from './Icon';

export function MessageBar({ onShow }: { onShow: () => void }) {
  const { message, setMessage, say, settings } = useApp();
  const empty = !message.trim();

  return (
    <section aria-label="Message" className="card flex flex-col gap-2 p-2">
      <output
        aria-live="polite"
        className="block min-h-[3.25rem] px-3 pt-2 text-[1.45em] font-semibold leading-snug break-words"
      >
        {message || <span className="font-normal text-[var(--muted)]">{pick(settings.lang, { en: 'Your message appears here…', hi: 'अपना संदेश यहाँ बनाइए…', ta: 'உங்கள் செய்தி இங்கே வரும்…' })}</span>}
      </output>
      <div className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-2">
        <Key label="Speak message" variant="accent" className="flex items-center justify-center gap-2 py-3 text-[1.05em]" onActivate={() => say(message)}>
          <Icon name="volume-2" className="text-[1.15em]" /> {pick(settings.lang, { en: 'Speak', hi: 'बोलें', ta: 'பேசு' })}
        </Key>
        <Key label="Show message to the other person" variant="soft" className="flex flex-col items-center gap-1 py-3" onActivate={onShow}>
          <Icon name="presentation" className="text-[1.2em]" />
          <span className="text-[0.75em]">{pick(settings.lang, { en: 'Show', hi: 'दिखाएँ', ta: 'காட்டு' })}</span>
        </Key>
        <Key
          label="Delete last word"
          variant="soft"
          className={`flex flex-col items-center gap-1 py-3 ${empty ? 'key--dim' : ''}`}
          onActivate={() => setMessage((m) => m.trimEnd().replace(/\S+$/u, ''))}
        >
          <Icon name="delete" className="text-[1.2em]" />
          <span className="text-[0.75em]">{pick(settings.lang, { en: 'Word', hi: 'शब्द', ta: 'சொல்' })}</span>
        </Key>
        <Key label="Clear message" variant="soft" className={`flex flex-col items-center gap-1 py-3 ${empty ? 'key--dim' : ''}`} onActivate={() => setMessage('')}>
          <Icon name="x" className="text-[1.2em]" />
          <span className="text-[0.75em]">{pick(settings.lang, { en: 'Clear', hi: 'साफ़', ta: 'அழி' })}</span>
        </Key>
      </div>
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
      <Key label={t('help')} variant="urgent" className="flex flex-col items-center gap-1 py-2 text-[0.95em]" onActivate={() => say(t('help'), { urgent: true })}>
        <Icon name="siren" className="text-[1.5em]" />
        {pick(settings.lang, { en: 'Help', hi: 'मदद', ta: 'உதவி' })}
      </Key>
    </nav>
  );
}
