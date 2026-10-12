/**
 * "I parked here": one remembered spot, persisted locally (Kakao Map and Naver Map both have a
 * parked-car marker). Single value — saving again replaces it, because nobody has two cars parked
 * "the" spot they're looking for.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'belizemap:parked-car';

export type ParkedSpot = { lat: number; lon: number; savedAt: number };

export function isParkedSpot(v: unknown): v is ParkedSpot {
  const s = v as ParkedSpot;
  return (
    !!s &&
    typeof s.lat === 'number' &&
    typeof s.lon === 'number' &&
    typeof s.savedAt === 'number' &&
    Math.abs(s.lat) <= 90 &&
    Math.abs(s.lon) <= 180
  );
}

export async function loadParkedSpot(): Promise<ParkedSpot | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isParkedSpot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveParkedSpot(spot: ParkedSpot): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(spot));
  } catch {
    // best-effort; the in-memory copy still works this session
  }
}

export async function clearParkedSpot(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {}
}

/** "5 min ago", "2 h ago", "3 days ago" as an English template key + count (translated by the caller). */
export function parkedAge(savedAt: number, nowMs: number): { key: 'min' | 'hour' | 'day'; n: number } {
  const mins = Math.max(0, Math.round((nowMs - savedAt) / 60000));
  if (mins < 60) return { key: 'min', n: Math.max(1, mins) };
  const hours = Math.round(mins / 60);
  if (hours < 48) return { key: 'hour', n: hours };
  return { key: 'day', n: Math.round(hours / 24) };
}
