import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { resetHomeWork, setHome, setWork, useHomeWork, type HomeWork } from './homeWork';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(() => Promise.resolve(null)), setItem: jest.fn(() => Promise.resolve()) },
}));

const place = (id: string) => ({ id, name: id, subtitle: '', lat: 17.5, lon: -88.2, kind: 'poi' as const });

function mount() {
  let latest: HomeWork = { home: null, work: null };
  function Probe() {
    latest = useHomeWork();
    return null;
  }
  let r: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    r = ReactTestRenderer.create(<Probe />);
  });
  return { get: () => latest, unmount: () => act(() => r.unmount()) };
}

beforeEach(() => resetHomeWork());

describe('homeWork store', () => {
  it('starts empty and updates every subscriber when home or work changes', async () => {
    const a = mount();
    const b = mount();
    expect(a.get()).toEqual({ home: null, work: null });
    await act(async () => {
      setHome(place('h'));
      setWork(place('w'));
    });
    expect(a.get().home?.id).toBe('h');
    expect(b.get().work?.id).toBe('w');
    await act(async () => setHome(null));
    expect(b.get().home).toBeNull();
    expect(b.get().work?.id).toBe('w'); // clearing home leaves work alone
    a.unmount();
    b.unmount();
  });
});
