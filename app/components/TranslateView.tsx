'use client';

import { useEffect, useRef, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { builtinOutput, type BuiltinLive } from '../lib/builtinSigns';
import { useTranslator, type Recognition } from '../hooks/useTranslator';
import type { LiveRef } from '../hooks/useSegments';
import type { SegmenterPhase } from '../lib/recognizer';
import { activeFingers } from '../lib/sensors';
import { INPUT_NAMES, inputKind, inputMismatch } from '../lib/profiles';
import { otherLangs } from '../lib/phrasebook';
import { LANGS, QUICK, pick, type Lang } from '../lib/vocab';
import type { BoardSub } from './BoardView';
import { CameraCoach } from './CameraCoach';
import { DemoPad } from './DemoPad';
import { Glove3D } from './Glove3D';
import { GloveBar } from './GloveBar';
import { Icon, type IconName } from './Icon';
import { Key } from './Key';
import { Ring } from './Ring';

/** A sign is accepted from this confidence up (recognizer.ts, classify): the notch on the ring. */
const SPEAK_THRESHOLD = 0.15;
const SEGMENTS = 12;

type Props = {
  onShow: () => void;
  goSigns: () => void;
  goHistory: () => void;
  openBoard: (sub: BoardSub) => void;
  onTour?: () => void;
};

/** Talk: sign with the hand, glove or face; see what was understood, then speak or show it. */
export function TranslateView({ onShow, goSigns, goHistory, openBoard, onTour }: Props) {
  const { status, startDemo, source, cameraMode } = useGlove();
  const { active } = useProfiles();
  const now = inputKind(source, cameraMode);
  const mismatch = status === 'connected' && inputMismatch(active, now);
  const { tokens, last, live, undo, builtins } = useTranslator();
  const connected = status === 'connected';
  // Built-in signs work with no teaching, so the hand camera can start straight away.
  const taught = builtins.length > 0 || (!!active?.calibrated && (active?.signs.some((s) => s.samples.length > 0) ?? false));

  // Esc (or the "Not this one" card) takes the last sign back out of the sentence.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !tokens.length) return;
      if (document.querySelector('[role=dialog],[role=alertdialog]')) return;
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tokens.length, undo]);

  return (
    <div className="talk">
      <Inputs goHistory={goHistory} />
      <section aria-label="Recognition" className="card talk-rec">
        {!connected ? (
          <Setup
            icon="w-glove"
            title="Connect a hand, glove or face"
            text="Turn on the camera or the glove. No hardware? The demo glove behaves like the real one."
            action={{ label: 'Use demo glove', run: startDemo }}
            secondary={onTour && { label: 'Guided tour', run: onTour }}
          />
        ) : mismatch && !builtins.length && active?.input && now ? (
          <Setup
            icon="w-signs"
            title={`${active.name.split(/\s+/)[0]}’s signs were taught with ${INPUT_NAMES[active.input]}`}
            text={`Signs don’t carry over to ${INPUT_NAMES[now]}. Calibrate with it on, then teach Yes, No and Help again. It takes about a minute.`}
            action={{ label: 'Go to Signs', run: goSigns }}
          />
        ) : !taught ? (
          <Setup
            icon="w-signs"
            title={!active?.calibrated ? 'Calibrate and teach signs' : 'Teach the first signs'}
            text="GestureTalk learns this person’s own signs. No sign language needed. Yes, No and Help take about a minute."
            action={{ label: 'Go to Signs', run: goSigns }}
          />
        ) : (
          <RecognitionStage last={last} live={live} onUndo={undo} canUndo={tokens.length > 0} />
        )}
      </section>
      <Side openBoard={openBoard} />
      <Sentence onShow={onShow} />
    </div>
  );
}

// ───────── left: what the app is watching ─────────

function Inputs({ goHistory }: { goHistory: () => void }) {
  const { status, source, battery, cameraMode, cameraVideo, tracking, bleSupported, cameraSupported, startCamera, startDemo, connectBle, disconnect } = useGlove();
  const { active } = useProfiles();
  const { live, builtins } = useTranslator();
  const { settings, setSettings, history } = useApp();
  const on = status === 'connected';
  const handCam = on && source === 'camera' && cameraMode === 'hand';
  const faceCam = on && source === 'camera' && cameraMode === 'face';
  const glove = on && (source === 'ble' || source === 'demo');
  const nSigns = active?.signs.filter((s) => s.samples.length).length ?? 0;
  const today = new Date().toDateString();
  const spoken = history.filter((h) => new Date(h.at).toDateString() === today).slice(0, 3);

  const toggle = (want: boolean, run: () => void | Promise<void>) => {
    if (!want) return disconnect();
    if (on) disconnect();
    void run();
  };

  return (
    <section aria-label="Inputs" className="card talk-in">
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">{source === 'camera' && on ? 'Camera · skeleton only' : glove ? 'Glove · live sensors' : 'Input'}</span>
        <GloveBar />
      </div>

      <div className="talk-feed">
        {on && source === 'camera' && cameraVideo && cameraMode === 'hand' ? (
          <CameraCoach video={cameraVideo} live={live} showGuess />
        ) : on && source === 'camera' && cameraVideo ? (
          <CameraFeed video={cameraVideo} />
        ) : on ? (
          <Glove3D live={live} height="h-[200px]" inactive={active ? activeFingers(active.calibration).map((a) => !a) : []} />
        ) : (
          <div className="grid h-[200px] place-items-center rounded-[14px] bg-[var(--well)] px-6 text-center text-[13.5px] text-[var(--ink-2)]">
            Nothing connected yet. Pick an input below.
          </div>
        )}
        {faceCam && (
          <div className="talk-feed-ov" aria-hidden>
            <span><i className="live" />LIVE</span>
            <span>{cameraMode === 'face' ? 'FACE' : 'HAND'}</span>
            <span>{tracking ? 'IN VIEW' : 'NOT SEEN'}</span>
            <span>ON DEVICE</span>
          </div>
        )}
      </div>

      <div className="talk-src">
        <SourceRow
          icon="w-video"
          title="Hand signs"
          sub={handCam ? `Camera · ${builtins.length ? `${builtins.length} built-in + ` : ''}${nSigns} taught` : cameraSupported ? 'Camera reads finger bends' : 'No camera in this browser'}
          on={handCam}
          disabled={!cameraSupported}
          onChange={(v) => toggle(v, () => startCamera('hand'))}
        />
        <SourceRow
          icon="w-glove"
          title="Sensor glove"
          sub={
            source === 'demo' && on
              ? 'Demo glove · simulated sensors'
              : source === 'ble' && on
                ? `Connected${battery != null ? ` · battery ${battery}%` : ''}`
                : bleSupported ? 'Bluetooth glove' : 'No Bluetooth here · tap for the demo'
          }
          on={glove}
          onChange={(v) => toggle(v, bleSupported ? connectBle : startDemo)}
        />
        <SourceRow
          icon="w-look"
          title="Eyes & blink"
          sub={faceCam ? (settings.gaze ? 'On · Look to choose is pointing' : 'Face camera on · blinks and brows') : 'Off · turns on Look to choose'}
          on={faceCam}
          disabled={!cameraSupported}
          onChange={(v) => {
            toggle(v, () => startCamera('face'));
            setSettings({ gaze: v });
          }}
        />
      </div>

      <DemoPad compact />

      <div className="talk-log">
        <div className="flex items-center justify-between">
          <span className="eyebrow">Spoken today</span>
          <button type="button" className="eyebrow rounded px-1 hover:text-[var(--ink)]" onClick={goHistory}>History →</button>
        </div>
        {spoken.length ? (
          spoken.map((h) => (
            <div key={h.at} className="talk-li">
              <span className="mono">{clock(h.at)}</span>
              <b className="truncate">{h.text}</b>
              <Other text={h.text} lang={settings.lang} />
            </div>
          ))
        ) : (
          <p className="py-1 text-[14px] text-[var(--ink-3)]">Nothing spoken yet today.</p>
        )}
      </div>
    </section>
  );
}

function Other({ text, lang }: { text: string; lang: Lang }) {
  const o = otherLangs(text, lang)[0];
  if (!o) return null;
  return <span lang={o.lang} className={`ml-auto min-w-0 shrink truncate text-[14px] text-[var(--ink-3)] ${o.lang === 'ta' ? 'f-ta' : o.lang === 'hi' ? 'f-hi' : ''}`}>{o.text}</span>;
}

const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function SourceRow({ icon, title, sub, on, disabled, onChange }: { icon: IconName; title: string; sub: string; on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={`talk-src-r ${on ? 'on' : ''}`}>
      <span className="ic" aria-hidden><Icon name={icon} /></span>
      <span className="t">
        <b>{title}</b>
        <span>{sub}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={title} disabled={disabled} className="switch" onClick={() => onChange(!on)} />
    </div>
  );
}

function CameraFeed({ video }: { video: HTMLVideoElement }) {
  const view = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    el.srcObject = video.srcObject;
    el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [video]);
  return (
    <div aria-hidden className="h-[200px] -scale-x-100 overflow-hidden rounded-[14px] bg-black">
      <video ref={view} muted playsInline autoPlay className="block h-full w-full object-cover" />
    </div>
  );
}

// ───────── centre: what was understood ─────────

/** Reads the live segmenter state a few times a second (it lives in a ref, not React state). */
function useLive(live: React.RefObject<LiveRef>, builtin?: React.RefObject<BuiltinLive>) {
  const [s, set] = useState<{ busy: boolean; hold: number; phase: SegmenterPhase; guess: string | null; pct: number; bi: string | null; biHold: number }>({ busy: false, hold: 0, phase: 'rest', guess: null, pct: 0, bi: null, biHold: 0 });
  useEffect(() => {
    let raf = 0;
    let lastAt = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - lastAt < 80) return;
      lastAt = now;
      const l = live.current;
      const busy = !!l?.busy;
      const phase = l?.phase ?? 'rest';
      const hold = phase === 'active' ? Math.round((l?.holdProgress ?? 0) * SEGMENTS) / SEGMENTS : 0;
      const guess = phase === 'active' ? l?.guess?.signId ?? null : null;
      const pct = guess ? Math.round((l?.guess?.closeness ?? 0) * 20) * 5 : 0;
      const b = builtin?.current;
      const bi = b?.sign && !b.done ? b.sign.id : null;
      const biHold = bi ? Math.round((b?.progress ?? 0) * SEGMENTS) / SEGMENTS : 0;
      set((p) => (p.busy === busy && p.hold === hold && p.phase === phase && p.guess === guess && p.pct === pct && p.bi === bi && p.biHold === biHold ? p : { busy, hold, phase, guess, pct, bi, biHold }));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, builtin]);
  return s;
}

function RecognitionStage({ last, live, onUndo, canUndo }: { last: Recognition | null; live: React.RefObject<LiveRef>; onUndo: () => void; canUndo: boolean }) {
  const { settings } = useApp();
  const { practice, setPractice, builtins, builtinLive, choose } = useTranslator();
  const { active } = useProfiles();
  const { hold, phase: segPhase, guess, pct: livePct, bi, biHold } = useLive(live, builtinLive);
  const biSign = bi ? builtins.find((b) => b.id === bi) : undefined;
  const phase = biSign ? 'active' : segPhase;
  const liveSign = guess ? active?.signs.find((s) => s.id === guess) : undefined;
  const taught = active?.signs.filter((s) => s.samples.length > 0).length ?? 0;
  const [count, setCount] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- count each new recognition
    if (last?.sign) setCount((c) => c + 1);
  }, [last]);
  const pct = last ? Math.round(last.confidence * 100) : 0;
  const text = last?.sign?.output ?? '';
  const others = text ? otherLangs(text, settings.lang) : [];
  const state = phase === 'active' ? 'reading' : phase === 'holding' ? 'relax to sign again' : last ? (last.sign ? 'recognised' : last.choices?.length ? 'did you mean' : 'not sure') : 'watching';

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="eyebrow">
          Recognising · <b className="text-[var(--signal-ink)]">{state}</b>
        </span>
        <button type="button" role="switch" aria-checked={practice} className="chip" onClick={() => setPractice(!practice)}>
          {practice ? 'Practice on' : 'Practice'}
        </button>
        <span className="eyebrow max-[899px]:hidden">
          {count ? `Sign ${count} this session` : 'No signs yet'}
          {last && ` · ${new Date(last.at).toLocaleTimeString('en-GB')}`}
        </span>
      </div>

      <div className="talk-stage">
        <div className="talk-ring">
          <Ring size={262} value={last?.confidence ?? 0} threshold={SPEAK_THRESHOLD} ticks tone={last && !last.sign ? 'ink' : 'signal'}>
            <b className="talk-pct">
              {pct}
              <sup>%</sup>
            </b>
            <span className="eyebrow mt-2">Match · speaks ≥ {Math.round(SPEAK_THRESHOLD * 100)}</span>
          </Ring>
        </div>
        <div role="status" className="talk-guess min-w-0">
          {phase === 'active' ? (
            <>
              <span className="eyebrow">Reading your sign · live</span>
              <h2 className="talk-h text-[var(--ink-2)]">{biSign ? `Looks like “${builtinOutput(biSign, active?.lang ?? 'en')}”` : liveSign ? `Looks like “${liveSign.output}”` : taught || builtins.length ? 'Reading…' : 'No signs taught yet'}</h2>
              <p className="mt-3 text-[15px] text-[var(--ink-2)]">
                {biSign
                  ? `Built-in sign. Keep holding: ${Math.round(biHold * 100)}% of the way.`
                  : liveSign
                  ? `${livePct}% of the way to a match. Hold the shape still until the bar fills.`
                  : taught || builtins.length
                    ? 'Hold the shape still until the bar fills.'
                    : 'Teach Yes, No and Help on the Signs page first. Then they can be recognised here.'}
              </p>
            </>
          ) : !last ? (
            <>
              <span className="eyebrow">Ready</span>
              <h2 className="talk-h text-[var(--ink-3)]">{practice ? 'Try a sign…' : 'Start signing…'}</h2>
              <p className="mt-3 text-[15px] text-[var(--ink-2)]">
                {practice
                  ? 'Practice: each try is scored, but nothing is added to the sentence or spoken.'
                  : 'Make a sign and hold it still. It is added to the sentence when you let go.'}
              </p>
            </>
          ) : last.sign ? (
            <>
              <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
                <span className="tag tag--sig"><Icon name="w-check" /> {practice ? 'Recognised · practice' : last.chosen ? 'You chose' : 'Top guess'}</span>
                {last.sign.urgent && <span className="tag tag--alarm">Urgent</span>}
              </div>
              <h2 key={last.at} className="talk-h ink-flash">{text}</h2>
              {practice && <p className="mt-2 text-[15px] text-[var(--ink-2)]">That would be added to the sentence. Turn Practice off to use it.</p>}
              {others.length > 0 && (
                <div className="talk-tr">
                  {others.map((o) => (
                    <div key={o.lang}>
                      <span className="lg">{o.lang.toUpperCase()}</span>
                      <span lang={o.lang} className={o.lang === 'ta' ? 'f-ta ta' : o.lang === 'hi' ? 'f-hi hi' : 'hi'}>{o.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : last.choices?.length ? (
            <>
              <span className="eyebrow">Not added yet · please check</span>
              <h2 className="talk-h">Did you mean…</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {last.choices.map((c) => (
                  <button key={c.id} type="button" data-scan className="btn btn--ink" onClick={() => choose(c.id)}>{c.output}</button>
                ))}
                <button type="button" data-scan className="btn btn--out" onClick={() => choose(null)}>None of these</button>
              </div>
              <p className="mt-2 text-[14px] text-[var(--ink-2)]">
                Not sure enough to add it alone under the {Math.round(settings.falseYes * 100)}% false-yes limit, so it asks.
              </p>
            </>
          ) : (
            <>
              <span className="eyebrow">Not added</span>
              <h2 className="talk-h">Sign not recognised</h2>
              <p className="mt-3 text-[15px] text-[var(--ink-2)]">
                {last.runnerUp
                  ? `Closest was “${last.runnerUp.output}”${last.closeness != null ? `, ${Math.round(last.closeness * 100)}% of the way` : ''}, not close enough to be sure. `
                  : ''}
                Try again a little slower, and hold the shape still until the bar fills.
              </p>
            </>
          )}
        </div>
      </div>

      <div className="talk-heard">
        <span className="eyebrow">What I saw</span>
        <span className="talk-hold" aria-hidden>
          {Array.from({ length: SEGMENTS }, (_, i) => (
            <i key={i} className={i < (biSign ? biHold : hold) * SEGMENTS ? 'f' : ''} />
          ))}
        </span>
        <span className="mono text-[12.5px] text-[var(--ink-2)]">
          {phase === 'active' ? 'reading · hold still' : phase === 'holding' ? 'got it · relax your hand' : 'hand at rest'}
        </span>
      </div>

      <div className="talk-alts">
        {[0, 1].map((i) => {
          const a = last?.sign ? last.alternatives[i] : undefined;
          return (
            <div key={i} className={`talk-alt ${a ? '' : 'talk-alt--empty'}`}>
              <div className="flex items-center justify-between">
                <span className="eyebrow">Also possible</span>
                {a && <span className="mono text-[13px] font-semibold text-[var(--ink-2)]">{Math.round(a.closeness * 100)}%</span>}
              </div>
              <b className="truncate">{a ? a.sign.output : '—'}</b>
              {a && <Other text={a.sign.output} lang={settings.lang} />}
              <span className="bar mt-auto"><i style={{ width: `${a ? Math.max(2, a.closeness * 100) : 0}%`, background: 'var(--ink-3)' }} /></span>
            </div>
          );
        })}
        <button type="button" className="talk-nope" aria-label="Not this one: take the last sign back out" disabled={!canUndo} onClick={onUndo}>
          <b>Not this one</b>
          <span className="max-[899px]:hidden">
            Takes the last sign back out. Or press <span className="kbd">Esc</span>
          </span>
          <Icon name="w-x" className="text-[26px] min-[900px]:hidden" />
        </button>
      </div>
    </>
  );
}

type Action = { label: string; run: () => void };

function Setup({ icon, title, text, action, secondary }: { icon: IconName; title: string; text: string; action: Action; secondary?: Action }) {
  return (
    <div className="grid h-full content-center justify-items-start gap-5 py-4">
      <Ring size={112} value={0} threshold={SPEAK_THRESHOLD} ticks>
        <Icon name={icon} className="text-[32px] text-[var(--ink-2)]" />
      </Ring>
      <div className="max-w-[34rem]">
        <h2 className="talk-h talk-h--setup">{title}</h2>
        <p className="mt-3 text-[16px] text-[var(--ink-2)]">{text}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn btn--ink" onClick={action.run}>{action.label}</button>
        {secondary && <button type="button" className="btn btn--out" onClick={secondary.run}>{secondary.label}</button>}
      </div>
    </div>
  );
}

// ───────── right: quick answers and boards ─────────

function Side({ openBoard }: { openBoard: (sub: BoardSub) => void }) {
  const { say, settings } = useApp();
  const lang = settings.lang;
  const yn = (k: 'yes' | 'no') => {
    const t = QUICK[k].text;
    const rest = (['ta', 'hi', 'en'] as const).filter((l) => l !== lang);
    return (
      <Key label={t[lang]} variant={k} className={`talk-yn talk-yn--${k}`} onActivate={() => say(t[lang])}>
        <span className="k">
          <span className="how">Tap, sign or look</span>
          <Icon name={k === 'yes' ? 'w-check' : 'w-x'} className="text-[30px]" />
        </span>
        <span className="block">
          <b lang={lang}>{t[lang]}</b>
          <span className="sub">
            {rest.slice(0, 2).map((l) => (
              <span key={l} lang={l} className={l === 'ta' ? 'f-ta' : l === 'hi' ? 'f-hi' : ''}>{t[l]}</span>
            ))}
          </span>
        </span>
      </Key>
    );
  };
  const rows: { sub: BoardSub; icon: IconName; label: { en: string; hi: string; ta: string }; c: string }[] = [
    { sub: 'needs', icon: 'w-drop', label: { en: 'Needs', hi: 'ज़रूरतें', ta: 'தேவைகள்' }, c: '12' },
    { sub: 'pain', icon: 'w-body', label: { en: 'Pain & body', hi: 'दर्द और शरीर', ta: 'வலி & உடல்' }, c: '0–10' },
    { sub: 'feel', icon: 'w-talk', label: { en: 'Feelings', hi: 'भावनाएँ', ta: 'உணர்வுகள்' }, c: '9' },
  ];
  return (
    <div className="talk-side">
      <nav aria-label="Quick answers" className="talk-yns">
        {yn('yes')}
        {yn('no')}
      </nav>
      <nav aria-label="Boards" className="card talk-boards">
        {rows.map((r) => (
          <button key={r.sub} type="button" data-scan onClick={() => openBoard(r.sub)}>
            <Icon name={r.icon} className="text-[var(--ink-2)]" />
            {pick(lang, r.label)}
            <span className="c">{r.c}</span>
          </button>
        ))}
        <Key label={QUICK.maybe.text[lang]} className="talk-maybe" onActivate={() => say(QUICK.maybe.text[lang])}>
          <Icon name="w-info" className="text-[var(--ink-2)]" />
          {pick(lang, { en: 'Not sure', hi: 'पता नहीं', ta: 'தெரியவில்லை' })}
        </Key>
      </nav>
    </div>
  );
}

// ───────── bottom: the sentence ─────────

function Sentence({ onShow }: { onShow: () => void }) {
  const { tokens, sentence, last, undo, clear, speakSentence } = useTranslator();
  const { settings } = useApp();
  const lang = settings.lang;
  const voice = LANGS.find((l) => l.id === lang)?.name ?? 'English';
  const lastText = tokens.length ? tokens[tokens.length - 1].text : '';
  const fresh = !!last?.sign && tokens.length > 0;
  const hint = lastText ? otherLangs(lastText, lang)[0] : undefined;
  // The sentence split back into the signs it came from (the first word is capitalised).
  const words = tokens.map((t, i) => {
    const w = t.text.trim();
    return i === 0 && sentence ? sentence.slice(0, w.length) : w;
  });

  return (
    <section aria-label="Translation" className="card talk-sent">
      <div className="lab">
        <span className="eyebrow">Sentence</span>
        <b>Speaks in {voice}</b>
      </div>
      <div className="talk-words">
        <p aria-live="polite" className="talk-p">
          {tokens.length ? (
            words.map((w, i) => (
              <span key={i} className={`talk-w ${fresh && i === tokens.length - 1 ? 'pending' : ''}`}>
                {w}
                {i < words.length - 1 && <span className="sr-only"> </span>}
              </span>
            ))
          ) : (
            <span className="talk-empty">The sentence builds here, sign by sign</span>
          )}
        </p>
        {hint && (
          <span aria-hidden lang={hint.lang} className={`talk-hint ${hint.lang === 'ta' ? 'f-ta' : 'f-hi'}`}>{hint.text}</span>
        )}
        <span className="end">
          <button type="button" className="talk-tool" aria-label="Undo last sign" disabled={!tokens.length} onClick={undo}>
            <Icon name="w-undo" /> <span className="talk-tool-t">Undo last</span>
          </button>
          <button type="button" className="talk-tool" aria-label="Clear sentence" disabled={!tokens.length} onClick={clear}>
            <Icon name="w-x" /> <span className="talk-tool-t">Clear</span>
          </button>
        </span>
      </div>
      <Key label="Show to the other person" variant="no" className="talk-show" onActivate={onShow}>
        <Icon name="w-show" /> {pick(lang, { en: 'Show', hi: 'दिखाएँ', ta: 'காட்டு' })}
      </Key>
      <Key label="Speak sentence" variant="yes" className="talk-speak" onActivate={speakSentence}>
        <Icon name="w-speak" /> {pick(lang, { en: 'Speak', hi: 'बोलें', ta: 'பேசு' })}
      </Key>
    </section>
  );
}
