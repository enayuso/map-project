/** Whether the first-run tour has been completed. Failure-tolerant: if storage is unreadable we do not nag. */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'belizemap:onboarding-seen';

export async function hasSeenOnboarding(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    return true;
  }
}

export async function markOnboardingSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, '1');
  } catch {}
}
