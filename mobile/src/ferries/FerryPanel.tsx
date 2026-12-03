import Icon from '../ui/Icon';
import React from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { scheduleNeedsVerification, type FerryRoute } from './api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { localized } from '../i18n/localized';

const BUS_BOOKING_URL = 'https://nationalbusbelize.com/nbc';

type Props = {
  visible: boolean;
  loading: boolean;
  error: string | null;
  routes: FerryRoute[];
  onClose: () => void;
  // Fed to the underlying <Modal> — see src/modals/useModalCoordinator.ts's
  // header comment for why this app's Modal-based panels report their own
  // dismiss completion back rather than just driving `visible` directly.
  onDismiss?: () => void;
};

export default function FerryPanel({ visible, loading, error, routes, onClose, onDismiss }: Props) {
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
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{t('Ferries & buses')}</Text>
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
            {t('Scheduled sailings. Confirm departure times and terminals with your operator.')}
          </Text>

          <Pressable
            style={styles.busLink}
            onPress={() => Linking.openURL(BUS_BOOKING_URL)}
            accessibilityRole="link">
            <Text style={[styles.operatorName, { color: colors.accent }]}>{t('National Bus Company booking')} ↗</Text>
          </Pressable>

          {loading && (
            <View style={styles.centerRow}>
              <ActivityIndicator size="small" color={colors.textSecondary} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{t('Loading routes…')}</Text>
            </View>
          )}
          {error && !loading && <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>}

          {!loading && !error && (
            <ScrollView style={styles.list}>
              {routes.map(route => (
                <View key={route.id} style={[styles.card, { backgroundColor: colors.background, borderColor: colors.dividerStrong }]}>
                  <View style={styles.cardHeader}>
                    <Text style={[styles.routeName, { color: colors.textPrimary }]}>{route.name}</Text>
                    {route.isInternational && (
                      <View style={[styles.intlBadge, { backgroundColor: colors.selected }]}>
                        <Text style={[styles.intlBadgeText, { color: colors.accent }]}>{t('International')}</Text>
                      </View>
                    )}
                  </View>

                  {route.operators.map(op => (
                    <Pressable
                      key={op.name}
                      style={styles.operatorRow}
                      onPress={() => op.url && Linking.openURL(op.url)}
                      disabled={!op.url}
                      accessibilityRole="button"
                      accessibilityLabel={op.url ? t('Open {name} website', { name: op.name }) : op.name}>
                      <Text style={[styles.operatorName, { color: colors.accent }]}>
                        {op.name}
                        {op.url ? '  ↗' : ''}
                      </Text>
                      {op.phone && <Text style={[styles.operatorPhone, { color: colors.textSecondary }]}>{op.phone}</Text>}
                      {op.contactNote && (
                        <Text style={[styles.operatorNote, { color: colors.textSecondary }]}>{op.contactNote}</Text>
                      )}
                    </Pressable>
                  ))}

                  {!scheduleNeedsVerification(route.lastVerifiedAt) && route.sampleDepartures.length > 0 && (
                    <View style={styles.departuresBlock}>
                      {route.sampleDepartures.map(d => (
                        <Text key={`${d.operator ?? ''}:${d.from}`} style={[styles.departureLine, { color: colors.textPrimary }]}>
                          {d.operator ? `${d.operator} · ` : ''}
                          {t('From {place}: {times}', { place: d.from, times: d.times.join(', ') })}
                        </Text>
                      ))}
                    </View>
                  )}

                  <Text style={[styles.routeNotes, { color: colors.textSecondary }]}>{localized(route, 'notes', lang)}</Text>
                  {scheduleNeedsVerification(route.lastVerifiedAt) && (
                    <Text style={[styles.departureLine, { color: colors.textSecondary }]}>
                      {t('Schedule needs rechecking. Confirm with the operator.')}
                    </Text>
                  )}
                  <Text style={[styles.lastVerified, { color: colors.textSecondary }]}>{t('Last verified {date}', { date: route.lastVerifiedAt })}</Text>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  busLink: { minHeight: 44, justifyContent: 'center' },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 24,
    maxHeight: '75%',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    flex: 1,
    fontSize: 16,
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
  hint: {
    fontSize: 12,
    color: '#8a8578',
    marginBottom: 10,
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
  errorText: {
    color: '#b3261e',
    paddingVertical: 12,
  },
  list: {
    maxHeight: 460,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  routeName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#3a3226',
  },
  intlBadge: {
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  intlBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  operatorRow: {
    marginBottom: 4,
  },
  operatorName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2b6cb0',
  },
  operatorPhone: {
    fontSize: 12,
    color: '#8a8578',
  },
  operatorNote: {
    fontSize: 11,
    color: '#8a8578',
    fontStyle: 'italic',
    marginTop: 2,
  },
  departuresBlock: {
    marginTop: 6,
    marginBottom: 4,
  },
  departureLine: {
    fontSize: 12,
    color: '#3a3226',
  },
  routeNotes: {
    fontSize: 12,
    color: '#8a8578',
    marginTop: 6,
  },
  lastVerified: {
    fontSize: 11,
    color: '#a39d8c',
    marginTop: 8,
  },
});
