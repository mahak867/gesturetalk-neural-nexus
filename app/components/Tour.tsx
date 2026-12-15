'use client';

import { useApp } from '../hooks/useApp';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useTranslator } from '../hooks/useTranslator';
import { TOUR_STEPS, tourProgress, type TourTab } from '../lib/tour';
import { Icon } from './Icon';

/**
 * Non-modal coach panel above the tab bar. It never acts on its own except to open the
 * right screen or connect the demo glove when asked; it reads app state to move on.
 */
export function Tour({ tab, setTab, onClose }: { tab: string; setTab: (t: TourTab) => void; onClose: () => void }) {
  const { status, startDemo } = useGlove();
  const { active } = useProfiles();
  const { last } = useTranslator();
  const { history } = useApp();

  const done = tourProgress({
    connected: status === 'connected',
    calibrated: !!active?.calibrated,
    taught: active?.signs.filter((s) => s.samples.length > 0).map((s) => s.output) ?? [],
    lastRecognised: last?.sign?.output ?? null,
    spoken: history.map((h) => h.text),
  });
  const finished = done >= TOUR_STEPS.length;
  const step = TOUR_STEPS[Math.min(done, TOUR_STEPS.length - 1)];

  let action: { label: string; run: () => void } | null = null;
  if (!finished) {
    if (step.id === 'connect') action = { label: 'Use demo glove', run: startDemo };
    else if (tab !== step.tab) action = { label: step.tab === 'signs' ? 'Open Signs' : 'Open Translate', run: () => setTab(step.tab) };
  }

  return (
    <section aria-label="Guided tour" className="tour fixed inset-x-0 z-20 px-3 sm:px-5">
      <div className="card mx-auto flex max-w-5xl items-center gap-3 p-3 shadow-[var(--shadow-lg)]">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex items-center gap-2 text-[0.78em] font-semibold text-[var(--muted)]">
            <span className="tabular-nums">{finished ? 'Tour complete' : `Step ${done + 1} of ${TOUR_STEPS.length}`}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden>
              <span className="tour-bar block h-full origin-left rounded-full bg-[var(--accent)]" style={{ transform: `scaleX(${done / TOUR_STEPS.length})` }} />
            </div>
          </div>
          <div key={finished ? 'done' : step.id} className="fade-in" aria-live="polite">
            <p className="font-bold leading-tight">
              {finished ? 'That’s GestureTalk: taught, signed and spoken in under a minute.' : step.title}
            </p>
            {!finished && <p className="text-[0.85em] text-[var(--muted)]">{step.hint}</p>}
          </div>
        </div>
        {action && (
          <button type="button" className="key key--accent shrink-0 px-4 py-3 text-[0.95em]" onClick={action.run}>
            {action.label}
          </button>
        )}
        <button
          type="button"
          className={finished ? 'key key--accent shrink-0 px-4 py-3' : 'icon-btn shrink-0'}
          aria-label={finished ? 'Finish tour' : 'End tour'}
          onClick={onClose}
        >
          {finished ? 'Finish' : <Icon name="x" />}
        </button>
      </div>
    </section>
  );
}
