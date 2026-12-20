'use client';

import { useMemo } from 'react';
import { useNow, useWardLog } from '../../hooks/useWardLog';
import { formatWait } from '../../lib/alarm';
import { clock } from '../../lib/handoff';
import { openRequests, requestsFromLog, shiftReports, type RequestKind } from '../../lib/responseTimes';
import { acknowledgeRequests } from '../../lib/wardLog';

const KIND_LABEL: Record<RequestKind, string> = { help: 'HELP', pain: 'Pain', need: 'Need' };
const wait = (ms: number | null) => (ms == null ? '–' : formatWait(ms));

/** How long the patient's requests waited for an answer, per 8-hour shift, and what is still waiting now. */
export function ResponseTimes() {
  const log = useWardLog();
  const now = useNow();
  const open = useMemo(() => openRequests(log).reverse(), [log]);
  const shifts = useMemo(() => shiftReports(requestsFromLog(log), now), [log, now]);

  return (
    <section aria-label="Response times" className="grid gap-4">
      <div className="card grid gap-3 p-5">
        <h2 className="h1 text-[1.4em]">Waiting now</h2>
        {open.length ? (
          <>
            <ul className="grid gap-2">
              {open.map((r) => (
                <li key={r.at} className="flex flex-wrap items-center gap-3">
                  <span className="tag">{KIND_LABEL[r.kind]}</span>
                  <span className="min-w-0 flex-1">
                    “{r.message}” <span className="text-[var(--ink-2)]">· {clock(r.at)}, waiting {formatWait(now - r.at)}</span>
                  </span>
                  <button type="button" className="btn btn--ink" onClick={() => acknowledgeRequests([r.at], Date.now())}>Seen to</button>
                </li>
              ))}
            </ul>
            {open.length > 1 && (
              <button type="button" className="btn justify-self-start" onClick={() => acknowledgeRequests(open.map((r) => r.at), Date.now())}>
                All seen to
              </button>
            )}
          </>
        ) : (
          <p className="text-[var(--ink-2)]">No pain reports or needs are waiting. HELP calls are answered on the alarm itself (“I’m here”).</p>
        )}
      </div>

      <div className="card grid gap-3 p-5">
        <h2 className="h1 text-[1.4em]">By shift</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-[0.85em] text-[var(--ink-2)]">
                <th scope="col" className="py-1 pr-3">Shift</th>
                <th scope="col" className="py-1 pr-3">Requests</th>
                <th scope="col" className="py-1 pr-3">Median wait</th>
                <th scope="col" className="py-1 pr-3">Longest wait</th>
                <th scope="col" className="py-1">Not acknowledged</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map((s, i) => (
                <tr key={s.from} className="border-t border-[var(--line)]">
                  <th scope="row" className="py-2 pr-3 font-semibold">
                    {clock(s.from)}–{clock(s.to)} <span className="block text-[0.8em] font-normal text-[var(--ink-2)]">{i === 0 ? 'this shift' : new Date(s.from).toLocaleDateString()}</span>
                  </th>
                  <td className="py-2 pr-3">
                    {s.requests}
                    {s.requests > 0 && (
                      <span className="block text-[0.8em] text-[var(--ink-2)]">
                        HELP {s.byKind.help} · pain {s.byKind.pain} · needs {s.byKind.need}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">{wait(s.medianWaitMs)}</td>
                  <td className="py-2 pr-3">{wait(s.longestWaitMs)}</td>
                  <td className="py-2">{s.unanswered}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[0.85em] text-[var(--ink-2)]">
          Measured on this device only: from when the patient sent HELP, a pain report or a need, to when a carer tapped “I’m here” on the alarm or “Seen to”.
          Shifts are 06:00–14:00, 14:00–22:00 and 22:00–06:00. Not acknowledged includes requests still waiting and any left when the app was closed.
          It helps the team see waits; it is not a ward audit.
        </p>
      </div>
    </section>
  );
}
