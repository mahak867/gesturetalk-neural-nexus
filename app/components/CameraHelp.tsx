'use client';

import { Sheet } from './Sheet';

const STEPS: { h: string; p: string }[] = [
  { h: 'Light', p: 'Face a window or a lamp. Avoid a bright window behind you, which turns the hand into a shadow.' },
  { h: 'Distance', p: 'Sit so the whole hand fits in the picture with some room around it, about 40 to 60 cm from the camera. The light under the picture turns orange when it is right.' },
  { h: 'Built-in signs work at once', p: 'Thumb up for Yes, thumb down for No, an open spread hand held for Help, a fist for pain, three fingers for water, the little finger for the toilet, and more. Signs lists them all. Hold the shape still for under a second, then relax.' },
  { h: 'Calibrate the camera', p: 'On Signs, calibrate once with the camera on: an open, relaxed hand, then a gentle fist. Signs taught with the glove do not carry over to the camera.' },
  { h: 'Add your own signs', p: 'Teach a sign 4 times to add it. A taught sign with the same words replaces the built-in one. The faint hand in the corner suggests a shape, but any shape works if it is comfortable and different from the others.' },
  { h: 'Make a sign', p: 'Start from a relaxed open hand. Make the sign, hold it still until the ring fills (about half a second), then relax again.' },
  { h: 'Practise', p: 'Turn on Practice on Talk to try signs without adding them to the sentence. It shows how close each try was.' },
];

/** How to sign with the camera: light, distance, calibration, teaching and practice. */
export function CameraHelp({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Signing with the camera" onClose={onClose}>
      <ol className="grid gap-2">
        {STEPS.map((s, i) => (
          <li key={s.h} className="grid grid-cols-[1.6rem_1fr] gap-2 rounded-xl bg-[var(--surface-2)] p-3">
            <span className="mono text-[0.9em] text-[var(--ink-3)]">{i + 1}</span>
            <span>
              <b className="block">{s.h}</b>
              <span className="text-[0.92em] text-[var(--muted)]">{s.p}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[0.9em] text-[var(--muted)]">
        Still not recognised? Teach the sign again with the camera, or choose a more lenient setting for recognition in Settings.
      </p>
      <button type="button" className="key key--accent mt-4 w-full py-3" onClick={onClose}>Got it</button>
    </Sheet>
  );
}
