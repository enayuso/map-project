/**
 * Cross-platform "type one line of text" prompt.
 *
 * iOS keeps the native Alert.prompt (what this app has always used there).
 * Android has no equivalent — RN's Alert.prompt is a silent no-op on it — so
 * there it renders a small Modal with a TextInput instead. Callers render
 * `dialog` somewhere in their tree and call `prompt(...)`.
 */
import React, { useCallback, useState } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

type Pending = { title: string; message?: string; onSubmit: (text: string) => void; multiline?: boolean };

export function useTextPrompt() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [pending, setPending] = useState<Pending | null>(null);
  const [text, setText] = useState('');

  const prompt = useCallback((title: string, message: string | undefined, onSubmit: (text: string) => void, options?: { multiline?: boolean }) => {
    if (Platform.OS === 'ios') {
      Alert.prompt(title, message, onSubmit);
      return;
    }
    setText('');
    setPending({ title, message, onSubmit, multiline: options?.multiline });
  }, []);

  const close = () => setPending(null);
  const submit = () => {
    const p = pending;
    setPending(null);
    if (p) p.onSubmit(text);
  };

  const dialog = (
    <Modal transparent visible={pending !== null} animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card }]}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{pending?.title}</Text>
          {pending?.message ? <Text style={[styles.message, { color: colors.textSecondary }]}>{pending.message}</Text> : null}
          <TextInput
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.divider }]}
            value={text}
            onChangeText={setText}
            autoFocus
            autoCapitalize="none"
            multiline={pending?.multiline}
            numberOfLines={pending?.multiline ? 6 : 1}
            returnKeyType={pending?.multiline ? 'default' : 'done'}
            onSubmitEditing={pending?.multiline ? undefined : submit}
          />
          <View style={styles.actions}>
            <Pressable onPress={close} style={styles.action} accessibilityRole="button" accessibilityLabel={t('Cancel')}>
              <Text style={[styles.actionLabel, { color: colors.textSecondary }]}>{t('Cancel')}</Text>
            </Pressable>
            <Pressable onPress={submit} style={styles.action} accessibilityRole="button" accessibilityLabel={t('OK')}>
              <Text style={[styles.actionLabel, { color: colors.textPrimary }]}>{t('OK')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );

  return { prompt, dialog };
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', paddingHorizontal: 32 },
  card: { borderRadius: 14, padding: 20 },
  title: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  message: { fontSize: 14, marginBottom: 12 },
  input: { maxHeight: 180, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12 },
  action: { paddingHorizontal: 16, paddingVertical: 10 },
  actionLabel: { fontSize: 16, fontWeight: '600' },
});
