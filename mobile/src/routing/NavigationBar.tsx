import React, { useEffect } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { maneuverIcon } from './navigation';
import { formatBelizeArrivalTime } from './arrivalTime';
import { formatDistance } from '../units/units';
import { useI18n } from '../i18n/I18nContext';

type Props = {
  visible: boolean;
  arrived: boolean;
  icon: number;
  instruction: string;
  distanceToManeuverKm: number;
  remainingDistanceKm: number;
  remainingDurationMin: number;
  /** Travel mode, for the icon next to the remaining time. */
  modeIcon?: string;
  /** Voice guidance: whether it's on, whether to show the toggle at all, and the toggle. */
  /** Posted limit (mph) for the current road when known, shown as a sign beside the speedometer. */
  speedLimitMph?: number | null;
  /** Estimated wall-clock arrival (displayed in Belize time). */
  arrivalTime?: Date | null;
  /** A reroute is being calculated: the banner says so instead of the stale instruction. */
  rerouting?: boolean;
  voiceOn?: boolean;
  voiceAvailable?: boolean;
  onToggleVoice?: () => void;
  // The device's own GPS-derived speed in mph (see navigation.ts's
  // gpsSpeedToMph for why mph, not km/h, and why null means "no current
  // reading" rather than "stationary"), or null while one isn't available
  // yet (no fix, or the device hasn't reported one this tick).
  speedMph: number | null;
  onEnd: () => void;
  /** Share "I'll arrive at …" through the system share sheet (shown while the trip is in progress). */
  onShareEta?: () => void;
  /** Shown instead of "Trip complete" once arrived (distance, time, average speed). */
  summaryText?: string | null;
};

/**
 * Persistent top banner + bottom bar shown during live navigation, replacing
 * the search box/category bar/RoutePanel for the duration. A plain overlay,
 * not a Modal — like the "Directions" button and CategoryBar, this is a
 * single always-mounted control while `visible`, not a list that
 * mounts/unmounts on its own, so it isn't subject to the native-map-
 * touch-swallowing bug that Modal works around elsewhere (see
 * mobile/README.md issue 6).
 */
export default function NavigationBar({
  visible,
  arrived,
  icon,
  instruction,
  distanceToManeuverKm,
  remainingDistanceKm,
  remainingDurationMin,
  speedMph,
  onEnd,
  onShareEta,
  summaryText = null,
  modeIcon = '🚗',
  speedLimitMph = null,
  arrivalTime = null,
  rerouting = false,
  voiceOn = false,
  voiceAvailable = false,
  onToggleVoice,
}: Props) {
  const { t, lang } = useI18n();
  const spoken = arrived ? t("You've arrived") : rerouting ? t('Rerouting…') : instruction;

  // Android announces changes of this text through accessibilityLiveRegion below; iOS has no live
  // regions, so announce the new instruction explicitly (only when a screen reader is on, and only
  // when the instruction itself changes — not on every distance tick).
  useEffect(() => {
    if (Platform.OS !== 'ios' || !visible) return;
    AccessibilityInfo.isScreenReaderEnabled()
      .then(on => {
        if (on) AccessibilityInfo.announceForAccessibility(spoken);
      })
      .catch(() => {});
  }, [visible, spoken]);

  if (!visible) return null;

  // Rounded once and reused below (the badge's displayed digits and its
  // accessibility label must always agree) rather than calling Math.round
  // twice on every render of this hot-path value.
  const roundedSpeedMph = speedMph !== null ? Math.round(speedMph) : null;

  return (
    <>
      <View style={styles.topBanner}>
        <Text style={styles.icon} importantForAccessibility="no" accessibilityElementsHidden>{arrived ? '🏁' : maneuverIcon(icon)}</Text>
        <View style={styles.instructionText}>
          <Text style={styles.instruction} numberOfLines={2} accessibilityLiveRegion="polite">
            {spoken}
          </Text>
          {!arrived && !rerouting && (
            <Text style={styles.distance}>
              {formatDistance(distanceToManeuverKm)}
            </Text>
          )}
        </View>
      </View>

      {/*
       * The live speedometer — a real GPS reading (see App.tsx's
       * navigationSpeedMph/navigation.ts's gpsSpeedToMph), not anything
       * computed from route data, so it's a dedicated badge rather than
       * folded into the route-summary bar below: matches Kakao/Naver's own
       * convention of a glanceable, separate speed dial rather than text
       * buried in a sentence. Hidden (not just showing a stale "0") while
       * no real reading is available yet, same reasoning as the travel-time
       * preview elsewhere in this app degrading to a hint instead of a
       * guess.
       */}
      {roundedSpeedMph !== null && (
        <View
          style={[styles.speedBadge, speedLimitMph !== null && roundedSpeedMph > speedLimitMph + 4 && styles.speedBadgeOver]}
          accessibilityLabel={t('Current speed {mph} miles per hour', { mph: roundedSpeedMph })}>
          <Text style={styles.speedValue}>{roundedSpeedMph}</Text>
          <Text style={styles.speedUnit}>{t('mph')}</Text>
        </View>
      )}

      {speedLimitMph !== null && (
        <View style={styles.limitSign} accessibilityLabel={t('Speed limit {mph} miles per hour', { mph: speedLimitMph })}>
          <Text style={styles.limitValue}>{speedLimitMph}</Text>
          <Text style={styles.limitUnit}>{t('LIMIT')}</Text>
        </View>
      )}

      <View style={styles.bottomBar}>
        <View style={styles.summaryBlock}>
          <Text style={styles.summary}>
            {arrived
              ? summaryText ?? t('Trip complete')
              : `${modeIcon} ${t('{min} min · {dist} remaining', { min: Math.round(remainingDurationMin), dist: formatDistance(remainingDistanceKm) })}`}
          </Text>
          {!arrived && arrivalTime && (
            <Text style={styles.arrival}>
              {t('Arrive {time} (Belize time)', { time: formatBelizeArrivalTime(arrivalTime, lang) })}
            </Text>
          )}
        </View>
        {onShareEta && !arrived && (
          <Pressable
            style={styles.voiceButton}
            onPress={onShareEta}
            accessibilityRole="button"
            accessibilityLabel={t('Share my arrival time')}>
            <Text style={styles.voiceLabel}>📤</Text>
          </Pressable>
        )}
        {voiceAvailable && (
          <Pressable
            style={styles.voiceButton}
            onPress={onToggleVoice}
            accessibilityRole="button"
            accessibilityState={{ selected: voiceOn }}
            accessibilityLabel={voiceOn ? t('Mute voice guidance') : t('Unmute voice guidance')}>
            <Text style={styles.voiceLabel}>{voiceOn ? '🔊' : '🔇'}</Text>
          </Pressable>
        )}
        <Pressable
          style={styles.endButton}
          onPress={onEnd}
          accessibilityRole="button"
          accessibilityLabel={t('End navigation')}>
          <Text style={styles.endLabel}>{t('✕ End')}</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topBanner: {
    position: 'absolute',
    top: 60,
    left: 12,
    right: 12,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#3a3226',
    borderRadius: 14,
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  icon: {
    fontSize: 32,
    color: '#ffffff',
    marginRight: 14,
    width: 40,
    textAlign: 'center',
  },
  instructionText: {
    flex: 1,
  },
  instruction: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  distance: {
    fontSize: 13,
    color: '#e8a23d',
    fontWeight: '600',
    marginTop: 2,
  },
  speedBadge: {
    position: 'absolute',
    bottom: 84, // clear of bottomBar (bottom:32 + its own ~40 height) below
    left: 12,
    zIndex: 9,
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#ffffff',
    borderWidth: 3,
    borderColor: '#3a3226',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  speedBadgeOver: {
    borderColor: '#c0392b',
  },
  limitSign: {
    position: 'absolute',
    bottom: 84,
    left: 82,
    zIndex: 9,
    width: 52,
    height: 62,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 3,
    borderColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
  },
  limitValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111111',
  },
  limitUnit: {
    fontSize: 8,
    fontWeight: '700',
    color: '#111111',
  },
  speedValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#3a3226',
    lineHeight: 24,
  },
  speedUnit: {
    fontSize: 10,
    fontWeight: '700',
    color: '#8a8578',
    marginTop: -2,
  },
  voiceButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 4,
  },
  voiceLabel: {
    fontSize: 18,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 32,
    left: 12,
    right: 76, // stay clear of the locate/zoom/satellite buttons on the right
    zIndex: 9,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  summaryBlock: {
    flex: 1,
  },
  arrival: {
    fontSize: 11,
    color: '#7a7466',
    marginTop: 1,
  },
  summary: {
    fontSize: 13,
    fontWeight: '600',
    color: '#3a3226',
  },
  endButton: {
    backgroundColor: '#c0392b',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginLeft: 8,
  },
  endLabel: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 12,
  },
});
