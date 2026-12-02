import { NativeModules } from 'react-native';
import { endLiveActivity, syncLiveActivity } from './liveActivity';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  NativeModules: {
    LiveActivityModule: {
      startActivity: jest.fn(),
      updateActivity: jest.fn(),
      endActivity: jest.fn(),
    },
  },
}));

it('starts one ActivityKit card and clears it when an end arrives during startup', async () => {
  const native = NativeModules.LiveActivityModule;
  let finishStart!: (started: boolean) => void;
  native.startActivity.mockReturnValue(new Promise<boolean>(resolve => { finishStart = resolve; }));
  const first = { nextInstruction: 'Continue straight', distanceToManeuverKm: 0.2, etaMinutes: 6, maneuverSymbol: 'arrow.up' };
  const next = { ...first, etaMinutes: 5 };

  // A new JS process must also clear activities left by an interrupted trip.
  await endLiveActivity();
  expect(native.endActivity).toHaveBeenCalledTimes(1);
  const start = syncLiveActivity('Drive', first);
  const update = syncLiveActivity('Drive', next);
  const end = endLiveActivity();
  await Promise.resolve();
  expect(native.startActivity).toHaveBeenCalledTimes(1);
  expect(native.endActivity).toHaveBeenCalledTimes(1);

  finishStart(true);
  await Promise.all([start, update, end]);
  expect(native.startActivity).toHaveBeenCalledTimes(1);
  expect(native.updateActivity).toHaveBeenCalledWith(next);
  expect(native.endActivity).toHaveBeenCalledTimes(2);
});
