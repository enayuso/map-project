import React, { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../ui/Icon';
import { surfaces } from '../ui/surfaces';
import MapButton from '../map/MapButton';
import { weatherCodeInfo } from './weatherCodes';
import { airQualityBand, formatTemp, WEATHER_TIME_ZONE, type AirQuality, type CurrentWeather, type TempUnit } from './api';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

const forecastTabs = ['Hourly', 'Daily'] as const;

function WeatherIcon({ code, size, isDay = true }: { code: number; size: number; isDay?: boolean }) {
  const { colors, scheme } = useTheme();
  const { icon } = weatherCodeInfo(code);
  const name = !isDay && icon === 'sun' ? 'moon' : !isDay && icon === 'cloud-sun' ? 'cloud-moon' : icon;
  const vivid = name === 'sun' || name === 'cloud-sun'
    ? scheme === 'dark' ? '#ffcb63' : '#95600d'
    : name === 'cloud' || name === 'cloud-fog' ? colors.textSecondary
    : scheme === 'dark' ? '#83d5fa' : '#14699c';
  return <Icon name={name} color={vivid} size={size} />;
}

const airLabels = [['pm10', 'PM10'], ['pm25', 'PM2.5']] as const;

export function WeatherButton({ weather, air, unit, onPress }: {
  weather: CurrentWeather | null; air?: AirQuality; unit: TempUnit; onPress: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const display = weather ? formatTemp(weather.tempC, unit) : null;
  const info = weather ? t(weatherCodeInfo(weather.weatherCode).label) : '';
  const airValues = [air?.pm10, air?.pm25].filter(value => value != null);
  const particulateAqi = airValues.length ? Math.round(Math.max(...airValues)) : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={display ? `${t('Weather at map center')}, ${display}, ${info}` : t('Weather at map center')}
      onPress={onPress}
      style={({ pressed }) => [
        surfaces.floating, styles.mapButton, { backgroundColor: colors.card, borderColor: colors.dividerStrong },
        pressed && { opacity: 0.74 },
      ]}>
      <WeatherIcon code={weather?.weatherCode ?? 2} size={25} isDay={weather?.isDay} />
      <Text style={[styles.mapTemp, { color: colors.textPrimary }]}>{display ?? t('Weather')}</Text>
      {particulateAqi != null && (
        <Text style={[styles.mapAir, { backgroundColor: colors.selected, color: colors.accent }]}>
          {t('PM AQI {value}', { value: particulateAqi })}
        </Text>
      )}
    </Pressable>
  );
}

type Props = {
  visible: boolean;
  onClose: () => void;
  loading: boolean;
  weather: CurrentWeather | null;
  air?: AirQuality;
  failed: boolean;
  locationName?: string;
  onRefresh: () => void;
  unit: TempUnit;
  onToggleUnit: () => void;
};

export default function WeatherWidget({ visible, onClose, loading, weather, air, failed, locationName, onRefresh, unit, onToggleUnit }: Props) {
  const { t, lang } = useI18n();
  const { colors, scheme } = useTheme();
  const [tab, setTab] = useState<(typeof forecastTabs)[number]>('Hourly');
  const { height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  if (!visible) return null;
  const sourceLink = () => void Linking.openURL('https://open-meteo.com/').catch(() => {});
  const camsLink = () => void Linking.openURL('https://open-meteo.com/en/docs/air-quality-api#attribution').catch(() => {});
  const moderateAirColor = scheme === 'dark' ? '#f0c780' : '#855207';
  const rainColor = scheme === 'dark' ? '#91cfff' : '#175e99';
  const observationTime = new Intl.DateTimeFormat(lang, { timeZone: WEATHER_TIME_ZONE, hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' });
  const hourTime = new Intl.DateTimeFormat(lang, { timeZone: WEATHER_TIME_ZONE, hour: 'numeric' });
  const dayTime = new Intl.DateTimeFormat(lang, { timeZone: WEATHER_TIME_ZONE, weekday: 'short' });
  const currentDay = new Intl.DateTimeFormat(lang, { timeZone: WEATHER_TIME_ZONE, month: 'numeric', day: 'numeric' });
  const forecast = tab === 'Hourly' ? weather?.hourly : weather?.daily;

  return (
    <View style={styles.overlay}>
      <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} accessible={false} />
      <View accessibilityViewIsModal style={[styles.sheet, {
        backgroundColor: colors.card, borderColor: colors.dividerStrong,
        paddingBottom: Math.max(12, bottom), maxHeight: height * 0.74,
      }]}>
        <View style={[styles.header, { borderBottomColor: colors.divider }]}>
          <Text accessibilityRole="header" numberOfLines={2} style={[styles.title, { color: colors.textPrimary }]}>
            {locationName || t('Weather at map center')}
          </Text>
          <MapButton icon="x" label={t('Close weather')} onPress={onClose} flat />
        </View>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {loading && (
            <View style={styles.message} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.accent} />
              <Text style={{ color: colors.textSecondary }}>{t('Checking conditions…')}</Text>
            </View>
          )}
          {failed && (
            <View style={styles.message}>
              <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>
                {weather ? t('Could not refresh. Showing the last available forecast.') : t('Could not check the weather — try again.')}
              </Text>
              <MapButton icon="refresh-cw" flat label={t('Retry')} caption={t('Retry')} onPress={onRefresh} />
            </View>
          )}
          {weather && (
            <>
              <View style={styles.hero}>
                <View style={styles.temperatureRow}>
                  <View style={[styles.weatherTile, { backgroundColor: colors.selected }]}>
                    <WeatherIcon code={weather.weatherCode} isDay={weather.isDay} size={42} />
                  </View>
                  <Text style={[styles.heroTemp, { color: colors.textPrimary }]}>{formatTemp(weather.tempC, unit)}</Text>
                </View>
                <Text style={[styles.condition, { color: colors.textPrimary }]}>{t(weatherCodeInfo(weather.weatherCode).label)}</Text>
                <Text style={[styles.secondary, { color: colors.textSecondary }]}>
                  {weather.feelsLikeC != null && `${t('Feels like {temp}', { temp: formatTemp(weather.feelsLikeC, unit) })} · `}
                  {t('{humidity}% humidity · {wind} km/h wind', { humidity: weather.humidityPct, wind: Math.round(weather.windKmh) })}
                </Text>
                <View style={styles.airRow}>
                  {airLabels.map(([key, label]) => {
                    const aqi = air?.[key];
                    if (aqi == null) return null;
                    const band = airQualityBand(aqi);
                    return (
                      <View key={key} style={[styles.airPill, { backgroundColor: colors.selected }]}>
                        <Text style={[styles.pollutant, { color: colors.textPrimary }]}>{label}</Text>
                        <Text style={{ color: band.index >= 3 ? colors.danger : band.index > 0 ? moderateAirColor : colors.accent }}>
                          {t(band.label)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.forecast, { borderColor: colors.dividerStrong, backgroundColor: colors.background }]}>
                <View accessibilityRole="tablist" style={[styles.tabs, { borderBottomColor: colors.dividerStrong }]}>
                  {forecastTabs.map(label => (
                    <Pressable
                      key={label}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: label === tab }}
                      style={[styles.tab, label === tab && { borderBottomColor: colors.accent }]}
                      onPress={() => setTab(label)}>
                      <Text style={[styles.tabLabel, { color: label === tab ? colors.accent : colors.textSecondary }]}>{t(label)}</Text>
                    </Pressable>
                  ))}
                </View>
                {forecast?.length ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.forecastRow}>
                    {tab === 'Hourly' ? weather.hourly.map(hour => (
                      <View key={hour.time} accessible style={styles.hourCell}
                        accessibilityLabel={`${hourTime.format(hour.time)}, ${t(weatherCodeInfo(hour.code).label)}, ${formatTemp(hour.tempC, unit)}${hour.rainPct == null ? '' : `, ${t('{percent}% chance of precipitation', { percent: hour.rainPct })}`}`}>
                        <Text style={{ color: colors.textSecondary }}>{hourTime.format(hour.time)}</Text>
                        <WeatherIcon code={hour.code} isDay={hour.isDay} size={25} />
                        <Text style={[styles.forecastTemperature, { color: colors.textPrimary }]}>{formatTemp(hour.tempC, unit, false)}</Text>
                        <Text style={{ color: rainColor }}>{hour.rainPct == null ? '—' : `${hour.rainPct}%`}</Text>
                      </View>
                    )) : weather.daily.map(day => (
                      <View key={day.time} accessible style={styles.dayCell}
                        accessibilityLabel={`${dayTime.format(day.time)} ${currentDay.format(day.time)}, ${t(weatherCodeInfo(day.code).label)}, ${t('Low {low}, high {high}', { low: formatTemp(day.lowC, unit), high: formatTemp(day.highC, unit) })}${day.rainPct == null ? '' : `, ${t('{percent}% chance of precipitation', { percent: day.rainPct })}`}`}>
                        <Text style={{ color: colors.textSecondary }}>{dayTime.format(day.time)} {currentDay.format(day.time)}</Text>
                        <WeatherIcon code={day.code} size={25} />
                        <Text style={[styles.forecastTemperature, { color: colors.textPrimary }]}>
                          <Text style={{ color: rainColor }}>{formatTemp(day.lowC, unit, false)}</Text> / {formatTemp(day.highC, unit, false)}
                        </Text>
                        <Text style={{ color: rainColor }}>{day.rainPct == null ? '—' : `${day.rainPct}%`}</Text>
                      </View>
                    ))}
                  </ScrollView>
                ) : <Text style={[styles.noForecast, { color: colors.textSecondary }]}>{t('Forecast unavailable.')}</Text>}
              </View>

              <View style={styles.footer}>
                <View style={styles.source}>
                  <Text style={[styles.footnote, { color: colors.textSecondary }]}>{t('Conditions at {time} Belize time', { time: observationTime.format(weather.conditionTime) })}</Text>
                  <Text style={[styles.footnote, { color: colors.accent }]} onPress={sourceLink} accessibilityRole="link">Open-Meteo</Text>
                  {(air?.pm10 != null || air?.pm25 != null) && (
                    <Text style={[styles.footnote, { color: colors.accent }]} onPress={camsLink} accessibilityRole="link">{t('Regional air estimate · CAMS · U.S. AQI')}</Text>
                  )}
                </View>
                <MapButton icon="refresh-cw" label={t('Refresh weather')} onPress={onRefresh} flat />
                <Pressable style={[styles.unit, { borderColor: colors.dividerStrong }]} onPress={onToggleUnit}
                  accessibilityRole="button" accessibilityLabel={t(unit === 'C' ? 'Switch to Fahrenheit' : 'Switch to Celsius')}>
                  <Text style={[styles.tabLabel, { color: colors.textPrimary }]}>{unit === 'C' ? '°F' : '°C'}</Text>
                </Pressable>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  mapButton: { alignItems: 'center', gap: 4, minWidth: 54, minHeight: 64, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 20 },
  mapTemp: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  mapAir: { fontSize: 10, fontWeight: '700', paddingHorizontal: 5, paddingVertical: 3, borderRadius: 7, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill, zIndex: 22, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(4, 16, 20, 0.42)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 9, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 20, fontWeight: '700', letterSpacing: -0.25 },
  content: { paddingHorizontal: 18, paddingTop: 16, gap: 15 },
  message: { minHeight: 80, alignItems: 'center', justifyContent: 'center', gap: 10 },
  hero: { alignItems: 'center', gap: 5 },
  temperatureRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  weatherTile: { width: 62, height: 62, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  heroTemp: { flexShrink: 1, fontSize: 49, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -2 },
  condition: { fontSize: 17, fontWeight: '600' },
  secondary: { fontSize: 13, textAlign: 'center' },
  airRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 7, marginTop: 4 },
  airPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 11, paddingVertical: 5, paddingHorizontal: 8, maxWidth: '100%' },
  pollutant: { fontSize: 12, fontWeight: '700' },
  forecast: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, overflow: 'hidden' },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 45, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabLabel: { fontSize: 14, fontWeight: '700' },
  forecastRow: { paddingHorizontal: 6, paddingVertical: 11, gap: 1 },
  hourCell: { minWidth: 63, alignItems: 'center', gap: 5, paddingHorizontal: 5 },
  dayCell: { minWidth: 88, alignItems: 'center', gap: 5, paddingHorizontal: 7 },
  forecastTemperature: { fontSize: 15, fontWeight: '700' },
  noForecast: { padding: 14 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 6 },
  source: { flex: 1, gap: 2 },
  footnote: { fontSize: 11 },
  unit: { minWidth: 46, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 15 },
});
