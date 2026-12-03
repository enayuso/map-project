import Icon, { type IconName } from '../ui/Icon';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import appleAuth, { AppleButton } from '@invertase/react-native-apple-authentication';
import { useTheme } from '../theme/ThemeContext';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../legal/api';
import { AVATAR_EMOJI_CHOICES, type Profile } from './api';
import { useI18n } from '../i18n/I18nContext';
import { translate } from '../i18n/translate';

// Naver/Kakao both have profile creation/customization — see
// docs/research/14-naver-kakao-profile-systems.md for the research this is
// built from, and sharing/README.md's Profile section for why this app's
// version is deliberately much smaller: a nickname and a pick from a small
// set of Belize-themed emoji avatars — not an uploaded photo, not reviewer
// grades/badges, not a follow graph. Start simple, extend only when real
// usage asks for more.
//
// Two sign-in paths, shown together: email + password (this app's own
// first-party account, primary here) and Sign in with Apple (secondary —
// fully built and working, but needs the paid Apple Developer Program
// membership to actually enable the capability, which isn't available on
// every account; email/password exists specifically so profiles work
// without it).

// Mirrors sharing/app/main.py's PASSWORD_MIN_LENGTH — server-enforced
// regardless, this is just so a too-short password is caught before a
// round trip rather than after.
const PASSWORD_MIN_LENGTH = 8;

type AuthMode = 'signup' | 'login';

const AVATAR_VISUALS: Record<(typeof AVATAR_EMOJI_CHOICES)[number], { icon: IconName; name: string }> = {
  '🧭': { icon: 'compass', name: 'Compass' },
  '🐢': { icon: 'waves', name: 'Waves' },
  '🦜': { icon: 'bird', name: 'Bird' },
  '🦞': { icon: 'shrimp', name: 'Shrimp' },
  '🐬': { icon: 'fish', name: 'Fish' },
  '🌴': { icon: 'tree-palm', name: 'Palm tree' },
  '🏝️': { icon: 'umbrella', name: 'Umbrella' },
  '⛵': { icon: 'sailboat', name: 'Sailboat' },
  '🦋': { icon: 'sun', name: 'Sun' },
  '🐆': { icon: 'paw-print', name: 'Paw print' },
};

type Props = {
  visible: boolean;
  onClose: () => void;
  profile: Profile | null;
  loading: boolean;
  sessionPending: boolean;
  onRetrySession: () => void;
  signingIn: boolean;
  error: string | null;
  onSignUpWithEmail: (email: string, password: string, termsAccepted: boolean) => void;
  onLogInWithEmail: (email: string, password: string) => void;
  onSignInWithApple: (termsAccepted: boolean) => void;
  onSignOut: () => void;
  onUpdateNickname: (nickname: string) => void;
  onUpdateAvatar: (avatarEmoji: string) => void;
  onDeleteAccount: () => void;
  verifyingEmail: boolean;
  onVerifyEmail: (code: string) => void;
  onResendVerificationCode: () => void;
};

export default function ProfilePanel({
  visible,
  onClose,
  profile,
  loading,
  sessionPending,
  onRetrySession,
  signingIn,
  error,
  onSignUpWithEmail,
  onLogInWithEmail,
  onSignInWithApple,
  onSignOut,
  onUpdateNickname,
  onUpdateAvatar,
  onDeleteAccount,
  verifyingEmail,
  onVerifyEmail,
  onResendVerificationCode,
}: Props) {
  const { t } = useI18n();
  const { colors, scheme } = useTheme();
  const [nicknameDraft, setNicknameDraft] = useState('');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [emailDraft, setEmailDraft] = useState('');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [verifyCodeDraft, setVerifyCodeDraft] = useState('');
  // Only relevant for signup — added 2026-09-16, see sharing/README.md's
  // Profile section and docs/research/15-belize-legal-compliance-audit.md
  // §7 action item #1. Deliberately starts (and resets to) false: never
  // silently defaulted true, since the whole point is a real, affirmative
  // confirmation, not a checkbox that happens to already be ticked.
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Resyncs the editable draft whenever the real nickname changes from
  // outside this input (signing in, or a save from this same input
  // completing) — same "resync on prop change, not on every keystroke"
  // pattern as src/search/SearchBox.tsx's own `value` prop.
  useEffect(() => {
    setNicknameDraft(profile?.nickname ?? '');
  }, [profile?.nickname]);

  // Clears the sign-in form once there's no profile to show it alongside
  // — fires once on mount (harmless, both start blank anyway) and once
  // when the signed-out panel opens or after account sign-out. Each Sign
  // in action starts at login and leaves previously entered passwords clear.
  useEffect(() => {
    if (!profile && visible) {
      setAuthMode('login');
      setEmailDraft('');
      setPasswordDraft('');
      setTermsAccepted(false);
    }
  }, [profile, visible]);

  // Clears the code field once verification actually succeeds — nothing
  // left to enter after that.
  useEffect(() => {
    if (profile?.emailVerified) setVerifyCodeDraft('');
  }, [profile?.emailVerified]);

  if (!visible) return null;

  const trimmedDraft = nicknameDraft.trim();
  const nicknameChanged = trimmedDraft.length > 0 && trimmedDraft !== profile?.nickname;

  const trimmedEmail = emailDraft.trim();
  const canSubmitAuthForm =
    trimmedEmail.length > 0 &&
    passwordDraft.length >= (authMode === 'signup' ? PASSWORD_MIN_LENGTH : 1) &&
    // Login is a returning user re-confirming nothing new — only signup
    // (a brand-new account) needs the checkbox.
    (authMode === 'login' || termsAccepted);

  const submitAuthForm = () => {
    if (!canSubmitAuthForm) return;
    if (authMode === 'signup') onSignUpWithEmail(trimmedEmail, passwordDraft, termsAccepted);
    else onLogInWithEmail(trimmedEmail, passwordDraft);
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      translate('Delete your account?'),
      translate("This permanently removes your profile and signs you out everywhere. This can't be undone."),
      [
        { text: translate('Cancel'), style: 'cancel' },
        { text: translate('Delete Account'), style: 'destructive', onPress: onDeleteAccount },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.card, { backgroundColor: colors.card }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('Profile')}</Text>
          <Pressable
            hitSlop={10}
            style={[styles.closeButton, { backgroundColor: colors.divider }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('Close')}>
            <Icon name="x" color={colors.textPrimary} size={18} />
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator size="small" color={colors.textSecondary} style={styles.loadingSpinner} />
        ) : sessionPending ? (
          <>
            <Text style={[styles.signedOutHint, { color: colors.textSecondary }]}>
              {t('Your session is saved. Connect to load your profile.')}
            </Text>
            <Pressable onPress={onRetrySession} accessibilityRole="button"
              style={[styles.toggleModeButton, { minHeight: 48, justifyContent: 'center' }]}>
              <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Retry')}</Text>
            </Pressable>
          </>
        ) : profile ? (
          <ScrollView showsVerticalScrollIndicator={false}>
            {!profile.emailVerified && (
              <View style={[styles.verifyBanner, { backgroundColor: colors.divider }]}>
                <Text style={[styles.verifyBannerText, { color: colors.textPrimary }]}>
                  {t('Enter the code sent to your email to verify your account.')}
                </Text>
                <View style={styles.verifyRow}>
                  <TextInput
                    style={[styles.verifyInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
                    placeholder={t('6-digit code')}
                    placeholderTextColor={colors.textSecondary}
                    value={verifyCodeDraft}
                    onChangeText={text => setVerifyCodeDraft(text.replace(/[^0-9]/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    returnKeyType="done"
                    onSubmitEditing={() => verifyCodeDraft.length === 6 && onVerifyEmail(verifyCodeDraft)}
                    accessibilityLabel={t('Verification code')}
                  />
                  <Pressable
                    style={[
                      styles.verifyButton,
                      { backgroundColor: colors.textPrimary },
                      verifyCodeDraft.length !== 6 && styles.actionButtonDisabled,
                    ]}
                    onPress={() => onVerifyEmail(verifyCodeDraft)}
                    disabled={verifyCodeDraft.length !== 6 || verifyingEmail}
                    accessibilityRole="button"
                    accessibilityLabel={t('Verify code')}>
                    {verifyingEmail ? (
                      <ActivityIndicator size="small" color={colors.onTextPrimary} />
                    ) : (
                      <Text style={[styles.verifyButtonLabel, { color: colors.onTextPrimary }]}>{t('Verify')}</Text>
                    )}
                  </Pressable>
                </View>
                <Pressable
                  onPress={onResendVerificationCode}
                  disabled={verifyingEmail}
                  accessibilityRole="button"
                  hitSlop={4}>
                  <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Resend code')}</Text>
                </Pressable>
              </View>
            )}

            {error && <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>}

            <View style={styles.avatarRow}>
              {AVATAR_EMOJI_CHOICES.map(choice => (
                <Pressable
                  key={choice}
                  style={[
                    styles.avatarChoice,
                    { backgroundColor: colors.divider },
                    choice === profile.avatarEmoji && [styles.avatarChoiceSelected, { borderColor: colors.accent }],
                  ]}
                  onPress={() => onUpdateAvatar(choice)}
                  accessibilityRole="button"
                  accessibilityLabel={t('Use {icon} as your avatar', { icon: t(AVATAR_VISUALS[choice].name) })}
                  accessibilityState={{ selected: choice === profile.avatarEmoji }}>
                  <Icon name={AVATAR_VISUALS[choice].icon} color={colors.accent} />
                </Pressable>
              ))}
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>{t('Nickname')}</Text>
            <View style={styles.nicknameRow}>
              <TextInput
                style={[styles.nicknameInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
                value={nicknameDraft}
                onChangeText={setNicknameDraft}
                maxLength={24}
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => nicknameChanged && onUpdateNickname(trimmedDraft)}
                accessibilityLabel={t('Nickname')}
              />
              {nicknameChanged && (
                <Pressable
                  style={[styles.saveButton, { backgroundColor: colors.textPrimary }]}
                  onPress={() => onUpdateNickname(trimmedDraft)}
                  accessibilityRole="button"
                  accessibilityLabel={t('Save nickname')}>
                  <Text style={[styles.saveLabel, { color: colors.onTextPrimary }]}>{t('Save')}</Text>
                </Pressable>
              )}
            </View>

            <Text style={[styles.memberSince, { color: colors.textSecondary }]}>
              {t('Member since {date}', { date: formatMemberSince(profile.memberSince) })}
            </Text>

            <Pressable
              style={[styles.signOutButton, { backgroundColor: colors.divider }]}
              onPress={onSignOut}
              accessibilityRole="button"
              accessibilityLabel={t('Sign out')}>
              <Text style={[styles.signOutLabel, { color: colors.textPrimary }]}>{t('Sign out')}</Text>
            </Pressable>

            <Pressable
              onPress={confirmDeleteAccount}
              accessibilityRole="button"
              accessibilityLabel={t('Delete account')}>
              <Text style={[styles.deleteLabel, { color: colors.danger }]}>{t('Delete account')}</Text>
            </Pressable>
          </ScrollView>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={[styles.signedOutHint, { color: colors.textSecondary }]}>
              {authMode === 'signup'
                ? t('Create an account to pick a nickname and an avatar.')
                : t('Sign in to your account.')}
            </Text>

            <TextInput
              style={[styles.authInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
              placeholder={t('Email')}
              placeholderTextColor={colors.textSecondary}
              value={emailDraft}
              onChangeText={setEmailDraft}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              accessibilityLabel={t('Email')}
            />
            <TextInput
              style={[styles.authInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
              placeholder={authMode === 'signup' ? t('Password (min {n} characters)', { n: PASSWORD_MIN_LENGTH }) : t('Password')}
              placeholderTextColor={colors.textSecondary}
              value={passwordDraft}
              onChangeText={setPasswordDraft}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType={authMode === 'signup' ? 'newPassword' : 'password'}
              returnKeyType="done"
              onSubmitEditing={submitAuthForm}
              accessibilityLabel={t('Password')}
            />

            {authMode === 'signup' && (
              <Pressable
                style={styles.termsRow}
                onPress={() => setTermsAccepted(v => !v)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: termsAccepted }}
                accessibilityLabel={t('Agree to the Terms of Service and Privacy Policy')}>
                <View
                  style={[
                    styles.checkbox,
                    { borderColor: colors.dividerStrong },
                    termsAccepted && { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
                  ]}>
                  {termsAccepted && <Text style={[styles.checkboxMark, { color: colors.onTextPrimary }]}>✓</Text>}
                </View>
                <Text style={[styles.termsText, { color: colors.textSecondary }]}>
                  {t('I agree to the')}{' '}
                  <Text
                    style={[styles.termsLink, { color: colors.accent }]}
                    onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}>
                    {t('Terms of Service')}
                  </Text>{' '}
                  {t('and')}{' '}
                  <Text
                    style={[styles.termsLink, { color: colors.accent }]}
                    onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>
                    {t('Privacy Policy')}
                  </Text>
                </Text>
              </Pressable>
            )}

            <Pressable
              style={[
                styles.actionButton,
                { backgroundColor: colors.textPrimary },
                !canSubmitAuthForm && styles.actionButtonDisabled,
              ]}
              onPress={submitAuthForm}
              disabled={!canSubmitAuthForm || signingIn}
              accessibilityRole="button"
              accessibilityLabel={authMode === 'signup' ? t('Create account') : t('Sign in')}>
              {signingIn ? (
                <ActivityIndicator size="small" color={colors.onTextPrimary} />
              ) : (
                <Text style={[styles.actionLabel, { color: colors.onTextPrimary }]}>
                  {authMode === 'signup' ? t('Create account') : t('Sign in')}
                </Text>
              )}
            </Pressable>

            <Pressable
              onPress={() => setAuthMode(authMode === 'signup' ? 'login' : 'signup')}
              accessibilityRole="button"
              hitSlop={4}
              style={styles.toggleModeButton}>
              <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>
                {authMode === 'signup' ? t('Already have an account? Sign in') : t("Don't have an account? Create one")}
              </Text>
            </Pressable>

            {error && <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>}

            {/* The "or" divider only makes sense above the Apple button, which
              * doesn't exist on Android — don't leave it dangling there. */}
            {appleAuth.isSupported && (
              <>
                <View style={styles.dividerRow}>
                  <View style={[styles.dividerLine, { backgroundColor: colors.dividerStrong }]} />
                  <Text style={[styles.dividerText, { color: colors.textSecondary }]}>{t('or')}</Text>
                  <View style={[styles.dividerLine, { backgroundColor: colors.dividerStrong }]} />
                </View>
                <AppleButton
                  buttonType={AppleButton.Type.SIGN_IN}
                  buttonStyle={scheme === 'dark' ? AppleButton.Style.WHITE : AppleButton.Style.BLACK}
                  cornerRadius={20}
                  style={styles.appleButton}
                  onPress={() => onSignInWithApple(termsAccepted)}
                />
              </>
            )}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function formatMemberSince(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } catch {
    return isoDate;
  }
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
    maxHeight: 480,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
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
  loadingSpinner: {
    marginVertical: 12,
  },
  verifyBanner: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  verifyBannerText: {
    fontSize: 12,
    marginBottom: 8,
  },
  verifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  verifyInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    letterSpacing: 2,
    marginRight: 8,
  },
  verifyButton: {
    borderRadius: 16,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  verifyButtonLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  avatarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 12,
  },
  avatarChoice: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginBottom: 8,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  avatarChoiceSelected: {
    borderWidth: 2,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  nicknameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  nicknameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    marginRight: 8,
  },
  saveButton: {
    borderRadius: 16,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  saveLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  memberSince: {
    fontSize: 12,
    marginBottom: 14,
  },
  signOutButton: {
    borderRadius: 20,
    paddingVertical: 10,
    alignItems: 'center',
    marginBottom: 10,
  },
  signOutLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  deleteLabel: {
    fontSize: 12,
    textAlign: 'center',
    textDecorationLine: 'underline',
    marginBottom: 4,
  },
  signedOutHint: {
    fontSize: 13,
    marginBottom: 12,
  },
  authInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 8,
  },
  actionButton: {
    backgroundColor: '#3a3226',
    borderRadius: 20,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 2,
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  toggleModeButton: {
    marginTop: 10,
    alignItems: 'center',
  },
  toggleModeLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginTop: 1,
  },
  checkboxMark: {
    fontSize: 12,
    fontWeight: '700',
  },
  termsText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  termsLink: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 14,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  dividerText: {
    fontSize: 11,
    marginHorizontal: 10,
  },
  appleButton: {
    width: '100%',
    height: 44,
  },
  errorText: {
    fontSize: 12,
    marginTop: 8,
  },
});
