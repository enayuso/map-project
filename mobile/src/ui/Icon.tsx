import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { iconCodepoints, type IconName } from './iconCodepoints';

export type { IconName } from './iconCodepoints';

type Props = { name: IconName; color: string; size?: number };

export default function Icon({ name, color, size = 20 }: Props) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[styles.frame, { width: size, height: size }]}>
      <Text allowFontScaling={false} style={[styles.glyph, { color, fontSize: size, lineHeight: size }]}>
        {String.fromCodePoint(iconCodepoints[name])}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center' },
  glyph: { fontFamily: 'BelizeMapIcons', fontWeight: 'normal', includeFontPadding: false },
});
