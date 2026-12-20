'use client';

import { useEffect, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { pick } from '../lib/vocab';
import { formatWait } from '../lib/alarm';
import { Icon } from './Icon';

/** How long the alarm has been up, updated every second. */
function useWaiting(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since == null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return since == null ? 0 : Math.max(0, now - since);
}

/**
 * Full-screen alert after an urgent message. Carer taps to acknowledge. The message is
 * spoken again every 30 s, and after 2 min unanswered the alarm turns louder (useApp).
 */
export function AlarmOverlay() {
  const { alarm, alarmSince, alarmLoud, dismissAlarm, settings } = useApp();
  const waited = useWaiting(alarm ? alarmSince : null);
  if (!alarm) return null;
  const w = settings.ward;
  const who = settings.patientName || (settings.wardSample ? '' : w.name);
  const where = settings.wardSample ? '' : [w.unit, w.bed && `Bed ${w.bed}`].filter(Boolean).join(' · ');
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Urgent message"
      aria-describedby="alarm-msg"
      className={`overlay alarm ${alarmLoud ? 'alarm--loud' : ''} fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center`}
    >
      <span className="alarm-ring" aria-hidden><Icon name="siren" /></span>
      <p className="eyebrow alarm-eb">Call for help</p>
      <p id="alarm-msg" className="alarm-msg">{alarm}</p>
      {(who || where) && <p className="alarm-who">{who && <>— {who}</>}{who && where && ' · '}{where}</p>}
      {alarmSince != null && (
        <p className="alarm-wait" role="timer" aria-live="off">
          {alarmLoud ? 'No answer yet · ' : ''}Waiting {formatWait(waited)}
        </p>
      )}
      <button type="button" data-scan autoFocus onClick={dismissAlarm} className="key alarm-ok">
        <span className="inline-flex items-center gap-2"><Icon name="check" /> I’m here — stop alarm</span>
      </button>
    </div>
  );
}

/**
 * Shows the message huge, for the person across the bed. Optional flip so a
 * tablet lying on the patient’s lap reads the right way up for the visitor.
 */
export function PartnerView({ onClose }: { onClose: () => void }) {
  const { message, history } = useApp();
  const [flip, setFlip] = useState(false);
  const text = message.trim() || history[0]?.text || '';

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Message for the other person"
      className="overlay partner fixed inset-0 z-40 flex flex-col p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="eyebrow text-center">For the person across the bed</div>
      <p className={`partner-text ${flip ? 'rotate-180' : ''}`}>
        {text || (
          <span className="partner-empty">
            Nothing to show yet. Make a sign or tap a phrase, then press Show to put it here in big letters for the person across the bed.
          </span>
        )}
      </p>
      <div className="mx-auto grid w-full max-w-3xl grid-cols-2 gap-3">
        <button type="button" data-scan onClick={() => setFlip((f) => !f)} className="key py-4 text-[1.2rem]">
          <span className="inline-flex items-center gap-2"><Icon name="arrow-up-down" /> Flip</span>
        </button>
        <button type="button" data-scan autoFocus onClick={onClose} className="key key--yes py-4 text-[1.2rem]">
          Close
        </button>
      </div>
    </div>
  );
}

export function History() {
  const { history, say, clearHistory, settings } = useApp();
  if (history.length === 0) {
    return (
      <div className="card grid place-items-center gap-2 p-10 text-center text-[var(--ink-2)]">
        <Icon name="history" className="text-[2.5em]" />
        {pick(settings.lang, { en: 'Nothing has been said yet.', hi: 'अभी तक कुछ नहीं बोला गया।', ta: 'இன்னும் எதுவும் சொல்லப்படவில்லை.' })}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] text-[var(--ink-2)]">{pick(settings.lang, { en: 'Tap a line to say it again.', hi: 'फिर से बोलने के लिए किसी पंक्ति को छुएँ।', ta: 'மீண்டும் சொல்ல ஒரு வரியைத் தொடுங்கள்.' })}</p>
      <ul className="card hist">
        {history.map((h) => (
          <li key={h.at + h.text}>
            <button type="button" data-scan onClick={() => say(h.text)} className="hist-r">
              <span className="hist-t">{new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="hist-x">{h.text}</span>
              {h.urgent ? <span className="tag tag--alarm">Help</span> : <Icon name="w-speak" className="hist-i" />}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => confirm('Delete the whole history from this device?') && clearHistory()}
        className="chip self-start"
      >
        {pick(settings.lang, { en: 'Delete history', hi: 'इतिहास मिटाएँ', ta: 'வரலாற்றை அழி' })}
      </button>
    </div>
  );
}
