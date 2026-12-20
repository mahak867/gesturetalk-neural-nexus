// The consent step shows before first use, records a yes, and does not come back once given.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Page from '../app/page';
import { CONSENT_KEY, consentCurrent } from '../app/lib/consent';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

let root: Root; let host: HTMLDivElement;
async function mount() {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(h(Page)); });
}
const dialog = () => document.querySelector('[role="dialog"][aria-modal="true"]');
const button = (text: string) => [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const click = async (text: string) => { const b = button(text); expect(b, text).toBeTruthy(); await act(async () => b!.click()); };

beforeEach(() => localStorage.clear());
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('consent step', () => {
  it('asks before first use and keeps the app inert until answered', async () => {
    await mount();
    expect(dialog()?.textContent).toContain('Before we start');
    expect(document.querySelector('.ward-app')?.hasAttribute('inert')).toBe(true);
  });

  it('records the patient’s yes and closes', async () => {
    await mount();
    await click('Continue');
    await click('The patient');
    await click('Yes, I agree');
    expect(dialog()).toBeNull();
    expect(consentCurrent(JSON.parse(localStorage.getItem(CONSENT_KEY)!))).toBe(true);
    expect(document.querySelector('.ward-app')?.hasAttribute('inert')).toBe(false);
  });

  it('saves nothing when the patient says no', async () => {
    await mount();
    await click('Continue');
    await click('The patient');
    await click('No');
    expect(dialog()?.textContent).toContain('Not agreed');
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull();
  });

  it('shows the notice in Hindi when that is the app language', async () => {
    localStorage.setItem('gt.settings', JSON.stringify({ lang: 'hi' }));
    await mount();
    expect(dialog()?.querySelector('[lang="hi"]')?.textContent).toMatch(/[\u0900-\u097F]/);
  });

  it('does not ask again once consent is on record', async () => {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ by: 'patient', at: 1, notice: '1', lang: 'en' }));
    await mount();
    expect(dialog()).toBeNull();
  });
});
