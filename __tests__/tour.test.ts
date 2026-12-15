import { TOUR_STEPS, tourProgress, type TourState } from '../app/lib/tour';

const start: TourState = { connected: false, calibrated: false, taught: [], lastRecognised: null, spoken: [] };

describe('guided tour', () => {
  it('starts at the first step', () => {
    expect(tourProgress(start)).toBe(0);
  });

  it('advances in order as the app state changes', () => {
    expect(tourProgress({ ...start, connected: true })).toBe(1);
    expect(tourProgress({ ...start, connected: true, calibrated: true })).toBe(2);
    expect(tourProgress({ ...start, connected: true, calibrated: true, taught: ['water'] })).toBe(3);
    expect(tourProgress({ ...start, connected: true, calibrated: true, taught: ['water'], lastRecognised: 'water' })).toBe(4);
    expect(
      tourProgress({ ...start, connected: true, calibrated: true, taught: ['water'], lastRecognised: 'water', spoken: ['Water'] }),
    ).toBe(TOUR_STEPS.length);
  });

  it('does not skip ahead when a later step happens first', () => {
    expect(tourProgress({ ...start, spoken: ['Water'], taught: ['water'] })).toBe(0);
  });

  it('only counts the tour word, not other signs', () => {
    expect(tourProgress({ ...start, connected: true, calibrated: true, taught: ['yes', 'waterproof'] })).toBe(2);
  });
});
