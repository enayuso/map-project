import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from '../ui/Icon';
import MoreMenu from '../menu/MoreMenu';
import type { SearchResult } from '../search/api';
import { useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';

type Props = {
  visible: boolean;
  favorites: SearchResult[];
  recentPlaces: SearchResult[];
  onClose: () => void;
  onSelect: (place: SearchResult) => void;
  onRemoveRecent: (id: string) => void;
  onClearRecent: () => void;
  onOpenLists?: () => void;
};

export default function SavedPlacesPanel({
  visible, favorites, recentPlaces, onClose, onSelect, onRemoveRecent, onClearRecent, onOpenLists,
}: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [tab, setTab] = useState<'Saved' | 'Recent'>('Saved');
  const recent = tab === 'Recent';
  const places = recent ? recentPlaces : favorites;

  return (
    <MoreMenu visible={visible} onClose={onClose} title="Your places">
      <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: colors.divider }]}>
        {(['Saved', 'Recent'] as const).map(label => (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === label }}
            onPress={() => setTab(label)}
            style={[styles.tab, tab === label && { backgroundColor: colors.card }]}>
            <Icon name={label === 'Saved' ? 'bookmark' : 'history'} color={tab === label ? colors.accent : colors.textSecondary} size={17} />
            <Text style={[styles.tabLabel, { color: tab === label ? colors.accent : colors.textSecondary }]}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>
      {!places.length && (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {recent ? t('Places you open appear here.') : t('Save a place to find it here later.')}
        </Text>
      )}
      {places.map(place => (
        <View key={place.id} style={[styles.row, { borderBottomColor: colors.divider }]}>
          <Pressable accessibilityRole="button" onPress={() => onSelect(place)} style={styles.place}>
            <Text style={[styles.name, { color: colors.textPrimary }]}>{place.name}</Text>
            {!!place.subtitle && <Text style={{ color: colors.textSecondary }}>{place.subtitle}</Text>}
          </Pressable>
          {recent && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Remove {place} from recent places', { place: place.name })}
              onPress={() => onRemoveRecent(place.id)}
              style={styles.remove}>
              <Icon name="x" color={colors.textSecondary} size={18} />
            </Pressable>
          )}
        </View>
      ))}
      {recent && places.length > 0 && (
        <Pressable accessibilityRole="button" onPress={onClearRecent} style={styles.link}>
          <Text style={[styles.tabLabel, { color: colors.danger }]}>{t('Clear recent places')}</Text>
        </Pressable>
      )}
      {!recent && onOpenLists && (
        <Pressable accessibilityRole="button" onPress={onOpenLists} style={styles.link}>
          <Text style={[styles.tabLabel, { color: colors.accent }]}>{t('Saved lists')}</Text>
        </Pressable>
      )}
    </MoreMenu>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', padding: 3, borderRadius: 14, marginBottom: 8 },
  tab: { flex: 1, minHeight: 44, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 11, paddingHorizontal: 8 },
  tabLabel: { fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  place: { flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: 9, gap: 3 },
  name: { fontSize: 15, fontWeight: '700' },
  remove: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  empty: { paddingVertical: 20 },
  link: { minHeight: 48, justifyContent: 'center' },
});
