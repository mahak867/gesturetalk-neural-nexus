import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BodyMap } from '../app/components/BodyMap';
import { H, REGION_SHAPE, SHAPES, W } from '../app/lib/bodymap/paths';
import { bodyPainSentence, isRegionId, REGION_BY_ID, REGIONS, regionLabel, type RegionId } from '../app/lib/bodymap/regions';

const LANGS = ['en', 'ta', 'hi'] as const;

describe('body map regions', () => {
  it('has unique ids', () => {
    const ids = REGIONS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('labels and phrases every region in English, Tamil and Hindi', () => {
    for (const r of REGIONS) {
      for (const l of LANGS) {
        expect(r.label[l], `${r.id} ${l}`).toMatch(/\S/);
        expect(r.phrase[l], `${r.id} ${l}`).toMatch(/\S/);
        expect(r.label[l]).not.toMatch(/[{}]/);
        expect(r.phrase[l]).not.toMatch(/[{}]/);
      }
      expect(r.label.ta).toMatch(/[\u0B80-\u0BFF]/);
      expect(r.label.hi).toMatch(/[\u0900-\u097F]/);
    }
  });

  it('covers the requested front and back regions', () => {
    const front = ['head', 'neck', 'chest-r', 'shoulder-l', 'upper-arm-r', 'forearm-l', 'hand-r', 'abdomen', 'side-l', 'hip-r', 'thigh-l', 'knee-r', 'shin-l', 'foot-r'];
    const back = ['head-back', 'upper-back', 'shoulder-blade-r', 'upper-arm-back-l', 'forearm-back-r', 'mid-back-l', 'lower-back', 'buttock-r', 'thigh-back-l', 'calf-r', 'heel-l'];
    for (const id of front) expect(REGION_BY_ID[id as RegionId]?.view, id).toBe('front');
    for (const id of back) expect(REGION_BY_ID[id as RegionId]?.view, id).toBe('back');
  });

  it('gives every region exactly one shape, in its own view, inside the figure', () => {
    for (const r of REGIONS) {
      const s = REGION_SHAPE[r.id];
      expect(s, r.id).toBeDefined();
      expect(s.d).toMatch(/^M[\d.\s-]+[CLZ]/);
      expect(SHAPES[r.view].regions).toContain(s);
      const [x, y, w, h] = s.box;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(W);
      expect(y + h).toBeLessThanOrEqual(H);
    }
    const shaped = [...SHAPES.front.regions, ...SHAPES.back.regions].map((s) => s.id);
    expect(shaped.sort()).toEqual(REGIONS.map((r) => r.id).sort());
  });

  it('draws the abdomen as 8 segments (one region)', () => {
    expect(REGION_SHAPE.abdomen.d.match(/M/g)?.length).toBe(8);
  });

  it('mirrors right and left so the figure is symmetric', () => {
    for (const r of REGIONS.filter((x) => x.side === 'r')) {
      const other = REGION_SHAPE[r.id.replace(/-r$/, '-l') as RegionId];
      const [x, y, w, h] = REGION_SHAPE[r.id].box;
      expect(other.box[1]).toBeCloseTo(y, 5);
      expect(other.box[3]).toBeCloseTo(h, 5);
      expect(other.box[0]).toBeCloseTo(W - x - w, 5);
    }
  });

  it('puts the patient’s right on the viewer’s left on the front and on the viewer’s right on the back', () => {
    expect(REGION_SHAPE['hand-r'].box[0]).toBeLessThan(W / 2);
    expect(REGION_SHAPE['heel-r'].box[0]).toBeGreaterThan(W / 2);
  });

  it('keeps the path data light', () => {
    const all = [...SHAPES.front.regions, ...SHAPES.back.regions];
    const bytes = all.reduce((n, s) => n + s.d.length + s.strands.length, 0) + SHAPES.front.plain.length + SHAPES.back.plain.length + SHAPES.front.details.length + SHAPES.back.details.length;
    expect(bytes).toBeLessThan(60_000);
  });

  it('builds a spoken sentence with the region', () => {
    expect(bodyPainSentence('en', 8, 'lower-back')).toEqual({ text: 'I have very bad pain in my lower back (8/10)', urgent: true });
    expect(bodyPainSentence('en', 7, 'lower-back').text).toBe('I have bad pain in my lower back (7/10)');
    expect(bodyPainSentence('ta', 3, 'lower-back').text).toContain('என் கீழ் முதுகில்');
    expect(bodyPainSentence('hi', 3, 'knee-l').text).toContain('मेरे बाएँ घुटने में');
    expect(bodyPainSentence('en', 0, 'heel-r').text).toBe('I have no pain in my right heel (0/10)');
    expect(isRegionId('chest-l')).toBe(true);
    expect(isRegionId('wing')).toBe(false);
    expect(regionLabel('thigh-r', 'en')).toBe('Right thigh');
  });
});

describe('BodyMap render', () => {
  it('renders every region as a labelled, scannable button', () => {
    const html = renderToStaticMarkup(createElement(BodyMap, { lang: 'ta', onSelect: () => {}, selected: ['lower-back'], previous: ['thigh-r'] }));
    expect(html.match(/role="button"/g)?.length).toBe(REGIONS.length);
    expect(html.match(/data-scan=""/g)?.length).toBe(REGIONS.length);
    expect(html).toContain(`aria-label="${REGION_BY_ID['lower-back'].label.ta}"`);
    expect(html).toMatch(/data-region="lower-back"[^>]*class="[^"]*bm-r--sel/);
    expect(html).toMatch(/data-region="thigh-r"[^>]*class="[^"]*bm-r--prev/);
    // Leader-line label in Tamil with English beneath.
    expect(html).toContain('கீழ் முதுகு');
    expect(html).toContain('Lower back');
    expect(html).not.toContain('<img');
  });

  it('renders one view when asked', () => {
    const html = renderToStaticMarkup(createElement(BodyMap, { side: 'back', lang: 'en', onSelect: () => {} }));
    expect(html.match(/<svg/g)?.length).toBe(1);
    expect(html).not.toContain('data-region="chest-r"');
    expect(html).toContain('data-region="calf-r"');
  });
});

describe('BodyMap interaction', () => {
  let host: HTMLDivElement;
  afterEach(() => {
    host?.remove();
    vi.restoreAllMocks();
  });

  function mount(onSelect: (id: RegionId) => void, extra: Record<string, unknown> = {}) {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(BodyMap, { lang: 'en', onSelect, ...extra })));
    return root;
  }

  it('selects on click, Enter and the scan click() used by gaze and the glove', () => {
    const onSelect = vi.fn();
    mount(onSelect);
    const chest = host.querySelector<SVGGElement>('[data-region="chest-l"]')!;
    act(() => chest.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    act(() => chest.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    act(() => (chest as unknown as { click: () => void }).click());
    expect(onSelect.mock.calls).toEqual([['chest-l'], ['chest-l'], ['chest-l']]);
  });

  it('has one tab stop and moves between regions with arrow keys', () => {
    // jsdom has no layout: place each region at its box from the path data.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const id = (this as HTMLElement).dataset?.region as RegionId | undefined;
      const s = id && REGION_SHAPE[id];
      const off = s && REGION_BY_ID[s.id].view === 'back' ? 1000 : 0;
      const [x, y, w, h] = s ? s.box : [0, 0, 0, 0];
      return { left: x + off, top: y, width: w, height: h, right: x + off + w, bottom: y + h, x: x + off, y, toJSON() {} } as DOMRect;
    });
    mount(() => {});
    const stops = host.querySelectorAll('[data-region][tabindex="0"]');
    expect(stops.length).toBe(1);
    const head = host.querySelector<SVGGElement>('[data-region="head"]')!;
    act(() => head.focus());
    act(() => head.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect((document.activeElement as HTMLElement).dataset.region).toBe('neck');
    const neck = document.activeElement!;
    act(() => neck.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(REGION_BY_ID[(document.activeElement as HTMLElement).dataset.region as RegionId].view).toBe('front');
  });

  it('in a narrow box shows one view at a time with a flip button', () => {
    let cb: ((e: { contentRect: { width: number } }[]) => void) | undefined;
    vi.stubGlobal('ResizeObserver', class { constructor(f: typeof cb) { cb = f; } observe() {} disconnect() {} });
    mount(() => {}, { selected: [] });
    expect(host.querySelectorAll('svg.bm-svg').length).toBe(2);
    act(() => cb!([{ contentRect: { width: 360 } }]));
    expect(host.querySelectorAll('svg.bm-svg').length).toBe(1);
    expect(host.querySelector('[data-region="chest-r"]')).not.toBeNull();
    const flip = host.querySelector<HTMLButtonElement>('.bm-flip')!;
    expect(flip.getAttribute('aria-label')).toBe('Show back');
    expect(flip.hasAttribute('data-scan')).toBe(true);
    act(() => flip.click());
    expect(host.querySelector('[data-region="chest-r"]')).toBeNull();
    expect(host.querySelector('[data-region="lower-back"]')).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('with dwell on, a held press selects after the dwell time and a plain tap does not', () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    mount(onSelect, { dwellMs: 800 });
    const knee = host.querySelector<SVGGElement>('[data-region="knee-r"]')!;
    const ev = (type: string) => Object.assign(new MouseEvent(type, { bubbles: true }), { pointerId: 1 });
    act(() => knee.dispatchEvent(ev('pointerdown')));
    act(() => { vi.advanceTimersByTime(400); });
    act(() => knee.dispatchEvent(ev('pointerup')));
    act(() => knee.dispatchEvent(ev('click')));
    expect(onSelect).not.toHaveBeenCalled();
    act(() => knee.dispatchEvent(ev('pointerdown')));
    act(() => { vi.advanceTimersByTime(850); });
    expect(onSelect).toHaveBeenCalledWith('knee-r');
    vi.useRealTimers();
  });
});
