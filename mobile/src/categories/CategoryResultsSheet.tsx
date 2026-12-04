import { placeSubtitle } from '../search/placeLabels';
import Icon from '../ui/Icon';
import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { formatDistanceKm, type NearbyResult } from './categories';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import MapButton from '../map/MapButton';
import { clearOverlay, setOverlay } from '../overlay/overlayStore';

type Props = {
  visible: boolean;
  loading: boolean;
  showLoading: boolean;
  downloaded: boolean;
  error: string | null;
  categoryLabel: string;
  radiusKm: number;
  onBrowseMap: () => void;
  onRetry: () => void;
  results: NearbyResult[];
  onSelect: (result: NearbyResult) => void;
  onClose: () => void;
  // Fed to the underlying <Modal> — see src/modals/useModalCoordinator.ts's
  // header comment for why this app's Modal-based panels report their own
  // dismiss completion back rather than just driving `visible` directly.
  onDismiss?: () => void;
};

export default function CategoryResultsSheet({
  visible,
  loading,
  showLoading,
  downloaded,
  error,
  categoryLabel,
  radiusKm,
  onBrowseMap,
  onRetry,
  results,
  onSelect,
  onClose,
  onDismiss,
}: Props) {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  // The sheet itself, shared by the iOS Modal and the Android root overlay below.
  const sheet = (
    <View style={[styles.sheet, { backgroundColor: colors.card }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('{category} nearby', { category: t(categoryLabel) })}</Text>
        <Pressable
          hitSlop={10}
          style={[styles.closeButton, { backgroundColor: colors.divider }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Close')}>
          <Icon name="x" color={colors.textPrimary} size={18} />
        </Pressable>
      </View>

      <View style={styles.mapActions}>
        <MapButton icon="map" flat label={t('Browse on map')} caption={t('Browse on map')} onPress={onBrowseMap} />
      </View>

      {showLoading && (
        <View style={styles.centerRow}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{t('Looking nearby…')}</Text>
        </View>
      )}

      {error && !loading && (
        <View style={styles.errorRow}>
          <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
          <MapButton icon="refresh-cw" flat label={t('Retry')} caption={t('Retry')} onPress={onRetry} />
        </View>
      )}

      {!loading && !error && results.length === 0 && (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {t('Nothing found within {distance}. Move the map to search another area.', { distance: formatDistanceKm(radiusKm) })}
        </Text>
      )}

      {downloaded && results.length > 0 && (
        <Text style={[styles.empty, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
          {t('Downloaded places')}
        </Text>
      )}

      {results.length > 0 && (
        <ScrollView style={styles.list}>
          {results.map(r => (
            <Pressable
              key={r.id}
              style={[styles.row, { borderBottomColor: colors.divider }]}
              onPress={() => onSelect(r)}
              accessibilityRole="button"
              accessibilityLabel={r.name}>
              <View style={styles.rowText}>
                <Text style={[styles.name, { color: colors.textPrimary }]}>{r.name}</Text>
                <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                  {placeSubtitle(r, lang)}
                </Text>
              </View>
              <Text style={[styles.distance, { color: colors.accent }]}>{formatDistanceKm(r.distanceKm)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );

  // Android: a Modal is its own window, so the map behind it could never be touched — but
  // category browsing needs the clustered pins to stay tappable while the list is open. Draw
  // the sheet through the root overlay instead (no full-screen backdrop; the map stays live).
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    if (visible) {
      setOverlay(
        'category-sheet',
        <View style={styles.androidHost} pointerEvents="box-none">
          {sheet}
        </View>,
        onClose,
      );
    } else {
      clearOverlay('category-sheet');
    }
  });
  useEffect(() => () => clearOverlay('category-sheet'), []);

  if (Platform.OS === 'android') return null;

  return (
    // Modal on iOS — this list mounts/unmounts based on state, the exact shape of overlay that
    // facebook/react-native#35612 affects (see src/search/SearchBox.tsx and mobile/README.md issue 6).
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={styles.backdrop} pointerEvents="box-none">
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Close')}
        />
        {sheet}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  mapActions: { alignItems: 'flex-start', marginBottom: 8 },
  errorRow: { alignItems: 'flex-start', gap: 7 },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  androidHost: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 24,
    maxHeight: '55%',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#3a3226',
  },
  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  loadingText: {
    marginLeft: 8,
    color: '#8a8578',
  },
  errorText: {
    color: '#b3261e',
    paddingVertical: 12,
  },
  empty: {
    color: '#8a8578',
    paddingVertical: 12,
  },
  list: {
    maxHeight: 320,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f0ede4',
  },
  rowText: {
    flex: 1,
    marginRight: 8,
  },
  name: {
    fontSize: 15,
    fontWeight: '600',
    color: '#3a3226',
  },
  subtitle: {
    fontSize: 12,
    color: '#8a8578',
    marginTop: 2,
  },
  distance: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2b6cb0',
  },
});
