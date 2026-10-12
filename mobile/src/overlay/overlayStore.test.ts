import { clearOverlay, dismissTopOverlay, getOverlaySnapshot, resetOverlays, setOverlay, subscribeOverlays } from './overlayStore';

beforeEach(() => resetOverlays());

describe('overlayStore', () => {
  it('tracks overlays and notifies subscribers', () => {
    const seen: number[] = [];
    subscribeOverlays(() => seen.push(getOverlaySnapshot().length));
    setOverlay('a', null, () => {});
    setOverlay('b', null, () => {});
    clearOverlay('a');
    expect(seen).toEqual([1, 2, 1]);
  });

  it('dismisses the most recent overlay first and reports whether one existed', () => {
    const closed: string[] = [];
    setOverlay('a', null, () => closed.push('a'));
    setOverlay('b', null, () => closed.push('b'));
    expect(dismissTopOverlay()).toBe(true);
    expect(closed).toEqual(['b']);
    clearOverlay('b');
    clearOverlay('a');
    expect(dismissTopOverlay()).toBe(false);
  });

  it('replacing an id keeps one entry', () => {
    setOverlay('a', 1, () => {});
    setOverlay('a', 2, () => {});
    expect(getOverlaySnapshot()).toHaveLength(1);
  });
});
