import Icon, { type IconName } from '../ui/Icon';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import appleAuth, { AppleButton } from '@invertase/react-native-apple-authentication';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APPLE_SIGN_IN_ENABLED } from '../config';
import { useTheme } from '../theme/ThemeContext';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../legal/api';
import { AVATAR_EMOJI_CHOICES, type AuthOptions, type Profile } from './api';
import { useI18n } from '../i18n/I18nContext';

const PASSWORD_MIN_LENGTH = 8;
type AuthMode = 'signup' | 'login' | 'recovery' | 'reset';
const CODE_SENT_MESSAGE = 'If this email has an account, an 8-digit reset code will arrive shortly.';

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
  sessionStorageUnavailable: boolean;
  onRetrySession: () => void;
  busy: boolean;
  accountOptions: AuthOptions | null;
  notice: string | null;
  onClearFeedback: () => void;
  error: string | null;
  onSignUpWithEmail: (email: string, password: string, termsAccepted: boolean) => void;
  onLogInWithEmail: (email: string, password: string) => void;
  onSignInWithApple: (termsAccepted: boolean) => void;
  onSendPasswordReset: (email: string) => Promise<boolean>;
  onResetPassword: (email: string, code: string, password: string) => Promise<boolean>;
  onSignOut: () => void;
  onUpdateNickname: (nickname: string) => void;
  onUpdateAvatar: (avatarEmoji: string) => void;
  onDeleteAccount: () => void;
  onVerifyEmail: (code: string) => void;
  onResendVerificationCode: () => Promise<boolean>;
};

export default function ProfilePanel({
  visible,
  onClose,
  profile,
  loading,
  sessionPending,
  sessionStorageUnavailable,
  onRetrySession,
  busy,
  accountOptions,
  notice,
  onClearFeedback,
  error,
  onSignUpWithEmail,
  onLogInWithEmail,
  onSignInWithApple,
  onSendPasswordReset,
  onResetPassword,
  onSignOut,
  onUpdateNickname,
  onUpdateAvatar,
  onDeleteAccount,
  onVerifyEmail,
  onResendVerificationCode,
}: Props) {
  const { t, lang } = useI18n();
  const { colors, scheme } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState('');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [emailDraft, setEmailDraft] = useState('');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [verifyCodeDraft, setVerifyCodeDraft] = useState('');
  const [resetCodeDraft, setResetCodeDraft] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const panelGeneration = useRef(0);

  useEffect(() => {
    if (!visible) return;
    const show = Keyboard.addListener('keyboardDidShow', event => setKeyboardTop(event.endCoordinates.screenY));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardTop(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [visible]);

  useEffect(() => {
    setNicknameDraft(profile?.nickname ?? '');
  }, [profile?.nickname]);

  useEffect(() => {
    if (visible) return;
    panelGeneration.current += 1;
    setKeyboardTop(null);
    setAuthMode('login');
    setEmailDraft('');
    setPasswordDraft('');
    setVerifyCodeDraft('');
    setResetCodeDraft('');
    setTermsAccepted(false);
    onClearFeedback();
  }, [visible, onClearFeedback]);

  useEffect(() => {
    if (profile) {
      setAuthMode('login');
      setPasswordDraft('');
      setResetCodeDraft('');
      setTermsAccepted(false);
    }
    if (!profile || profile.emailVerified) setVerifyCodeDraft('');
  }, [profile]);

  if (!visible) return null;

  const panelTop = Math.max(60, insets.top + 6);
  const availableHeight = Math.min(height - insets.bottom, keyboardTop ?? height) - panelTop - 12;
  const trimmedDraft = nicknameDraft.trim();
  const nicknameChanged = trimmedDraft.length > 0 && trimmedDraft !== profile?.nickname;
  const trimmedEmail = emailDraft.trim();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const settingPassword = authMode === 'signup' || authMode === 'reset';
  const showPassword = authMode !== 'recovery';
  const signupAvailable = accountOptions?.emailSignup !== false;
  const recoveryAvailable = accountOptions?.emailRecovery !== false;
  const canSubmit = !busy && validEmail &&
    (!showPassword || passwordDraft.length >= (settingPassword ? PASSWORD_MIN_LENGTH : 1)) &&
    (authMode !== 'signup' || (termsAccepted && signupAvailable)) &&
    (authMode !== 'recovery' || recoveryAvailable) &&
    (authMode !== 'reset' || resetCodeDraft.length === 8);
  const actionLabel = {
    login: 'Sign in',
    signup: 'Create account',
    recovery: 'Send reset code',
    reset: 'Update password',
  }[authMode];
  const headerTitle = profile ? (profile.emailVerified ? 'Profile' : 'Verify your email')
    : { login: sessionPending || loading ? 'Profile' : 'Sign in', signup: 'Create account', recovery: 'Reset password', reset: 'Reset password' }[authMode];

  const changeAuthMode = (mode: AuthMode) => {
    setAuthMode(mode);
    setPasswordDraft('');
    setResetCodeDraft('');
    setTermsAccepted(false);
    onClearFeedback();
  };

  const submitAuthForm = async () => {
    if (!canSubmit) return;
    Keyboard.dismiss();
    const generation = panelGeneration.current;
    if (authMode === 'signup') onSignUpWithEmail(trimmedEmail, passwordDraft, termsAccepted);
    if (authMode === 'login') onLogInWithEmail(trimmedEmail, passwordDraft);
    if (authMode === 'recovery' && await onSendPasswordReset(trimmedEmail) && panelGeneration.current === generation) {
      setAuthMode('reset');
    }
    if (authMode === 'reset' && await onResetPassword(trimmedEmail, resetCodeDraft, passwordDraft) &&
        panelGeneration.current === generation) {
      setAuthMode('login');
      setPasswordDraft('');
      setResetCodeDraft('');
    }
  };

  const submitVerification = () => {
    if (busy || verifyCodeDraft.length !== 6) return;
    Keyboard.dismiss();
    onVerifyEmail(verifyCodeDraft);
  };

  const openLegalPage = (url: string) => {
    Linking.openURL(url).catch(() => Alert.alert(t('Could not open this page.')));
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      t('Delete your account?'),
      t("This permanently removes your profile and signs you out everywhere. This can't be undone."),
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Delete account'), style: 'destructive', onPress: onDeleteAccount },
      ],
    );
  };

  const confirmAppleSignIn = () => {
    Alert.alert(t('Sign in with Apple'), t('By continuing, you agree to the Terms of Service and Privacy Policy.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Continue'), onPress: () => onSignInWithApple(true) },
    ]);
  };

  const feedback = (
    <>
      {error && <Text accessibilityLiveRegion="polite" style={[styles.errorText, { color: colors.danger }]}>{t(error)}</Text>}
      {notice && <Text accessibilityLiveRegion="polite" style={[styles.feedbackText, { color: colors.textPrimary }]}>{t(notice)}</Text>}
    </>
  );

  const legalLinks = (
    <View style={styles.legalLinks}>
      <Pressable accessibilityRole="link" onPress={() => openLegalPage(TERMS_OF_SERVICE_URL)} style={styles.textAction}>
        <Text style={[styles.termsLink, { color: colors.accent }]}>{t('Terms of Service')}</Text>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => openLegalPage(PRIVACY_POLICY_URL)} style={styles.textAction}>
        <Text style={[styles.termsLink, { color: colors.accent }]}>{t('Privacy Policy')}</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.container, { top: panelTop }]}>
      <View style={[styles.card, { backgroundColor: colors.card, maxHeight: Math.max(150, Math.min(560, availableHeight)) }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t(headerTitle)}</Text>
          <Pressable
            hitSlop={10}
            style={[styles.closeButton, { backgroundColor: colors.divider }]}
            onPress={() => { Keyboard.dismiss(); onClose(); }}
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
              {t(sessionStorageUnavailable
                ? 'Could not open your saved sign-in. Try again.'
                : 'Your session is saved. Connect to load your profile.')}
            </Text>
            <Pressable onPress={onRetrySession} accessibilityRole="button"
              style={[styles.toggleModeButton, styles.textAction]}>
              <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Retry')}</Text>
            </Pressable>
            {feedback}
            <Pressable onPress={onSignOut} disabled={busy} style={styles.textAction} accessibilityRole="button">
              <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Sign out of this device')}</Text>
            </Pressable>
          </>
        ) : profile ? (
          <ScrollView keyboardShouldPersistTaps="handled">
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
                    autoComplete="one-time-code"
                    editable={!busy}
                    returnKeyType="done"
                    onSubmitEditing={submitVerification}
                    accessibilityLabel={t('Verification code')}
                  />
                  <Pressable
                    style={[
                      styles.verifyButton,
                      { backgroundColor: colors.textPrimary },
                      verifyCodeDraft.length !== 6 && styles.actionButtonDisabled,
                    ]}
                    onPress={submitVerification}
                    disabled={verifyCodeDraft.length !== 6 || busy}
                    accessibilityRole="button"
                    accessibilityLabel={t('Verify code')}>
                    {busy ? (
                      <ActivityIndicator size="small" color={colors.onTextPrimary} />
                    ) : (
                      <Text style={[styles.verifyButtonLabel, { color: colors.onTextPrimary }]}>{t('Verify')}</Text>
                    )}
                  </Pressable>
                </View>
                <Pressable
                  onPress={async () => { if (await onResendVerificationCode()) setVerifyCodeDraft(''); }}
                  disabled={busy}
                  accessibilityRole="button"
                  style={styles.textAction}>
                  <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Resend code')}</Text>
                </Pressable>
              </View>
            )}

            {feedback}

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
                  disabled={busy}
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
                editable={!busy}
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => nicknameChanged && onUpdateNickname(trimmedDraft)}
                accessibilityLabel={t('Nickname')}
              />
              {nicknameChanged && (
                <Pressable
                  style={[styles.saveButton, { backgroundColor: colors.textPrimary }]}
                  onPress={() => onUpdateNickname(trimmedDraft)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={t('Save nickname')}>
                  <Text style={[styles.saveLabel, { color: colors.onTextPrimary }]}>{t('Save')}</Text>
                </Pressable>
              )}
            </View>

            <Text style={[styles.memberSince, { color: colors.textSecondary }]}>
              {t('Member since {date}', { date: formatMemberSince(profile.memberSince, lang) })}
            </Text>

            <Pressable
              style={[styles.signOutButton, { backgroundColor: colors.divider }]}
              onPress={onSignOut}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t('Sign out')}>
              <Text style={[styles.signOutLabel, { color: colors.textPrimary }]}>{t('Sign out')}</Text>
            </Pressable>

            <Pressable
              onPress={confirmDeleteAccount}
              disabled={busy}
              style={styles.textAction}
              accessibilityRole="button"
              accessibilityLabel={t('Delete account')}>
              <Text style={[styles.deleteLabel, { color: colors.danger }]}>{t('Delete account')}</Text>
            </Pressable>
          </ScrollView>
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={[styles.signedOutHint, { color: colors.textSecondary }]}>
              {t({
                login: 'Sign in with your email and password.',
                signup: signupAvailable ? 'Create an account with your email address.' : 'Account signup is temporarily unavailable.',
                recovery: recoveryAvailable ? 'Enter your email to request a reset code.' : 'Password recovery is temporarily unavailable.',
                reset: CODE_SENT_MESSAGE,
              }[authMode])}
            </Text>

            {authMode === 'reset' ? (
              <Text style={[styles.resetEmail, { color: colors.textPrimary }]}>{trimmedEmail}</Text>
            ) : (
              <TextInput
                style={[styles.authInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
                placeholder={t('Email')}
                placeholderTextColor={colors.textSecondary}
                value={emailDraft}
                onChangeText={setEmailDraft}
                editable={!busy}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                returnKeyType={authMode === 'recovery' ? 'go' : 'next'}
                onSubmitEditing={authMode === 'recovery' ? submitAuthForm : undefined}
                accessibilityLabel={t('Email')}
              />
            )}
            {authMode === 'reset' && (
              <TextInput
                style={[styles.authInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
                placeholder={t('8-digit reset code')}
                placeholderTextColor={colors.textSecondary}
                value={resetCodeDraft}
                onChangeText={text => setResetCodeDraft(text.replace(/[^0-9]/g, '').slice(0, 8))}
                maxLength={8}
                autoComplete="one-time-code"
                keyboardType="number-pad"
                editable={!busy}
                accessibilityLabel={t('8-digit reset code')}
              />
            )}
            {showPassword && (
              <TextInput
                key={settingPassword ? 'new-password' : 'current-password'}
                style={[styles.authInput, { color: colors.textPrimary, borderColor: colors.dividerStrong }]}
                placeholder={settingPassword ? t('New password (at least 8 characters)') : t('Password')}
                placeholderTextColor={colors.textSecondary}
                value={passwordDraft}
                onChangeText={setPasswordDraft}
                editable={!busy}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={settingPassword ? 'new-password' : 'current-password'}
                returnKeyType="go"
                onSubmitEditing={submitAuthForm}
                accessibilityLabel={settingPassword ? t('New password') : t('Password')}
              />
            )}

            {authMode === 'signup' && signupAvailable && (
              <>
                <Pressable
                  style={styles.termsRow}
                  onPress={() => setTermsAccepted(value => !value)}
                  disabled={busy}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: termsAccepted }}>
                  <View style={[
                    styles.checkbox,
                    { borderColor: colors.dividerStrong },
                    termsAccepted && { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
                  ]}>
                    {termsAccepted && <Icon name="check" color={colors.onTextPrimary} size={14} />}
                  </View>
                  <Text style={[styles.termsText, { color: colors.textSecondary }]}>
                    {t('I agree to the Terms of Service and Privacy Policy.')}
                  </Text>
                </Pressable>
                {legalLinks}
              </>
            )}

            {feedback}

            <Pressable
              style={[styles.actionButton, { backgroundColor: colors.textPrimary }, !canSubmit && !busy && styles.actionButtonDisabled]}
              onPress={submitAuthForm}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityLabel={t(actionLabel)}
              accessibilityState={{ busy, disabled: !canSubmit }}>
              {busy ? <ActivityIndicator color={colors.onTextPrimary} /> :
                <Text style={[styles.actionLabel, { color: colors.onTextPrimary }]}>{t(actionLabel)}</Text>}
            </Pressable>

            {authMode === 'login' && (
              <Pressable onPress={() => changeAuthMode('recovery')} disabled={busy} accessibilityRole="button" style={styles.textAction}>
                <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Forgot password?')}</Text>
              </Pressable>
            )}
            {authMode === 'reset' && (
              <Pressable onPress={() => changeAuthMode('recovery')} disabled={busy} accessibilityRole="button" style={styles.textAction}>
                <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>{t('Request another code or change email')}</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => changeAuthMode(authMode === 'login' ? 'signup' : 'login')}
              disabled={busy}
              accessibilityRole="button"
              style={styles.textAction}>
              <Text style={[styles.toggleModeLabel, { color: colors.accent }]}>
                {t(authMode === 'login' ? 'Create an account' : 'Back to sign in')}
              </Text>
            </Pressable>

            {authMode === 'login' && APPLE_SIGN_IN_ENABLED && appleAuth.isSupported && accountOptions?.appleSignIn && (
              <>
                <View style={styles.dividerRow}>
                  <View style={[styles.dividerLine, { backgroundColor: colors.dividerStrong }]} />
                  <Text style={[styles.dividerText, { color: colors.textSecondary }]}>{t('or')}</Text>
                  <View style={[styles.dividerLine, { backgroundColor: colors.dividerStrong }]} />
                </View>
                <AppleButton
                  buttonType={AppleButton.Type.SIGN_IN}
                  buttonStyle={scheme === 'dark' ? AppleButton.Style.WHITE : AppleButton.Style.BLACK}
                  cornerRadius={12}
                  style={styles.appleButton}
                  onPress={() => { if (!busy) confirmAppleSignIn(); }}
                />
                {legalLinks}
              </>
            )}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function formatMemberSince(isoDate: string, language: string): string {
  try {
    return new Date(isoDate).toLocaleDateString(language, { month: 'long', year: 'numeric' });
  } catch {
    return isoDate;
  }
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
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
    marginBottom: 8,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#3a3226',
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f0ede4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legalLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  textAction: { minHeight: 44, justifyContent: 'center' },
  resetEmail: { fontSize: 15, fontWeight: '600', marginBottom: 10 },
  feedbackText: { fontSize: 14, marginVertical: 8 },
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
    minHeight: 44,
    justifyContent: 'center',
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
    minHeight: 44,
    justifyContent: 'center',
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
    minHeight: 44,
    justifyContent: 'center',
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
    minHeight: 44,
    justifyContent: 'center',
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
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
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
