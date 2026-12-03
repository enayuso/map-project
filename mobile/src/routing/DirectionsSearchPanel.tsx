import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../ui/Icon';
import { surfaces } from '../ui/surfaces';
import SearchBox from '../search/SearchBox';
import type { SearchResult } from '../search/api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { translate } from '../i18n/translate';

// The explicit "departure / destination" card Kakao/Naver use for
// directions, replacing this app's earlier flow of implicitly reusing the
// main search box (first pick = origin, second = destination, with only a
// small hint text saying which) — the two are now independently visible,
// independently searchable, and independently tappable, same as both apps.
// Tapping the map to set a point (still supported — see App.tsx's
// handleMapPress) fills whichever field is currently `activeField`.

const PANEL_INSET = 12;
const FIELD_HEIGHT = 48;
const CARD_PADDING = 6;
const FOOTER_HEIGHT = 44;
const FOOTER_GAP = 6;
export const PANEL_HEIGHT = FIELD_HEIGHT * 2 + CARD_PADDING * 2 + FOOTER_HEIGHT + FOOTER_GAP + 2;
export const PANEL_TOP = 60;

type Props = {
  origin: SearchResult | null;
  destination: SearchResult | null;
  activeField: 'origin' | 'destination';
  onFocusField: (field: 'origin' | 'destination') => void;
  onSelectOrigin: (result: SearchResult) => void;
  onSelectDestination: (result: SearchResult) => void;
  onClearOrigin: () => void;
  onClearDestination: () => void;
  onSwap: () => void;
  onUseCurrentLocation: () => void;
  onPickOnMap: (field: 'origin' | 'destination') => void;
  onClose: () => void;
  recentSearches: SearchResult[];
  favorites: SearchResult[];
};

export default function DirectionsSearchPanel({
  origin,
  destination,
  activeField,
  onFocusField,
  onSelectOrigin,
  onSelectDestination,
  onClearOrigin,
  onClearDestination,
  onSwap,
  onUseCurrentLocation,
  onPickOnMap,
  onClose,
  recentSearches,
  favorites,
}: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { top } = useSafeAreaInsets();
  const panelTop = Math.max(PANEL_TOP, top + 8);
  const dropdownTop = panelTop + PANEL_HEIGHT + 6;
  const canSwap = !!origin || !!destination;

  return (
    <View style={[styles.container, { top: panelTop }]}>
      <View style={[surfaces.floating, styles.card, { backgroundColor: colors.card, borderColor: colors.dividerStrong }]}>
        <View style={styles.fieldsColumn}>
          <View style={[styles.fieldRow, activeField === 'origin' && { backgroundColor: colors.selected }]}>
            <Icon name="circle" size={16} color={colors.accent} />
            <SearchBox
              id="directions:origin"
              embedded
              clearOnSelect={false}
              placeholder={t('Choose starting point')}
              dropdownTop={dropdownTop}
              dropdownInset={PANEL_INSET}
              value={origin?.name ?? ''}
              onFocus={() => onFocusField('origin')}
              onSelect={onSelectOrigin}
              recentSearches={recentSearches}
              favorites={favorites}
              extraShortcuts={[
                { label: translate('Use current location'), icon: 'locate-fixed', onPress: onUseCurrentLocation },
                { label: translate('Select on map'), icon: 'map', onPress: () => onPickOnMap('origin') },
              ]}
            />
            {origin ? (
              <Pressable
                style={styles.clearButton}
                onPress={onClearOrigin}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('Clear starting point')}>
                <Icon name="x" color={colors.textSecondary} size={16} />
              </Pressable>
            ) : <View style={styles.clearButton} pointerEvents="none" />}
          </View>

          <View style={[styles.divider, { backgroundColor: colors.dividerStrong }]} />

          <View style={[styles.fieldRow, activeField === 'destination' && { backgroundColor: colors.selected }]}>
            <Icon name="map-pin" size={17} color={colors.danger} />
            <SearchBox
              id="directions:destination"
              embedded
              clearOnSelect={false}
              placeholder={t('Choose destination')}
              dropdownTop={dropdownTop}
              dropdownInset={PANEL_INSET}
              value={destination?.name ?? ''}
              onFocus={() => onFocusField('destination')}
              onSelect={onSelectDestination}
              recentSearches={recentSearches}
              favorites={favorites}
              extraShortcuts={[{ label: translate('Select on map'), icon: 'map', onPress: () => onPickOnMap('destination') }]}
            />
            {destination ? (
              <Pressable
                style={styles.clearButton}
                onPress={onClearDestination}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('Clear destination')}>
                <Icon name="x" color={colors.textSecondary} size={16} />
              </Pressable>
            ) : <View style={styles.clearButton} pointerEvents="none" />}
          </View>
        </View>

        <View style={[styles.swapColumn, { borderLeftColor: colors.dividerStrong }]}>
          <Pressable
            style={[styles.swapButton, { backgroundColor: canSwap ? colors.selected : colors.divider }]}
            onPress={onSwap}
            disabled={!canSwap}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSwap }}
            accessibilityLabel={t('Swap origin and destination')}>
            <Icon name="arrow-down-up" color={canSwap ? colors.accent : colors.textSecondary} size={20} />
          </Pressable>
        </View>
      </View>

      <View style={styles.footer} pointerEvents="box-none">
        {(!origin || !destination) && (
          <View style={[styles.hint, { backgroundColor: colors.card }]}>
            <Text style={[styles.hintLabel, { color: colors.textSecondary }]}>
              {t('You can also tap a point directly on the map')}
            </Text>
          </View>
        )}
        <Pressable style={[styles.closeButton, { backgroundColor: colors.card }]}
          onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Cancel')}>
          <Text style={[styles.closeLabel, { color: colors.textPrimary }]}>{t('Cancel')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: PANEL_INSET,
    right: PANEL_INSET,
    zIndex: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 17,
    padding: CARD_PADDING,
    gap: 6,
  },
  fieldsColumn: {
    flex: 1,
    minWidth: 0,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: FIELD_HEIGHT,
    borderRadius: 12,
    gap: 8,
    paddingLeft: 9,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 9,
  },
  clearButton: {
    width: 38,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapColumn: {
    justifyContent: 'center',
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingLeft: 6,
  },
  swapButton: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: FOOTER_GAP },
  closeButton: {
    marginLeft: 'auto',
    paddingHorizontal: 13,
    minHeight: FOOTER_HEIGHT,
    justifyContent: 'center',
    borderRadius: 12,
  },
  closeLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  hint: {
    flexShrink: 1,
    minHeight: FOOTER_HEIGHT,
    paddingHorizontal: 10,
    paddingVertical: 5,
    justifyContent: 'center',
    borderRadius: 12,
  },
  hintLabel: { fontSize: 12 },
});
