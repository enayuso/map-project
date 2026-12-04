import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../ui/Icon';
import React from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import type { LngLatBounds, OfflinePackStatus } from '@maplibre/maplibre-react-native';
import type { OfflineStyle, PackMetadata } from './api';
import { DISTRICT_LICENSE_URL, DISTRICT_SOURCE_URL, OFFLINE_DISTRICT_IDS, OFFLINE_DISTRICTS, type OfflineSelection } from './districts';
import { MAX_CUSTOM_OFFLINE_TILES } from './estimate';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

export type PlaceDownloadStatus = 'missing' | 'downloading' | 'ready' | 'failed' | 'too-large';

export type PackListItem = {
  id: string;
  bounds: LngLatBounds;
  metadata: PackMetadata;
  sizeBytes: number;
  tileCount: number;
  resourceCount: number;
  hasPlaces: boolean;
  placesStatus: PlaceDownloadStatus;
  placesDownloadedAt?: string;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  selection: OfflineSelection;
  onSelectArea: (selection: OfflineSelection) => void;
  downloadStyle: OfflineStyle;
  label: string;
  suggestedLabel: string;
  onChangeLabel: (label: string) => void;
  onDownload: () => void;
  onPauseDownload: () => void;
  downloading: boolean;
  mapUnavailable: boolean;
  satelliteAvailable: boolean;
  downloadStatus: OfflinePackStatus | null;
  downloadError: string | null;
  packs: PackListItem[];
  estimatedTiles: number | null;
  estimatedBytes: number | null;
  onResumePack: (id: string) => void;
  onDownloadPackPlaces: (id: string) => void;
  onDeletePack: (id: string) => void;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function OfflineMapsPanel({
  visible,
  onClose,
  selection,
  onSelectArea,
  downloadStyle,
  label,
  suggestedLabel,
  onChangeLabel,
  onDownload,
  onPauseDownload,
  downloading,
  mapUnavailable,
  satelliteAvailable,
  downloadStatus,
  downloadError,
  packs,
  estimatedTiles,
  estimatedBytes,
  onResumePack,
  onDownloadPackPlaces,
  onDeletePack,
}: Props) {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  const panelTop = Math.max(60, insets.top + 18);
  const custom = selection === 'custom';
  const district = selection && !custom ? OFFLINE_DISTRICTS[selection] : null;
  const districtAlreadyListed = district && packs.some(pack => pack.metadata?.districtId === selection && pack.metadata.style === downloadStyle);
  const oversized = custom && (estimatedTiles ?? 0) > MAX_CUSTOM_OFFLINE_TILES;
  const explicitEdges = Platform.OS === 'android';
  const canPause = downloading && downloadStatus !== null;
  const downloadDisabled = !canPause && (downloading || mapUnavailable || !estimatedTiles || oversized || !!districtAlreadyListed);

  return (
    <View pointerEvents="box-none" style={styles.selection}>
      {custom && <View pointerEvents="none" style={[
        styles.coverageFrame,
        { top: explicitEdges ? panelTop - 15 : insets.top, bottom: insets.bottom },
        !explicitEdges && [styles.roundedFrame, { borderColor: colors.accent }],
      ]}>
        {explicitEdges && (
          <>
            <View style={[styles.horizontalEdge, { top: 0, backgroundColor: colors.accent }]} />
            <View style={[styles.horizontalEdge, { bottom: 0, backgroundColor: colors.accent }]} />
            <View style={[styles.verticalEdge, { left: 0, backgroundColor: colors.accent }]} />
            <View style={[styles.verticalEdge, { right: 0, backgroundColor: colors.accent }]} />
          </>
        )}
      </View>}
      <View style={[styles.container, { top: panelTop }]}>
        <View style={[styles.card, { backgroundColor: colors.card,
          maxHeight: Math.max(134, height - panelTop - insets.bottom - (custom ? 152 : 24)) }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{t('Offline maps')}</Text>
            <Pressable
              hitSlop={10}
              style={[styles.closeButton, { backgroundColor: colors.divider }]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('Close')}>
              <Icon name="x" color={colors.textPrimary} size={18} />
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" style={styles.content}>
            <View style={[styles.modeRow, { backgroundColor: colors.divider }]}>
              {([{ label: 'Districts', value: null }, { label: 'Custom area', value: 'custom' }] as const).map(mode => {
                const selected = custom === (mode.value === 'custom');
                return (
                  <Pressable key={mode.label} accessibilityRole="button" accessibilityState={{ selected, disabled: downloading }}
                    disabled={downloading} onPress={() => { if (!selected) onSelectArea(mode.value); }}
                    style={[styles.modeButton, selected && { backgroundColor: colors.card }]}>
                    <Text style={[styles.modeLabel, { color: selected ? colors.accent : colors.textSecondary }]}>{t(mode.label)}</Text>
                  </Pressable>
                );
              })}
            </View>
            {custom ? (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('Move or zoom the map to choose a smaller area.')}</Text>
            ) : (
              <View style={styles.districtGrid}>
                {OFFLINE_DISTRICT_IDS.map(id => {
                  const selected = id === selection;
                  return (
                    <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected, disabled: downloading }}
                      disabled={downloading} onPress={() => onSelectArea(id)} style={[styles.districtButton, {
                        borderColor: selected ? colors.accent : colors.dividerStrong,
                        backgroundColor: selected ? colors.selected : colors.card,
                      }]}>
                      {selected && <Icon name="check" color={colors.accent} size={15} />}
                      <Text style={[styles.modeLabel, styles.districtLabel, { color: selected ? colors.accent : colors.textPrimary }]}>{t(OFFLINE_DISTRICTS[id].name)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {!custom && (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>
                {t('For offshore reefs or finer street detail, use Custom area.')}
              </Text>
            )}
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              {t('{style} map · New routes need a connection.', { style: t(downloadStyle === 'hybrid' ? 'Satellite' : 'Standard') })}
            </Text>
            {mapUnavailable ? (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('Connect to download a new area.')}</Text>
            ) : districtAlreadyListed ? (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('This district is already in your downloads.')}</Text>
            ) : oversized ? (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('Zoom in to download a smaller area.')}</Text>
            ) : estimatedTiles !== null && estimatedTiles > 0 && (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>
                {estimatedBytes !== null
                  ? t('About {size} based on past downloads.', { size: formatBytes(estimatedBytes) })
                  : t('About {count} map tiles.', { count: estimatedTiles.toLocaleString(lang === 'es' ? 'es-BZ' : 'en-BZ') })}
              </Text>
            )}

            <View style={styles.downloadRow}>
              {custom && <TextInput
                style={[styles.labelInput, { borderColor: colors.dividerStrong, color: colors.textPrimary }]}
                placeholder={suggestedLabel || t('Name this area (optional)')}
                accessibilityLabel={t('Name this area (optional)')}
                placeholderTextColor={colors.textSecondary}
                value={label}
                onChangeText={onChangeLabel}
                editable={!downloading}
              />}
              <Pressable
                style={[styles.downloadButton, !custom && styles.districtDownload, { backgroundColor: colors.action }, downloadDisabled && !downloading && styles.disabled]}
                onPress={canPause ? onPauseDownload : onDownload}
                disabled={downloadDisabled}
                accessibilityState={{ disabled: downloadDisabled }}
                accessibilityRole="button"
                accessibilityLabel={canPause ? t('Pause download') : district ? t('Download {area}', { area: t(district.name) }) : t('Download')}>
                {downloading && !canPause ? (
                  <ActivityIndicator size="small" color={colors.onAction} />
                ) : (
                  <Text style={[styles.downloadLabel, { color: colors.onAction }]}>{t(canPause ? 'Pause' : 'Download')}</Text>
                )}
              </Pressable>
            </View>

            {downloading && downloadStatus && Number.isFinite(downloadStatus.percentage) && (
              <Text style={[styles.progressText, { color: colors.accent }]}>
                {t('{pct}% — {size} so far', {
                  // Native can report 99.9% while one or more tiles are still missing.
                  pct: String(Math.max(0, Math.min(99, Math.floor(downloadStatus.percentage)))),
                  size: formatBytes(downloadStatus.completedResourceSize),
                })}
              </Text>
            )}
            {downloadError && (
              <Text accessibilityLiveRegion="polite" style={[styles.errorText, { color: downloading ? colors.textSecondary : colors.danger }]}>
                {downloadError}
              </Text>
            )}

            {packs.length > 0 && (
              <>
                <View style={[styles.divider, { backgroundColor: colors.dividerStrong }]} />
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('Downloaded areas')}</Text>
                {packs.map(pack => {
                  const id = pack.metadata?.districtId;
                  const districtName = id ? OFFLINE_DISTRICTS[id]?.name : undefined;
                  const area = districtName ? t(districtName) : pack.metadata?.label || t('Unnamed area');
                  const mapReady = pack.resourceCount > 0;
                  const style = pack.metadata?.style;
                  const styleLabel = style === 'basic' ? t('Standard') : style === 'hybrid' ? t('Satellite') : null;
                  const resuming = downloading && downloadStatus?.id === pack.id;
                  const resumeDisabled = mapUnavailable || downloading;
                  const mapStatus = mapReady ? t('Map ready · {size}', { size: formatBytes(pack.sizeBytes) })
                    : resuming ? t('Resuming map download…')
                      : pack.sizeBytes > 0 ? t('Download incomplete · {size}', { size: formatBytes(pack.sizeBytes) })
                        : t('Download incomplete');
                  const placesDate = pack.placesDownloadedAt && new Date(pack.placesDownloadedAt).toLocaleDateString(
                    lang === 'es' ? 'es-BZ' : 'en-BZ', { dateStyle: 'medium', timeZone: 'America/Belize' },
                  );
                  const action = pack.placesStatus === 'failed' ? 'Retry place download'
                    : pack.hasPlaces ? 'Update places' : 'Download places';
                  return (
                    <View key={pack.id} style={[styles.packRow, { borderBottomColor: colors.divider }]}>
                      <View style={styles.packInfo}>
                        <Text style={[styles.packLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                          {area}
                        </Text>
                        <Text style={[styles.packSize, { color: colors.textSecondary }]}>
                          {styleLabel ? t('{style} · {status}', { style: styleLabel, status: mapStatus }) : mapStatus}
                        </Text>
                        {mapReady ? (
                          <>
                            {(pack.hasPlaces || pack.placesStatus === 'ready') && (
                              <Text style={[styles.packSize, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                                {placesDate ? t('Place search ready · {date}', { date: placesDate }) : t('Place search ready')}
                              </Text>
                            )}
                            {style === 'hybrid' && !satelliteAvailable && (
                              <Text style={[styles.packSize, { color: colors.textSecondary }]}>{t('Satellite view is unavailable.')}</Text>
                            )}
                            {(pack.placesStatus === 'downloading' || pack.placesStatus === 'too-large') && (
                              <Text style={[styles.packSize, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                                {t(pack.placesStatus === 'downloading' ? 'Downloading places…' : 'Choose a smaller area to download places.')}
                              </Text>
                            )}
                            {pack.placesStatus !== 'downloading' && pack.placesStatus !== 'too-large' && (
                              <Pressable
                                style={styles.placesButton}
                                onPress={() => onDownloadPackPlaces(pack.id)}
                                accessibilityRole="button"
                                accessibilityLabel={t('{action} for {area}', { action: t(action), area })}>
                                <Text style={[styles.placesLabel, { color: colors.accent }]}>{t(action)}</Text>
                              </Pressable>
                            )}
                          </>
                        ) : !resuming && (
                          <Pressable
                            style={[styles.placesButton, resumeDisabled && styles.disabled]}
                            onPress={() => onResumePack(pack.id)}
                            disabled={resumeDisabled}
                            accessibilityRole="button"
                            accessibilityLabel={t('Resume download for {area}', { area })}
                            accessibilityState={{ disabled: resumeDisabled }}>
                            <Text style={[styles.placesLabel, { color: colors.accent }]}>{t('Resume download')}</Text>
                          </Pressable>
                        )}
                      </View>
                      <Pressable
                        style={[styles.deleteButton, { backgroundColor: colors.divider }, resuming && styles.disabled]}
                        onPress={() => onDeletePack(pack.id)}
                        disabled={resuming}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={t('Delete {area}', { area })}>
                        <Text style={[styles.deleteLabel, { color: colors.danger }]}>{t('Delete')}</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </>
            )}
            {!custom && (
              <View style={styles.sourceRow}>
                <Pressable accessibilityRole="link" style={styles.source}
                  onPress={() => void Linking.openURL(DISTRICT_SOURCE_URL).catch(() => {})}>
                  <Text style={[styles.packSize, { color: colors.textSecondary }]}>
                    {t('District coverage · geoBoundaries / Golbez')}
                  </Text>
                </Pressable>
                <Pressable accessibilityRole="link" style={styles.source}
                  onPress={() => void Linking.openURL(DISTRICT_LICENSE_URL).catch(() => {})}>
                  <Text style={[styles.packSize, { color: colors.accent }]}>CC BY 2.5</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  disabled: {
    opacity: 0.5,
  },
  selection: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
  },
  coverageFrame: {
    ...StyleSheet.absoluteFill,
    margin: 5,
  },
  roundedFrame: {
    borderWidth: 2,
    borderRadius: 18,
  },
  horizontalEdge: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
  },
  verticalEdge: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
  },
  container: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 10,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  content: { flexShrink: 1, flexGrow: 0 },
  modeRow: { flexDirection: 'row', padding: 3, borderRadius: 12, marginBottom: 10 },
  modeButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 9, paddingHorizontal: 6 },
  modeLabel: { fontSize: 14, fontWeight: '600' },
  districtGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 6 },
  districtButton: { width: '49%', borderWidth: 1, borderRadius: 10, minHeight: 44, padding: 8, flexDirection: 'row', gap: 6, alignItems: 'center' },
  districtLabel: { flexShrink: 1 },
  districtDownload: { flex: 1 },
  sourceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  source: { minHeight: 44, justifyContent: 'center' },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#3a3226',
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontSize: 12,
    color: '#8a8578',
    marginTop: 6,
    marginBottom: 10,
  },
  downloadRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e5e1d6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#3a3226',
    marginRight: 8,
  },
  downloadButton: {
    minHeight: 44,
    backgroundColor: '#3a3226',
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadLabel: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  progressText: {
    marginTop: 8,
    fontSize: 12,
    color: '#2b6cb0',
    fontWeight: '600',
  },
  errorText: {
    marginTop: 8,
    fontSize: 12,
    color: '#b3261e',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e5e1d6',
    marginVertical: 10,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#3a3226',
    marginBottom: 6,
  },
  packRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0ede4',
  },
  packInfo: {
    flex: 1,
    marginRight: 8,
  },
  packLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3a3226',
  },
  packSize: {
    fontSize: 12,
    color: '#8a8578',
    marginTop: 2,
  },
  placesButton: {
    minWidth: 44,
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  placesLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  deleteButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#f0ede4',
    borderRadius: 14,
  },
  deleteLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#b3261e',
  },
});
