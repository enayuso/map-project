/**
 * Root-level dropdowns share the app's native window so search can keep its
 * text field focused. OverlayHost presents them above the map.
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
