import React from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import Icon, { type IconName } from '../ui/Icon';
import { surfaces } from '../ui/surfaces';

type Props = {
  icon: IconName;
  label: string;
  caption?: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  primary?: boolean;
  flush?: boolean;
  flat?: boolean;
  style?: StyleProp<ViewStyle>;
};

export default function MapButton({ icon, label, caption, onPress, disabled, selected, busy, primary, flush, flat, style }: Props) {
  const { colors } = useTheme();
  const foreground = primary ? colors.onAction : selected ? colors.accent : colors.textPrimary;
  const backgroundColor = primary ? colors.action : selected ? colors.selected : colors.card;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        surfaces.control,
        !flush && !flat && surfaces.floating,
        !flush && { backgroundColor, borderColor: primary || selected ? backgroundColor : colors.dividerStrong },
        flat && styles.flat,
        !!caption && styles.wide,
        style,
        disabled && { opacity: 0.4 },
        pressed && { opacity: 0.75 },
      ]}>
      <Icon name={icon} color={foreground} size={caption ? 18 : 21} />
      {!!caption && <Text maxFontSizeMultiplier={1.3} style={[styles.caption, { color: foreground }]}>{caption}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  flat: { borderWidth: StyleSheet.hairlineWidth },
  wide: { paddingHorizontal: 13, gap: 7, flexShrink: 1 },
  caption: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
