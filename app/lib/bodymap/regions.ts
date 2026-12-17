// Body-map regions for the pain board: ids, labels and the sentence fragments spoken
// when the patient picks a region.
//
// "Right" and "left" are always the PATIENT's right and left. On the front view the
// patient's right is on the viewer's left; on the back view it is on the viewer's right.
//
// NATIVE-SPEAKER CHECK NEEDED: the Tamil (ta) and Hindi (hi) labels and phrases below
// were written for this prototype and have not yet been reviewed by native speakers.
// Please have a Tamil- and a Hindi-speaking nurse confirm the anatomical words and the
// grammar (Hindi gender agreement, Tamil locative endings) before clinical use.

import { PAIN_LEVELS, type Lang } from '../vocab';

export type View = 'front' | 'back';
export type Side = 'r' | 'l';

export const FRONT_SINGLE = ['head', 'neck', 'abdomen'] as const;
export const FRONT_SIDED = ['shoulder', 'chest', 'upper-arm', 'forearm', 'hand', 'side', 'hip', 'thigh', 'knee', 'shin', 'foot'] as const;
export const BACK_SINGLE = ['head-back', 'upper-back', 'lower-back'] as const;
export const BACK_SIDED = ['shoulder-back', 'shoulder-blade', 'upper-arm-back', 'forearm-back', 'mid-back', 'buttock', 'thigh-back', 'calf', 'heel'] as const;

type Sided<T extends string> = `${T}-r` | `${T}-l`;
export type RegionBase = (typeof FRONT_SINGLE)[number] | (typeof FRONT_SIDED)[number] | (typeof BACK_SINGLE)[number] | (typeof BACK_SIDED)[number];
export type RegionId =
  | (typeof FRONT_SINGLE)[number]
  | Sided<(typeof FRONT_SIDED)[number]>
  | (typeof BACK_SINGLE)[number]
  | Sided<(typeof BACK_SIDED)[number]>;

export type Text = Record<Lang, string>;

export interface Region {
  id: RegionId;
  base: RegionBase;
  view: View;
  side?: Side;
  /** Short label shown on the map and used as the aria-label. */
  label: Text;
  /** Fragment for a sentence: en "my lower back", ta "என் கீழ் முதுகில்", hi "मेरी कमर में". */
  phrase: Text;
}

/*
 * Templates. Tokens:
 *   en: {S} Right/Left, {s} right/left
 *   ta: {S} வலது/இடது
 *   hi: {Sm} दायाँ/बायाँ (masc. direct), {Smo} दाएँ/बाएँ (masc. oblique), {Sf} दाईं/बाईं (fem.)
 */
interface Def { en: string; ta: string; hi: string; enP: string; taP: string; hiP: string }

const DEFS: Record<RegionBase, Def> = {
  // ---- front
  head: { en: 'Head / face', ta: 'தலை / முகம்', hi: 'सिर / चेहरा', enP: 'my head', taP: 'என் தலையில்', hiP: 'मेरे सिर में' },
  neck: { en: 'Neck / throat', ta: 'கழுத்து / தொண்டை', hi: 'गर्दन / गला', enP: 'my neck', taP: 'என் கழுத்தில்', hiP: 'मेरी गर्दन में' },
  abdomen: { en: 'Stomach', ta: 'வயிறு', hi: 'पेट', enP: 'my stomach', taP: 'என் வயிற்றில்', hiP: 'मेरे पेट में' },
  shoulder: { en: '{S} shoulder', ta: '{S} தோள்', hi: '{Sm} कंधा', enP: 'my {s} shoulder', taP: 'என் {S} தோளில்', hiP: 'मेरे {Smo} कंधे में' },
  chest: { en: '{S} chest', ta: '{S} நெஞ்சு', hi: '{Sf} छाती', enP: 'the {s} side of my chest', taP: 'என் நெஞ்சின் {S} பக்கத்தில்', hiP: 'मेरी छाती में {Sf} तरफ़' },
  'upper-arm': { en: '{S} upper arm', ta: '{S} மேல் கை', hi: '{Sf} बाँह (ऊपर)', enP: 'my {s} upper arm', taP: 'என் {S} மேல் கையில்', hiP: 'मेरी {Sf} बाँह के ऊपरी हिस्से में' },
  forearm: { en: '{S} forearm', ta: '{S} முன்கை', hi: '{Sf} कलाई से कोहनी तक', enP: 'my {s} forearm', taP: 'என் {S} முன்கையில்', hiP: 'मेरी {Sf} बाँह के निचले हिस्से में' },
  hand: { en: '{S} hand', ta: '{S} கை (உள்ளங்கை)', hi: '{Sm} हाथ', enP: 'my {s} hand', taP: 'என் {S} கையில்', hiP: 'मेरे {Smo} हाथ में' },
  side: { en: '{S} side (ribs)', ta: '{S} விலா', hi: '{Sf} पसलियाँ', enP: 'my {s} side', taP: 'என் {S} விலாவில்', hiP: 'मेरी {Sf} पसलियों में' },
  hip: { en: '{S} hip / groin', ta: '{S} இடுப்பு / தொடை இடுக்கு', hi: '{Sm} कूल्हा / जाँघ का जोड़', enP: 'my {s} hip', taP: 'என் {S} இடுப்பில்', hiP: 'मेरे {Smo} कूल्हे में' },
  thigh: { en: '{S} thigh', ta: '{S} தொடை', hi: '{Sf} जाँघ', enP: 'my {s} thigh', taP: 'என் {S} தொடையில்', hiP: 'मेरी {Sf} जाँघ में' },
  knee: { en: '{S} knee', ta: '{S} முழங்கால்', hi: '{Sm} घुटना', enP: 'my {s} knee', taP: 'என் {S} முழங்காலில்', hiP: 'मेरे {Smo} घुटने में' },
  shin: { en: '{S} shin', ta: '{S} முன்னங்கால்', hi: '{Sf} पिंडली (आगे)', enP: 'my {s} shin', taP: 'என் {S} முன்னங்காலில்', hiP: 'मेरी {Sf} टाँग के अगले हिस्से में' },
  foot: { en: '{S} foot', ta: '{S} பாதம்', hi: '{Sm} पैर (पंजा)', enP: 'my {s} foot', taP: 'என் {S} பாதத்தில்', hiP: 'मेरे {Smo} पैर में' },
  // ---- back
  'head-back': { en: 'Back of head', ta: 'பின்தலை', hi: 'सिर का पिछला हिस्सा', enP: 'the back of my head', taP: 'என் பின்தலையில்', hiP: 'मेरे सिर के पिछले हिस्से में' },
  'upper-back': { en: 'Neck & upper back', ta: 'பின்கழுத்து / மேல் முதுகு', hi: 'गर्दन का पिछला हिस्सा / ऊपरी पीठ', enP: 'my neck and upper back', taP: 'என் மேல் முதுகில்', hiP: 'मेरी ऊपरी पीठ में' },
  'lower-back': { en: 'Lower back', ta: 'கீழ் முதுகு', hi: 'कमर', enP: 'my lower back', taP: 'என் கீழ் முதுகில்', hiP: 'मेरी कमर में' },
  'shoulder-back': { en: 'Back of {s} shoulder', ta: '{S} தோளின் பின்புறம்', hi: '{Smo} कंधे का पिछला हिस्सा', enP: 'the back of my {s} shoulder', taP: 'என் {S} தோளின் பின்புறத்தில்', hiP: 'मेरे {Smo} कंधे के पिछले हिस्से में' },
  'shoulder-blade': { en: '{S} shoulder blade', ta: '{S} தோள்பட்டை', hi: '{Smo} कंधे की हड्डी', enP: 'my {s} shoulder blade', taP: 'என் {S} தோள்பட்டையில்', hiP: 'मेरे {Smo} कंधे की हड्डी में' },
  'upper-arm-back': { en: 'Back of {s} upper arm', ta: '{S} மேல் கையின் பின்புறம்', hi: '{Sf} बाँह का पिछला हिस्सा (ऊपर)', enP: 'the back of my {s} upper arm', taP: 'என் {S} மேல் கையின் பின்புறத்தில்', hiP: 'मेरी {Sf} बाँह के ऊपरी पिछले हिस्से में' },
  'forearm-back': { en: 'Back of {s} forearm', ta: '{S} முன்கையின் பின்புறம்', hi: '{Sf} बाँह का पिछला हिस्सा (नीचे)', enP: 'the back of my {s} forearm', taP: 'என் {S} முன்கையின் பின்புறத்தில்', hiP: 'मेरी {Sf} बाँह के निचले पिछले हिस्से में' },
  'mid-back': { en: '{S} mid back', ta: '{S} நடு முதுகு', hi: 'बीच की पीठ, {Sf} ओर', enP: 'the {s} side of my mid back', taP: 'என் நடு முதுகின் {S} பக்கத்தில்', hiP: 'मेरी बीच की पीठ में {Sf} ओर' },
  buttock: { en: '{S} buttock', ta: '{S} பிட்டம்', hi: '{Sm} नितंब', enP: 'my {s} buttock', taP: 'என் {S} பிட்டத்தில்', hiP: 'मेरे {Smo} नितंब में' },
  'thigh-back': { en: 'Back of {s} thigh', ta: '{S} தொடையின் பின்புறம்', hi: '{Sf} जाँघ का पिछला हिस्सा', enP: 'the back of my {s} thigh', taP: 'என் {S} தொடையின் பின்புறத்தில்', hiP: 'मेरी {Sf} जाँघ के पिछले हिस्से में' },
  calf: { en: '{S} calf', ta: '{S} கெண்டைக்கால்', hi: '{Sf} पिंडली', enP: 'my {s} calf', taP: 'என் {S} கெண்டைக்காலில்', hiP: 'मेरी {Sf} पिंडली में' },
  heel: { en: '{S} heel', ta: '{S} குதிகால்', hi: '{Sf} एड़ी', enP: 'my {s} heel', taP: 'என் {S} குதிகாலில்', hiP: 'मेरी {Sf} एड़ी में' },
};

const SIDE_WORDS: Record<Side, Record<string, string>> = {
  r: { S: 'Right', s: 'right', ta: 'வலது', Sm: 'दायाँ', Smo: 'दाएँ', Sf: 'दाईं' },
  l: { S: 'Left', s: 'left', ta: 'இடது', Sm: 'बायाँ', Smo: 'बाएँ', Sf: 'बाईं' },
};

function fill(tpl: string, lang: Lang, side?: Side): string {
  if (!side) return tpl;
  const w = SIDE_WORDS[side];
  return tpl.replace(/\{(Smo|Sm|Sf|S|s)\}/g, (_, k: string) => (lang === 'ta' && k === 'S' ? w.ta : w[k]));
}

function make(base: RegionBase, view: View, side?: Side): Region {
  const d = DEFS[base];
  const id = (side ? `${base}-${side}` : base) as RegionId;
  return {
    id,
    base,
    view,
    side,
    label: { en: fill(d.en, 'en', side), ta: fill(d.ta, 'ta', side), hi: fill(d.hi, 'hi', side) },
    phrase: { en: fill(d.enP, 'en', side), ta: fill(d.taP, 'ta', side), hi: fill(d.hiP, 'hi', side) },
  };
}

function build(view: View, single: readonly RegionBase[], sided: readonly RegionBase[]): Region[] {
  return [...single.map((b) => make(b, view)), ...sided.flatMap((b) => [make(b, view, 'r'), make(b, view, 'l')])];
}

export const REGIONS: Region[] = [...build('front', FRONT_SINGLE, FRONT_SIDED), ...build('back', BACK_SINGLE, BACK_SIDED)];

export const REGION_BY_ID = Object.fromEntries(REGIONS.map((r) => [r.id, r])) as Record<RegionId, Region>;

export function isRegionId(v: unknown): v is RegionId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(REGION_BY_ID, v);
}

export function regionLabel(id: RegionId, lang: Lang): string {
  return REGION_BY_ID[id].label[lang];
}

/**
 * The spoken pain sentence for a body-map region, in the same shape as vocab.painSentence
 * (level >= 6 is urgent).
 */
export function bodyPainSentence(lang: Lang, level: number, id: RegionId): { text: string; urgent: boolean } {
  // The board offers 0, 2, … 10; any other number reads as the nearest step at or below it.
  const lvl = [...PAIN_LEVELS].reverse().find((l) => l.level <= level) ?? PAIN_LEVELS[0];
  const where = REGION_BY_ID[id].phrase[lang];
  let text: string;
  if (lang === 'ta') text = level === 0 ? `${where} வலி இல்லை (0/10)` : `${where} ${lvl.text.ta} இருக்கிறது (${level}/10)`;
  else if (lang === 'hi') text = `${where} ${lvl.text.hi} है (${level}/10)`;
  else text = level === 0 ? `I have no pain in ${where} (0/10)` : `I have ${lvl.text.en} in ${where} (${level}/10)`;
  return { text, urgent: level >= 6 };
}
