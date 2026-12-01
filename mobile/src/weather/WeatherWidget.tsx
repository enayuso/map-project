import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import MoreMenu from '../menu/MoreMenu';
import MapButton from '../map/MapButton';
import { weatherCodeInfo } from './weatherCodes';
import { formatTemp, type CurrentWeather, type TempUnit } from './api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

type Props = {
  visible: boolean;
  onClose: () => void;
  loading: boolean;
  weather: CurrentWeather | null;
  error: string | null;
  onRefresh: () => void;
  unit: TempUnit;
  onToggleUnit: () => void;
};

export default function WeatherWidget({ visible, onClose, loading, weather, error, onRefresh, unit, onToggleUnit }: Props) {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  const info = weather ? weatherCodeInfo(weather.weatherCode) : null;
  return (
    <MoreMenu visible={visible} onClose={onClose} title="Weather at map center">
      {loading && (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary }}>{t('Checking conditions…')}</Text>
        </View>
      )}
      {error && !loading && (
        <View style={styles.empty}>
          <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</Text>
          <MapButton glyph="↻" label={t('Retry')} caption={t('Retry')} onPress={onRefresh} />
        </View>
      )}
      {weather && info && !loading && !error && (
        <>
          <View style={styles.summary}>
            <Text style={styles.emoji} accessible={false}>{info.emoji}</Text>
            <Text style={[styles.temp, { color: colors.textPrimary }]}>{formatTemp(weather.tempC, unit)}</Text>
            <Text style={[styles.condition, { color: colors.textPrimary }]}>{t(info.label)}</Text>
            <Text style={{ color: colors.textSecondary }}>
              {t('{humidity}% humidity · {wind} km/h wind', { humidity: weather.humidityPct, wind: Math.round(weather.windKmh) })}
            </Text>
          </View>
          <View style={styles.actions}>
            <Pressable
              style={[styles.unit, { backgroundColor: colors.divider }]}
              onPress={onToggleUnit}
              accessibilityRole="button"
              accessibilityLabel={t(unit === 'C' ? 'Switch to Fahrenheit' : 'Switch to Celsius')}>
              <Text style={{ color: colors.textPrimary }}>{t(unit === 'C' ? '°F' : '°C')}</Text>
            </Pressable>
            <MapButton glyph="↻" label={t('Refresh weather')} caption={t('Refresh')} onPress={onRefresh} />
          </View>
          <Text style={[styles.footnote, { color: colors.textSecondary }]}>
            {weather.conditionTime
              ? t('Open-Meteo · {time} Belize time', {
                  time: new Date(weather.conditionTime).toLocaleTimeString(lang, {
                    timeZone: 'America/Belize', hour: 'numeric', minute: '2-digit',
                  }),
                })
              : 'Open-Meteo'}
          </Text>
        </>
      )}
    </MoreMenu>
  );
}

const styles = StyleSheet.create({
  loading: { minHeight: 100, flexDirection: 'row', alignItems: 'center', gap: 8 },
  empty: { alignItems: 'flex-start', gap: 12, paddingVertical: 12 },
  summary: { alignItems: 'center', gap: 6, paddingVertical: 14 },
  emoji: { fontSize: 30 },
  temp: { fontSize: 38, fontWeight: '700' },
  condition: { fontSize: 17, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  unit: { minWidth: 48, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  footnote: { fontSize: 12, textAlign: 'center', paddingTop: 16, paddingBottom: 6 },
});
