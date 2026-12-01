import React from 'react';
import { StyleSheet, View } from 'react-native';

export default function MapGlyph({ name, color }: { name: 'search' | 'layers' | 'locate'; color: string }) {
  return (
    <View accessible={false} style={styles.frame}>
      {name === 'search' && (
        <>
          <View style={[styles.lens, { borderColor: color }]} />
          <View style={[styles.handle, { backgroundColor: color }]} />
        </>
      )}
      {name === 'layers' && (
        <>
          <View style={[styles.lowerLayer, { borderColor: color }]} />
          <View style={[styles.upperLayer, { borderColor: color }]} />
        </>
      )}
      {name === 'locate' && (
        <>
          <View style={[styles.targetRing, { borderColor: color }]} />
          <View style={[styles.targetCenter, { backgroundColor: color }]} />
          <View style={[styles.targetHorizontal, { borderColor: color }]} />
          <View style={[styles.targetVertical, { borderColor: color }]} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  lens: { position: 'absolute', top: 2, left: 2, width: 13, height: 13, borderRadius: 7, borderWidth: 1.7 },
  handle: { position: 'absolute', top: 15, left: 13, width: 7, height: 2, borderRadius: 1, transform: [{ rotate: '45deg' }] },
  upperLayer: { position: 'absolute', top: 4, width: 15, height: 12, borderWidth: 1.7, transform: [{ rotate: '-30deg' }, { skewX: '25deg' }] },
  lowerLayer: { position: 'absolute', top: 8.5, width: 15, height: 12, borderBottomWidth: 1.7, borderRightWidth: 1.7, transform: [{ rotate: '-30deg' }, { skewX: '25deg' }] },
  targetRing: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5 },
  targetCenter: { position: 'absolute', width: 4, height: 4, borderRadius: 2 },
  targetHorizontal: { position: 'absolute', width: 22, height: 1.5, borderLeftWidth: 5, borderRightWidth: 5 },
  targetVertical: { position: 'absolute', width: 1.5, height: 22, borderTopWidth: 5, borderBottomWidth: 5 },
});
