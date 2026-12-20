'use client';

import { useEffect, useState } from 'react';
import { wardDemo, type WardSub } from '../lib/wardDemo';
import { DeliriumScreen } from './ward/DeliriumScreen';
import { PainCue } from './ward/PainCue';
import { HandoffSummary } from './ward/HandoffSummary';
import { ResponseTimes } from './ward/ResponseTimes';

export type { WardSub };

const SUBS: { id: WardSub; label: string }[] = [
  { id: 'screen', label: 'Attention check' },
  { id: 'pain', label: 'Pain cue' },
  { id: 'handoff', label: 'Handoff summary' },
  { id: 'times', label: 'Response times' },
];

/** The Nurse screen: bedside checks and the shift handoff. Each part lives in components/ward. */
export function WardView() {
  const [sub, setSub] = useState<WardSub>('screen');
  // The guided demo switches parts without clicking.
  useEffect(
    () =>
      wardDemo.onCommand((cmd) => {
        if (cmd.kind !== 'open') return false;
        setSub(cmd.sub);
        return true;
      }),
    [],
  );
  return (
    <section aria-label="Nurse tools" className="grid gap-5">
      <nav aria-label="Nurse tools" className="flex flex-wrap gap-2">
        {SUBS.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-current={sub === s.id ? 'page' : undefined}
            className={`btn ${sub === s.id ? 'btn--ink' : ''}`}
            onClick={() => setSub(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>
      {sub === 'screen' && <DeliriumScreen />}
      {sub === 'pain' && <PainCue />}
      {sub === 'handoff' && <HandoffSummary />}
      {sub === 'times' && <ResponseTimes />}
    </section>
  );
}
