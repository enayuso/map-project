import { placeCategoryLabel, placeSubtitle } from '../search/placeLabels';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Linking, Pressable, ScrollView, Share, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDistance } from '../units/units';
import { setHome, setWork, useHomeWork } from './homeWork';
import { photosForPlace } from './placePhotos';
import { formatOpeningHours, openStatus } from './openingHours';
import { encodePlusCode } from '../pluscodes/pluscodes';
import { useRemoteConfig } from '../remoteConfig/RemoteConfigContext';
import { findIndexedPlace, type SearchResult } from '../search/api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import Icon from '../ui/Icon';
import MapButton from '../map/MapButton';
import { useReduceMotion } from '../theme/useReduceMotion';
import { usePlaceSheetGesture } from './usePlaceSheetGesture';

export type TravelPreview =
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; distanceKm: number; durationMin: number };

type Props = {
  visible: boolean;
  place: SearchResult | null;
  expanded: boolean;
  peekHeight: number;
  travelPreview: TravelPreview;
  isFavorite: boolean;
  onClose: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onPeekHeightChange: (height: number) => void;
  onDirections: () => void;
  onDirectionsFrom: () => void;
  onToggleFavorite: () => void;
  onReportIssue: () => void;
  onDismiss: () => void;
};

function httpsLink(value: string | undefined) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) return value;
  } catch {}
}

export default function PlaceCard({
  visible, place: selected, expanded, peekHeight, travelPreview, isFavorite, onClose, onExpand, onCollapse, onPeekHeightChange,
  onDirections, onDirectionsFrom, onToggleFavorite, onReportIssue, onDismiss,
}: Props) {
  const { t, lang } = useI18n();
  const { colors, scheme } = useTheme();
  const { features } = useRemoteConfig();
  const homeWork = useHomeWork();
  const { top, bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const wasVisible = useRef(false);
  const reduceMotion = useReduceMotion();
  const sheet = usePlaceSheetGesture(expanded, visible && !!selected, reduceMotion, height, peekHeight, onExpand, onCollapse);

  useEffect(() => {
    // This sheet lives in the map window so the map remains interactive
    // above it; there is no native Modal dismissal to report.
    if (wasVisible.current && !visible) onDismiss();
    wasVisible.current = visible;
  }, [onDismiss, visible]);

  const [indexed, setIndexed] = useState<{ selected: SearchResult; detail: SearchResult } | null>(null);
  useEffect(() => {
    if (!visible || !expanded || !selected?.osmRef || selected.infoSourceUrl) return;
    const controller = new AbortController();
    void findIndexedPlace(selected.osmRef, controller.signal).then(detail => {
      if (!controller.signal.aborted && detail?.infoSourceUrl) setIndexed({ selected, detail });
    }).catch(() => {});
    return () => controller.abort();
  }, [expanded, selected, visible]);

  const place = selected && indexed?.selected === selected
    ? { ...selected, ...indexed.detail, id: selected.id, lat: selected.lat, lon: selected.lon }
    : selected;
  if (!visible || !place) return null;

  const plusCode = features.plusCodes ? encodePlusCode(place.lat, place.lon) : '';
  const coordinates = `${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`;
  const contactPhone = place.phone && /^\+[1-9]\d{7,14}$/.test(place.phone) ? place.phone : undefined;
  const website = httpsLink(place.website);
  const informationSource = httpsLink(place.infoSourceUrl);
  const businessHours = place.hoursKind === 'clinic' ? undefined : place.hours;
  const nowStatus = openStatus(businessHours);
  const arrivalStatus = travelPreview.status === 'ready'
    ? openStatus(businessHours, new Date(Date.now() + travelPreview.durationMin * 60_000))
    : null;
  const rawCategory = place.category?.replaceAll('_', ' ');
  const category = placeCategoryLabel(place.category, lang);
  const context = place.address || place.locality || (place.subtitle === rawCategory ? undefined : place.subtitle);
  const previewLine = [category, context].filter(Boolean).join(' · ');
  const photos = expanded ? photosForPlace(place.osmRef) : undefined;
  const isCorrectable = place.id.startsWith('poi-');

  const shareText = [place.name, placeSubtitle(place, lang), plusCode ? t('Plus Code: {code}', { code: plusCode }) : '', coordinates]
    .filter(Boolean)
    .join('\n');
  const share = () => void Share.share({ message: shareText }).catch(() => {});

  const grabHandle = (
    <View
      {...sheet.gripPanHandlers}
      style={styles.grabArea}
      testID={expanded ? 'place-card-full-grip' : 'place-card-compact-grip'}
      importantForAccessibility="no">
      <View pointerEvents="none" style={[styles.grabber, { backgroundColor: colors.textSecondary }]} />
    </View>
  );

  const travel = travelPreview.status === 'ready'
    ? t('{min} min ({dist}) from you', {
        min: Math.max(1, Math.round(travelPreview.durationMin)),
        dist: formatDistance(travelPreview.distanceKm),
      })
    : undefined;

  const actions = (
    <View style={styles.actions}>
      {features.directions && (
        <MapButton icon="route" flat label={t('Directions to here')} caption={t('Directions')} onPress={onDirections} primary />
      )}
      <MapButton
        icon={isFavorite ? 'check' : 'bookmark'}
        flat
        label={isFavorite ? t('Remove from favorites') : t('Add to favorites')}
        caption={t(isFavorite ? 'Saved' : 'Save')}
        selected={isFavorite}
        onPress={onToggleFavorite}
      />
      <MapButton icon="share-2" flat label={t('Share place')} caption={t('Share')} onPress={share} />
    </View>
  );

  const summary = (
    <>
      <View style={styles.heading}>
        <View style={styles.headingText}>
          <Text accessibilityRole="header" numberOfLines={expanded ? undefined : 2} style={[styles.name, { color: colors.textPrimary }]}>
            {place.name}
          </Text>
          {!!previewLine && (
            <Text numberOfLines={expanded ? undefined : 1} style={[styles.secondary, { color: colors.textSecondary }]}>{previewLine}</Text>
          )}
        </View>
        <MapButton icon="x" label={t('Close place')} onPress={onClose} flush />
      </View>
      {(nowStatus || travel || (!expanded && travelPreview.status !== 'unavailable')) && (
        <View style={[styles.metadata, !expanded && styles.peekMetadata]}>
          {!!nowStatus && (
            <Text style={[styles.metadataLabel, { color: nowStatus === 'open' ? colors.accent : colors.danger }]}>
              {t(nowStatus === 'open' ? 'Open now' : 'Closed now')}
            </Text>
          )}
          {!!travel && (
            <Text numberOfLines={expanded ? undefined : 1} style={[styles.travelTime, { color: colors.textSecondary }]}>
              {travel}
            </Text>
          )}
        </View>
      )}
      {actions}
    </>
  );

  if (!expanded) {
    return (
      <Animated.View
        key="compact"
        {...sheet.panHandlers}
        onLayout={event => onPeekHeightChange(event.nativeEvent.layout.height)}
        style={[styles.peek, {
          backgroundColor: colors.card, borderColor: colors.dividerStrong, maxHeight: height * 0.62,
          paddingBottom: Math.max(bottom, 12), transform: [{ translateY: sheet.translateY }],
        }]}>
        <View pointerEvents="none" style={[styles.peekFill, { backgroundColor: colors.card, height }]} />
        {grabHandle}
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.peekContent} bounces={false}>
          {summary}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Open place details')}
            onPress={onExpand}
            style={[styles.detailsLink, { borderTopColor: colors.divider }]}>
            <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Place details')}</Text>
            <Icon name="chevron-right" color={colors.accent} size={17} />
          </Pressable>
        </ScrollView>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      key="expanded"
      {...sheet.panHandlers}
      accessibilityViewIsModal
      style={[styles.page, { backgroundColor: colors.card, paddingTop: top, paddingBottom: bottom, transform: [{ translateY: sheet.translateY }] }]}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View {...sheet.headerPanHandlers}>
        {grabHandle}
        <View style={[styles.pageHeader, { borderBottomColor: colors.divider }]}>
          <MapButton icon="chevron-left" label={t('Back to map preview')} caption={t('Map')} onPress={sheet.collapse} flush />
          <Text accessibilityRole="header" style={[styles.metadataLabel, { color: colors.textPrimary }]}>{t('Place details')}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.pageContent} bounces={false} scrollEventThrottle={16}
        onScroll={event => { sheet.scrollOffset.current = event.nativeEvent.contentOffset.y; }}>
        {summary}
        {!!photos?.length && (
          <View style={[styles.section, { borderTopColor: colors.divider }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('Photos')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gallery}>
              {photos.map(photo => (
                <View key={photo.title} style={styles.photo}>
                  <Image source={photo.source} style={styles.photoImage} resizeMode="contain" accessible accessibilityLabel={t(photo.alt)} />
                  <View style={styles.photoCredit}>
                    <Text
                      onPress={() => void Linking.openURL(photo.page).catch(() => {})}
                      accessibilityRole="link"
                      style={[styles.credit, { color: colors.accent }]}>{photo.author}</Text>
                    <Text
                      onPress={() => void Linking.openURL(photo.licenseUrl).catch(() => {})}
                      accessibilityRole="link"
                      style={[styles.credit, { color: colors.accent }]}>{photo.license}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
            <Text style={[styles.credit, { color: colors.textSecondary }]}>{t('Photos resized for display')}</Text>
          </View>
        )}
        {(contactPhone || website) && (
          <View style={[styles.section, { borderTopColor: colors.divider }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('Contact')}</Text>
            {contactPhone && (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Call {name}', { name: place.name })}
                onPress={() => void Linking.openURL(`tel:${contactPhone}`).catch(() => {})}
                style={styles.locationAction}>
                <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Call')}</Text>
                <Text style={[styles.secondary, { color: colors.textSecondary }]}>{contactPhone}</Text>
              </Pressable>
            )}
            {website && (
              <Pressable accessibilityRole="link" style={styles.locationAction}
                onPress={() => void Linking.openURL(website).catch(() => {})}>
                <Icon name="arrow-up-right" color={colors.accent} size={17} />
                <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Website')}</Text>
              </Pressable>
            )}
          </View>
        )}
        {!!place.hours && (
          <View style={[styles.section, { borderTopColor: colors.divider }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t(place.hoursKind === 'clinic' ? 'Clinic hours' : 'Hours')}</Text>
            {formatOpeningHours(place.hours, lang, t('Closed'), t('Open 24 hours')).map((line, index) => (
              <Text key={index} style={[styles.secondary, { color: colors.textSecondary }]} selectable>{line}</Text>
            ))}
            {arrivalStatus === 'closed' && nowStatus === 'open' && (
              <Text style={[styles.secondary, { color: colors.danger }]}>{t('May be closed by the time you arrive')}</Text>
            )}
            {arrivalStatus === 'open' && nowStatus === 'closed' && (
              <Text style={[styles.secondary, { color: colors.accent }]}>{t('Should be open by the time you arrive')}</Text>
            )}
          </View>
        )}
        <View style={[styles.section, { borderTopColor: colors.divider }]}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('Location')}</Text>
          {!!context && <Text selectable style={[styles.secondary, { color: colors.textSecondary }]}>{context}</Text>}
          <Text selectable style={[styles.secondary, { color: colors.textSecondary }]}>{coordinates}</Text>
          {!!plusCode && (
            <Pressable accessibilityRole="button" onPress={() => void Share.share({ message: plusCode }).catch(() => {})}
              accessibilityLabel={t('Share Plus Code {code}', { code: plusCode })} style={styles.locationAction}>
              <Icon name="share-2" color={colors.accent} size={17} />
              <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Plus Code: {code}  ·  Share', { code: plusCode })}</Text>
            </Pressable>
          )}
          {features.directions && (
            <Pressable accessibilityRole="button" onPress={onDirectionsFrom} style={styles.locationAction}>
              <Icon name="arrow-up-right" color={colors.accent} size={18} />
              <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Directions from here')}</Text>
            </Pressable>
          )}
        </View>
        {informationSource && (
          <View style={[styles.section, { borderTopColor: colors.divider }]}>
            {place.infoVerifiedOn && (
              <Text style={[styles.secondary, { color: colors.textSecondary }]}>
                {t('Last verified {date}', { date: place.infoVerifiedOn })}
              </Text>
            )}
            <Pressable accessibilityRole="link" style={styles.locationAction}
              onPress={() => void Linking.openURL(informationSource).catch(() => {})}>
              <Icon name="arrow-up-right" color={colors.accent} size={17} />
              <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Information source')}</Text>
            </Pressable>
          </View>
        )}
        {features.homeWork && (
          <View style={[styles.section, { borderTopColor: colors.divider }]}>
            <View style={styles.actions}>
              {(['home', 'work'] as const).map(slot => {
                const saved = homeWork[slot]?.id === place.id;
                return (
                  <MapButton
                    key={slot}
                    icon={saved ? 'check' : slot === 'home' ? 'house' : 'briefcase-business'}
                    flat
                    label={t(saved ? (slot === 'home' ? 'Remove Home' : 'Remove Work') : (slot === 'home' ? 'Set as Home' : 'Set as Work'))}
                    caption={t(saved ? (slot === 'home' ? 'Home' : 'Work') : (slot === 'home' ? 'Set as Home' : 'Set as Work'))}
                    selected={saved}
                    onPress={() => slot === 'home' ? setHome(saved ? null : place) : setWork(saved ? null : place)}
                  />
                );
              })}
            </View>
          </View>
        )}
        {isCorrectable && (
          <Pressable style={[styles.link, { borderTopColor: colors.divider }]} onPress={onReportIssue} accessibilityRole="button">
            <Text style={[styles.metadataLabel, { color: colors.accent }]}>{t('Report a place issue')}</Text>
          </Pressable>
        )}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  peek: {
    position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 13,
    borderTopLeftRadius: 26, borderTopRightRadius: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000', shadowOpacity: 0.19, shadowRadius: 12, shadowOffset: { width: 0, height: -2 },
    elevation: 10,
  },
  peekFill: { position: 'absolute', top: '100%', left: 0, right: 0 },
  grabArea: { height: 32, alignItems: 'center', justifyContent: 'center' },
  grabber: { width: 35, height: 4, borderRadius: 2, opacity: 0.52 },
  peekContent: { paddingHorizontal: 18, paddingTop: 3, gap: 10 },
  page: { ...StyleSheet.absoluteFill, zIndex: 16 },
  pageHeader: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 9 },
  pageContent: { padding: 18, gap: 20 },
  heading: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  headingText: { flex: 1, paddingTop: 5, gap: 4 },
  name: { fontSize: 24, fontWeight: '700', letterSpacing: -0.35 },
  secondary: { fontSize: 14 },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  peekMetadata: { minHeight: 20, flexWrap: 'nowrap' },
  travelTime: { fontSize: 14, flexShrink: 1 },
  metadataLabel: { fontSize: 14, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  detailsLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth },
  locationAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { minHeight: 44, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  section: { paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, gap: 7 },
  gallery: { gap: 12 },
  photo: { width: 230 },
  photoImage: { width: 230, height: 154, borderRadius: 10 },
  photoCredit: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
  credit: { fontSize: 12, paddingVertical: 7 },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
});
