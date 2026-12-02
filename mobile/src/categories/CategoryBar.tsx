import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import Icon from '../ui/Icon';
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
              backgroundColor: isActive ? colors.selected : colors.card,
              borderColor: isActive ? colors.accent : colors.dividerStrong,
              opacity: pressed ? 0.72 : 1,
            }]}
            onPress={() => onSelect(cat.key)}
            accessibilityRole="button"
            accessibilityLabel={t(cat.label)}
            accessibilityState={{ selected: isActive }}>
            <Icon name={cat.icon} size={17} color={isActive ? colors.accent : colors.textSecondary} />
            <Text style={[styles.chipLabel, { color: isActive ? colors.accent : colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {t(cat.label)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingBottom: 4, gap: 7 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    shadowColor: '#000',
    shadowOpacity: 0.09,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
});
