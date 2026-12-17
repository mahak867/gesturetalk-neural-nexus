'use client';

import { useApp } from '../hooks/useApp';
import { BOARDS } from '../lib/vocab';
import { MessageBar } from './MessageBar';
import { PhraseBoard } from './PhraseBoard';
import { PainBoard } from './PainBoard';
import { Keyboard } from './Keyboard';
import { DemoPad } from './DemoPad';
import { Icon } from './Icon';

export type BoardSub = 'needs' | 'feel' | 'talk' | 'pain' | 'type';

const SUBS: { id: BoardSub; en: string; hi: string; ta: string }[] = [
  { id: 'needs', en: 'Needs', hi: 'ज़रूरतें', ta: 'தேவைகள்' },
  { id: 'pain', en: 'Pain', hi: 'दर्द', ta: 'வலி' },
  { id: 'feel', en: 'Feelings', hi: 'भावनाएँ', ta: 'உணர்வுகள்' },
  { id: 'talk', en: 'Talk', hi: 'बातचीत', ta: 'பேச்சு' },
  { id: 'type', en: 'Type', hi: 'लिखें', ta: 'எழுது' },
];

/** Touch boards: for days the hand is too tired for the glove, or for carers. Fixed layout: nothing moves. */
export function BoardView({ sub, setSub, onShow }: { sub: BoardSub; setSub: (s: BoardSub) => void; onShow: () => void }) {
  const { settings } = useApp();
  const board = BOARDS.find((b) => b.id === sub);
  const i = SUBS.findIndex((s) => s.id === sub);

  return (
    <div className="boards">
      <header className="boards-hd">
        <h1 className="h1 text-[34px]">{SUBS[i][settings.lang]}</h1>
        <span className="eyebrow max-[899px]:hidden">Board {i + 1} of {SUBS.length}</span>
        <div role="tablist" aria-label="Boards" className="boards-tabs no-scrollbar">
          {SUBS.map((s) => (
            <button key={s.id} type="button" role="tab" data-scan aria-selected={sub === s.id} onClick={() => setSub(s.id)}>
              {s[settings.lang]}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <span className="chip max-[1279px]:hidden"><Icon name="w-look" /> Look to choose works here</span>
        <span className="chip max-[1099px]:hidden">Fixed layout · never moves</span>
      </header>
      <div key={sub} className="fade-in boards-body">
        {board && <PhraseBoard board={board} />}
        {sub === 'pain' && <PainBoard />}
        {sub === 'type' && <Keyboard />}
      </div>
      {sub !== 'pain' && <MessageBar onShow={onShow} />}
      <DemoPad />
    </div>
  );
}
