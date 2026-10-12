import React from 'react';
import { formatDistance } from '../units/units';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { classificationLabel, type Storm } from './storms';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

// Bottom-sheet Modal, same pattern as src/seasonal/SeasonalHighlightsPanel.tsx. Static, offline-safe
// guidance first (NEMO hotline, how shelters work, a short checklist, official links); the live NHC
// storm list sits on top only when reachable. Nothing here is an official Belize warning — the panel
// says so and points to NEMO / the National Meteorological Service.

const NEMO_HOTLINE = '936'; // NEMO Emergency Hotline, as printed in NEMO advisories
const LINKS: { label: string; url: string }[] = [
  { label: 'National Shelter List 2025 (NEMO, PDF)', url: 'https://site.nemo.org.bz/wp-content/uploads/2025/07/National-Shelter-List-2025-revised-June-27.pdf' },
  { label: 'NEMO website', url: 'https://site.nemo.org.bz' },
  { label: 'US National Hurricane Center', url: 'https://www.nhc.noaa.gov' },
];
const CHECKLIST = [
  'Drinking water and food for at least 3 days',
  'Medication, first-aid kit, flashlight and spare batteries',
  'Documents in a waterproof bag, phone charged, power bank',
  'Know your nearest shelter before a storm is announced',
  'Fill the fuel tank and follow NEMO and local authorities',
];
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

type Props = {
  visible: boolean;
  loading: boolean;
  unavailable: boolean;
  storms: Storm[];
  onClose: () => void;
  onDismiss?: () => void;
};

export default function EmergencyPanel({ visible, loading, unavailable, storms, onClose, onDismiss }: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={styles.backdrop} pointerEvents="box-none">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close')} />
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t('🌀 Hurricanes & emergency')}</Text>
            <Pressable
              hitSlop={10}
              style={[styles.closeButton, { backgroundColor: colors.divider }]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('Close')}>
              <Text style={[styles.closeLabel, { color: colors.textPrimary }]}>✕</Text>
            </Pressable>
          </View>

          <ScrollView>
            <Pressable
              style={[styles.callButton, { backgroundColor: '#b3261e' }]}
              onPress={() => Linking.openURL(`tel:${NEMO_HOTLINE}`)}
              accessibilityRole="button"
              accessibilityLabel={t('Call the NEMO emergency hotline {number}', { number: NEMO_HOTLINE })}>
              <Text style={styles.callText}>{t('📞 NEMO emergency hotline: {number}', { number: NEMO_HOTLINE })}</Text>
            </Pressable>

            <Text style={[styles.section, { color: colors.textPrimary }]}>{t('Active Atlantic storms')}</Text>
            {loading && (
              <View style={styles.row}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
                <Text style={[styles.body, { color: colors.textSecondary }]}> {t('Checking the National Hurricane Center…')}</Text>
              </View>
            )}
            {!loading && unavailable && (
              <Text style={[styles.body, { color: colors.textSecondary }]}>{t('Storm information is unavailable right now (are you offline?). The guidance below works offline.')}</Text>
            )}
            {!loading && !unavailable && storms.length === 0 && (
              <Text style={[styles.body, { color: colors.textSecondary }]}>{t('No active Atlantic storms reported by the National Hurricane Center.')}</Text>
            )}
            {storms.map(s => (
              <View key={s.id} style={[styles.card, { borderColor: colors.divider }]}>
                <Text style={[styles.stormName, { color: colors.textPrimary }]}>
                  {t(classificationLabel(s.classification))} {s.name}
                </Text>
                <Text style={[styles.body, { color: colors.textPrimary }]}>
                  {t('Winds {mph} mph · about {dist} from Belize City', { mph: s.windMph, dist: formatDistance(s.distanceKm) })}
                  {s.movementDir != null && s.movementMph != null
                    ? ' · ' + t('moving {dir} at {mph} mph', { dir: COMPASS[Math.round(s.movementDir / 45) % 8], mph: s.movementMph })
                    : ''}
                </Text>
                {s.advisoryUrl && (
                  <Pressable onPress={() => Linking.openURL(s.advisoryUrl!)} accessibilityRole="link" accessibilityLabel={t('Open the official advisory')}>
                    <Text style={[styles.link, { color: colors.accent }]}>{t('Official advisory')}</Text>
                  </Pressable>
                )}
              </View>
            ))}
            <Text style={[styles.note, { color: colors.textSecondary }]}>
              {t('Information only. Belize watches and warnings come from NEMO and the National Meteorological Service.')}
            </Text>

            <Text style={[styles.section, { color: colors.textPrimary }]}>{t('Shelters')}</Text>
            <Text style={[styles.body, { color: colors.textPrimary }]}>
              {t('Shelters open only when NEMO announces it. NEMO\'s list is organised by community: find yours, then the nearest Class A (winds under 110 mph) or Class B (over 110 mph) shelter.')}
            </Text>

            <Text style={[styles.section, { color: colors.textPrimary }]}>{t('Be prepared')}</Text>
            {CHECKLIST.map(item => (
              <Text key={item} style={[styles.body, { color: colors.textPrimary }]}>• {t(item)}</Text>
            ))}

            <Text style={[styles.section, { color: colors.textPrimary }]}>{t('Official sources')}</Text>
            {LINKS.map(l => (
              <Pressable key={l.url} style={styles.linkRow} onPress={() => Linking.openURL(l.url)} accessibilityRole="link" accessibilityLabel={t(l.label)}>
                <Text style={[styles.link, { color: colors.accent }]}>{t(l.label)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { maxHeight: '85%', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontSize: 18, fontWeight: '700', flex: 1 },
  closeButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  closeLabel: { fontSize: 16, fontWeight: '700' },
  callButton: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  callText: { color: '#ffffff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  section: { fontSize: 15, fontWeight: '700', marginTop: 16, marginBottom: 6 },
  body: { fontSize: 13, lineHeight: 19, marginBottom: 3 },
  note: { fontSize: 11, marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, marginTop: 6 },
  stormName: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  linkRow: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
});
