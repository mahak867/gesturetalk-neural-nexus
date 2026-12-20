'use client';

import { useApp } from '../hooks/useApp';
import { ALERTS_NURSE, pick, type Board, type Phrase } from '../lib/vocab';
import { tapPhrase } from '../lib/translate';
import { Key } from './Key';

export function PhraseBoard({ board }: { board: Board }) {
  const { settings, say, setMessage } = useApp();
  const lang = settings.lang;
  const others = (['ta', 'hi', 'en'] as const).filter((l) => l !== lang);

  const choose = (ph: Phrase) => {
    const text = ph.text[lang];
    setMessage((m) => tapPhrase(m, text, settings.speakOnTap, ph.urgent).message);
    if (tapPhrase('', text, settings.speakOnTap, ph.urgent).speak) say(text, { urgent: ph.urgent });
  };

  return (
    <div className="phr-grid">
      {board.phrases.map((ph, i) => (
        <Key key={ph.id} label={ph.text[lang]} className={`phr ${ph.urgent ? 'phr--urgent' : ''}`} description={ph.urgent ? pick(lang, ALERTS_NURSE) : undefined} onActivate={() => choose(ph)}>
          <span className="phr-top">
            <span className="mono">{String(i + 1).padStart(2, '0')}</span>
            <span aria-hidden className="phr-ic">{ph.icon}</span>
          </span>
          <span className="block">
            <b lang={lang} className={`phr-t ${lang === 'ta' ? 'f-ta' : lang === 'hi' ? 'f-hi' : ''}`}>{ph.text[lang]}</b>
            <span lang={others[0]} className={`phr-o ${others[0] === 'ta' ? 'f-ta' : others[0] === 'hi' ? 'f-hi' : ''}`}>{ph.text[others[0]]}</span>
          </span>
          {ph.urgent && <span aria-hidden className="phr-flag">{pick(lang, ALERTS_NURSE)}</span>}
        </Key>
      ))}
    </div>
  );
}
