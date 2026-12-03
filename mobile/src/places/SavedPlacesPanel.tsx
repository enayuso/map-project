import { placeSubtitle } from '../search/placeLabels';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from '../ui/Icon';
import MoreMenu from '../menu/MoreMenu';
import { COSTING_LABELS } from '../routing/navigation';
import { isSavedLocation, type SavedDirections } from '../routing/savedDirections';
import type { SearchResult } from '../search/api';
import { useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';

type Props = {
  visible: boolean;
  favorites: SearchResult[];
  recentPlaces: SearchResult[];
  savedDirections: SavedDirections[];
  onSelectDirections?: (item: SavedDirections) => void;
  onRemoveDirections: (id: string) => void;
  onClose: () => void;
  onSelect: (place: SearchResult) => void;
  onRemoveRecent: (id: string) => void;
  onClearRecent: () => void;
  onOpenLists?: () => void;
};

export default function SavedPlacesPanel({
  visible, favorites, recentPlaces, savedDirections, onSelectDirections, onRemoveDirections,
  onClose, onSelect, onRemoveRecent, onClearRecent, onOpenLists,
}: Props) {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  const [preference, setTab] = useState<'Saved' | 'Recent' | 'Routes'>('Saved');
  const tab = preference === 'Routes' && !onSelectDirections ? 'Saved' : preference;
  const tabs = onSelectDirections ? (['Saved', 'Recent', 'Routes'] as const) : (['Saved', 'Recent'] as const);
  const recent = tab === 'Recent';
  const places = recent ? recentPlaces : favorites;

  return (
    <MoreMenu visible={visible} onClose={onClose} title="Your places">
      <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: colors.divider }]}>
        {tabs.map(label => (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === label }}
            onPress={() => setTab(label)}
            style={[styles.tab, tab === label && { backgroundColor: colors.card }]}>
            <Icon name={label === 'Saved' ? 'bookmark' : label === 'Recent' ? 'history' : 'route'} color={tab === label ? colors.accent : colors.textSecondary} size={17} />
            <Text style={[styles.tabLabel, { color: tab === label ? colors.accent : colors.textSecondary }]}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'Routes' && !savedDirections.length && (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>{t('Save directions from a route preview to find them here.')}</Text>
      )}
      {tab === 'Routes' && savedDirections.map(item => {
        const origin = isSavedLocation(item.origin) ? t('Saved location') : item.origin.name;
        const destination = isSavedLocation(item.destination) ? t('Saved location') : item.destination.name;
        return (
          <View key={item.id} style={[styles.row, { borderBottomColor: colors.divider }]}>
            <Pressable style={styles.place} accessibilityRole="button"
              accessibilityLabel={t('Directions from {origin} to {destination}', { origin, destination })}
              onPress={() => onSelectDirections?.(item)}>
              <Text style={[styles.name, { color: colors.textPrimary }]}>{destination}</Text>
              <Text style={{ color: colors.textSecondary }}>
                {t('From {origin} · {mode}', { origin, mode: t(COSTING_LABELS[item.costing]) })}
              </Text>
            </Pressable>
            <Pressable style={styles.remove} accessibilityRole="button" onPress={() => onRemoveDirections(item.id)}
              accessibilityLabel={t('Remove saved directions to {destination}', { destination })}>
              <Icon name="x" color={colors.textSecondary} size={18} />
            </Pressable>
          </View>
        );
      })}
      {tab !== 'Routes' && !places.length && (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {recent ? t('Places you open appear here.') : t('Save a place to find it here later.')}
        </Text>
      )}
      {tab !== 'Routes' && places.map(place => (
        <View key={place.id} style={[styles.row, { borderBottomColor: colors.divider }]}>
          <Pressable accessibilityRole="button" onPress={() => onSelect(place)} style={styles.place}>
            <Text style={[styles.name, { color: colors.textPrimary }]}>{place.name}</Text>
            {!!place.subtitle && <Text style={{ color: colors.textSecondary }}>{placeSubtitle(place, lang)}</Text>}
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
      {tab === 'Saved' && onOpenLists && (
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
