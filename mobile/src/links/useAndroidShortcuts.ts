import { useEffect } from 'react';
import { NativeModules, Platform } from 'react-native';
import type { SearchResult } from '../search/api';
import { placeLink } from './deepLinks';

const { WidgetDataModule } = NativeModules;

/**
 * Android launcher shortcuts (long-press the app icon) for Home, Work and a couple of favorites —
 * the Android counterpart of iOS Spotlight. Static Search/Directions shortcuts live in
 * res/xml/shortcuts.xml. Links carry only ids; the app looks the place up itself.
 */
export function useAndroidShortcuts(home: SearchResult | null, work: SearchResult | null, favorites: SearchResult[], labels: { home: string; work: string }): void {
  useEffect(() => {
    if (Platform.OS !== 'android' || !WidgetDataModule?.setShortcuts) return;
    const items: { id: string; label: string; uri: string }[] = [];
    if (home) items.push({ id: 'home', label: `${labels.home}: ${home.name}`, uri: 'belizemap://home' });
    if (work) items.push({ id: 'work', label: `${labels.work}: ${work.name}`, uri: 'belizemap://work' });
    favorites
      .filter(f => f.id !== home?.id && f.id !== work?.id)
      .slice(0, 2)
      .forEach(f => items.push({ id: `fav-${f.id}`.slice(0, 60), label: f.name, uri: placeLink(f.id) }));
    WidgetDataModule.setShortcuts(items);
  }, [home, work, favorites, labels.home, labels.work]);
}
