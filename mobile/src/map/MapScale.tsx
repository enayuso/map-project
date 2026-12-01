import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { useUnits } from '../units/UnitsContext';
import { mapScale } from './zoom';

export default function MapScale({ zoom, latitude }: { zoom: number; latitude: number }) {
  const { colors } = useTheme();
  const { lang } = useI18n();
  const { units } = useUnits();
  const scale = mapScale(zoom, latitude, units);
  return (
    <View pointerEvents="none" style={[styles.badge, { backgroundColor: colors.card }]}>
      <Text maxFontSizeMultiplier={1.3} style={[styles.label, { color: colors.textPrimary }]}>
        {scale.distance.toLocaleString(lang)} {scale.unit}
      </Text>
      <View style={[styles.line, { width: scale.width, borderColor: colors.textPrimary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', alignItems: 'center', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  label: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  line: { height: 5, borderWidth: 1, borderTopWidth: 0 },
});
