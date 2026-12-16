'use client';

import { useEffect, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useTranslator } from '../hooks/useTranslator';
import { activeFingers } from '../lib/sensors';
import { DemoPad } from './DemoPad';
import { Glove3D } from './Glove3D';
import { Icon, type IconName } from './Icon';
import { Key } from './Key';
import { QuickBar } from './MessageBar';
import { ListenPanel } from './ListenPanel';

/** The main screen: sign with the glove, see and hear the translation. */
export function TranslateView({ onShow, goSigns, onTour }: { onShow: () => void; goSigns: () => void; onTour?: () => void }) {
  const { status, startDemo } = useGlove();
  const { active } = useProfiles();
  const { sentence, tokens, last, live, undo, clear, speakSentence } = useTranslator();
  const { settings } = useApp();
  const hi = settings.lang === 'hi';
  const connected = status === 'connected';
  const ready = connected && !!active?.calibrated && (active?.signs.some((s) => s.samples.length > 0) ?? false);

  return (
    <div className="grid gap-3">
      {/* What the person is saying — large, for everyone in the room. */}
      <section aria-label="Translation" className="card grid gap-3 p-4">
        <p aria-live="polite" className="min-h-[2.6em] text-[clamp(1.6rem,6vw,2.6rem)] font-extrabold leading-tight tracking-tight break-words">
          {sentence || (
            <span className="font-semibold text-[var(--muted)]">
              {ready ? (hi ? 'इशारा कीजिए…' : 'Start signing…') : hi ? 'अनुवाद यहाँ दिखेगा' : 'The translation appears here'}
            </span>
          )}
        </p>
        <LastSign last={last} />
        <div className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-2">
          {/* Re-keyed on each recognised sign so it nudges once: "you can say this now". */}
          <Key
            key={last?.sign ? last.at : 'speak'}
            label="Speak sentence"
            variant="accent"
            className={`flex items-center justify-center gap-2 py-3.5 text-[1.05em] ${last?.sign ? 'nudge-once' : ''}`}
            onActivate={speakSentence}
          >
            <Icon name="volume-2" className="text-[1.15em]" /> {hi ? 'बोलें' : 'Speak'}
          </Key>
          <ToolKey icon="presentation" label="Show to the other person" text={hi ? 'दिखाएँ' : 'Show'} onActivate={onShow} />
          <ToolKey icon="undo-2" label="Undo last sign" text={hi ? 'वापस' : 'Undo'} dim={!tokens.length} onActivate={undo} />
          <ToolKey icon="x" label="Clear sentence" text={hi ? 'साफ़' : 'Clear'} dim={!tokens.length} onActivate={clear} />
        </div>
      </section>

      <ListenPanel />

      {!connected ? (
        <Setup
          icon="hand"
          title="Connect the glove"
          text="Tap “Connect glove” at the top. No glove yet? Try the demo glove — it behaves like the real one."
          action={{ label: 'Use demo glove', run: startDemo }}
          secondary={onTour && { label: 'Guided tour', run: onTour }}
        />
      ) : !active?.calibrated || !active.signs.some((s) => s.samples.length) ? (
        <Setup
          icon="hand-heart"
          title={!active?.calibrated ? 'Calibrate and teach signs' : 'Teach the first signs'}
          text="GestureTalk learns this person’s own signs — no sign language needed. Yes, No and Help take about a minute."
          action={{ label: 'Go to Signs', run: goSigns }}
        />
      ) : null}

      {connected && (
        <section className="card p-4" aria-label="Glove sensors">
          <Glove3D live={live} inactive={active ? activeFingers(active.calibration).map((a) => !a) : []} />
        </section>
      )}

      <DemoPad />

      <div>
        <p className="mb-2 text-[0.82em] font-semibold text-[var(--muted)]">{hi ? 'या छूकर' : 'Or by touch'}</p>
        <QuickBar />
      </div>
    </div>
  );
}

function ToolKey({ icon, label, text, dim, onActivate }: { icon: IconName; label: string; text: string; dim?: boolean; onActivate: () => void }) {
  return (
    <Key label={label} variant="soft" className={`flex flex-col items-center justify-center gap-1 py-2 ${dim ? 'key--dim' : ''}`} onActivate={onActivate}>
      <Icon name={icon} className="text-[1.2em]" />
      <span className="text-[0.72em]">{text}</span>
    </Key>
  );
}

type Action = { label: string; run: () => void };

function Setup({ icon, title, text, action, secondary }: { icon: IconName; title: string; text: string; action: Action; secondary?: Action }) {
  return (
    <section className="card grid gap-3 border-[var(--accent)] p-4 sm:grid-cols-[auto_1fr_auto] sm:items-center">
      <div className="flex items-start gap-3 sm:contents">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--tint-needs)] text-[var(--accent)]">
          <Icon name={icon} className="text-[1.6rem]" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[1.1em] font-bold">{title}</h2>
          <p className="text-[0.92em] text-[var(--muted)]">{text}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:flex sm:flex-col">
        <button type="button" className="key key--accent px-5 py-3" onClick={action.run}>{action.label}</button>
        {secondary && <button type="button" className="key key--soft px-5 py-3" onClick={secondary.run}>{secondary.label}</button>}
      </div>
    </section>
  );
}

/** Shows the most recent recognition for a few seconds: what was understood and how sure. */
function LastSign({ last }: { last: ReturnType<typeof useTranslator>['last'] }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!last) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show briefly after each recognition
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 3500);
    return () => clearTimeout(t);
  }, [last]);
  if (!last || !visible) return <div className="h-8" aria-hidden />;
  const pct = Math.round(last.confidence * 100);
  return (
    <div key={last.at} className="sign-in flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 text-[0.9em]" role="status">
      {last.sign ? (
        <>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--tint-needs)] px-3 py-1 font-semibold">
            <Icon name="check" /> {last.sign.output}
          </span>
          <span className="flex items-center gap-2 text-[var(--muted)] tabular-nums">
            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--surface-2)] ring-1 ring-[var(--line)]" aria-hidden>
              <span className="confidence-fill block h-full origin-left rounded-full bg-[var(--accent)]" style={{ ['--to' as string]: last.confidence }} />
            </span>
            {pct}% sure
            {last.runnerUp && <span className="hidden sm:inline">· next closest: {last.runnerUp.output}</span>}
          </span>
        </>
      ) : (
        <span className="rounded-full bg-[var(--surface-2)] px-3 py-1 text-[var(--muted)]">
          Sign not recognised{last.runnerUp ? `: closest was “${last.runnerUp.output}”, not close enough to be sure` : ''}. Try again.
        </span>
      )}
    </div>
  );
}
