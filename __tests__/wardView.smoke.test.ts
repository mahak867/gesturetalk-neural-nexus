// Smoke test: the Nurse screen and its three tools render and survive their demo runs in jsdom.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AppProvider } from '../app/hooks/useApp';
import { GloveProvider } from '../app/hooks/useGlove';
import { ProfilesProvider } from '../app/hooks/useProfiles';
import { TranslatorProvider } from '../app/hooks/useTranslator';
import { WardView } from '../app/components/WardView';
import { addWardEntry, loadWardLog } from '../app/lib/wardLog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root; let host: HTMLDivElement; let errors: string[];
const buttons = () => [...host.querySelectorAll('button')] as HTMLButtonElement[];
const byText = (re: RegExp) => buttons().filter((b) => re.test(b.textContent || b.getAttribute('aria-label') || ''));
const click = async (b: HTMLElement) => { await act(async () => { b.click(); }); };
const tick = async (ms: number) => { for (let t = 0; t < ms; t += 250) await act(async () => { vi.advanceTimersByTime(250); }); };

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a.map(String).join(' ')); });
  localStorage.clear();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => {
    root.render(h(AppProvider, null, h(GloveProvider, null, h(ProfilesProvider, null, h(TranslatorProvider, null, h(WardView))))));
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

const tab = async (re: RegExp) => { const t = byText(re)[0]; expect(t, `tab ${re}`).toBeTruthy(); await click(t); };

describe('Nurse screen smoke test', () => {
  it('renders all three tools', async () => {
    for (const re of [/Attention check/, /Pain cue/, /Handoff summary/]) { await tab(re); expect(host.textContent!.length).toBeGreaterThan(50); }
    expect(errors).toEqual([]);
  });

  it('runs the attention check demo to a result', async () => {
    await tab(/Attention check/);
    const demo = byText(/demo/i)[0]; expect(demo, 'demo mode button').toBeTruthy(); await click(demo);
    await click(byText(/Run with misses/)[0]); await click(byText(/Start letters/)[0]);
    await tick(40_000);
    for (const b of byText(/questions|skip|next|finish/i).slice(0, 1)) await click(b);
    await tick(5_000);
    expect(host.textContent).toMatch(/Screen (positive|negative)/);
    expect(errors).toEqual([]);
  });

  it('runs the pain cue demo', async () => {
    await tab(/Pain cue/);
    const demo = byText(/demo/i)[0]; expect(demo, 'pain demo button').toBeTruthy(); await click(demo);
    await tick(15_000);
    for (const b of byText(/grimace/i).slice(0, 1)) await click(b);
    await tick(15_000);
    expect(host.textContent).toMatch(/pain/i);
    expect(errors).toEqual([]);
  });

  it('builds a handoff and its QR', async () => {
    await tab(/Handoff summary/);
    expect(host.textContent).toMatch(/Situation/);
    const qr = byText(/QR/i)[0]; expect(qr).toBeTruthy(); await click(qr);
    expect(host.querySelector('svg, canvas, [aria-label*="QR"]')).toBeTruthy();
    expect(errors).toEqual([]);
  });

  it('shows waiting requests and clears one with Seen to', async () => {
    await act(async () => { addWardEntry({ kind: 'request', at: Date.now() - 120_000, need: 'need', message: 'I want water' }); });
    await tab(/Response times/);
    expect(host.textContent).toMatch(/I want water/);
    expect(host.textContent).toMatch(/this shift/);
    await click(byText(/^Seen to$/)[0]);
    expect(host.textContent).not.toMatch(/I want water/);
    expect(loadWardLog().find((e) => e.kind === 'request')).toHaveProperty('acknowledgedAt');
    expect(errors).toEqual([]);
  });
});
