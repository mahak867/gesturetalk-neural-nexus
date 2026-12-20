// Translation completeness: every {en, hi, ta} string in the app has a real Hindi and Tamil
// version, and no English text sits inside an element marked as Hindi or Tamil.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import * as vocab from '../app/lib/vocab';
import * as attentionCheck from '../app/lib/attentionCheck';
import * as builtinSigns from '../app/lib/builtinSigns';
import * as handoff from '../app/lib/handoff';
import * as phrasebook from '../app/lib/phrasebook';
import * as profiles from '../app/lib/profiles';
import * as replies from '../app/lib/replies';
import * as speech from '../app/lib/speech';
import * as watchdog from '../app/lib/watchdog';
import * as regions from '../app/lib/bodymap/regions';
import { fatigueReasons, type FatigueSignal } from '../app/lib/fatigue';

const APP = join(__dirname, '..', 'app');
const DEVANAGARI = /[\u0900-\u097F]/;
const TAMIL = /[\u0B80-\u0BFF]/;
/** Text that is the same in every language: proper names, clinical test letters, numbers and symbols. */
const SAME_EVERYWHERE = /^(GestureTalk|[A-Z](-[A-Z])*|[\d\s\p{P}\p{S}]*)$/u;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

const SOURCES = files(APP).map((f) => ({
  name: relative(APP, f),
  src: ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS),
}));

function walk(node: ts.Node, fn: (n: ts.Node) => void) {
  fn(node);
  ts.forEachChild(node, (c) => walk(c, fn));
}

/** The literal text of a string-like expression, or null when it is computed. Template holes count as "x". */
function literal(e: ts.Expression): string | null {
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map((s) => 'x' + s.literal.text).join('');
  return null;
}
const stringLike = (e: ts.Expression) => literal(e) !== null;

/** Problems with one translation set, or [] when it is complete. */
function check(en: string, hi: string | undefined, ta: string | undefined): string[] {
  const bad: string[] = [];
  const same = SAME_EVERYWHERE.test(en.trim());
  for (const [k, v, script] of [['hi', hi, DEVANAGARI], ['ta', ta, TAMIL]] as const) {
    if (v === undefined) bad.push(`${k} missing`);
    else if (!v.trim()) bad.push(`${k} empty`);
    else if (!same && v.trim() === en.trim()) bad.push(`${k} same as en`);
    else if (!same && /[A-Za-z]{3}/.test(en) && !script.test(v)) bad.push(`${k} not in ${k === 'hi' ? 'Devanagari' : 'Tamil'} script`);
  }
  return bad;
}

interface Found { where: string; en: string; problems: string[] }

/** Every object literal in the source with a string `en` key. */
function sourceTexts(): Found[] {
  const out: Found[] = [];
  for (const { name, src } of SOURCES) {
    walk(src, (n) => {
      if (!ts.isObjectLiteralExpression(n)) return;
      const props = new Map<string, ts.Expression>();
      for (const p of n.properties) {
        if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) props.set(p.name.text, p.initializer);
      }
      const en = props.get('en');
      if (!en || !stringLike(en)) return;
      const val = (k: string) => {
        const e = props.get(k);
        if (!e) return undefined;
        return literal(e) ?? '(computed)';
      };
      const line = src.getLineAndCharacterOfPosition(n.getStart()).line + 1;
      out.push({ where: `${name}:${line}`, en: literal(en)!, problems: check(literal(en)!, val('hi'), val('ta')) });
    });
  }
  return out;
}

/** Every {en,...} object reachable from the exports of the modules that build phrases with helpers. */
function runtimeTexts(): Found[] {
  const mods = { vocab, attentionCheck, builtinSigns, handoff, phrasebook, profiles, replies, speech, watchdog, regions };
  const out: Found[] = [];
  const seen = new Set<unknown>();
  const visit = (v: unknown, path: string, depth: number) => {
    if (!v || typeof v !== 'object' || seen.has(v) || depth > 8) return;
    seen.add(v);
    const o = v as Record<string, unknown>;
    if (typeof o.en === 'string') {
      out.push({ where: path, en: o.en, problems: check(o.en, o.hi as string | undefined, o.ta as string | undefined) });
      return;
    }
    for (const [k, c] of Object.entries(o)) visit(c, `${path}.${k}`, depth + 1);
  };
  for (const [m, exp] of Object.entries(mods)) for (const [k, v] of Object.entries(exp)) visit(v, `${m}.${k}`, 0);
  return out;
}

/** English words written straight into an element marked lang={hi or ta} (or a variable language). */
function englishInLocalisedElements(): string[] {
  const out: string[] = [];
  for (const { name, src } of SOURCES) {
    walk(src, (n) => {
      if (!ts.isJsxElement(n)) return;
      const attr = n.openingElement.attributes.properties.find(
        (a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === 'lang',
      );
      if (!attr?.initializer) return;
      if (ts.isStringLiteral(attr.initializer) && /^en/.test(attr.initializer.text)) return;
      const scan = (c: ts.Node) => {
        // A child that sets its own language answers for itself.
        if (ts.isJsxElement(c) && c !== n && c.openingElement.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === 'lang')) return;
        if (ts.isJsxText(c) && /[A-Za-z]{2,}/.test(c.text)) {
          out.push(`${name}:${src.getLineAndCharacterOfPosition(c.getStart()).line + 1} "${c.text.trim()}"`);
        }
        ts.forEachChild(c, scan);
      };
      ts.forEachChild(n, scan);
    });
  }
  return out;
}

/** Carer banners that switch language with the app: no English may be written straight into their markup. */
const FULLY_LOCALISED = ['components/FatigueBanner.tsx', 'components/WatchdogBanner.tsx', 'components/PhraseBoard.tsx', 'components/LookHalves.tsx'];

function englishJsxText(file: string): string[] {
  const s = SOURCES.find((x) => x.name === file);
  if (!s) return [`${file} not found`];
  const out: string[] = [];
  walk(s.src, (n) => {
    if (ts.isJsxText(n) && /[A-Za-z]{2,}/.test(n.text)) out.push(`${file}:${s.src.getLineAndCharacterOfPosition(n.getStart()).line + 1} "${n.text.trim()}"`);
  });
  return out;
}

describe('translations', () => {
  it('finds the translation sets (sanity check on the scanner)', () => {
    expect(sourceTexts().length).toBeGreaterThan(150);
    expect(runtimeTexts().length).toBeGreaterThan(80);
  });

  it('every {en} string in the source has a Hindi and a Tamil version', () => {
    const bad = sourceTexts().filter((f) => f.problems.length).map((f) => `${f.where} "${f.en}": ${f.problems.join(', ')}`);
    expect(bad).toEqual([]);
  });

  it('every phrase built at run time (boards, signs, replies, checks) is translated', () => {
    const bad = runtimeTexts().filter((f) => f.problems.length).map((f) => `${f.where} "${f.en}": ${f.problems.join(', ')}`);
    expect(bad).toEqual([]);
  });

  it('no English text is written inside an element marked as Hindi or Tamil', () => {
    expect(englishInLocalisedElements()).toEqual([]);
  });

  it('carer banners and patient boards have no English written into their markup', () => {
    expect(FULLY_LOCALISED.flatMap(englishJsxText)).toEqual([]);
  });

  it('fatigue reasons read in Hindi and Tamil, with the numbers kept', () => {
    const worse = (baseline: number, recent: number): FatigueSignal => ({ baseline, recent, nBase: 9, nRecent: 9, worse: true });
    const r = { gazeError: worse(0.04, 0.08), chooseMs: worse(900, 1600), signMisses: worse(0.1, 0.4), signRatio: worse(0.5, 0.8) };
    expect(fatigueReasons(r, 'en')[0]).toBe('Eye pointing is less accurate (off by 8% of the screen, was 4%)');
    for (const [l, script] of [['hi', DEVANAGARI], ['ta', TAMIL]] as const) {
      const t = fatigueReasons(r, l);
      expect(t).toHaveLength(4);
      for (const x of t) expect(x).toMatch(script);
      expect(t[1]).toContain('1.6');
      expect(t[2]).toContain('40%');
    }
  });

  it('pick falls back to English only when a translation is missing', () => {
    expect(vocab.pick('ta', { en: 'Yes', hi: 'हाँ', ta: 'ஆம்' })).toBe('ஆம்');
    expect(vocab.pick('hi', { en: 'Yes' })).toBe('Yes');
  });
});
