import React from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '../i18n/I18nContext';
import { useRemoteConfig } from '../remoteConfig/RemoteConfigContext';

/**
 * Operator-controlled notice strip (maintenance, hurricane advisory, a road
 * closure) — set from the /admin console's "Banner" section. Single line;
 * tap for the full text. Renders nothing unless enabled with a message.
 */
export default function RemoteBanner() {
  const { banner } = useRemoteConfig();
  const { lang } = useI18n();
  const insets = useSafeAreaInsets();
  const message = (lang === 'es' && banner.messageEs ? banner.messageEs : banner.message).trim();
  if (!banner.enabled || !message) return null;
  const warning = banner.level === 'warning';
  return (
    <Pressable
      onPress={() => Alert.alert(warning ? '⚠️' : 'ℹ️', message)}
      accessibilityRole="alert"
      accessibilityLabel={message}
      style={[styles.strip, { top: Platform.OS === 'android' ? insets.top : insets.top - 4 }, warning ? styles.warning : styles.info]}>
      <Text style={styles.text} numberOfLines={1} ellipsizeMode="tail">
        {warning ? '⚠️ ' : 'ℹ️ '}
        {message}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: {
    position: 'absolute',
    left: 12,
    right: 12,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 12,
    justifyContent: 'center',
    zIndex: 5,
    elevation: 5,
  },
  info: { backgroundColor: '#2f6f9f' },
  warning: { backgroundColor: '#b3261e' },
  text: { color: '#ffffff', fontSize: 12, fontWeight: '600' },
});
