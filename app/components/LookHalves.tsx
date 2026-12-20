'use client';

import { useState } from 'react';
import { useApp } from '../hooks/useApp';
import { ALERTS_NURSE, pick, type Text } from '../lib/vocab';
import { Key } from './Key';

export interface HalfTile { id: string; label: Text; say: Text; urgent?: boolean }

/** Split a list into a first and second half (the first gets the extra one). */
export function halves<T>(xs: T[]): [T[], T[]] {
  const mid = Math.ceil(xs.length / 2);
  return [xs.slice(0, mid), xs.slice(mid)];
}

const SHOW = 6;
const HALF: Text = { en: 'Half', hi: 'हिस्सा', ta: 'பாதி' };

/**
 * Binary halves: two big tiles, each holding half of the choices. Pick a half, then pick
 * again within it, until one choice is left, which is spoken. Easier when tired: only two
 * targets on the screen, far apart. Most-needed choices sit in the first half.
 */
export function LookHalves({ tiles }: { tiles: HalfTile[] }) {
  const { settings, say } = useApp();
  const lang = settings.lang;
  const [pool, setPool] = useState(tiles);
  const font = lang === 'ta' ? 'f-ta' : lang === 'hi' ? 'f-hi' : '';
  const choose = (half: HalfTile[]) => {
    if (half.length === 1) {
      say(half[0].say[lang], { urgent: half[0].urgent });
      setPool(tiles);
    } else setPool(half);
  };
  return (
    <div className="grid flex-1 gap-4" data-gaze-board>
      <div className="look-grid" style={{ gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'minmax(150px, 1fr)' }}>
        {halves(pool).map((half, i) => (
          <Key
            key={`${pool.length}-${i}-${half[0]?.id}`}
            label={half.length === 1 ? half[0].say[lang] : `${pick(lang, HALF)} ${i + 1}: ${half.map((x) => x.label[lang]).join(', ')}`}
            className={`look-tile ${half.some((x) => x.urgent) && half.length === 1 ? 'urgent' : ''}`}
            description={half.length === 1 && half[0].urgent ? pick(lang, ALERTS_NURSE) : undefined}
            onActivate={() => choose(half)}
          >
            <span className="mono">{half.length === 1 ? '' : `${half.length} ${pick(lang, { en: 'choices', hi: 'विकल्प', ta: 'தேர்வுகள்' })}`}</span>
            <span lang={lang} className={`block ${font}`}>
              {half.length === 1 ? (
                <b className="look-l">{half[0].label[lang]}</b>
              ) : (
                <span className="text-[1.4em] font-semibold leading-snug">
                  {half.slice(0, SHOW).map((x) => x.label[lang]).join(' · ')}
                  {half.length > SHOW && <span className="text-[var(--ink-2)]"> +{half.length - SHOW}</span>}
                </span>
              )}
            </span>
          </Key>
        ))}
      </div>
      {pool !== tiles && (
        <button type="button" data-scan className="btn justify-self-center" onClick={() => setPool(tiles)}>
          {pick(lang, { en: 'Start again', hi: 'फिर से शुरू करें', ta: 'மீண்டும் தொடங்கு' })}
        </button>
      )}
    </div>
  );
}
