import React from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import MapGlyph from './MapGlyph';
import { useTheme } from '../theme/ThemeContext';

type Props = {
  glyph: string;
  label: string;
  caption?: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  primary?: boolean;
  flush?: boolean;
  style?: StyleProp<ViewStyle>;
};

export default function MapButton({ glyph, label, caption, onPress, disabled, selected, busy, primary, flush, style }: Props) {
  const { colors } = useTheme();
  const foreground = primary ? colors.onTextPrimary : selected ? colors.accent : colors.textPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        !flush && styles.surface,
        !!caption && styles.wide,
        !flush && { backgroundColor: primary ? colors.textPrimary : colors.card, borderColor: colors.dividerStrong },
        style,
        pressed && { opacity: 0.72 },
      ]}>
      {glyph === 'layers' || glyph === 'locate' ? <MapGlyph name={glyph} color={foreground} /> : (
        <Text accessible={false} allowFontScaling={false} style={[styles.glyph, { color: foreground, opacity: disabled ? 0.38 : 1 }]}>
          {glyph}
        </Text>
      )}
      {!!caption && <Text maxFontSizeMultiplier={1.3} style={[styles.caption, { color: foreground }]}>{caption}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: 48, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  surface: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  wide: { paddingHorizontal: 12, gap: 6 },
  glyph: { fontSize: 22, fontWeight: '500' },
  caption: { fontSize: 13, fontWeight: '700' },
});
