/**
 * Root-level overlay slots for Android. A React Native <Modal> is a separate
 * window on Android, which steals focus and the soft keyboard from a
 * TextInput that is still underneath it — so a search dropdown rendered in a
 * Modal makes the search box untypeable. Components that need a dropdown
 * *without* a new window register it here instead; <OverlayHost/> (mounted at
 * the end of App.tsx) draws it as an ordinary absolutely-positioned view, and
 * the keyboard stays with the input. (iOS keeps the Modal — see SearchBox.)
 */
import type { ReactNode } from 'react';

type Entry = { node: ReactNode; onDismiss: () => void };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: ReadonlyArray<[string, Entry]> = [];

function emit() {
  snapshot = Array.from(entries.entries());
  listeners.forEach(l => l());
}

export function setOverlay(id: string, node: ReactNode, onDismiss: () => void): void {
  entries.set(id, { node, onDismiss });
  emit();
}

export function clearOverlay(id: string): void {
  if (entries.delete(id)) emit();
}

/** Closes the most recently registered overlay (Android Back). Returns whether one was open. */
export function dismissTopOverlay(): boolean {
  const last = Array.from(entries.values()).pop();
  if (!last) return false;
  last.onDismiss();
  return true;
}

export function subscribeOverlays(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getOverlaySnapshot(): ReadonlyArray<[string, Entry]> {
  return snapshot;
}

/** Test-only. */
export function resetOverlays(): void {
  entries.clear();
  listeners.clear();
  snapshot = [];
}
