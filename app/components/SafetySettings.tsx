'use client';

import { useId, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { WATCHDOG_MINUTES, isWatchdogMinutes } from '../lib/watchdog';
import { CLEAR_WORD, CLEARED_ITEMS, clearPatientData, confirmMatches } from '../lib/privacy';

function Switch({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="set-row">
      <span className="set-txt">
        <span className="set-l" id={`${id}-l`}>{label}</span>
        <span className="set-h" id={`${id}-h`}>{hint}</span>
      </span>
      <span className="set-c set-c--end">
        <button type="button" role="switch" aria-checked={on} aria-labelledby={`${id}-l`} aria-describedby={`${id}-h`} className="switch" onClick={() => onChange(!on)} />
      </span>
    </div>
  );
}

/** Settings for the input watchdog (lib/watchdog.ts). */
export function WatchdogSettings() {
  const { settings: s, setSettings } = useApp();
  return (
    <section aria-label="Input watchdog" className="set-g">
      <div className="set-gh"><h2 className="set-gt">Input watchdog</h2></div>
      <div className="card set-card">
        <label className="set-row">
          <span className="set-txt">
            <span className="set-l">Warn the carer when the input stops working</span>
            <span className="set-h">
              While the hand camera, glove or eye pointing is in use, shows “GestureTalk cannot see the patient” if the camera freezes or stops, the
              glove disconnects, camera permission is turned off, the app goes to the background or the battery runs low. It does not replace the
              nurse-call system.
            </span>
          </span>
          <span className="set-c">
            <select className="set-in" value={s.watchdogMin} onChange={(e) => { const v = +e.target.value; if (isWatchdogMinutes(v)) setSettings({ watchdogMin: v }); }}>
              {WATCHDOG_MINUTES.map((m) => <option key={m} value={m}>{m ? `After ${m} min` : 'Off'}</option>)}
            </select>
          </span>
        </label>
        {s.watchdogMin > 0 && (
          <>
            <Switch
              label="Also warn when no hand or face is seen"
              hint="Off by default: a resting patient often has the hand out of view. Turn on when the patient should be signing all the time."
              on={s.watchdogNoSubject}
              onChange={(v) => setSettings({ watchdogNoSubject: v })}
            />
            <Switch
              label="Soft sound"
              hint="A quiet chime once a minute if the warning has been up for 2 more minutes."
              on={s.watchdogSound}
              onChange={(v) => setSettings({ watchdogSound: v })}
            />
          </>
        )}
      </div>
    </section>
  );
}

/** "Clear all patient data on this device", with a typed confirmation. */
export function ClearPatientData() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const id = useId();
  const ok = confirmMatches(typed);
  const clear = () => {
    if (!ok) return;
    clearPatientData();
    window.location.reload();
  };
  return (
    <section aria-label="Patient data" className="set-g">
      <div className="set-gh"><h2 className="set-gt">Patient data</h2></div>
      <div className="card set-card">
        <div className="set-row">
          <span className="set-txt">
            <span className="set-l">Clear all patient data on this device</span>
            <span className="set-h">Use when the patient is discharged or the device moves to another bed. This cannot be undone.</span>
          </span>
          <span className="set-c set-c--end">
            {!open && <button type="button" className="chip" onClick={() => setOpen(true)}>Clear all…</button>}
          </span>
        </div>
        {open && (
          <div className="grid gap-3 px-4 pb-4">
            <p className="font-semibold">This deletes, from this device only:</p>
            <ul className="grid list-disc gap-1 pl-5 text-[0.95em]">
              {CLEARED_ITEMS.map((x) => <li key={x.key}>{x.what}</li>)}
              <li>Anything else GestureTalk saved in this browser</li>
            </ul>
            <p className="text-[0.9em] text-[var(--ink-2)]">Copy, print or export the handoff first if it is still needed. The app reloads afterwards.</p>
            <label htmlFor={id} className="set-l">Type {CLEAR_WORD} to confirm</label>
            <input id={id} className="set-in" value={typed} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
            <span className="flex flex-wrap gap-2">
              <button type="button" className="btn btn--ink" disabled={!ok} onClick={clear}>Delete everything</button>
              <button type="button" className="btn" onClick={() => { setOpen(false); setTyped(''); }}>Cancel</button>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
