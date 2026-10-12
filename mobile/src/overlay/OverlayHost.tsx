import React, { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { getOverlaySnapshot, subscribeOverlays } from './overlayStore';

/** Draws every registered overlay above the app (see overlayStore.ts). Renders nothing when none are open. */
export default function OverlayHost() {
  const entries = useSyncExternalStore(subscribeOverlays, getOverlaySnapshot);
  if (entries.length === 0) return null;
  return (
    <View style={styles.host} pointerEvents="box-none">
      {entries.map(([id, e]) => (
        <React.Fragment key={id}>{e.node}</React.Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, elevation: 100 },
});
