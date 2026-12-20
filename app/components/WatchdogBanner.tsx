'use client';

import { useApp } from '../hooks/useApp';
import { useWatchdog } from '../hooks/useWatchdog';
import { pick, type Text } from '../lib/vocab';
import { forText, NO_SUBJECT_TITLE, REASON_TEXT, WATCHDOG_TITLE } from '../lib/watchdog';
import { Icon } from './Icon';

const NOT_NURSE_CALL = {
  en: 'GestureTalk does not replace the nurse-call system.',
  hi: 'GestureTalk नर्स-कॉल सिस्टम की जगह नहीं लेता।',
  ta: 'GestureTalk செவிலியர் அழைப்பு அமைப்புக்கு மாற்று அல்ல.',
};
const BACK = { en: 'Input is back.', hi: 'इनपुट वापस आ गया है।', ta: 'உள்ளீடு மீண்டும் வந்துவிட்டது.' };
const OK: Text = { en: 'OK', hi: 'ठीक है', ta: 'சரி' };
const MISSED = { en: 'The patient was not being read', hi: 'मरीज़ को नहीं पढ़ा जा रहा था', ta: 'நோயாளி படிக்கப்படவில்லை' };

/**
 * Carer banner from the input watchdog: shown on every screen while the live input is
 * broken, frozen or blocked (and, if turned on, while no hand or face is seen). Buttons
 * carry no data-scan, so the patient's switch or eye pointer cannot dismiss it.
 */
export function WatchdogBanner() {
  const { settings } = useApp();
  const { alert, missed, clearMissed } = useWatchdog();
  const l = settings.lang;

  if (alert) {
    const device = alert.kind === 'device';
    return (
      <aside
        data-gaze-ui
        role="alert"
        className={`card mb-4 grid gap-1 border-l-4 px-4 py-3 ${device ? 'border-l-[var(--alarm)]' : 'border-l-[var(--accent)]'}`}
      >
        <b className="flex items-center gap-2">
          <Icon name={device ? 'siren' : 'w-look'} className="shrink-0" />
          {pick(l, device ? WATCHDOG_TITLE : NO_SUBJECT_TITLE)} · {forText(alert.forMs, l)}
        </b>
        <span>{pick(l, REASON_TEXT[alert.reason])}</span>
        {alert.all.length > 1 && (
          <span className="text-[0.9em] text-[var(--ink-2)]">{alert.all.slice(1).map((r) => pick(l, REASON_TEXT[r])).join(' ')}</span>
        )}
        <span className="text-[0.8em] text-[var(--muted)]">{pick(l, NOT_NURSE_CALL)}</span>
      </aside>
    );
  }

  if (missed) {
    return (
      <aside data-gaze-ui role="status" aria-live="polite" className="card mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 border-l-[var(--accent)] px-4 py-3">
        <span className="min-w-0 flex-1">
          <b>{pick(l, BACK)}</b> {pick(l, MISSED)} {forText(missed.until - missed.alert.since, l)}: {pick(l, REASON_TEXT[missed.alert.reason])}
        </span>
        <button type="button" className="btn" onClick={clearMissed}>{pick(l, OK)}</button>
      </aside>
    );
  }
  return null;
}
