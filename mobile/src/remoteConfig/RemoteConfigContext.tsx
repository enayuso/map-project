/**
 * Remote config provider. Order of truth on launch:
 *   1. bundled DEFAULT_CONFIG (synchronously — first render never waits),
 *   2. the last config cached in AsyncStorage (read async, applied at once),
 *   3. a fresh GET /config (short timeout; on success applied + cached).
 * Any failure leaves whatever step succeeded last in place, so the app is
 * fully usable with the backend down. See sharing/app/app_config.py for why
 * the document never contains URLs or secrets.
 */
import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SHARING_URL } from '../config';
import { mergeConfig } from './merge';
import { DEFAULT_CONFIG, type RemoteConfig } from './types';

const CACHE_KEY = 'remoteConfig.v1';
const FETCH_TIMEOUT_MS = 6000;

const RemoteConfigContext = createContext<RemoteConfig>(DEFAULT_CONFIG);

async function fetchConfig(): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${SHARING_URL}/config`, { signal: controller.signal });
    if (!res.ok) throw new Error(`config ${res.status}`);
    const body = (await res.json()) as { config?: unknown; capabilities?: unknown } | null;
    const config = body?.config;
    if (config === null || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error('Invalid remote configuration');
    }
    return { ...config, capabilities: body?.capabilities };
  } finally {
    clearTimeout(timer);
  }
}

export function RemoteConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<RemoteConfig>(DEFAULT_CONFIG);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cached = await AsyncStorage.getItem(CACHE_KEY);
        if (cached && !cancelled) setConfig(mergeConfig(JSON.parse(cached)));
      } catch {
        // unreadable cache: just keep defaults
      }
      try {
        const fresh = await fetchConfig();
        if (cancelled) return;
        setConfig(mergeConfig(fresh));
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
      } catch (e) {
        // Offline / backend down is normal for this app — not worth a crash log entry.
        if (__DEV__) console.log('[remoteConfig] using cached/default config', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return <RemoteConfigContext.Provider value={config}>{children}</RemoteConfigContext.Provider>;
}

export function useRemoteConfig(): RemoteConfig {
  return useContext(RemoteConfigContext);
}
