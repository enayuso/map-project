import Icon from '../ui/Icon';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';

// Naver/Kakao both have live location sharing (Kakao's own "친구위치" just
// had its time limit removed entirely, Nov 2025 — see docs/research/
// 09-kakao-naver-feature-audit.md) — this is the same idea at hobby scale:
// no accounts/friend graph, just a short code (see sharing/README.md for
// the full access-model reasoning). The code itself uses <Text selectable>
// for native long-press-to-copy rather than pulling in a clipboard
// library — one less new native dependency/rebuild for a v1.

type Props = {
  visible: boolean;
  onClose: () => void;
  // Sharing (me -> someone else)
  myCode: string | null;
  sharingBusy: boolean;
  stopPending: boolean;
  resumeRequired: boolean;
  onResumeSharing: () => void;
  sharingError: string | null;
  onStartSharing: () => void;
  onStopSharing: () => void;
  // Viewing (someone else -> me)
  viewedLabel: string | null;
  viewingActive: boolean;
  viewingBusy: boolean;
  viewingError: string | null;
  onStartViewing: (code: string, onOpened: () => void) => void;
  onStopViewing: () => void;
};

export default function SharingPanel({
  visible,
  onClose,
  myCode,
  sharingBusy,
  stopPending,
  resumeRequired,
  onResumeSharing,
  sharingError,
  onStartSharing,
  onStopSharing,
  viewedLabel,
  viewingActive,
  viewingBusy,
  viewingError,
  onStartViewing,
  onStopViewing,
}: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [codeInput, setCodeInput] = useState('');
  const codeInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  if (!visible) return null;

  return (
    <View style={styles.container}>
      <View style={[styles.card, { backgroundColor: colors.card }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('Location sharing')}</Text>
          <Pressable
            hitSlop={10}
            style={[styles.closeButton, { backgroundColor: colors.divider }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('Close')}>
            <Icon name="x" color={colors.textPrimary} size={18} />
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('Share my location')}</Text>
          {myCode ? (
            <>
              {resumeRequired ? (
                <>
                  <Text style={[styles.hint, { color: colors.textSecondary }]}>
                    {t('Sharing is paused after reopening BelizeMap. Resume to send your current location.')}
                  </Text>
                  <Pressable style={[styles.stopButton, { backgroundColor: colors.textPrimary, marginBottom: 8 }]}
                    onPress={onResumeSharing} disabled={sharingBusy} accessibilityRole="button">
                    <Text style={[styles.stopLabel, { color: colors.onTextPrimary }]}>{t('Resume sharing')}</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('Give this code to whoever should see you:')}</Text>
                  <Text style={[styles.code, { color: colors.textPrimary }]} selectable>
                    {myCode}
                  </Text>
                  <Text style={[styles.hint, { color: colors.textSecondary }]}>
                    {t('Your location keeps updating while the app is in the background, until you stop sharing.')}
                  </Text>
                  <Pressable
                    style={[styles.stopButton, { backgroundColor: colors.textPrimary, marginBottom: 8 }]}
                    onPress={() =>
                      Share.share({
                        message: t('Follow my live location in BelizeMap: open More › Share my location and enter the code {code}', { code: myCode }),
                      }).catch(() => {})
                    }
                    accessibilityRole="button"
                    accessibilityLabel={t('Send the code')}>
                    <Text style={[styles.stopLabel, { color: colors.onTextPrimary }]}>{t('Send the code')}</Text>
                  </Pressable>
                </>
              )}
              {sharingError && <Text style={[styles.errorText, { color: colors.danger }]}>{sharingError}</Text>}
              <Pressable
                style={[styles.stopButton, { backgroundColor: colors.divider }]}
                onPress={onStopSharing}
                accessibilityRole="button"
                accessibilityLabel={t('Stop sharing')}>
                <Text style={[styles.stopLabel, { color: colors.danger }]}>{t('Stop sharing')}</Text>
              </Pressable>
            </>
          ) : stopPending ? (
            <>
              <Text style={[styles.hint, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                {t('Location updates stopped. The last location may remain visible until BelizeMap reconnects.')}
              </Text>
              <Pressable style={[styles.stopButton, { backgroundColor: colors.divider }]}
                onPress={onStopSharing} disabled={sharingBusy} accessibilityRole="button">
                <Text style={[styles.stopLabel, { color: colors.textPrimary }]}>{t('Retry')}</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                style={[styles.actionButton, { backgroundColor: colors.textPrimary }]}
                onPress={onStartSharing}
                disabled={sharingBusy}
                accessibilityRole="button"
                accessibilityLabel={t('Start sharing')}>
                {sharingBusy ? (
                  <ActivityIndicator size="small" color={colors.onTextPrimary} />
                ) : (
                  <Text style={[styles.actionLabel, { color: colors.onTextPrimary }]}>{t('Start sharing')}</Text>
                )}
              </Pressable>
              {sharingError && <Text style={[styles.errorText, { color: colors.danger }]}>{sharingError}</Text>}
            </>
          )}
        </View>

        <View style={[styles.divider, { backgroundColor: colors.dividerStrong }]} />

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('View someone\'s location')}</Text>
          {viewingActive ? (
            <>
              {viewedLabel && (
                <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('Now watching: {label}', { label: viewedLabel })}</Text>
              )}
              <Pressable
                style={[styles.stopButton, { backgroundColor: colors.divider }]}
                onPress={onStopViewing}
                accessibilityRole="button"
                accessibilityLabel={t('Stop viewing')}>
                <Text style={[styles.stopLabel, { color: colors.danger }]}>{t('Stop viewing')}</Text>
              </Pressable>
            </>
          ) : (
            <>
              <View style={styles.codeInputRow}>
                <TextInput
                  ref={codeInputRef}
                  style={[styles.codeInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
                  placeholder={t('Enter code')}
                  placeholderTextColor={colors.textSecondary}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  value={codeInput}
                  onChangeText={setCodeInput}
                />
                <Pressable
                  style={[
                    styles.actionButton,
                    { backgroundColor: colors.textPrimary },
                    styles.viewButton,
                    !codeInput.trim() && styles.actionButtonDisabled,
                  ]}
                  onPress={() => {
                    const input = codeInputRef.current;
                    onStartViewing(codeInput, () => {
                      if (codeInputRef.current === input) input?.blur();
                    });
                  }}
                  disabled={!codeInput.trim() || viewingBusy}
                  accessibilityRole="button"
                  accessibilityLabel={t('Start viewing location')}>
                  {viewingBusy ? (
                    <ActivityIndicator size="small" color={colors.onTextPrimary} />
                  ) : (
                    <Text style={[styles.actionLabel, { color: colors.onTextPrimary }]}>{t('View')}</Text>
                  )}
                </Pressable>
              </View>
            </>
          )}
          {viewingError && (
            <Text style={[styles.errorText, { color: colors.danger }]} accessibilityLiveRegion="polite">
              {t(viewingError)}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 60,
    left: 12,
    right: 12,
    zIndex: 10,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#3a3226',
  },
  closeButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    paddingVertical: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#3a3226',
    marginBottom: 8,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e5e1d6',
  },
  hint: {
    fontSize: 12,
    color: '#8a8578',
    marginBottom: 8,
  },
  code: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: 4,
    color: '#3a3226',
    textAlign: 'center',
    backgroundColor: '#f7f5ef',
    borderRadius: 8,
    paddingVertical: 10,
    marginBottom: 10,
  },
  actionButton: {
    backgroundColor: '#3a3226',
    borderRadius: 20,
    paddingVertical: 10,
    alignItems: 'center',
  },
  actionButtonDisabled: {
    backgroundColor: '#c7c2b4',
  },
  actionLabel: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  stopButton: {
    backgroundColor: '#f0ede4',
    borderRadius: 20,
    paddingVertical: 10,
    alignItems: 'center',
  },
  stopLabel: {
    color: '#b3261e',
    fontWeight: '700',
    fontSize: 14,
  },
  codeInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  codeInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e5e1d6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    letterSpacing: 2,
    color: '#3a3226',
    marginRight: 8,
  },
  viewButton: {
    paddingHorizontal: 20,
  },
  errorText: {
    color: '#b3261e',
    fontSize: 12,
    marginTop: 8,
  },
});
