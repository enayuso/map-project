import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { formatBelizeArrivalTime } from './arrivalTime';
import { syncNavNotification } from './androidNavNotification';
import { syncLiveActivity } from './liveActivity';
import NavigationBar from './NavigationBar';
import type { UpcomingManeuver } from './navigation';
import { useLiveActivity } from './useLiveActivity';

jest.mock('./androidNavNotification', () => ({ syncNavNotification: jest.fn(), endNavNotification: jest.fn() }));
jest.mock('./liveActivity', () => ({ syncLiveActivity: jest.fn(), endLiveActivity: jest.fn() }));

const arrival = new Date('2026-12-01T20:05:18Z');

it('formats Belize wall-clock time in both app languages, including local midnight', () => {
  expect(formatBelizeArrivalTime(arrival, 'en')).toBe('2:05 PM');
  expect(formatBelizeArrivalTime(arrival, 'es')).toBe('14:05');
  expect(formatBelizeArrivalTime(new Date('2026-12-02T06:00:00Z'), 'en')).toBe('12:00 AM');
});

it('shows the same Belize arrival in guidance and both native notification payloads', async () => {
  const expected = 'Arrive 2:05 PM (Belize time)';
  const turn: UpcomingManeuver = {
    index: 1, distanceToManeuverKm: 0.2,
    maneuver: { type: 10, instruction: 'Turn right onto Lakeview Street', distanceKm: 1, durationSec: 90, beginShapeIndex: 2 },
  };
  const remaining = { distanceKm: 2, durationMin: 5 };
  let view!: ReactTestRenderer;

  function Guidance({ arrived }: { arrived: boolean }) {
    useLiveActivity(true, arrived, turn, remaining, 'auto', arrival);
    return (
      <NavigationBar visible guidanceStatus="ready" arrived={arrived} icon={turn.maneuver.type}
        instruction={turn.maneuver.instruction} distanceToManeuverKm={turn.distanceToManeuverKm}
        remainingDistanceKm={remaining.distanceKm} remainingDurationMin={remaining.durationMin}
        arrivalTime={arrival} speedMph={null} onEnd={() => {}} />
    );
  }

  const arrivalText = () => view.root.findAllByType(Text).some(node => node.props.children === expected);
  try {
    await act(async () => { view = create(<Guidance arrived={false} />); });
    expect(arrivalText()).toBe(true);
    expect(syncLiveActivity).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ arrivalLabel: expected, etaMinutes: 5 }));
    expect(syncNavNotification).toHaveBeenLastCalledWith(expect.any(String), `${expected} · 200 m · 5 min · 2.0 km remaining`);

    await act(async () => { view.update(<Guidance arrived />); });
    expect(arrivalText()).toBe(false);
    expect(syncLiveActivity).toHaveBeenLastCalledWith(expect.any(String), expect.not.objectContaining({ arrivalLabel: expected }));
    expect(syncNavNotification).toHaveBeenLastCalledWith("You've arrived", 'Trip complete');
  } finally {
    await act(async () => view?.unmount());
  }
});
