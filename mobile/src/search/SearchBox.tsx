import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { placeSubtitle } from './placeLabels';
import type { SearchMatch, SearchResult } from './api';
import { useSearchResults } from './useSearchResults';
import { findSavedPlaces, indexSavedPlaces } from './savedPlaces';
import { useTheme } from '../theme/ThemeContext';
import { useCoordinatedModal } from '../modals/useModalCoordinator';
import Icon, { type IconName } from '../ui/Icon';
import { surfaces } from '../ui/surfaces';
import { useI18n } from '../i18n/I18nContext';
import { useRemoteConfig } from '../remoteConfig/RemoteConfigContext';
import { useHomeWork } from '../places/homeWork';
import { clearOverlay, setOverlay } from '../overlay/overlayStore';

type Props = {
  /** Unique across every simultaneously-mounted SearchBox — this app has
   * several at once (the main search bar, each DirectionsSearchPanel
   * field, one per MeetupPanel participant row) — so this component can
   * register its own dropdown slot and coordinate with native sheets.
   * Callers that render a variable number of instances (MeetupPanel)
   * must make theirs distinct per instance (e.g. a template string keyed
   * on index), not reuse one id across renders of different rows. */
  id: string;
  onSelect: (result: SearchResult) => void;
  recentSearches: SearchResult[];
  favorites: SearchResult[];
  placeholder?: string;
  /** Default true (the original/normal search box behavior): clears the
   * input back to empty after a selection, since the result now shows on
   * the map/its own card. Pass false for a field that should keep showing
   * the selected place's name — e.g. src/routing/DirectionsSearchPanel's
   * origin/destination rows, which work like Naver/Kakao's own route
   * inputs (retyping searches again; the field isn't just a one-shot
   * search box). */
  clearOnSelect?: boolean;
  /** Default false. When true, skips this component's own absolute
   * positioning AND its search bar's card chrome (background/shadow/
   * radius) — for embedding as a plain row inside a parent-owned card,
   * like DirectionsSearchPanel's two stacked fields, instead of floating
   * on its own over the map. */
  embedded?: boolean;
  inline?: boolean;
  onRemoveRecent?: (id: string) => void;
  /** Keeps embedded results below sibling fields when the caller has a fixed card. */
  dropdownTop?: number;
  dropdownInset?: number;
  /** Extra, always-first rows in the shortcuts section (shown alongside/
   * above favorites and recents whenever the query's under 2 characters) —
   * e.g. "Use current location" / "Select on map" for a directions
   * field. Selecting one does not go through onSelect/clearOnSelect at all,
   * just calls its own onPress. */
  extraShortcuts?: { label: string; icon: IconName; onPress: () => void }[];
  /** Called when the input gains focus, in addition to this component's
   * own dropdown-opening logic — lets a parent track "which field is the
   * user interacting with right now" (DirectionsSearchPanel uses this to
   * decide which point a map tap should set). */
  onFocus?: () => void;
  /** Increment to focus the input from outside (the launcher's Search shortcut). */
  focusTick?: number;
  /** Normally omitted — the box manages its own text locally (typing, then
   * clearing or filling in the picked name on select). Pass this when
   * something OTHER than this box's own dropdown can also change what it
   * should show — DirectionsSearchPanel's fields can be filled by a map
   * tap, a swap, or a clear button, none of which this component would
   * otherwise know about. Whenever this prop's value itself changes, the
   * input's text is resynced to it; typing in between two such changes is
   * untouched, so this doesn't fight normal keystrokes. */
  value?: string;
};

export default function SearchBox({
  id,
  onSelect,
  recentSearches,
  favorites,
  placeholder = 'Search Belize',
  clearOnSelect = true,
  embedded = false,
  inline = false,
  onRemoveRecent,
  dropdownTop = 0,
  dropdownInset,
  extraShortcuts,
  onFocus,
  focusTick,
  value,
}: Props) {
  const { t, lang } = useI18n();
  const { features } = useRemoteConfig();
  const homeWork = useHomeWork();
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const wasVisible = useRef(false);
  const barRef = useRef<React.ElementRef<typeof View>>(null);
  const inputRef = useRef<React.ElementRef<typeof TextInput>>(null);
  useEffect(() => {
    if (focusTick) inputRef.current?.focus();
  }, [focusTick]);
  const [barRect, setBarRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  // See the `value` prop's own doc comment — only fires when the caller's
  // canonical value actually changes (a map tap, swap, or clear elsewhere),
  // not on every keystroke, since typing doesn't touch the `value` prop.
  useEffect(() => {
    if (value !== undefined) setQuery(value);
  }, [value]);

  const trimmed = query.trim();
  const { results, status, canRetry, retry } = useSearchResults(trimmed, lang, showResults);
  const home = features.homeWork ? homeWork.home : null;
  const work = features.homeWork ? homeWork.work : null;
  const savedIndex = useMemo(() => indexSavedPlaces(favorites, [
    { place: home, label: `Home ${t('Home')}` },
    { place: work, label: `Work ${t('Work')}` },
  ]), [favorites, home, work, t]);
  const savedMatches = showResults && trimmed.length >= 2 ? findSavedPlaces(trimmed, savedIndex).slice(0, 6) : [];
  const placeMatches = results.filter(result => !savedMatches.some(saved => saved.id === result.id));

  const loading = status === 'loading';
  // Below 2 characters there's nothing to search yet — this is also exactly
  // when Kakao/Naver show a "recent searches" / saved-places shortcut list
  // instead of leaving the dropdown empty, so we do the same here.
  const showShortcuts =
    trimmed.length < 2 &&
    (!!extraShortcuts?.length || favorites.length > 0 || recentSearches.length > 0);

  const modal = useCoordinatedModal(
    id,
    showResults && (showShortcuts || savedMatches.length > 0 || results.length > 0 ||
      status === 'ready' || status === 'downloaded' || status === 'error'),
  );
  useEffect(() => {
    // Search uses a root overlay, so it has no native onDismiss callback.
    if (wasVisible.current && !modal.visible) modal.onDismiss();
    wasVisible.current = modal.visible;
  }, [modal]);

  const closeResults = () => {
    setShowResults(false);
    setTimeout(Keyboard.dismiss, 0);
  };

  const handleSelect = (result: SearchResult) => {
    closeResults();
    // Clear back to empty rather than filling in the selected name — the
    // place itself now shows on the map/its card, and leaving the box
    // empty means focusing it again immediately offers recents/favorites
    // instead of just re-running the same search. (Callers that want the
    // name to stick around instead — a directions field — pass
    // clearOnSelect={false}.)
    setQuery(clearOnSelect ? '' : result.name);
    onSelect(result);
  };

  const handleExtraShortcut = (onPress: () => void) => {
    closeResults();
    onPress();
  };

  const measureBar = () => {
    barRef.current?.measureInWindow((x, y, width, height) => setBarRect({ x, y, width, height }));
  };

  const openResults = () => {
    measureBar();
    setShowResults(true);
    if (!clearOnSelect && query) setQuery('');
    onFocus?.();
  };

  const subtitleFor = (item: SearchResult) => placeSubtitle(item, lang);
  const renderResult = ({ downloadedAt, ...item }: SearchMatch) => {
    const subtitle = subtitleFor(item);
    const downloadLabel = downloadedAt === undefined ? undefined
      : downloadedAt === null ? t('Downloaded details')
        : t('Downloaded details · {date}', {
          date: new Date(downloadedAt).toLocaleDateString(lang === 'es' ? 'es-BZ' : 'en-BZ', {
            dateStyle: 'medium', timeZone: 'America/Belize',
          }),
        });
    return (
      <Pressable
        key={item.id}
        style={[styles.resultRow, { borderBottomColor: colors.divider }]}
        onPress={() => handleSelect(item)}
        accessibilityRole="button"
        accessibilityLabel={[item.name, subtitle, downloadLabel].filter(Boolean).join(', ')}>
        <Text style={[styles.resultName, { color: colors.textPrimary }]}>{item.name}</Text>
        {!!subtitle && <Text style={[styles.resultSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>{subtitle}</Text>}
        {downloadLabel && <Text style={[styles.resultSubtitle, { color: colors.accent }]}>{downloadLabel}</Text>}
      </Pressable>
    );
  };

  const dropdownTree = (top: number, left: number, width: number) => (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable style={[styles.backdrop, { top }]} onPress={closeResults} accessible={false} />
      <View style={[styles.resultsWrapper, { top, left, width }]} pointerEvents="box-none">
        <ScrollView
          style={[styles.resultsBox, { backgroundColor: colors.card }]}
          keyboardShouldPersistTaps="handled">
          {showShortcuts ? (
            <>
              {extraShortcuts?.map(shortcut => (
                <Pressable
                  key={shortcut.label}
                  style={[styles.resultRow, styles.shortcutRow, { borderBottomColor: colors.divider }]}
                  onPress={() => handleExtraShortcut(shortcut.onPress)}
                  accessibilityRole="button"
                  accessibilityLabel={shortcut.label}>
                  <Icon name={shortcut.icon} color={colors.accent} size={18} />
                  <Text style={[styles.resultName, { color: colors.textPrimary }]}>{shortcut.label}</Text>
                </Pressable>
              ))}
              {features.homeWork &&
                (['home', 'work'] as const).map(slot =>
                  homeWork[slot] ? (
                    <Pressable
                      key={slot}
                      style={[styles.resultRow, { borderBottomColor: colors.divider }]}
                      onPress={() => handleSelect(homeWork[slot]!)}
                      accessibilityRole="button"
                      accessibilityLabel={slot === 'home' ? t('Home') : t('Work')}>
                      <Text style={[styles.resultName, { color: colors.textPrimary }]}>
                        {slot === 'home' ? t('Home') : t('Work')}
                      </Text>
                      <Text style={[styles.resultSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                        {homeWork[slot]!.name}
                      </Text>
                    </Pressable>
                  ) : null,
                )}
              {favorites.length > 0 && (
                <>
                  <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{t('Saved places')}</Text>
                  {favorites.map(item => (
                    <Pressable
                      key={item.id}
                      style={[styles.resultRow, { borderBottomColor: colors.divider }]}
                      onPress={() => handleSelect(item)}
                      accessibilityRole="button"
                      accessibilityLabel={[item.name, subtitleFor(item)].filter(Boolean).join(', ')}>
                      <Text style={[styles.resultName, { color: colors.textPrimary }]}>{item.name}</Text>
                      <Text style={[styles.resultSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                        {subtitleFor(item)}
                      </Text>
                    </Pressable>
                  ))}
                </>
              )}
              {recentSearches.length > 0 && (
                <>
                  <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{t('Recent')}</Text>
                  {recentSearches.map(item => (
                    <View key={item.id} style={[styles.recentRow, { borderBottomColor: colors.divider }]}>
                      <Pressable
                        style={[styles.resultRow, styles.recentResult]}
                        onPress={() => handleSelect(item)}
                        accessibilityRole="button"
                        accessibilityLabel={[item.name, subtitleFor(item)].filter(Boolean).join(', ')}>
                        <Text style={[styles.resultName, { color: colors.textPrimary }]}>{item.name}</Text>
                        <Text style={[styles.resultSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                          {subtitleFor(item)}
                        </Text>
                      </Pressable>
                      {onRemoveRecent && (
                        <Pressable
                          style={styles.removeRecent}
                          onPress={() => onRemoveRecent(item.id)}
                          accessibilityRole="button"
                          accessibilityLabel={t('Remove {place} from recent places', { place: item.name })}>
                          <Icon name="x" color={colors.textSecondary} size={17} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                </>
              )}
            </>
          ) : (
            <>
              {savedMatches.length > 0 && (
                <>
                  <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{t('Saved places')}</Text>
                  {savedMatches.map(renderResult)}
                </>
              )}
              {status === 'downloaded' && placeMatches.length > 0 && (
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{t('Downloaded places')}</Text>
              )}
              {placeMatches.map(renderResult)}
              {status === 'downloaded' && results.length === 0 && (
                <Text accessibilityLiveRegion="polite" style={[styles.resultRow, { color: colors.textSecondary }]}>
                  {t('No matches in downloaded areas.')}
                </Text>
              )}
              {status === 'error' && (
                <Text accessibilityLiveRegion="polite" style={[styles.resultRow, { color: colors.textSecondary }]}>
                  {t(savedMatches.length > 0
                    ? 'Online search unavailable. Showing saved places.'
                    : 'Search is unavailable. Check your connection and try again.')}
                </Text>
              )}
              {status === 'ready' && results.length === 0 && savedMatches.length === 0 && (
                <Text accessibilityLiveRegion="polite" style={[styles.resultRow, { color: colors.textSecondary }]}>
                  {t('No places found.')}
                </Text>
              )}
              {canRetry && (
                <Pressable
                  accessibilityRole="button"
                  onPress={retry}
                  style={[styles.resultRow, { borderBottomColor: colors.divider }]}>
                  <Text style={[styles.resultName, { color: colors.accent }]}>{t('Try again')}</Text>
                </Pressable>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );

  // Present in the same native window so results can appear while typing.
  useEffect(() => {
    if (modal.visible && barRect) {
      const left = dropdownInset ?? barRect.x;
      setOverlay(
        `search:${id}`,
        dropdownTree(
          Math.max(dropdownTop, barRect.y + barRect.height + 6),
          left,
          inline || dropdownInset !== undefined ? windowWidth - 2 * left : barRect.width,
        ),
        closeResults,
      );
    } else {
      clearOverlay(`search:${id}`);
    }
  });
  useEffect(() => () => clearOverlay(`search:${id}`), [id]);

  return (
    <View style={embedded || inline ? styles.embeddedContainer : styles.container}>
      <View
        ref={barRef}
        collapsable={false}
        onLayout={showResults ? measureBar : undefined}
        style={[styles.searchBar, embedded ? styles.searchBarEmbedded : [surfaces.floating, surfaces.control, { backgroundColor: colors.card, borderColor: colors.dividerStrong }]]}>
        {!embedded && <View style={styles.searchGlyph}><Icon name="search" color={colors.accent} /></View>}
        <TextInput
          ref={inputRef}
          style={[styles.input, { color: colors.textPrimary }]}
          placeholder={t(placeholder)}
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          placeholderTextColor={colors.textSecondary}
          value={query}
          onChangeText={text => {
            setQuery(text);
            if (!showResults) {
              measureBar();
              setShowResults(true);
            }
          }}
          onFocus={openResults}
          onBlur={() => setShowResults(false)}
          accessibilityLabel={t(placeholder)}
          accessibilityRole="search"
          autoCorrect={false}
          returnKeyType="search"
          submitBehavior="submit"
        />
        {loading && <ActivityIndicator size="small" color={colors.textSecondary} />}
      </View>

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
  // embedded mode has no absolute positioning (the parent card lays it out
  // in normal flex flow) but still needs to actually fill the row's
  // remaining width — a plain `undefined` style here would size to content
  // instead, leaving DirectionsSearchPanel's clear button oddly placed
  // right up against the input rather than pinned to the row's far edge.
  embeddedContainer: {
    flex: 1,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    minHeight: 48,
  },
  searchBarEmbedded: {
    backgroundColor: 'transparent',
    borderRadius: 0,
    paddingHorizontal: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  searchGlyph: { marginRight: 9 },
  shortcutRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10 },
  recentRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  recentResult: { flex: 1, borderBottomWidth: 0 },
  removeRecent: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    fontSize: 16,
    color: '#3a3226',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  resultsWrapper: {
    position: 'absolute',
  },
  resultsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    maxHeight: 280,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
    overflow: 'hidden',
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: '#8a8578',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
  },
  resultRow: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f0ede4',
  },
  resultName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#3a3226',
  },
  resultSubtitle: {
    fontSize: 12,
    color: '#8a8578',
    marginTop: 2,
  },
});
