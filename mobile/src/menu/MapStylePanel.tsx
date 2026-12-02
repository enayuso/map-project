import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';
import Icon from '../ui/Icon';
import MoreMenu from './MoreMenu';

const APPEARANCE_OPTIONS = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const;
const MAP_TYPES = [[false, 'Standard'], [true, 'Satellite']] as const;

type Props = {
  visible: boolean;
  onClose: () => void;
  satelliteAvailable: boolean;
  satellite: boolean;
  onChangeSatellite: (satellite: boolean) => void;
};

export default function MapStylePanel({ visible, onClose, satelliteAvailable, satellite, onChangeSatellite }: Props) {
  const { t } = useI18n();
  const { colors, preference, setPreference } = useTheme();

  const choice = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="radio"
      accessibilityLabel={t(label)}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.option, {
        borderColor: selected ? colors.accent : colors.dividerStrong,
        backgroundColor: selected ? colors.selected : colors.card,
      }]}>
      {selected && <Icon name="check" color={colors.accent} size={16} />}
      <Text style={[styles.optionLabel, { color: selected ? colors.accent : colors.textPrimary }]}>{t(label)}</Text>
    </Pressable>
  );

  return (
    <MoreMenu visible={visible} onClose={onClose} title="Map style">
      {satelliteAvailable && (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.label, { color: colors.textSecondary }]}>{t('Map type')}</Text>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {MAP_TYPES.map(([value, label]) => choice(label, value === satellite, () => onChangeSatellite(value)))}
          </View>
        </View>
      )}
      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.label, { color: colors.textSecondary }]}>{t('Appearance')}</Text>
        <View accessibilityRole="radiogroup" style={styles.options}>
          {APPEARANCE_OPTIONS.map(([value, label]) => choice(label, value === preference, () => setPreference(value)))}
        </View>
      </View>
    </MoreMenu>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 10, paddingBottom: 10, gap: 7 },
  label: { fontSize: 13, fontWeight: '600' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    flexGrow: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionLabel: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
});
