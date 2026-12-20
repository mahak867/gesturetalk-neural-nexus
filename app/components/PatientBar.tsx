'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useProfiles } from '../hooks/useProfiles';
import { LANGS, pick, QUICK, type Lang } from '../lib/vocab';
import { Icon } from './Icon';
import { Logo, Ring } from './Ring';

const SEG: Record<Lang, string> = { en: 'EN', hi: 'हि', ta: 'த' };
const HOLD_MS = 1000;
/** The visible word (Help) comes first, so the announced name contains what is on the button. */
const HELP_NAME = { en: 'Help: call for help now', hi: 'मदद: अभी मदद बुलाइए', ta: 'உதவி: இப்போதே உதவிக்கு அழையுங்கள்' };

/**
 * The 76 px patient bar on every screen: who is in this bed, their nurse, the language,
 * the time and Help. Bed details come from Settings and are labelled "sample" until edited.
 */
export function PatientBar({ night, onPerson }: { night: boolean; onPerson: () => void }) {
  const { settings, setSettings } = useApp();
  const { active } = useProfiles();
  const w = settings.ward;
  const now = useClock();
  // A named sign profile (not the default "Patient") is who is signing now; otherwise the bed's patient.
  const person = active && active.name !== 'Patient' ? active.name : '';
  const short = person || w.name;
  const name = person || [w.name, w.age].filter(Boolean).join(', ');

  return (
    <header className="pbar">
      <div className="pbar-brand" title="GestureTalk">
        <Logo size={40} />
      </div>
      <div className="pbar-ctx">
        <div className="pbar-bed">
          <span className="eyebrow">{w.unit}</span>
          <b>BED {w.bed}</b>
        </div>
        <button type="button" className="pbar-pt" aria-label={`Person: ${short}. Change in settings`} onClick={onPerson}>
          <span className="n">
            <span className="max-[899px]:hidden">{name}</span>
            <span className="min-[900px]:hidden">{short}</span>
          </span>
          <span className="s">
            <span className="max-[899px]:hidden">{w.notes}</span>
            <span className="min-[900px]:hidden">{w.unit} · Bed {w.bed}</span>
          </span>
        </button>
        {settings.wardSample && <span className="tag pbar-wide" title="Sample bed details: change them in Settings">Sample</span>}
        {w.nurse && (
          <span className="chip pbar-wide">
            <Icon name="w-carer" className="text-[17px]" /> Nurse {w.nurse}
          </span>
        )}
        {night && (
          <span className="chip pbar-wide">
            <span className="dot-live" aria-hidden /> Night mode
          </span>
        )}
      </div>
      <div className="seg" role="group" aria-label="Speak in">
        {LANGS.map((l) => (
          <button
            key={l.id}
            type="button"
            lang={l.bcp47}
            className={l.id === 'ta' ? 'f-ta' : l.id === 'hi' ? 'f-hi' : ''}
            aria-pressed={settings.lang === l.id}
            aria-label={l.label}
            onClick={() => setSettings({ lang: l.id, voiceURI: '' })}
          >
            {SEG[l.id]}
          </button>
        ))}
      </div>
      <div className="pbar-time" suppressHydrationWarning>
        <span className="eyebrow">{now ? now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '') : '\u00a0'}</span>
        <b>{now ? now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '--:--'}</b>
      </div>
      <HelpButton />
    </header>
  );
}

function useClock(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * Help: hold for 1 s with a finger or the mouse, so a brush or a tremor never raises the
 * alarm. A keyboard, a switch, the glove's scan sign or a long blink presses it at once:
 * those are always deliberate.
 */
export function HelpButton() {
  const { settings, say } = useApp();
  const [progress, setProgress] = useState(0);
  const raf = useRef(0);
  const start = useRef(0);
  const fired = useRef(false);
  const hintId = useId();

  const call = () => say(QUICK.help.text[settings.lang], { urgent: true });
  const stop = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    setProgress(0);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const tick = (t: number) => {
    const p = (t - start.current) / HOLD_MS;
    if (p >= 1) {
      fired.current = true;
      stop();
      navigator.vibrate?.(200);
      call();
      return;
    }
    setProgress(p);
    raf.current = requestAnimationFrame(tick);
  };

  return (
    <button
      type="button"
      data-scan
      className="help-btn"
      aria-label={pick(settings.lang, HELP_NAME)}
      aria-describedby={hintId}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        fired.current = false;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        start.current = e.timeStamp;
        raf.current = requestAnimationFrame(tick);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onClick={(e) => {
        // detail 0: keyboard, switch scanning, glove select or Look to choose. Pointer taps wait for the hold.
        if (e.detail === 0 && !fired.current) call();
        fired.current = false;
      }}
    >
      <span className="relative grid size-[26px] place-items-center">
        {progress > 0 ? <Ring size={30} value={progress} stroke={3} tone="ink" className="absolute" /> : null}
        <Icon name="w-bell" className={`text-[26px] ${progress > 0 ? 'opacity-0' : ''}`} />
      </span>
      <span className="stack">
        {pick(settings.lang, { en: 'Help', hi: 'मदद', ta: 'உதவி' })}
        <small id={hintId}>{pick(settings.lang, { en: 'HOLD 1 S', hi: '1 सेकंड दबाएँ', ta: '1 வி அழுத்து' })}</small>
      </span>
    </button>
  );
}
