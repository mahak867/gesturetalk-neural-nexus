import { appKeys, clearPatientData, CLEARED_ITEMS, confirmMatches } from '../app/lib/privacy';
import { load, save } from '../app/lib/storage';
import { WARD_LOG_KEY } from '../app/lib/wardLog';

describe('clear all patient data', () => {
  it('needs the typed word', () => {
    expect(confirmMatches('delete ')).toBe(true);
    expect(confirmMatches('DELETE')).toBe(true);
    expect(confirmMatches('DEL')).toBe(false);
    expect(confirmMatches('')).toBe(false);
  });

  it('lists the ward log and calibration among what it deletes', () => {
    const keys = CLEARED_ITEMS.map((x) => x.key);
    expect(keys).toContain(WARD_LOG_KEY);
    expect(keys).toContain('gt.conformalTrials');
    expect(keys).toContain('gt.gazeModel.v3');
    expect(keys).toContain('gt.profiles');
    expect(keys).toContain('gt.history');
  });

  it('removes every GestureTalk key, keeps other sites’ keys, and blocks writes until reload', () => {
    localStorage.clear();
    ['gt.profiles', 'gt.history', 'gt.signLog', WARD_LOG_KEY, 'gt.conformalTrials', 'gt.gazeModel.v3', 'gt.settings', 'gt.someFutureKey'].forEach((k) => localStorage.setItem(k, '1'));
    localStorage.setItem('other.app', 'keep');
    const removed = clearPatientData();
    expect(removed).toHaveLength(8);
    expect(appKeys(localStorage)).toEqual([]);
    expect(localStorage.getItem('other.app')).toBe('keep');
    // A provider still holding data in memory cannot write it back.
    save('gt.history', [{ text: 'x', at: 1 }]);
    expect(load('gt.history', null)).toBeNull();
  });
});
