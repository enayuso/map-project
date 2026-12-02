import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon, { type IconName } from '../ui/Icon';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

// First-run tour: three short cards. It only *explains* location and notification use — the system
// permission prompts still appear later, in context (when you tap "my location" or start navigating),
// where the reason is obvious. Also reachable again from More › Welcome tour.

type Card = { icon: IconName; title: string; body: string };

const CARDS: Card[] = [
  {
    icon: 'map',
    title: 'Welcome to BelizeMap',
    body: 'Search places, get directions and see ferries, dive sites and festivals across Belize. Choose your language below; you can change it any time in More.',
  },
  {
    icon: 'map-pin',
    title: 'Your location',
    body: 'BelizeMap asks for your location when you tap the location button or start directions. It is used to show you on the map and to calculate routes. It is shared with others only if you turn on live location sharing.',
  },
  {
    icon: 'bell',
    title: 'Navigation in the background',
    body: 'While you navigate, a notification keeps spoken directions working with the screen off. On Android you may be asked to allow notifications. Spoken directions need a Spanish or English voice installed on your phone.',
  },
];

type Props = { visible: boolean; onDone: () => void };

export default function OnboardingOverlay({ visible, onDone }: Props) {
  const { t, preference, setPreference } = useI18n();
  const { colors } = useTheme();
  const [index, setIndex] = useState(0);
  const card = CARDS[index];
  const last = index === CARDS.length - 1;

  const finish = () => {
    setIndex(0);
    onDone();
  };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={finish}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card }]}>
          <View style={[styles.iconTile, { backgroundColor: colors.selected }]}><Icon name={card.icon} color={colors.accent} size={28} /></View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t(card.title)}</Text>
          <Text style={[styles.body, { color: colors.textPrimary }]}>{t(card.body)}</Text>

          {index === 0 && (
            <View style={styles.langRow}>
              {([['es', 'Español'], ['en', 'English']] as const).map(([code, label]) => {
                const selected = preference === code;
                return (
                  <Pressable
                    key={code}
                    style={[styles.langButton, { borderColor: colors.textPrimary, backgroundColor: selected ? colors.textPrimary : 'transparent' }]}
                    onPress={() => setPreference(code)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={label}>
                    <Text style={[styles.langLabel, { color: selected ? colors.onTextPrimary : colors.textPrimary }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <Text style={[styles.step, { color: colors.textSecondary }]}>{index + 1} / {CARDS.length}</Text>
          <View style={styles.buttons}>
            <Pressable style={styles.skip} onPress={finish} accessibilityRole="button" accessibilityLabel={t('Skip')}>
              <Text style={[styles.skipLabel, { color: colors.textSecondary }]}>{t('Skip')}</Text>
            </Pressable>
            <Pressable
              style={[styles.next, { backgroundColor: colors.textPrimary }]}
              onPress={last ? finish : () => setIndex(index + 1)}
              accessibilityRole="button"
              accessibilityLabel={last ? t('Get started') : t('Next')}>
              <Text style={[styles.nextLabel, { color: colors.onTextPrimary }]}>{last ? t('Get started') : t('Next')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  card: { borderRadius: 20, padding: 22 },
  iconTile: { width: 58, height: 58, borderRadius: 18, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 10 },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  langRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 16 },
  langButton: { minHeight: 48, minWidth: 110, borderWidth: 2, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  langLabel: { fontSize: 15, fontWeight: '700' },
  step: { fontSize: 12, textAlign: 'center', marginTop: 16 },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  skip: { minHeight: 48, minWidth: 80, justifyContent: 'center' },
  skipLabel: { fontSize: 15, fontWeight: '600' },
  next: { minHeight: 48, borderRadius: 24, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' },
  nextLabel: { fontSize: 15, fontWeight: '700' },
});
