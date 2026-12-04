/** Scrollable map tools and preferences, opened by the map's More control. */
import React from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon, { type IconName } from '../ui/Icon';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

export type MoreMenuItem = {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  /** Shows an "On" pill — for persistent map-layer toggles (hazards, dive
   * sites), not one-shot panel openers (weather, lists, offline, sharing,
   * ferry), which have nothing meaningful to show as "on/off". */
  active?: boolean;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  items?: MoreMenuItem[];
  title?: string;
  keyboardAware?: boolean;
  children?: React.ReactNode;
};

export default function MoreMenu({ visible, onClose, items = [], title = 'Map tools', keyboardAware = false, children }: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  if (!visible) return null;

  return (
    <KeyboardAvoidingView style={[styles.container, keyboardAware && { paddingTop: top + 8 }]}
      behavior="padding" enabled={keyboardAware}>
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false} />
      <View accessibilityViewIsModal style={[styles.card, keyboardAware && styles.keyboardCard, {
        backgroundColor: colors.card,
        paddingBottom: Math.max(12, bottom),
        maxHeight: height * 0.67,
      }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t(title)}</Text>
          <Pressable
            hitSlop={10}
            style={[styles.closeButton, { backgroundColor: colors.divider }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('Close')}>
            <Icon name="x" color={colors.textPrimary} />
          </Pressable>
        </View>

        <ScrollView style={keyboardAware ? styles.keyboardContent : undefined} keyboardShouldPersistTaps="handled">
          {children}
          {items.map((item, i) => (
            <Pressable
              key={item.key}
              style={[
                styles.row,
                { borderBottomColor: colors.divider },
                i === items.length - 1 && styles.rowLast,
              ]}
              onPress={item.onPress}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={item.active !== undefined ? { selected: item.active } : undefined}>
              <View style={[styles.iconTile, { backgroundColor: item.active ? colors.selected : colors.divider }]}>
                <Icon name={item.icon} color={item.active ? colors.accent : colors.textPrimary} size={19} />
              </View>
              <Text style={[styles.label, { color: colors.textPrimary }]}>{item.label}</Text>
              {item.active && (
                <View style={[styles.activePill, { backgroundColor: colors.selected }]}>
                  <Text style={[styles.activePillText, { color: colors.accent }]}>{t('On')}</Text>
                </View>
              )}
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    zIndex: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(12, 21, 24, 0.22)',
  },
  card: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  keyboardCard: { flexShrink: 1 },
  keyboardContent: { flexGrow: 0, flexShrink: 1 },
  title: {
    flex: 1,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.35,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: 6,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0ede4',
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  iconTile: {
    width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
  },
  label: {
    flex: 1,
    fontSize: 15,
    color: '#3a3226',
  },
  activePill: {
    backgroundColor: '#e3f0ec',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  activePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2c6e5e',
  },
});
