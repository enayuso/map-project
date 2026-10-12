import { INSTALL_TTS_DATA_ACTION, shouldShowVoiceNotice } from './voiceNotice';

jest.mock('@react-native-async-storage/async-storage', () => {
  const store: Record<string, string> = {};
  return {
    __esModule: true,
    default: {
      getItem: jest.fn((k: string) => Promise.resolve(store[k] ?? null)),
      setItem: jest.fn((k: string, v: string) => {
        store[k] = v;
        return Promise.resolve();
      }),
    },
  };
});

describe('voice notice', () => {
  it('shows once per language, remembers it, and always shows when forced', async () => {
    expect(await shouldShowVoiceNotice('es')).toBe(true);
    expect(await shouldShowVoiceNotice('es')).toBe(false);
    expect(await shouldShowVoiceNotice('en')).toBe(true); // separate language, separate notice
    expect(await shouldShowVoiceNotice('es', true)).toBe(true);
  });

  it('uses the platform constant for the Android voice-data installer', () => {
    expect(INSTALL_TTS_DATA_ACTION).toBe('android.speech.tts.engine.INSTALL_TTS_DATA');
  });
});
