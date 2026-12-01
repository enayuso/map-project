import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { CATEGORIES } from './categories';
import { useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';

type Props = {
  active: string | null;
  onSelect: (key: string) => void;
};

export default function CategoryBar({ active, onSelect }: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}>
      {CATEGORIES.map(cat => {
        const isActive = cat.key === active;
        return (
          <Pressable
            key={cat.key}
            style={({ pressed }) => [styles.chip, {
              backgroundColor: isActive ? colors.textPrimary : colors.card,
              borderColor: isActive ? colors.textPrimary : colors.dividerStrong,
              opacity: pressed ? 0.72 : 1,
            }]}
            onPress={() => onSelect(cat.key)}
            accessibilityRole="button"
            accessibilityLabel={t(cat.label)}
            accessibilityState={{ selected: isActive }}>
            <Text style={styles.chipEmoji} maxFontSizeMultiplier={1.3}>{cat.emoji}</Text>
            <Text style={[styles.chipLabel, { color: isActive ? colors.onTextPrimary : colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {t(cat.label)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 12, paddingBottom: 4, gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  chipEmoji: {
    fontSize: 14,
    marginRight: 5,
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
});
