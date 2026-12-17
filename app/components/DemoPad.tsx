'use client';

import { useGlove } from '../hooks/useGlove';
import { SHAPES } from '../lib/simulator';
import { Icon } from './Icon';

/** Hand-shape buttons that drive the demo glove — only shown when it is active. */
export function DemoPad({ compact = false }: { compact?: boolean }) {
  const { demo } = useGlove();
  if (!demo) return null;
  return (
    <section aria-label="Demo glove" className={`demo-pad ${compact ? 'demo-pad--sm' : ''}`}>
      <p className="demo-pad-h">
        <Icon name="sparkles" className="shrink-0" />
        {compact ? 'Demo glove · tap a shape to perform it' : 'Demo glove — tap a hand shape to perform it (adds realistic sensor noise and tremor)'}
      </p>
      <div className={`grid gap-2 ${compact ? 'grid-cols-4' : 'grid-cols-4 sm:grid-cols-8'}`}>
        {SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            className="key key--soft demo-key"
            aria-label={`Perform ${s.label}`}
            onClick={() => demo.perform(s)}
          >
            <span aria-hidden className="demo-ic">{s.icon}</span>
            <span className="demo-l">{s.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
