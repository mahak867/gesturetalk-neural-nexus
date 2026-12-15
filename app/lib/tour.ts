// The 60-second guided tour for first-time visitors, derived purely from app state so it
// advances on its own as the person goes, whichever button they use to get there.

export type TourTab = 'translate' | 'signs';

export interface TourState {
  connected: boolean;
  calibrated: boolean;
  /** Outputs of signs that have at least one recorded sample. */
  taught: string[];
  /** Output of the most recent recognised sign, if any. */
  lastRecognised: string | null;
  /** Texts spoken so far (history). */
  spoken: string[];
}

export interface TourStep {
  id: 'connect' | 'calibrate' | 'teach' | 'sign' | 'speak';
  title: string;
  hint: string;
  /** Screen the step happens on. */
  tab: TourTab;
}

export const TOUR_WORD = 'water';
const isWord = (s: string | null | undefined) => !!s && new RegExp(`\\b${TOUR_WORD}\\b`, 'i').test(s);

export const TOUR_STEPS: TourStep[] = [
  { id: 'connect', title: 'Connect the demo glove', hint: 'It behaves like the real glove, with sensor noise and tremor.', tab: 'translate' },
  { id: 'calibrate', title: 'Calibrate', hint: 'On Signs, tap Calibrate glove, then Start. It takes a few seconds.', tab: 'signs' },
  { id: 'teach', title: `Teach “${TOUR_WORD}”`, hint: `Tap Teach a sign, choose “${TOUR_WORD}”, then tap Point four times.`, tab: 'signs' },
  { id: 'sign', title: 'Sign it', hint: 'On Translate, tap Point on the demo glove.', tab: 'translate' },
  { id: 'speak', title: 'Speak it', hint: 'Tap Speak to say the sentence out loud.', tab: 'translate' },
];

/** Steps already done, in order. A later step only counts once the earlier ones are done. */
export function tourProgress(s: TourState): number {
  const done = [
    s.connected,
    s.calibrated,
    s.taught.some(isWord),
    isWord(s.lastRecognised),
    s.spoken.some(isWord),
  ];
  let n = 0;
  while (n < done.length && done[n]) n++;
  return n;
}
