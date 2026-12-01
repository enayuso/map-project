import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ThemeProvider } from '../theme/ThemeContext';
import MapStylePanel from './MapStylePanel';

jest.mock('./MoreMenu', () => ({ children }: { children?: React.ReactNode }) => children);

it('allows direct theme selection and shows map types only when satellite is available', async () => {
  const read = jest.spyOn(AsyncStorage, 'getItem').mockResolvedValue('light');
  const write = jest.spyOn(AsyncStorage, 'setItem').mockResolvedValue();
  const onChangeSatellite = jest.fn();
  let view: ReactTestRenderer | undefined;

  function render(satelliteAvailable: boolean) {
    return (
      <ThemeProvider>
        <MapStylePanel visible onClose={() => {}} satelliteAvailable={satelliteAvailable}
          satellite={false} onChangeSatellite={onChangeSatellite} />
      </ThemeProvider>
    );
  }

  const option = (label: string) => view?.root.findAllByProps({ accessibilityLabel: label, accessibilityRole: 'radio' })
    .find(button => typeof button.props.onPress === 'function');

  try {
    await act(async () => { view = create(render(true)); });
    expect(option('Light')?.props.accessibilityState.checked).toBe(true);
    await act(async () => { option('Dark')?.props.onPress(); });
    expect(option('Dark')?.props.accessibilityState.checked).toBe(true);
    expect(write).toHaveBeenCalledWith('belizemap:appearance', 'dark');
    await act(async () => { option('Satellite')?.props.onPress(); });
    expect(onChangeSatellite).toHaveBeenCalledWith(true);
    await act(async () => { view?.update(render(false)); });
    expect(option('Satellite')).toBeUndefined();
    expect(option('Dark')?.props.accessibilityState.checked).toBe(true);
  } finally {
    await act(async () => view?.unmount());
    read.mockRestore();
    write.mockRestore();
  }
});
