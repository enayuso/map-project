/**
 * Saved Home / Work — two named slots (not the same as favorites: one tap
 * from the empty search box or any directions field, like Kakao/Naver's
 * 집/회사 shortcuts and Google's Home/Work). Local only (AsyncStorage), held
 * in a small shared store so SearchBox and PlaceCard — both mounted in
 * several places — stay in sync without prop-drilling through App.tsx.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SearchResult } from '../search/api';

const KEY = 'belizemap:home-work';

export type HomeWork = { home: SearchResult | null; work: SearchResult | null };

let state: HomeWork = { home: null, work: null };
let loaded = false;
const listeners = new Set<() => void>();

function emit(next: HomeWork) {
  state = next;
  listeners.forEach(l => l());
  AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    state = { home: p?.home ?? null, work: p?.work ?? null };
    listeners.forEach(l => l());
  } catch {
    // corrupt storage: start empty
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  void load();
  return () => {
    listeners.delete(l);
  };
}

export function setHome(place: SearchResult | null) {
  emit({ ...state, home: place });
}

export function setWork(place: SearchResult | null) {
  emit({ ...state, work: place });
}

export function useHomeWork(): HomeWork {
  return useSyncExternalStore(subscribe, () => state);
}

/** Test-only. */
export function resetHomeWork() {
  state = { home: null, work: null };
  loaded = false;
  listeners.clear();
}
