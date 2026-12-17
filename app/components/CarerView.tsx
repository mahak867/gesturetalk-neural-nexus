'use client';

import { useApp } from '../hooks/useApp';
import type { BoardSub } from './BoardView';
import { Icon } from './Icon';
import { ListenPanel, usePatientFirstName } from './ListenPanel';

/** The Carer asks screen: off until someone turns it on, because it can use the microphone. */
export function CarerView({ openBoard }: { openBoard: (sub: BoardSub) => void }) {
  const { settings, setSettings } = useApp();
  const name = usePatientFirstName();
  if (settings.listen) return <ListenPanel onMore={openBoard} />;
  return (
    <section aria-label="Carer asks is off" className="card mx-auto mt-6 grid max-w-2xl justify-items-start gap-5 p-8">
      <Icon name="w-carer" className="text-[40px] text-[var(--ink-2)]" />
      <h1 className="h1 text-[40px]">Carer asks</h1>
      <p className="text-[17px] leading-relaxed text-[var(--ink-2)]">
        The nurse or a family member asks a question out loud or types it. {name} gets three big answers to choose
        with one tap, one sign or a look. Listening only starts when someone presses the microphone.
      </p>
      <button type="button" className="btn btn--ink" onClick={() => setSettings({ listen: true })}>
        Turn on Carer asks
      </button>
      <p className="text-[13.5px] text-[var(--ink-3)]">You can turn it off again in Settings.</p>
    </section>
  );
}
