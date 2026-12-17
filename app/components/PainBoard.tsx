'use client';

import { useState } from 'react';
import { useApp } from '../hooks/useApp';
import { bodyPainSentence, regionLabel, type RegionId } from '../lib/bodymap/regions';
import { PAIN_LEVELS, painSentence, pick } from '../lib/vocab';
import { BodyMap } from './BodyMap';
import { Key } from './Key';

/** Two steps: where (optional), then how much. Faces + numbers (Wong-Baker style). */
export function PainBoard() {
  const { settings, say, allowActivation } = useApp();
  const [part, setPart] = useState<RegionId | undefined>();
  const [earlier, setEarlier] = useState<RegionId | undefined>();
  const partName = part && regionLabel(part, settings.lang);

  return (
    <div className="flex flex-col gap-5">
      <section>
        <h2 className="mb-2 flex items-baseline gap-2 text-[1.05em] font-bold">
          <Step n={1} />
          {pick(settings.lang, { en: 'Where does it hurt?', hi: 'दर्द कहाँ है?', ta: 'வலி எங்கே?' })}
          <span className="text-[0.8em] font-normal text-[var(--muted)]">{pick(settings.lang, { en: 'optional', hi: 'वैकल्पिक', ta: 'விருப்பம்' })}</span>
        </h2>
        <BodyMap
          lang={settings.lang}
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
      <section>
        <h2 className="mb-2 flex items-baseline gap-2 text-[1.05em] font-bold">
          <Step n={2} />
          {pick(settings.lang, { en: 'How much?', hi: 'कितना दर्द है?', ta: 'எவ்வளவு வலி?' })}
          {partName && <span className="text-[0.85em] font-normal capitalize text-[var(--muted)]">· {partName}</span>}
        </h2>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PAIN_LEVELS.map((l) => (
            <Key
              key={l.level}
              label={`${l.level} out of 10, ${l.text[settings.lang]}`}
              variant={l.level >= 6 ? 'urgent' : 'default'}
              className="flex flex-col items-center gap-1 px-1 py-3"
              onActivate={() => {
                const s = part ? bodyPainSentence(settings.lang, l.level, part) : painSentence(settings.lang, l.level);
                say(s.text, { urgent: s.urgent });
                if (part) setEarlier(part);
                setPart(undefined);
              }}
            >
              <span aria-hidden className="text-[2.1em] leading-none">{l.face}</span>
              <span className="text-[1.35em] font-extrabold tabular-nums">{l.level}</span>
              <span className="text-[0.75em] leading-tight">{l.text[settings.lang]}</span>
            </Key>
          ))}
        </div>
        <div aria-hidden className="mt-2 h-2 rounded-full" style={{ background: 'linear-gradient(90deg, var(--yes), var(--focus), var(--urgent))' }} />
      </section>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--fg)] text-[0.8em] text-[var(--bg)]">
      {n}
    </span>
  );
}
