'use client';

import { useMemo } from 'react';
import { useApp } from '../hooks/useApp';
import { useNow, useWardLog } from '../hooks/useWardLog';
import { formatWait } from '../lib/alarm';
import { openRequests } from '../lib/responseTimes';
import { pick } from '../lib/vocab';
import { acknowledgeRequests } from '../lib/wardLog';

const WAITING = { en: 'Waiting for an answer', hi: 'जवाब का इंतज़ार है', ta: 'பதிலுக்காகக் காத்திருக்கிறது' };
const SEEN = { en: 'Seen to', hi: 'देख लिया', ta: 'கவனித்தோம்' };
const MORE = { en: 'more', hi: 'और', ta: 'மேலும்' };

/**
 * Small reminder on the patient's screen while a pain report or need has not been
 * answered. A nurse or carer taps "Seen to"; the time goes to the response-time report.
 * Eye pointing ignores it (data-gaze-ui), so the patient cannot clear it by looking.
 */
export function RequestWaiting() {
  const { settings, alarm } = useApp();
  const log = useWardLog();
  const now = useNow();
  const open = useMemo(() => openRequests(log), [log]);
  if (!open.length || alarm) return null;
  const first = open[0];
  const lang = settings.lang;
  return (
    <aside data-gaze-ui role="status" aria-live="polite" className="card mb-4 flex flex-wrap items-center gap-3 border-l-4 border-l-[var(--accent)] px-4 py-3">
      <span className="min-w-0 flex-1">
        <b>{pick(lang, WAITING)}</b>{' '}
        <span className="text-[var(--ink-2)]">
          “{first.message}” · {formatWait(now - first.at)}
          {open.length > 1 && ` · +${open.length - 1} ${pick(lang, MORE)}`}
        </span>
      </span>
      <button type="button" className="btn btn--ink" onClick={() => acknowledgeRequests(open.map((r) => r.at), Date.now())}>
        {pick(lang, SEEN)}
      </button>
    </aside>
  );
}
