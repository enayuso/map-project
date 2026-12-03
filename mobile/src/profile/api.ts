import { SHARING_URL } from '../config';
import { getActiveLanguage } from '../i18n/translate';
import { withRequestTimeout } from '../network/request';

export type Profile = {
  nickname: string;
  avatarEmoji: string;
  memberSince: string;
  emailVerified: boolean;
};

export type SignedIn = { sessionToken: string; profile: Profile };
export type AuthOptions = { emailSignup: boolean; emailRecovery: boolean; appleSignIn: boolean };
export type AppleChallenge = { nonce: string; challenge: string };

export const AVATAR_EMOJI_CHOICES = ['🧭', '🐢', '🦜', '🦞', '🐬', '🌴', '🏝️', '⛵', '🦋', '🐆'] as const;

export class ProfileAuthError extends Error {}

const SERVER_MESSAGES = new Set([
  'An account with that email already exists',
  'Incorrect email or password',
  'Account email is temporarily unavailable.',
  'BelizeMap release contact details are unavailable',
  'Could not send the email. Try again later.',
  'Incorrect code',
  'That code expired — request a new one',
  'Too many attempts — request a new code',
  'Please wait a moment before requesting another code',
  'Too many code requests or attempts. Try again later.',
  'That reset code is invalid or expired. Request a new one.',
  'You must accept the Terms of Service and Privacy Policy to create an account',
  'Could not disconnect Apple. Try again later.',
]);

async function accountRequest<Result>(
  path: string,
  method = 'GET',
  body?: object,
  token?: string,
): Promise<Result> {
  let result: { ok: boolean; status: number; data: unknown };
  try {
    result = await withRequestTimeout(async signal => {
      const response = await fetch(`${SHARING_URL}${path}`, {
        method,
        signal,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.status === 401 && token) throw new ProfileAuthError('Your session has ended. Sign in again.');
      const data = await response.json().catch(() => null);
      return { ok: response.ok, status: response.status, data };
    }, method === 'GET' ? 8000 : 22000);
  } catch (error) {
    if (error instanceof ProfileAuthError) throw error;
    throw new Error('Could not reach the account service. Check your connection and try again.');
  }
  if (result.ok && result.data !== null) return result.data as Result;
  const detail = result.data && typeof result.data === 'object' && 'detail' in result.data
    ? result.data.detail : null;
  if (typeof detail === 'string' && SERVER_MESSAGES.has(detail)) throw new Error(detail);
  if (result.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
  if (result.status === 422) throw new Error('Check the information you entered.');
  throw new Error('Could not complete the account request. Try again.');
}

export const fetchAuthOptions = () => accountRequest<AuthOptions>('/auth/options');
export const signUpWithEmail = (email: string, password: string, termsAccepted: boolean) =>
  accountRequest<SignedIn>('/auth/signup', 'POST', { email, password, termsAccepted, language: getActiveLanguage() });
export const logInWithEmail = (email: string, password: string) =>
  accountRequest<SignedIn>('/auth/login', 'POST', { email, password });
export const beginAppleSignIn = () => accountRequest<AppleChallenge>('/auth/apple/challenge', 'POST');
export const finishAppleSignIn = (challenge: AppleChallenge, identityToken: string, authorizationCode: string, termsAccepted: boolean) =>
  accountRequest<SignedIn>('/auth/apple', 'POST', { ...challenge, identityToken, authorizationCode, termsAccepted });
export const requestPasswordReset = (email: string) =>
  accountRequest('/auth/password-reset/request', 'POST', { email, language: getActiveLanguage() });
export const confirmPasswordReset = (email: string, code: string, password: string) =>
  accountRequest('/auth/password-reset/confirm', 'POST', { email, code, password });
export const fetchProfile = (token: string) => accountRequest<Profile>('/profile', 'GET', undefined, token);
export const updateProfile = (token: string, updates: { nickname?: string; avatarEmoji?: string }) =>
  accountRequest<Profile>('/profile', 'PUT', updates, token);
export const verifyEmailCode = (token: string, code: string) =>
  accountRequest('/auth/verify-email', 'POST', { code }, token);
export const resendVerificationCode = (token: string) =>
  accountRequest('/auth/resend-verification', 'POST', { language: getActiveLanguage() }, token);
export const signOutSession = (token: string) => accountRequest('/auth/session', 'DELETE', undefined, token);
export const deleteAccount = (token: string) => accountRequest('/profile', 'DELETE', undefined, token);
