import { placeSubtitle } from '../search/placeLabels';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Icon from '../ui/Icon';
import MoreMenu from '../menu/MoreMenu';
import { COSTING_LABELS } from '../routing/navigation';
import { isSavedLocation, type SavedDirections } from '../routing/savedDirections';
import type { SearchResult } from '../search/api';
import { findSavedPlaces, indexSavedPlaces } from '../search/savedPlaces';
import { useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';
import type { PrivatePlaceDetails, SavedPlace } from './favorites';

type Props = {
  visible: boolean;
  savedPlaces: SavedPlace[];
  onEditSavedPlace: (id: string, details: PrivatePlaceDetails) => Promise<void>;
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
  visible, savedPlaces, onEditSavedPlace, recentPlaces, savedDirections, onSelectDirections, onRemoveDirections,
  onClose, onSelect, onRemoveRecent, onClearRecent, onOpenLists,
}: Props) {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  const [preference, setTab] = useState<'Saved' | 'Recent' | 'Routes'>('Saved');
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) {
      setEditingId(null);
      setQuery('');
    }
  }, [visible]);
  const saved = useMemo(() => {
    const places = savedPlaces.map(({ place }) => place);
    const details = new Map(savedPlaces.map(({ place, privateDetails }) => [place.id, privateDetails]));
    const index = indexSavedPlaces(places, [], id => {
      const detail = details.get(id);
      return detail ? `${detail.nickname} ${detail.note}` : '';
    });
    return { places, details, index };
  }, [savedPlaces]);
  const tab = preference === 'Routes' && !onSelectDirections ? 'Saved' : preference;
  const tabs = onSelectDirections ? (['Saved', 'Recent', 'Routes'] as const) : (['Saved', 'Recent'] as const);
  const recent = tab === 'Recent';
  const filtered = query.trim().length > 0;
  const places = recent ? recentPlaces : filtered ? findSavedPlaces(query, saved.index) : saved.places;
  const editing = editingId ? savedPlaces.find(({ place }) => place.id === editingId) : undefined;

  if (visible && editing) {
    return <SavedPlaceEditor key={editing.place.id} entry={editing} onSave={onEditSavedPlace} onClose={() => setEditingId(null)} />;
  }

  const close = () => {
    Keyboard.dismiss();
    onClose();
  };

  return (
    <MoreMenu visible={visible} onClose={close} title="Your places" keyboardAware>
      <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: colors.divider }]}>
        {tabs.map(label => (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === label }}
            onPress={() => { Keyboard.dismiss(); setTab(label); }}
            style={[styles.tab, tab === label && { backgroundColor: colors.card }]}>
            <Icon name={label === 'Saved' ? 'bookmark' : label === 'Recent' ? 'history' : 'route'} color={tab === label ? colors.accent : colors.textSecondary} size={17} />
            <Text style={[styles.tabLabel, { color: tab === label ? colors.accent : colors.textSecondary }]}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'Saved' && saved.places.length > 0 && (
        <View style={[styles.filter, { backgroundColor: colors.divider }]}>
          <Icon name="search" color={colors.textSecondary} size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            style={[styles.filterInput, { color: colors.textPrimary }]}
            placeholder={t('Search saved places')}
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={t('Search saved places')}
            accessibilityRole="search"
            autoCorrect={false}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('Clear search')} style={styles.clearSearch} onPress={() => setQuery('')}>
              <Icon name="x" color={colors.textSecondary} size={17} />
            </Pressable>
          )}
        </View>
      )}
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
          {t(recent ? 'Places you open appear here.' : filtered && saved.places.length ? 'No matching saved places.' : 'Save a place to find it here later.')}
        </Text>
      )}
      {tab !== 'Routes' && places.map(place => {
        const details = recent ? undefined : saved.details.get(place.id);
        const subtitle = placeSubtitle(place, lang);
        return (
          <View key={place.id} style={[styles.row, { borderBottomColor: colors.divider }]}>
            <Pressable accessibilityRole="button" onPress={() => { Keyboard.dismiss(); onSelect(place); }} style={styles.place}>
              <Text style={[styles.name, { color: colors.textPrimary }]}>{details?.nickname || place.name}</Text>
              {!!details?.nickname && details.nickname !== place.name && <Text style={{ color: colors.textSecondary }}>{place.name}</Text>}
              {!!subtitle && <Text style={{ color: colors.textSecondary }}>{subtitle}</Text>}
              {!!details?.note && <Text numberOfLines={2} style={[styles.notePreview, { color: colors.textSecondary }]}>{details.note}</Text>}
            </Pressable>
            {recent ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Remove {place} from recent places', { place: place.name })}
                onPress={() => onRemoveRecent(place.id)}
                style={styles.remove}>
                <Icon name="x" color={colors.textSecondary} size={18} />
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Edit private details for {place}', { place: place.name })}
                onPress={() => { Keyboard.dismiss(); setEditingId(place.id); }}
                style={styles.remove}>
                <Text style={[styles.tabLabel, { color: colors.accent }]}>{t('Edit')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      {recent && places.length > 0 && (
        <Pressable accessibilityRole="button" onPress={onClearRecent} style={styles.link}>
          <Text style={[styles.tabLabel, { color: colors.danger }]}>{t('Clear recent places')}</Text>
        </Pressable>
      )}
      {tab === 'Saved' && onOpenLists && (
        <Pressable accessibilityRole="button" onPress={() => { Keyboard.dismiss(); onOpenLists(); }} style={styles.link}>
          <Text style={[styles.tabLabel, { color: colors.accent }]}>{t('Saved lists')}</Text>
        </Pressable>
      )}
    </MoreMenu>
  );
}

function SavedPlaceEditor({ entry, onSave, onClose }: {
  entry: SavedPlace;
  onSave: Props['onEditSavedPlace'];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [nickname, setNickname] = useState(entry.privateDetails?.nickname ?? '');
  const [note, setNote] = useState(entry.privateDetails?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };
  const save = async () => {
    if (saving) return;
    setFailed(false);
    setSaving(true);
    try {
      await onSave(entry.place.id, { nickname, note });
      if (mounted.current) close();
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setSaving(false);
    }
  };
  const inputColors = { backgroundColor: colors.background, borderColor: colors.dividerStrong, color: colors.textPrimary };
  const changed = nickname.trim() !== (entry.privateDetails?.nickname ?? '') || note.trim() !== (entry.privateDetails?.note ?? '');

  return (
    <MoreMenu visible onClose={close} title="Private place details" keyboardAware>
      <View style={styles.editor}>
        <Text style={[styles.name, { color: colors.textPrimary }]}>{entry.place.name}</Text>
        <Text style={{ color: colors.textSecondary }}>{t('Saved only on this device.')}</Text>
        <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>{t('Nickname')}</Text>
        <TextInput style={[styles.editorInput, inputColors]}
          value={nickname} onChangeText={setNickname} accessibilityLabel={t('Nickname')} maxLength={80} editable={!saving} />
        <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>{t('Arrival note')}</Text>
        <TextInput style={[styles.editorInput, styles.noteInput, inputColors]}
          value={note} onChangeText={setNote} accessibilityLabel={t('Arrival note')} multiline maxLength={500} editable={!saving} />
        {failed && (
          <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{t('Could not save these details. Try again.')}</Text>
        )}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: saving || !changed, busy: saving }}
          onPress={save} disabled={saving || !changed}
          style={[styles.save, { backgroundColor: colors.action, opacity: saving || !changed ? 0.55 : 1 }]}>
          <Text style={[styles.tabLabel, { color: colors.onAction }]}>{t(saving ? 'Saving…' : 'Save')}</Text>
        </Pressable>
      </View>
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
  remove: { minWidth: 48, minHeight: 48, marginLeft: 8, alignItems: 'center', justifyContent: 'center' },
  empty: { paddingVertical: 20 },
  link: { minHeight: 48, justifyContent: 'center' },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingLeft: 12, marginBottom: 4 },
  filterInput: { flex: 1, minHeight: 46, fontSize: 16, paddingRight: 8 },
  clearSearch: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  notePreview: { fontSize: 13 },
  editor: { gap: 8, paddingVertical: 8 },
  fieldLabel: { fontSize: 14, fontWeight: '700', marginTop: 4 },
  editorInput: { borderWidth: 1, borderRadius: 12, minHeight: 46, padding: 10, fontSize: 16 },
  noteInput: { minHeight: 88, textAlignVertical: 'top' },
  save: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, marginTop: 4 },
});
