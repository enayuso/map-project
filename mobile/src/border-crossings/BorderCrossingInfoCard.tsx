import Icon from '../ui/Icon';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BorderCrossing } from './api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { localized } from '../i18n/localized';

// Bottom-sheet Modal, same pattern as src/places/PlaceCard.tsx and
// src/hazards/HazardInfoCard.tsx — opens from tapping one of the two
// always-visible 🛂 markers on the map (see App.tsx; no toggle button of
// its own, since there are only ever two of these, fixed).

const POSITION_SOURCE_LABELS: Record<BorderCrossing['positionSource'], string> = {
  'border-crossing-point': 'Position: a dedicated border-crossing reference point, not independently surveyed',
  'town-centroid-approximate': "Position: approximate — the border town's centroid, not the exact checkpoint",
};

type Props = {
  // Whether this card is actually allowed to be presented right now — see
  // src/modals/useModalCoordinator.ts's header comment. Independent of
  // `crossing`: can be false while `crossing` is still non-null (another
  // Modal currently has the floor).
  visible: boolean;
  crossing: BorderCrossing | null;
  onClose: () => void;
  onDirections: (crossing: BorderCrossing) => void;
  // Fed to the underlying <Modal> — reports back once its dismiss
  // *animation* has actually finished, which the coordinator needs to
  // know before it's safe to present whatever's next.
  onDismiss?: () => void;
};

export default function BorderCrossingInfoCard({ visible, crossing, onClose, onDirections, onDismiss }: Props) {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={styles.backdrop} pointerEvents="box-none">
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Close')}
        />
        {crossing && (
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{crossing.name}</Text>
              <Pressable
                hitSlop={10}
                style={[styles.closeButton, { backgroundColor: colors.divider }]}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t('Close')}>
                <Icon name="x" color={colors.textPrimary} size={18} />
              </Pressable>
            </View>

            <ScrollView style={styles.body}>
              <Text style={[styles.sectionLabel, { color: colors.accent }]}>{t('Hours')}</Text>
              <Text style={[styles.sectionText, { color: colors.textPrimary }]}>{localized(crossing, 'hours', lang)}</Text>

              <Text style={[styles.sectionLabel, { color: colors.accent }]}>{t('Documents needed')}</Text>
              <Text style={[styles.sectionText, { color: colors.textPrimary }]}>{localized(crossing, 'documentsNeeded', lang)}</Text>

              <Text style={[styles.sectionLabel, { color: colors.accent }]}>{t('Fees')}</Text>
              <Text style={[styles.sectionText, { color: colors.textPrimary }]}>{localized(crossing, 'fees', lang)}</Text>

              <Text style={[styles.sectionLabel, { color: colors.accent }]}>{t('Common scams')}</Text>
              <Text style={[styles.sectionText, { color: colors.textPrimary }]}>{localized(crossing, 'scamWarnings', lang)}</Text>

              <Text style={[styles.positionNote, { color: colors.textSecondary }]}>
                {t(POSITION_SOURCE_LABELS[crossing.positionSource])}
              </Text>
              <Text style={styles.lastVerified}>{t('Last verified {date}', { date: crossing.lastVerifiedAt })}</Text>
            </ScrollView>

            <Pressable
              style={[styles.directionsButton, { backgroundColor: colors.textPrimary }]}
              onPress={() => onDirections(crossing)}
              accessibilityRole="button"
              accessibilityLabel={t('Directions to {place}', { place: crossing.name })}>
              <Text style={[styles.directionsLabel, { color: colors.onTextPrimary }]}>{t('Directions')}</Text>
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 18,
    paddingBottom: 28,
    maxHeight: '75%',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  title: {
    flex: 1,
    fontSize: 17,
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
  body: {
    marginTop: 10,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
  },
  sectionText: {
    fontSize: 13,
    color: '#3a3226',
    marginTop: 2,
    lineHeight: 18,
  },
  positionNote: {
    fontSize: 11,
    color: '#8a8578',
    fontStyle: 'italic',
    marginTop: 12,
  },
  lastVerified: {
    fontSize: 11,
    color: '#a39d8c',
    marginTop: 4,
    marginBottom: 4,
  },
  directionsButton: {
    marginTop: 12,
    backgroundColor: '#3a3226',
    borderRadius: 20,
    paddingVertical: 10,
    alignItems: 'center',
  },
  directionsLabel: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
});
