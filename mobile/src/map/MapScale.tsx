import React, { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { useUnits } from '../units/UnitsContext';
import { mapScale, ZOOM_EPSILON } from './zoom';

type ScalePosition = { zoom: number; latitude: number };
export type MapScaleRef = { update: (zoom: number, latitude: number, pitch: number) => void };

export default function MapScale({ ref, initialZoom, visible }: {
  ref: Ref<MapScaleRef>;
  initialZoom: number;
  visible: boolean;
}) {
  const { colors } = useTheme();
  const { lang } = useI18n();
  const { units } = useUnits();
  const [position, setPosition] = useState<ScalePosition | null>(null);
  const latest = useRef<ScalePosition | null>(null);
  const lastZoom = useRef(initialZoom);
  const frame = useRef<number | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    clearTimeout(hide.current);
  }, []);

  useImperativeHandle(ref, () => ({
    update(zoom, latitude, pitch) {
      const zooming = Math.abs(zoom - lastZoom.current) > ZOOM_EPSILON;
      if (zooming) lastZoom.current = zoom;
      if (!visible || pitch > 1) {
        if (latest.current) {
          latest.current = null;
          setPosition(null);
        }
        return;
      }
      if (!zooming && !latest.current) return;
      latest.current = { zoom, latitude };
      if (frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          setPosition(latest.current);
        });
      }
      clearTimeout(hide.current);
      hide.current = setTimeout(() => {
        latest.current = null;
        setPosition(null);
      }, 2600);
    },
  }), [visible]);

  if (!visible || !position) return null;
  const scale = mapScale(position.zoom, position.latitude, units);
  return (
    <View pointerEvents="none" style={[styles.badge, { backgroundColor: colors.card }]}>
      <Text maxFontSizeMultiplier={1.3} style={[styles.label, { color: colors.textPrimary }]}>
        {scale.distance.toLocaleString(lang)} {scale.unit}
      </Text>
      <View style={[styles.line, { width: scale.width, borderColor: colors.textPrimary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', alignItems: 'center', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  label: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  line: { height: 5, borderWidth: 1, borderTopWidth: 0 },
});
