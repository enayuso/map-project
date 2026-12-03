import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDistance } from '../units/units';
import {
  ActivityIndicator,
  Animated,
  useWindowDimensions,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Costing, RouteResult } from './api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { useReduceMotion } from '../theme/useReduceMotion';
import Icon from '../ui/Icon';
import { COSTING_ICONS, COSTING_LABELS, maneuverIcon } from './navigation';

// A real drag-to-expand bottom sheet, not a fixed box — matching Kakao/
// Naver's own route panel, which opens collapsed to just the essentials
// (distance/time/Start) and only shows the full turn list once you
// deliberately drag it up. Two snap points, height-animated (not
// translateY): PEEK_HEIGHT is exported so App.tsx's route auto-fit
// (Camera.fitBounds's bottom padding) always reserves exactly the space
// this panel actually occupies at rest, rather than an independent guess
// that can drift out of sync with this file's own layout.
export const PEEK_HEIGHT = 231;
export const ALTERNATIVES_ROW_HEIGHT = 74;
const EXPANDED_FRACTION = 0.68; // of screen height, for the dragged-open state
// Past the halfway point between the two heights (or a fast enough upward
// flick), a release snaps to expanded rather than back to peek.
const VELOCITY_FLICK_THRESHOLD = 0.5;

type Props = {
  visible: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  route: RouteResult | null;
  costing: Costing;
  onChangeCosting: (c: Costing) => void;
  // Belize-specific "prefer paved roads" toggle (see src/routing/api.ts's
  // RouteOptions doc comment) — only ever shown for costing === 'auto',
  // since an unpaved path is normal, not a defect, for walking/biking.
  preferPaved: boolean;
  onTogglePreferPaved: () => void;
  onClear: () => void;
  onStartNavigation: () => void;
  onSearchAlongRoute: () => void;
  directionsSaved?: boolean;
  onToggleSavedDirections?: () => void;
  /** Share the route as GPX text; omitted/false hides the button (console feature flag). */
  gpxEnabled?: boolean;
  onShareGpx?: () => void;
  /** All route options Valhalla found (best first); the chip row shows when there is more than one. */
  alternatives?: { distanceKm: number; durationMin: number }[];
  selectedIndex?: number;
  onSelectAlternative?: (index: number) => void;
  // Fires once this Modal's own dismiss animation has actually finished —
  // see useAlongRoute.ts's header comment for why AlongRouteSheet's own
  // Modal needs to wait for that, not just for `visible` to flip.
  onDismiss?: () => void;
  onPeekLayout?: (height: number) => void;
};

export default function RoutePanel({
  visible,
  loading,
  error,
  onRetry,
  route,
  costing,
  onChangeCosting,
  preferPaved,
  onTogglePreferPaved,
  onClear,
  onStartNavigation,
  onSearchAlongRoute,
  directionsSaved = false,
  onToggleSavedDirections,
  gpxEnabled = false,
  onShareGpx,
  alternatives = [],
  selectedIndex = 0,
  onSelectAlternative,
  onDismiss,
  onPeekLayout,
}: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const fastestDuration = Math.min(...alternatives.map(option => option.durationMin));
  // Extra room for the alternatives row so the Start button stays inside the collapsed sheet.
  const peek = PEEK_HEIGHT + (alternatives.length > 1 ? ALTERNATIVES_ROW_HEIGHT : 0);
  const expandedHeight = Math.max(peek, windowHeight * EXPANDED_FRACTION);
  const midpoint = (peek + expandedHeight) / 2;

  const heightAnim = useRef(new Animated.Value(peek)).current;
  const isExpandedRef = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const dragStartHeightRef = useRef(peek);

  const snapTo = useCallback((height: number) => {
    isExpandedRef.current = height > peek;
    setExpanded(isExpandedRef.current);
    heightAnim.stopAnimation();
    if (reduceMotion) {
      heightAnim.setValue(height);
    } else {
      Animated.spring(heightAnim, {
        toValue: height,
        useNativeDriver: false,
        bounciness: 0,
      }).start();
    }
  }, [heightAnim, peek, reduceMotion]);

  useEffect(() => {
    snapTo(peek);
  }, [route, peek, snapTo]);

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 6,
    onPanResponderGrant: () => {
      heightAnim.stopAnimation();
      dragStartHeightRef.current = isExpandedRef.current ? expandedHeight : peek;
    },
    onPanResponderMove: (_, gesture) => {
      const next = dragStartHeightRef.current - gesture.dy;
      heightAnim.setValue(Math.max(peek, Math.min(expandedHeight, next)));
    },
    onPanResponderRelease: (_, gesture) => {
      const current = dragStartHeightRef.current - gesture.dy;
      const shouldExpand = gesture.vy < -VELOCITY_FLICK_THRESHOLD ||
        (gesture.vy <= VELOCITY_FLICK_THRESHOLD && current > midpoint);
      snapTo(shouldExpand ? expandedHeight : peek);
    },
    onPanResponderTerminate: () => snapTo(isExpandedRef.current ? expandedHeight : peek),
  }), [heightAnim, expandedHeight, peek, midpoint, snapTo]);

  return (
    // Rendered in a Modal, not a plain overlay View — a native MapView
    // sibling can swallow touches meant for an absolutely-positioned RN
    // overlay (facebook/react-native#35612); see src/search/SearchBox.tsx
    // for the first time we hit this and mobile/README.md issue 6.
    //
    // onDismiss matters here specifically because of AlongRouteSheet: two
    // <Modal>s can't both be presented at once from the same presenting
    // view controller — iOS logs "Attempt to present ... which is already
    // presenting ..." and silently drops the second one. useAlongRoute.ts
    // hides this Modal first and waits for onDismiss (this callback) before
    // presenting AlongRouteSheet's own Modal, rather than guessing at a
    // delay long enough for the slide-out animation to finish.
    <Modal transparent visible={visible} animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClear} onDismiss={onDismiss}>
      <View style={styles.backdrop} pointerEvents="box-none">
        <Animated.View
          style={[styles.panel, { backgroundColor: colors.card, height: heightAnim }]}
          onLayout={({ nativeEvent: { layout } }) => {
            if (Math.abs(layout.height - peek) < 1) onPeekLayout?.(layout.height);
          }}>
          {/* Drag handle + header are the only pan-responder surface — the
           * scrollable maneuver list below keeps its own native scroll
           * gesture once expanded, rather than fighting this one. */}
          <View {...panResponder.panHandlers}>
            {/* Tap works everywhere; dragging is unreliable on Android (the
              * gesture isn't claimed there), so the handle doubles as a toggle. */}
            <Pressable
              onPress={() => snapTo(isExpandedRef.current ? peek : expandedHeight)}
              hitSlop={{ top: 8, bottom: 8, left: 60, right: 60 }}
              accessibilityRole="button"
              accessibilityLabel={expanded ? t('Collapse directions') : t('Expand directions')}
              accessibilityState={{ expanded }}>
              <View style={[styles.dragHandle, { backgroundColor: colors.dividerStrong }]} />
            </Pressable>
            <View style={styles.costingRow}>
              {(Object.keys(COSTING_LABELS) as Costing[]).map(c => (
                <Pressable
                  key={c}
                  style={[
                    styles.costingButton,
                    { backgroundColor: costing === c ? colors.selected : colors.divider },
                  ]}
                  onPress={() => onChangeCosting(c)}
                  accessibilityRole="button"
                  accessibilityLabel={t(COSTING_LABELS[c])}
                  accessibilityState={{ selected: costing === c }}>
                  <Icon name={COSTING_ICONS[c]} color={costing === c ? colors.accent : colors.textSecondary} size={17} />
                  <Text
                    style={[
                      styles.costingLabel,
                      { color: costing === c ? colors.accent : colors.textPrimary },
                    ]}>
                    {t(COSTING_LABELS[c])}
                  </Text>
                </Pressable>
              ))}
              <Pressable
                style={[styles.clearButton, { backgroundColor: colors.divider }]}
                onPress={onClear}
                accessibilityRole="button"
                accessibilityLabel={t('Clear route')}>
                <Icon name="x" color={colors.textPrimary} size={18} />
              </Pressable>
            </View>

            {alternatives.length > 1 && (
              <ScrollView horizontal style={styles.alternativesScroll} contentContainerStyle={styles.alternativesRow}
                showsHorizontalScrollIndicator={false} nestedScrollEnabled>
                {alternatives.map((option, index) => {
                  const selected = index === selectedIndex;
                  const minutes = Math.round(option.durationMin);
                  const distance = formatDistance(option.distanceKm);
                  const extraMinutes = minutes - Math.round(fastestDuration);
                  const comparison = option.durationMin === fastestDuration ? t('Fastest')
                    : extraMinutes > 0 ? t('+{min} min', { min: extraMinutes }) : '';
                  const labelColor = selected ? colors.onTextPrimary : colors.textPrimary;
                  const routeLabel = t('Route {n}: {min} min, {dist}', { n: index + 1, min: minutes, dist: distance });
                  return (
                    <Pressable
                      key={index}
                      style={[styles.alternativeChip, { backgroundColor: selected ? colors.textPrimary : colors.divider }]}
                      onPress={() => onSelectAlternative?.(index)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={[routeLabel, comparison].filter(Boolean).join(', ')}>
                      <Text style={[styles.alternativeTime, { color: labelColor }]}>{minutes} {t('min')}</Text>
                      <Text style={[styles.alternativeDetail, { color: selected ? labelColor : colors.textSecondary }]}>
                        {[distance, comparison].filter(Boolean).join(' · ')}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {costing === 'auto' && (
              <Pressable
                style={styles.preferPavedRow}
                onPress={onTogglePreferPaved}
                accessibilityRole="switch"
                accessibilityLabel={t('Prefer paved roads')}
                accessibilityState={{ checked: preferPaved }}>
                <View
                  style={[
                    styles.checkbox,
                    { borderColor: colors.textSecondary },
                    preferPaved && { backgroundColor: colors.action, borderColor: colors.action },
                  ]}>
                  {preferPaved && <Icon name="check" color={colors.onAction} size={15} />}
                </View>
                <Text style={[styles.preferPavedLabel, { color: colors.textSecondary }]}>
                  {t('Prefer paved roads')}
                </Text>
              </Pressable>
            )}

            {loading && (
              <View style={styles.centerRow}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
                <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{t('Finding route…')}</Text>
              </View>
            )}

            {error && !loading && (
              <View style={styles.errorRow}>
                <Text accessibilityLiveRegion="polite" style={[styles.errorText, { color: colors.danger }]}>
                  {t(error)}
                </Text>
                <Pressable
                  style={[styles.retryButton, { backgroundColor: colors.divider }]}
                  onPress={onRetry}
                  accessibilityRole="button"
                  accessibilityLabel={t('Retry route')}>
                  <Text style={[styles.retryLabel, { color: colors.textPrimary }]}>{t('Retry')}</Text>
                </Pressable>
              </View>
            )}

            {route && !loading && (
              <>
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryText, { color: colors.textPrimary }]}>
                    {t('{dist} · {min} min', { dist: formatDistance(route.distanceKm), min: Math.round(route.durationMin) })}
                  </Text>
                  {route.hasFerry && (
                    <View style={styles.ferryBadge}><Icon name="ship" color={colors.accent} size={15} /><Text style={{ color: colors.accent }}>{t('includes ferry')}</Text></View>
                  )}
                </View>
                <View style={styles.actionRow}>
                  <Pressable
                    style={[styles.startButton, { backgroundColor: colors.action }]}
                    onPress={onStartNavigation}
                    accessibilityRole="button"
                    accessibilityLabel={t('Start navigation')}>
                    <Icon name="navigation" color={colors.onAction} size={17} />
                    <Text style={[styles.startLabel, { color: colors.onAction }]}>{t('Start')}</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.alongRouteButton, { backgroundColor: colors.divider }]}
                    onPress={onSearchAlongRoute}
                    accessibilityRole="button"
                    accessibilityLabel={t('Search along route')}>
                    <Icon name="search" color={colors.textPrimary} />
                  </Pressable>
                  {onToggleSavedDirections && (
                    <Pressable
                      style={[styles.alongRouteButton, { backgroundColor: directionsSaved ? colors.selected : colors.divider }]}
                      onPress={onToggleSavedDirections}
                      accessibilityRole="button"
                      accessibilityLabel={directionsSaved ? t('Remove saved directions') : t('Save directions')}
                      accessibilityState={{ selected: directionsSaved }}>
                      <Icon name={directionsSaved ? 'check' : 'bookmark'} color={directionsSaved ? colors.accent : colors.textPrimary} />
                    </Pressable>
                  )}
                  {gpxEnabled && (
                    <Pressable
                      style={[styles.alongRouteButton, { backgroundColor: colors.divider }]}
                      onPress={onShareGpx}
                      accessibilityRole="button"
                      accessibilityLabel={t('Share route as GPX')}>
                      <Icon name="share-2" color={colors.textPrimary} />
                    </Pressable>
                  )}
                </View>
                <Pressable onPress={() => snapTo(isExpandedRef.current ? peek : expandedHeight)}>
                  <Text style={[styles.dragHint, { color: colors.textSecondary }]}>{t('Tap or drag up for full directions')}</Text>
                </Pressable>
              </>
            )}
          </View>

          {route && !loading && (
            <ScrollView style={styles.maneuverList} keyboardShouldPersistTaps="handled">
              {route.maneuvers.map((m, i) => (
                <View key={i} style={[styles.maneuverRow, { borderBottomColor: colors.divider }]}>
                  <Icon name={maneuverIcon(m.type)} color={colors.accent} size={19} />
                  <Text style={[styles.maneuverText, { color: colors.textPrimary }]}>{m.instruction}</Text>
                </View>
              ))}
            </ScrollView>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  panel: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 8,
    paddingHorizontal: 14,
    paddingBottom: 16,
    overflow: 'hidden', // critical: clips the maneuver list to whatever height is currently animated, rather than letting it visually spill out below the peek height
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  dragHandle: {
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#e5e1d6',
    alignSelf: 'center',
    marginBottom: 10,
  },
  costingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  costingButton: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 12,
    backgroundColor: '#f0ede4',
    marginRight: 8,
  },
  costingLabel: {
    fontSize: 13,
    color: '#3a3226',
    fontWeight: '600',
  },
  alternativesScroll: { flexGrow: 0, marginBottom: 10 },
  alternativesRow: { gap: 8 },
  alternativeChip: {
    minWidth: 100,
    minHeight: 52,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  alternativeTime: { fontSize: 16, fontWeight: '700' },
  alternativeDetail: { fontSize: 12, fontWeight: '500' },
  clearButton: {
    marginLeft: 'auto',
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  preferPavedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    marginRight: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preferPavedLabel: {
    fontSize: 13,
    fontWeight: '600',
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
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  errorText: {
    flex: 1,
  },
  retryButton: {
    minHeight: 44,
    borderRadius: 20,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  retryLabel: {
    fontWeight: '600',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  summaryText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#3a3226',
  },
  ferryBadge: {
    marginLeft: 10, flexDirection: 'row', alignItems: 'center', gap: 5,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  startButton: {
    flex: 1,
    minHeight: 44, flexDirection: 'row', gap: 8, justifyContent: 'center',
    borderRadius: 13,
    paddingVertical: 6,
    alignItems: 'center',
  },
  startLabel: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  alongRouteButton: {
    marginLeft: 8,
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHint: {
    textAlign: 'center',
    fontSize: 11,
    color: '#8a8578',
    marginTop: 8,
  },
  maneuverList: {
    flex: 1,
    marginTop: 8,
  },
  maneuverRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0ede4',
  },
  maneuverText: {
    flex: 1,
    fontSize: 14,
    color: '#3a3226',
  },
});
