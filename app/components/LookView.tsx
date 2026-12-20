'use client';

import { useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { ALERTS_NURSE, BOARDS, LANGS, pick, type Text } from '../lib/vocab';
import { requestGazeCalibration } from './GazeLayer';
import { Icon, type IconName } from './Icon';
import { Key } from './Key';
import { LookHalves } from './LookHalves';

interface Tile { id: string; label: Text; say: Text; icon?: IconName; urgent?: boolean }

const t = (en: string, hi: string, ta: string): Text => ({ en, hi, ta });
const needs = (id: string) => BOARDS[0].phrases.find((p) => p.id === id)!;
const fromBoard = (id: string, icon?: IconName): Tile => {
  const p = BOARDS.flatMap((b) => b.phrases).find((x) => x.id === id)!;
  return { id, label: p.text, say: p.text, icon, urgent: p.urgent };
};

/** Five big choices a page, the most-needed first; the sixth tile turns the page. */
const PAGES: { board: Text; tiles: Tile[] }[] = [
  {
    board: BOARDS[0].title,
    tiles: [
      { id: 'water', label: t('Water', 'पानी', 'தண்ணீர்'), say: needs('water').text, icon: 'w-drop' },
      { id: 'pain', label: t('Pain', 'दर्द', 'வலி'), say: t('I’m in pain', 'दर्द हो रहा है', 'வலிக்கிறது'), icon: 'w-body' },
      { id: 'turn', label: t('Turn me', 'करवट', 'திருப்புங்கள்'), say: needs('reposition').text, icon: 'w-undo' },
      { id: 'nurse', label: t('Call the nurse', 'नर्स को बुलाइए', 'நர்ஸைக் கூப்பிடுங்கள்'), say: needs('nurse').text, icon: 'w-carer', urgent: true },
      { id: 'cold', label: t('Too cold', 'ठंड', 'குளிருது'), say: needs('cold').text, icon: 'w-snow' },
    ],
  },
  { board: BOARDS[0].title, tiles: ['toilet', 'suction', 'cant-breathe', 'hot', 'sleep'].map((id) => fromBoard(id)) },
  { board: BOARDS[0].title, tiles: ['light', 'glasses', 'phone', 'family', 'thanks'].map((id) => fromBoard(id)) },
  { board: BOARDS[1].title, tiles: ['scared', 'sick', 'dizzy', 'worse', 'lonely'].map((id) => fromBoard(id)) },
  { board: BOARDS[2].title, tiles: ['repeat', 'dont-understand', 'doctor', 'wait', 'not-now'].map((id) => fromBoard(id)) },
];

const ALL_TILES = PAGES.flatMap((p) => p.tiles);

const MORE = t('More', 'आगे', 'அடுத்து');
const NEXT = t('next page', 'अगला पेज', 'அடுத்த பக்கம்');

/**
 * Look to choose, full screen: six tiles at least 100 px apart, so an eye pointer cannot
 * land between two choices. Any input works: eyes (dwell or long blink), touch, switch or glove.
 */
export function LookView({ onExit }: { onExit: () => void }) {
  const { settings, setSettings, say } = useApp();
  const { source, cameraMode, status, startCamera, cameraSupported } = useGlove();
  const [page, setPage] = useState(0);
  const lang = settings.lang;
  const faceOn = status === 'connected' && source === 'camera' && cameraMode === 'face';
  const looking = faceOn && settings.gaze;
  const p = PAGES[page];
  const sameBoard = PAGES.filter((x) => x.board === p.board);
  const nth = sameBoard.indexOf(p);
  const others = (x: Text) => (['ta', 'hi', 'en'] as const).filter((l) => l !== lang).map((l) => ({ l, s: x[l] }));
  const voice = LANGS.find((l) => l.id === lang)?.name ?? 'English';
  const dwell = (settings.gazeDwellMs / 1000).toFixed(1);
  const mode = settings.gazeSelect === 'blink' ? 'Long blink' : settings.gazeSelect === 'both' ? `Dwell ${dwell} s or long blink` : `Dwell ${dwell} s`;

  const startEyes = () => {
    if (!faceOn) void startCamera('face');
    setSettings({ gaze: true });
  };

  return (
    <div className="look">
      <header className="look-hd">
        <button type="button" className="icon-btn" aria-label="Back to Talk" data-scan onClick={onExit}>
          <Icon name="w-back" />
        </button>
        <Icon name="w-look" className="text-[30px] max-[899px]:hidden" />
        <h1 className="h1 text-[34px]">{pick(lang, { en: 'Look to choose', hi: 'देखकर चुनें', ta: 'பார்த்துத் தேர்ந்தெடு' })}</h1>
        <span className="eyebrow max-[899px]:hidden">{p.board.en} · page {nth + 1} of {sameBoard.length}</span>
        <span className="look-dots" aria-hidden>
          {PAGES.map((_, i) => <i key={i} className={i === page ? 'on' : ''} />)}
        </span>
        <span className="flex-1" />
        <button type="button" className={`chip ${settings.lookHalves ? 'chip--on' : ''}`} aria-pressed={settings.lookHalves} onClick={() => setSettings({ lookHalves: !settings.lookHalves })}>
          {pick(lang, { en: 'Two halves', hi: 'दो हिस्से', ta: 'இரண்டு பாதிகள்' })}
        </button>
        {looking ? (
          <>
            <button type="button" className="chip" onClick={requestGazeCalibration}>
              <Icon name="w-target" /> Calibrate again
            </button>
            <span className="chip hide-lt-1100">{mode}</span>
          </>
        ) : (
          <button type="button" className="chip chip--on" disabled={!cameraSupported} onClick={startEyes}>
            <Icon name="w-look" /> {cameraSupported ? 'Start eye pointing' : 'No camera here'}
          </button>
        )}
      </header>

      {settings.lookHalves ? <LookHalves tiles={ALL_TILES} /> : (
      <div className="look-grid" data-gaze-board>
        {p.tiles.map((x, i) => (
          <Key key={`${page}-${x.id}`} label={x.say[lang]} className={`look-tile ${x.urgent ? 'urgent' : ''}`} description={x.urgent ? pick(lang, ALERTS_NURSE) : undefined} onActivate={() => say(x.say[lang], { urgent: x.urgent })}>
            <span className="look-top">
              <span className="mono">{String(i + 1).padStart(2, '0')}</span>
              {x.icon && <Icon name={x.icon} className="text-[34px] text-[var(--ink-2)]" />}
            </span>
            <span className="block">
              <b lang={lang} className={`look-l ${lang === 'ta' ? 'f-ta' : lang === 'hi' ? 'f-hi' : ''}`}>{x.label[lang]}</b>
              {others(x.say).map((o, k) => (
                <span key={o.l} lang={o.l} className={`look-o ${k ? 'look-o2' : ''} ${o.l === 'ta' ? 'f-ta' : o.l === 'hi' ? 'f-hi' : ''}`}>{o.s}</span>
              ))}
            </span>
          </Key>
        ))}
        <Key label="More: next page" className="look-tile look-more" onActivate={() => setPage((n) => (n + 1) % PAGES.length)}>
          <span className="look-top">
            <span className="mono">06</span>
            <Icon name="w-chev" className="text-[34px] text-[var(--ink-2)]" />
          </span>
          <span className="block">
            <b className="look-l">{MORE[lang]} →</b>
            {others(NEXT).slice(0, 2).map((o, k) => (
              <span key={o.l} lang={o.l} className={`look-o ${k ? 'look-o2' : ''} ${o.l === 'ta' ? 'f-ta' : o.l === 'hi' ? 'f-hi' : ''}`}>{o.s}</span>
            ))}
          </span>
        </Key>
      </div>
      )}

      <footer className="look-ft">
        <div className="card look-st">
          <span className="look-eyes" aria-hidden><Icon name="w-look" /><Icon name="w-look" /></span>
          <span className="min-w-0">
            <b>{looking ? `${mode} to choose` : 'Touch works too'}</b>
            <span>
              {looking
                ? settings.gazeSelect === 'dwell' ? 'Look at a tile and hold your gaze' : `Close your eyes for ${(settings.gazeBlinkMs / 1000).toFixed(1)} s to choose; a normal blink is ignored`
                : 'Tap a tile, or start eye pointing with the face camera'}
            </span>
          </span>
        </div>
        <button type="button" className="card look-st look-btn" aria-pressed={looking} disabled={!faceOn} onClick={() => setSettings({ gaze: !settings.gaze })}>
          <Icon name={looking ? 'w-pause' : 'w-look'} className="text-[22px]" />
          <span>
            <b>{looking ? 'Pause looking' : 'Resume looking'}</b>
            <span>{faceOn ? 'Nothing is chosen while paused' : 'Needs the face camera'}</span>
          </span>
        </button>
        <button type="button" className="card look-st look-btn hide-lt-900" onClick={onExit}>
          <Icon name="w-back" className="text-[22px]" />
          <span>
            <b>Back to Talk</b>
            <span>Nothing is spoken</span>
          </span>
        </button>
        <div className="card look-st hide-lt-1200">
          <Icon name="w-speak" className="text-[22px]" />
          <span>
            <b>Speaks in {voice}</b>
            <span>{settings.voiceURI ? 'Chosen voice' : 'Default voice'} · {Math.round(settings.rate * 100)}% speed</span>
          </span>
        </div>
      </footer>
    </div>
  );
}

