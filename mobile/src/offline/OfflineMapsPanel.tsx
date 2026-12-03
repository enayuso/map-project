import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../ui/Icon';
import React from 'react';
import {
  ActivityIndicator,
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
import type { PackMetadata } from './api';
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
  label: string;
  suggestedLabel: string;
  onChangeLabel: (label: string) => void;
  onDownloadCurrentArea: () => void;
  onPauseDownload: () => void;
  downloading: boolean;
  mapUnavailable: boolean;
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
  label,
  suggestedLabel,
  onChangeLabel,
  onDownloadCurrentArea,
  onPauseDownload,
  downloading,
  mapUnavailable,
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
  const explicitEdges = Platform.OS === 'android';
  const canPause = downloading && downloadStatus !== null;
  const downloadDisabled = !canPause && (downloading || mapUnavailable || !estimatedTiles);

  return (
    <View pointerEvents="box-none" style={styles.selection}>
      <View pointerEvents="none" style={[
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
      </View>
      <View style={[styles.container, { top: panelTop }]}>
        <View style={[styles.card, { backgroundColor: colors.card }]}>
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

          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            {t('Move or zoom to select an area. New routes need a connection.')}
          </Text>
          {mapUnavailable ? (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('Connect to download a new area.')}</Text>
          ) : estimatedTiles !== null && estimatedTiles > 0 && (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              {estimatedBytes !== null
                ? t('About {size} based on past downloads.', { size: formatBytes(estimatedBytes) })
                : t('About {count} map tiles. Zoom in for a smaller download.', { count: estimatedTiles.toLocaleString() })}
            </Text>
          )}

          <View style={styles.downloadRow}>
            <TextInput
              style={[styles.labelInput, { borderColor: colors.dividerStrong, color: colors.textPrimary }]}
              placeholder={suggestedLabel || t('Name this area (optional)')}
              accessibilityLabel={t('Name this area (optional)')}
              placeholderTextColor={colors.textSecondary}
              value={label}
              onChangeText={onChangeLabel}
              editable={!downloading}
            />
            <Pressable
              style={[styles.downloadButton, { backgroundColor: colors.textPrimary }, downloadDisabled && !downloading && styles.disabled]}
              onPress={canPause ? onPauseDownload : onDownloadCurrentArea}
              disabled={downloadDisabled}
              accessibilityState={{ disabled: downloadDisabled }}
              accessibilityRole="button"
              accessibilityLabel={t(canPause ? 'Pause download' : 'Download')}>
              {downloading && !canPause ? (
                <ActivityIndicator size="small" color={colors.onTextPrimary} />
              ) : (
                <Text style={[styles.downloadLabel, { color: colors.onTextPrimary }]}>{t(canPause ? 'Pause' : 'Download')}</Text>
              )}
            </Pressable>
          </View>

          {downloading && downloadStatus && Number.isFinite(downloadStatus.percentage) && (
            <Text style={[styles.progressText, { color: colors.accent }]}>
              {t('{pct}% — {size} so far', { pct: downloadStatus.percentage.toFixed(0), size: formatBytes(downloadStatus.completedResourceSize) })}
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
              <ScrollView style={{ maxHeight: Math.min(300, height * 0.38) }} keyboardShouldPersistTaps="handled">
                {packs.map(pack => {
                  const area = pack.metadata?.label || t('Unnamed area');
                  const mapReady = pack.resourceCount > 0;
                  const resuming = downloading && downloadStatus?.id === pack.id;
                  const resumeDisabled = mapUnavailable || downloading;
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
                          {mapReady ? t('Map ready · {size}', { size: formatBytes(pack.sizeBytes) })
                            : resuming ? t('Resuming map download…')
                              : pack.sizeBytes > 0 ? t('Download incomplete · {size}', { size: formatBytes(pack.sizeBytes) })
                                : t('Download incomplete')}
                        </Text>
                        {mapReady ? (
                          <>
                            {(pack.hasPlaces || pack.placesStatus === 'ready') && (
                              <Text style={[styles.packSize, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                                {placesDate ? t('Place search ready · {date}', { date: placesDate }) : t('Place search ready')}
                              </Text>
                            )}
                            {pack.placesStatus === 'downloading' || pack.placesStatus === 'too-large' ? (
                              <Text style={[styles.packSize, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                                {t(pack.placesStatus === 'downloading' ? 'Downloading places…' : 'Choose a smaller area to download places.')}
                              </Text>
                            ) : (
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
              </ScrollView>
            </>
          )}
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
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#3a3226',
  },
  closeButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
