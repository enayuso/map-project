import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import appleAuth from '@invertase/react-native-apple-authentication';
import {
  beginAppleSignIn,
  confirmPasswordReset,
  deleteAccount as requestAccountDeletion,
  fetchAuthOptions,
  fetchProfile,
  finishAppleSignIn,
  logInWithEmail as logInWithEmailRequest,
  ProfileAuthError,
  requestPasswordReset,
  resendVerificationCode as resendVerificationCodeRequest,
  signOutSession,
  signUpWithEmail as signUpWithEmailRequest,
  updateProfile,
  verifyEmailCode,
  type AuthOptions,
  type Profile,
  type SignedIn,
} from './api';
import { clearStoredSessionToken, getStoredSessionToken, setStoredSessionToken } from './sessionStorage';

export function useProfile(closeUtilityPanels: () => void) {
  const [panelVisible, setPanelVisible] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionIssue, setSessionIssue] = useState<'connection' | 'storage' | null>(null);
  const sessionPending = sessionIssue !== null;
  const [accountOptions, setAccountOptions] = useState<AuthOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sessionToken = useRef<string | null>(null);
  const restoringToken = useRef<string | null>(null);
  const runningAction = useRef(false);
  const actionRevision = useRef(0);
  const readPending = useRef(true);
  const reading = useRef(false);

  const clearFeedback = useCallback(() => {
    setError(null);
    setNotice(null);
  }, []);

  const clearSession = useCallback(async () => {
    sessionToken.current = null;
    setSessionIssue(null);
    setProfile(null);
    await clearStoredSessionToken();
  }, []);

  const restore = useCallback(async () => {
    const token = sessionToken.current;
    if (!token || restoringToken.current === token || runningAction.current) return;
    restoringToken.current = token;
    const revision = actionRevision.current;
    try {
      const restored = await fetchProfile(token);
      if (sessionToken.current !== token || actionRevision.current !== revision) return;
      setProfile(restored);
      setSessionIssue(null);
    } catch (e) {
      if (sessionToken.current !== token || actionRevision.current !== revision) return;
      if (e instanceof ProfileAuthError) {
        await clearSession().catch(() => undefined);
        if (actionRevision.current === revision) setError(e.message);
      } else {
        setSessionIssue('connection');
      }
    } finally {
      if (restoringToken.current === token) {
        restoringToken.current = null;
        setLoading(false);
      }
    }
  }, [clearSession]);

  const loadSession = useCallback(async () => {
    if (reading.current || runningAction.current || !readPending.current) return;
    const revision = actionRevision.current;
    reading.current = true;
    let token: string | null = null;
    try {
      token = await getStoredSessionToken();
      if (actionRevision.current !== revision) return;
      sessionToken.current = token;
      readPending.current = false;
      if (token) setLoading(true);
      setSessionIssue(null);
    } catch {
      if (actionRevision.current !== revision) return;
      setSessionIssue('storage');
    } finally {
      reading.current = false;
    }
    if (token) await restore();
    else setLoading(false);
  }, [restore]);

  const retrySession = useCallback(
    () => readPending.current ? loadSession() : restore(),
    [loadSession, restore],
  );

  useEffect(() => {
    retrySession();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') retrySession();
    });
    return () => listener.remove();
  }, [retrySession]);

  useEffect(() => {
    if (!panelVisible || profile || loading || sessionPending) return;
    let active = true;
    setAccountOptions(null);
    fetchAuthOptions().then(
      options => { if (active) setAccountOptions(options); },
      () => { if (active) setAccountOptions(null); },
    );
    return () => { active = false; };
  }, [panelVisible, profile, loading, sessionPending]);

  const toggle = () => {
    if (panelVisible) {
      setPanelVisible(false);
    } else {
      closeUtilityPanels();
      setPanelVisible(true);
      if (sessionPending) retrySession();
    }
  };

  const run = async (action: () => Promise<void>) => {
    if (runningAction.current) return false;
    runningAction.current = true;
    actionRevision.current += 1;
    clearFeedback();
    setBusy(true);
    try {
      await action();
      return true;
    } catch (e) {
      if (e instanceof ProfileAuthError) await clearSession().catch(() => undefined);
      if ((e as { code?: string } | null)?.code !== appleAuth.Error.CANCELED) {
        setError(e instanceof Error ? e.message : 'Could not complete the account request. Try again.');
      }
      return false;
    } finally {
      runningAction.current = false;
      setBusy(false);
    }
  };

  const applySignedIn = async ({ sessionToken: token, profile: signedInProfile }: SignedIn) => {
    try {
      await setStoredSessionToken(token);
    } catch {
      // The current session stays usable if the device refuses persistent storage.
      setNotice('Sign-in could not be saved on this device.');
    }
    sessionToken.current = token;
    readPending.current = false;
    setSessionIssue(null);
    setProfile(signedInProfile);
  };

  const withSession = (action: (token: string) => Promise<void>) => run(async () => {
    const token = sessionToken.current;
    if (!token) throw new ProfileAuthError('Your session has ended. Sign in again.');
    await action(token);
  });

  return {
    panelVisible,
    toggle,
    close: () => setPanelVisible(false),
    profile,
    loading,
    sessionPending,
    sessionStorageUnavailable: sessionIssue === 'storage',
    retrySession,
    busy,
    accountOptions,
    error,
    notice,
    clearFeedback,
    signUpWithEmail: (email: string, password: string, termsAccepted: boolean) =>
      run(async () => { await applySignedIn(await signUpWithEmailRequest(email, password, termsAccepted)); }),
    logInWithEmail: (email: string, password: string) =>
      run(async () => { await applySignedIn(await logInWithEmailRequest(email, password)); }),
    signInWithApple: (termsAccepted: boolean) => run(async () => {
      const challenge = await beginAppleSignIn();
      const auth = await appleAuth.performRequest({
        requestedOperation: appleAuth.Operation.LOGIN,
        nonce: challenge.nonce,
      }).catch(e => {
        if (e?.code === appleAuth.Error.CANCELED) throw e;
        throw new Error('Could not sign in with Apple — try again.');
      });
      if (!auth.identityToken || !auth.authorizationCode) throw new Error('Could not sign in with Apple — try again.');
      await applySignedIn(await finishAppleSignIn(challenge, auth.identityToken, auth.authorizationCode, termsAccepted));
    }),
    sendPasswordReset: (email: string) => run(async () => { await requestPasswordReset(email); }),
    resetPassword: (email: string, code: string, password: string) =>
      run(async () => {
        await confirmPasswordReset(email, code, password);
        setNotice('Password updated. Sign in with your new password.');
      }),
    signOut: () => run(async () => {
      const token = sessionToken.current;
      try {
        await clearStoredSessionToken();
      } catch {
        throw new Error('Could not clear your saved session. Try again.');
      }
      sessionToken.current = null;
      readPending.current = false;
      setSessionIssue(null);
      setProfile(null);
      if (token) signOutSession(token).catch(() => undefined);
    }),
    updateNickname: (nickname: string) => withSession(async token => { setProfile(await updateProfile(token, { nickname })); }),
    updateAvatar: (avatarEmoji: string) => withSession(async token => { setProfile(await updateProfile(token, { avatarEmoji })); }),
    deleteAccount: () => withSession(async token => {
      try {
        await requestAccountDeletion(token);
      } catch (e) {
        if (e instanceof ProfileAuthError) throw new ProfileAuthError('Sign in again to confirm account deletion.');
        throw e;
      }
      await clearSession().catch(() => undefined);
      setNotice('Your account was deleted.');
    }),
    verifyEmail: (code: string) => withSession(async token => {
      await verifyEmailCode(token, code);
      setProfile(current => current ? { ...current, emailVerified: true } : current);
      setNotice('Email verified.');
    }),
    resendVerificationCode: () => withSession(async token => {
      await resendVerificationCodeRequest(token);
      setNotice('A new verification code was sent.');
    }),
  };
}
