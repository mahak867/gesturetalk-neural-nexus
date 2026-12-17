import { otherLangs, translations } from '../app/lib/phrasebook';

describe('phrasebook', () => {
  it('finds a board phrase from any of its languages', () => {
    expect(translations('I want water')?.ta).toBe('எனக்குத் தண்ணீர் வேண்டும்');
    expect(translations('मुझे पानी चाहिए')?.en).toBe('I want water');
    expect(translations('  yes ')?.hi).toBe('हाँ');
  });
  it('returns nothing for words it does not know, rather than guessing', () => {
    expect(translations('my daughter Meena')).toBeNull();
    expect(otherLangs('my daughter Meena', 'en')).toEqual([]);
  });
  it('lists the other two languages, Tamil first', () => {
    expect(otherLangs('I need water', 'en').map((x) => x.lang)).toEqual(['ta', 'hi']);
    expect(otherLangs('தண்ணீர் வேண்டும்', 'ta').map((x) => x.lang)).toEqual(['hi', 'en']);
  });
});
