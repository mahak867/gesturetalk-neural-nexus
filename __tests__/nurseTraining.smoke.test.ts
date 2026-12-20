// Smoke test: the nurse training opens from the Nurse tab, runs through its steps and quiz,
// records a pass on this device, and the record shows in the shift handoff.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AppProvider } from '../app/hooks/useApp';
import { GloveProvider } from '../app/hooks/useGlove';
import { ProfilesProvider } from '../app/hooks/useProfiles';
import { TranslatorProvider } from '../app/hooks/useTranslator';
import { WardView } from '../app/components/WardView';
import { QUIZ, TRAINING_KEY, TRAINING_STEPS } from '../app/lib/training';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root; let host: HTMLDivElement; let errors: string[];
const buttons = () => [...host.querySelectorAll('button')] as HTMLButtonElement[];
const byText = (re: RegExp) => buttons().filter((b) => re.test(b.textContent || ''));
const click = async (b: HTMLElement | undefined) => { expect(b).toBeTruthy(); await act(async () => { b!.click(); }); };

beforeEach(async () => {
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a.map(String).join(' ')); });
  localStorage.clear();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => {
    root.render(h(AppProvider, null, h(GloveProvider, null, h(ProfilesProvider, null, h(TranslatorProvider, null, h(WardView))))));
  });
  await click(byText(/Nurse training/)[0]);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

/** Answer every question: right, except the ones listed. */
async function quiz(wrong: number[] = []) {
  for (let i = 0; i < QUIZ.length; i++) {
    const q = QUIZ[i];
    const pick = wrong.includes(i) ? (q.answer + 1) % q.options.length : q.answer;
    await click(byText(new RegExp(q.options[pick].en.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))[0]);
    expect(host.textContent).toMatch(wrong.includes(i) ? /Not quite\./ : /Correct\./);
    await click(byText(/Next question|See the result/)[0]);
  }
}

async function throughSteps() {
  await click(byText(/Start training/)[0]);
  for (let i = 0; i < TRAINING_STEPS.length - 1; i++) {
    expect(host.textContent).toContain(TRAINING_STEPS[i].title.en);
    await click(byText(/^Next$/)[0]);
  }
  await click(byText(/Start the quiz/)[0]);
}

describe('Nurse training', () => {
  it('passes, records the nurse, and shows it in the handoff', async () => {
    await throughSteps();
    await quiz([3]);
    expect(host.textContent).toMatch(/4 of 5 right · Passed/);
    const input = host.querySelector('input:not([type="checkbox"])') as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'Priya S');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(byText(/Record my training/)[0]);
    expect(host.textContent).toMatch(/Recorded: Priya S/);
    expect(JSON.parse(localStorage.getItem(TRAINING_KEY)!)[0]).toMatchObject({ name: 'Priya S', correct: 4, inHandoff: true });

    await click(byText(/Handoff summary/)[0]);
    expect(host.textContent).toMatch(/Trained in GestureTalk on this device: Priya S \(\d{4}-\d{2}-\d{2}\)/);
    expect(errors).toEqual([]);
  });

  it('fails below 4 of 5 and offers the steps to review', async () => {
    await throughSteps();
    await quiz([0, 4]);
    expect(host.textContent).toMatch(/3 of 5 right/);
    expect(host.textContent).toMatch(/Not passed yet/);
    expect(localStorage.getItem(TRAINING_KEY)).toBeNull();
    await click(byText(new RegExp(TRAINING_STEPS.find((s) => s.id === 'help')!.title.en.slice(0, 10)))[0]);
    expect(host.textContent).toContain('Step 4 of 7');
    expect(errors).toEqual([]);
  });

  it('switches language inside the training', async () => {
    await click(byText(/தமிழ்/)[0]);
    expect(host.textContent).toMatch(/பயிற்சியைத் தொடங்கு/);
    await click(byText(/हिन्दी/)[0]);
    expect(host.textContent).toMatch(/प्रशिक्षण शुरू करें/);
  });
});
