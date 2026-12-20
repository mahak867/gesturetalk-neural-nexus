// Accessibility: every control on the main screens has a name a screen reader can announce,
// images have alt text, icon-only buttons carry aria-label, and the emergency controls say what they are.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Page from '../app/page';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdom lacks these; the app only needs them to exist.
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

let root: Root; let host: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  localStorage.clear();
  await mount();
});
async function mount() {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(h(Page)); });
}
async function remount(lang: 'hi' | 'ta') {
  await act(async () => root.unmount()); host.remove();
  localStorage.setItem('gt.settings', JSON.stringify({ lang }));
  await mount();
}
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

const CONTROLS = 'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="slider"], [role="combobox"], [role="textbox"], [role="menuitem"]';

const hiddenFromAT = (el: Element): boolean => {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.getAttribute('aria-hidden') === 'true' || e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === '') return true;
    if (e instanceof HTMLInputElement && e.type === 'hidden') return true;
  }
  return false;
};

/** The text a screen reader reads from an element's content (alt text and child labels included, aria-hidden parts left out). */
function contentName(el: Element): string {
  let out = '';
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent;
    else if (n instanceof Element && !hiddenFromAT(n)) {
      if (n.getAttribute('aria-label')) out += ' ' + n.getAttribute('aria-label');
      else if (n instanceof HTMLImageElement) out += ' ' + (n.alt ?? '');
      else out += ' ' + contentName(n);
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** A simplified accessible-name computation (WAI-ARIA accname, the parts this app uses). */
function accessibleName(el: Element): string {
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(/\s+/).map((id) => { const r = document.getElementById(id); return r ? contentName(r) || r.getAttribute('aria-label') || '' : ''; }).join(' ').trim();
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
    if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type)) return el.value;
    const labels = [...(el.labels ?? [])].map(contentName).join(' ').trim();
    if (labels) return labels;
    return el.title?.trim() ?? '';
  }
  return contentName(el) || el.getAttribute('title')?.trim() || '';
}

interface Report { checked: number; problems: string[] }
const describeEl = (el: Element) => `<${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? ` class="${el.className.slice(0, 40)}"` : ''}> "${(el.textContent ?? '').trim().slice(0, 30)}"`;

function audit(where: string): Report {
  const problems: string[] = [];
  const controls = [...document.body.querySelectorAll(CONTROLS)].filter((el) => !hiddenFromAT(el));
  for (const el of controls) {
    if (!accessibleName(el)) problems.push(`${where}: control without a name ${describeEl(el)}`);
    // Icon-only: nothing a sighted user reads, so the name must come from aria-label(ledby), not a tooltip.
    const isButton = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button';
    if (isButton && !contentName(el) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
      problems.push(`${where}: icon-only button without aria-label ${describeEl(el)}`);
    }
  }
  const imgs = [...document.body.querySelectorAll('img')].filter((el) => !hiddenFromAT(el));
  for (const img of imgs) if (!img.hasAttribute('alt')) problems.push(`${where}: img without alt ${img.getAttribute('src')}`);
  const svgImgs = [...document.body.querySelectorAll('svg[role="img"]')].filter((el) => !hiddenFromAT(el));
  for (const s of svgImgs) if (!s.getAttribute('aria-label') && !s.getAttribute('aria-labelledby') && !s.querySelector('title')) problems.push(`${where}: svg role=img without a name`);
  // aria-labelledby / aria-describedby must point at one element each.
  const ids = new Map<string, number>();
  for (const el of document.body.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
  for (const el of document.body.querySelectorAll('[aria-labelledby], [aria-describedby]')) {
    for (const id of `${el.getAttribute('aria-labelledby') ?? ''} ${el.getAttribute('aria-describedby') ?? ''}`.split(/\s+/).filter(Boolean)) {
      if (!ids.has(id)) problems.push(`${where}: ${describeEl(el)} points at missing id "${id}"`);
      else if (ids.get(id)! > 1) problems.push(`${where}: ${describeEl(el)} points at duplicated id "${id}"`);
    }
  }
  return { checked: controls.length + imgs.length + svgImgs.length, problems };
}

const rail = () => [...document.querySelectorAll('nav[aria-label="Main"] button')] as HTMLButtonElement[];
const click = async (b: HTMLElement) => { await act(async () => { b.click(); }); };
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { vi.advanceTimersByTime(250); }); };

describe('accessibility of the main screens', () => {
  async function auditEveryScreen(): Promise<Report & { tabs: number }> {
    const problems: string[] = [];
    let checked = 0;
    const take = (where: string) => { const r = audit(where); checked += r.checked; problems.push(...r.problems); };
    const n = rail().length;
    for (let i = 0; i < n; i++) {
      await click(rail()[i]); await settle();
      const name = `tab ${i + 1}`;
      take(name);
      // Sub-screens: the board tabs and the Nurse tools.
      for (const sel of ['[role="tablist"][aria-label="Boards"] [role="tab"]', 'nav[aria-label="Nurse tools"] button']) {
        const count = document.querySelectorAll(sel).length;
        for (let k = 1; k < count; k++) {
          await click(document.querySelectorAll(sel)[k] as HTMLElement); await settle();
          take(`${name} / ${sel.includes('Nurse') ? 'nurse' : 'board'} ${k + 1}`);
        }
      }
    }
    return { checked, problems: [...new Set(problems)], tabs: n };
  }

  it('every control on every tab, board and Nurse tool has an accessible name (English)', async () => {
    const r = await auditEveryScreen();
    console.info(`a11y (en): checked ${r.checked} controls and images across ${r.tabs} tabs and their sub-screens`);
    expect(r.tabs).toBeGreaterThanOrEqual(8);
    expect(r.checked).toBeGreaterThan(300);
    expect(r.problems).toEqual([]);
  });

  it.each(['hi', 'ta'] as const)('every control still has an accessible name with the app in %s', async (lang) => {
    await remount(lang);
    expect(document.documentElement.lang).toBe(lang);
    const r = await auditEveryScreen();
    console.info(`a11y (${lang}): checked ${r.checked} controls and images`);
    expect(r.problems).toEqual([]);
  });

  it('the HELP button is a named button with its hold hint as its description, in every language', async () => {
    const check = (word: RegExp, hold: RegExp) => {
      const help = document.querySelector('button.help-btn') as HTMLButtonElement;
      expect(help).toBeTruthy();
      const name = accessibleName(help);
      expect(name).toMatch(word);
      // Label in name: the word printed on the button is part of what is announced.
      const visible = (help.querySelector('.stack')?.firstChild?.textContent ?? '').trim();
      expect(visible).not.toBe('');
      expect(name.toLowerCase()).toContain(visible.toLowerCase());
      const hint = document.getElementById(help.getAttribute('aria-describedby') ?? '');
      expect(hint?.textContent).toMatch(hold);
    };
    check(/help/i, /hold/i);
    await remount('hi');
    check(/मदद/, /दबाएँ/);
    await remount('ta');
    check(/உதவி/, /அழுத்து/);
  });

  const openTab = async (re: RegExp) => { const b = rail().find((x) => re.test(x.textContent ?? '')); expect(b, `tab ${re}`).toBeTruthy(); await click(b!); await settle(); };
  const descriptionOf = (b: Element) => (b.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');

  it('emergency tiles on Boards and Look are buttons that announce that they alert the nurse', async () => {
    let n = 0;
    for (const re of [/Boards/, /Look/]) {
      await openTab(re);
      const urgent = [...document.querySelectorAll('button.phr--urgent, button.look-tile.urgent, button.key--urgent')] as HTMLButtonElement[];
      expect(urgent.length, `urgent tiles on ${re}`).toBeGreaterThan(0);
      for (const b of urgent) {
        expect(accessibleName(b)).not.toBe('');
        expect(descriptionOf(b), accessibleName(b)).toMatch(/alerts the nurse/i);
        n++;
      }
      // Tiles that do not raise the alarm do not say they do.
      for (const b of document.querySelectorAll('button.phr:not(.phr--urgent), button.look-tile:not(.urgent)')) expect(descriptionOf(b)).not.toMatch(/nurse/i);
    }
    console.info(`a11y: ${n} emergency tiles checked`);
    expect(n).toBeGreaterThanOrEqual(3);
  });

  it('the alarm is a modal alert dialog that announces the message itself', async () => {
    await openTab(/Boards/);
    const nurse = document.querySelector('button.phr--urgent') as HTMLButtonElement;
    await click(nurse);
    const dlg = document.querySelector('[role="alertdialog"]');
    expect(dlg).toBeTruthy();
    expect(dlg!.getAttribute('aria-modal')).toBe('true');
    expect(accessibleName(dlg!)).not.toBe('');
    expect(descriptionOf(dlg!)).toBe(accessibleName(nurse));
    expect(audit('alarm').problems).toEqual([]);
  });
});
