import AsyncStorage from '@react-native-async-storage/async-storage';
import { getGenericPassword, resetGenericPassword, setGenericPassword } from 'react-native-keychain';
import { clearStoredSessionToken, getStoredSessionToken, setStoredSessionToken } from './sessionStorage';

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'device-only' },
  getGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
}));

const legacyKey = 'belizemap:profile-session-token';
let secureToken: string | null;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  secureToken = null;
  jest.mocked(getGenericPassword).mockImplementation(async () =>
    secureToken ? { username: 'BelizeMap', password: secureToken, service: 'fixture', storage: 'keychain' } : false);
  jest.mocked(setGenericPassword).mockImplementation(async (_user, token) => {
    secureToken = token;
    return { service: 'fixture', storage: 'keychain' };
  });
  jest.mocked(resetGenericPassword).mockImplementation(async () => {
    secureToken = null;
    return true;
  });
});

it('migrates a legacy token once the protected copy is stored', async () => {
  await AsyncStorage.setItem(legacyKey, 'legacy-fixture');
  await expect(getStoredSessionToken()).resolves.toBe('legacy-fixture');
  expect(secureToken).toBe('legacy-fixture');
  await expect(AsyncStorage.getItem(legacyKey)).resolves.toBeNull();
});

it('retains the legacy credential if the device rejects the migration', async () => {
  await AsyncStorage.setItem(legacyKey, 'legacy-fixture');
  jest.mocked(setGenericPassword).mockResolvedValueOnce(false);
  await expect(getStoredSessionToken()).rejects.toThrow();
  await expect(AsyncStorage.getItem(legacyKey)).resolves.toBe('legacy-fixture');
});

it('serializes an expired-session clear ahead of a new login', async () => {
  await setStoredSessionToken('expired-fixture');
  await Promise.all([clearStoredSessionToken(), setStoredSessionToken('new-fixture')]);
  await expect(getStoredSessionToken()).resolves.toBe('new-fixture');
});
