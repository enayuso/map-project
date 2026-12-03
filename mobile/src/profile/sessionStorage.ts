import AsyncStorage from '@react-native-async-storage/async-storage';
import { ACCESSIBLE, getGenericPassword, resetGenericPassword, setGenericPassword } from 'react-native-keychain';

const SERVICE = 'org.belizemap.profile-session';
const LEGACY_KEY = 'belizemap:profile-session-token';
let previousWrite = Promise.resolve();

// An expired-session cleanup and a new login may overlap while native writes complete.
function changeStoredSession<T>(change: () => Promise<T>): Promise<T> {
  const pending = previousWrite.then(change);
  previousWrite = pending.then(() => undefined, () => undefined);
  return pending;
}

async function writeToken(token: string): Promise<void> {
  const saved = await setGenericPassword('BelizeMap', token, {
    service: SERVICE,
    accessible: ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  if (!saved) throw new Error('Could not save the session.');
  await AsyncStorage.removeItem(LEGACY_KEY);
}

export function getStoredSessionToken(): Promise<string | null> {
  return changeStoredSession(async () => {
    const credentials = await getGenericPassword({ service: SERVICE });
    if (credentials) return credentials.password;
    const legacy = await AsyncStorage.getItem(LEGACY_KEY);
    if (legacy) await writeToken(legacy);
    return legacy;
  });
}

export function setStoredSessionToken(token: string): Promise<void> {
  return changeStoredSession(() => writeToken(token));
}

export function clearStoredSessionToken(): Promise<void> {
  return changeStoredSession(async () => {
    await AsyncStorage.removeItem(LEGACY_KEY);
    await resetGenericPassword({ service: SERVICE });
  });
}
