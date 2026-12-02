import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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

const DROPDOWN_TOP = 172; // just below this whole card, for both rows' dropdowns

// This panel's own real height from its container's top (2 field rows +
// divider + the close-button row below the card; the hint text is not
// counted since it only shows before both fields are set, i.e. never at
// the moment a route — and App.tsx's camera auto-fit — actually exists).
// Exported so App.tsx's route auto-fit (Camera.fitBounds's top padding)
// reserves exactly this much space rather than an independent guess that
// can drift out of sync with this file's own layout.
export const PANEL_HEIGHT = 153;
export const PANEL_TOP = 60; // matches container's own `top` below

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

  return (
    <View style={styles.container}>
      <View style={[surfaces.floating, styles.card, { backgroundColor: colors.card, borderColor: colors.dividerStrong }]}>
        <View style={styles.fieldsColumn}>
          <View style={[styles.fieldRow, activeField === 'origin' && { backgroundColor: colors.selected }]}>
            <Icon name="circle" size={16} color={colors.accent} />
            <SearchBox
              id="directions:origin"
              embedded
              clearOnSelect={false}
              placeholder={t('Choose starting point')}
              dropdownTop={DROPDOWN_TOP}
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
            {origin && (
              <Pressable
                style={styles.clearButton}
                onPress={onClearOrigin}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('Clear starting point')}>
                <Icon name="x" color={colors.textSecondary} size={16} />
              </Pressable>
            )}
          </View>

          <View style={[styles.divider, { backgroundColor: colors.dividerStrong }]} />

          <View style={[styles.fieldRow, activeField === 'destination' && { backgroundColor: colors.selected }]}>
            <Icon name="map-pin" size={17} color={colors.danger} />
            <SearchBox
              id="directions:destination"
              embedded
              clearOnSelect={false}
              placeholder={t('Choose destination')}
              dropdownTop={DROPDOWN_TOP}
              value={destination?.name ?? ''}
              onFocus={() => onFocusField('destination')}
              onSelect={onSelectDestination}
              recentSearches={recentSearches}
              favorites={favorites}
              extraShortcuts={[{ label: translate('Select on map'), icon: 'map', onPress: () => onPickOnMap('destination') }]}
            />
            {destination && (
              <Pressable
                style={styles.clearButton}
                onPress={onClearDestination}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('Clear destination')}>
                <Icon name="x" color={colors.textSecondary} size={16} />
              </Pressable>
            )}
          </View>
        </View>

        <Pressable
          style={[styles.swapButton, { backgroundColor: colors.divider }]}
          onPress={onSwap}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('Swap origin and destination')}>
          <Icon name="arrow-down-up" color={colors.accent} size={20} />
        </Pressable>
      </View>

      <Pressable
        hitSlop={10}
        style={[styles.closeButton, { backgroundColor: colors.card + 'dd' }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('Cancel')}>
        <Text style={[styles.closeLabel, { color: colors.textPrimary }]}>{t('Cancel')}</Text>
      </Pressable>

      {/* Both fields' dropdowns share this hint about the other input method — shown only while genuinely useful, i.e. something's still unset. */}
      {(!origin || !destination) && (
        <Text style={[styles.hint, { color: colors.textPrimary, backgroundColor: colors.card + 'dd' }]}>{t('You can also tap a point directly on the map')}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 60,
    left: 12,
    right: 12,
    zIndex: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 17,
    padding: 4,
    paddingRight: 50,
  },
  fieldsColumn: {
    flex: 1,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    borderRadius: 12,
    gap: 8,
    paddingLeft: 10,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e5e1d6',
    marginLeft: 34,
  },
  clearButton: {
    minWidth: 36,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapButton: {
    position: 'absolute',
    right: 6,
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButton: {
    alignSelf: 'flex-end',
    marginTop: 8,
    backgroundColor: '#ffffffdd',
    paddingHorizontal: 10,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 12,
  },
  closeLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#3a3226',
  },
  hint: {
    marginTop: 6,
    fontSize: 12,
    color: '#3a3226',
    backgroundColor: '#ffffffdd',
    paddingHorizontal: 8,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
});
