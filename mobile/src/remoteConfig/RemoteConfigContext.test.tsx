import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { RemoteConfigProvider, useRemoteConfig } from './RemoteConfigContext';

it('keeps the saved configuration when the server response has no config object', async () => {
  const saved = JSON.stringify({ features: { voiceGuidance: false } });
  const read = jest.spyOn(AsyncStorage, 'getItem').mockResolvedValue(saved);
  const write = jest.spyOn(AsyncStorage, 'setItem').mockResolvedValue();
  const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ features: { voiceGuidance: true } }),
  } as Response);
  let voiceGuidance: boolean | undefined;
  let tree: ReactTestRenderer | undefined;

  function ConfigProbe() {
    voiceGuidance = useRemoteConfig().features.voiceGuidance;
    return null;
  }

  try {
    await act(async () => {
      tree = create(<RemoteConfigProvider><ConfigProbe /></RemoteConfigProvider>);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(voiceGuidance).toBe(false);
    expect(write).not.toHaveBeenCalled();
  } finally {
    await act(async () => tree?.unmount());
    read.mockRestore();
    write.mockRestore();
    request.mockRestore();
  }
});
