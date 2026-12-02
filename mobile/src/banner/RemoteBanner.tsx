import React from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../ui/Icon';
import { useI18n } from '../i18n/I18nContext';
import { useRemoteConfig } from '../remoteConfig/RemoteConfigContext';

/**
 * Operator-controlled notice strip (maintenance, hurricane advisory, a road
 * closure) — set from the /admin console's "Banner" section. Single line;
 * tap for the full text. Renders nothing unless enabled with a message.
 */
export default function RemoteBanner({ inline = false }: { inline?: boolean }) {
  const { banner } = useRemoteConfig();
  const { lang, t } = useI18n();
  const insets = useSafeAreaInsets();
  const message = (lang === 'es' && banner.messageEs ? banner.messageEs : banner.message).trim();
  if (!banner.enabled || !message) return null;
  const warning = banner.level === 'warning';
  return (
    <Pressable
      onPress={() => Alert.alert(t(warning ? 'Advisory' : 'Notice'), message)}
      accessibilityRole="alert"
      accessibilityLabel={message}
      style={[
        styles.strip,
        inline ? styles.inline : [styles.overlay, { top: Platform.OS === 'android' ? insets.top : insets.top - 4 }],
        warning ? styles.warning : styles.info,
      ]}>
      <Icon name={warning ? 'triangle-alert' : 'info'} color="#FFFFFF" size={16} />
      <Text style={styles.text} numberOfLines={1} ellipsizeMode="tail">
        {message}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: {
    minHeight: 26,
    borderRadius: 13,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 5,
    elevation: 5,
  },
  inline: { marginHorizontal: 12, minHeight: 32, paddingVertical: 4 },
  overlay: { position: 'absolute', left: 12, right: 12 },
  info: { backgroundColor: '#2f6f9f' },
  warning: { backgroundColor: '#b3261e' },
  text: { flex: 1, color: '#ffffff', fontSize: 12, fontWeight: '600' },
});
