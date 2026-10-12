/**
 * Thin wrapper over the native SpeechModule (Android: TextToSpeech, iOS:
 * AVSpeechSynthesizer — see android/.../SpeechModule.kt and
 * ios/BelizeMap/SpeechModule.swift). Safe to call when the module is missing
 * (e.g. under Jest): everything resolves quietly.
 */
import { NativeModules } from 'react-native';
import { SHARING_URL } from '../config';
import { logError } from '../errors/logger';
import { arrayBufferToBase64 } from './base64';

const { SpeechModule } = NativeModules;

export type SpeechLanguage = 'en-US' | 'es-ES';

export function languageTag(lang: 'en' | 'es'): SpeechLanguage {
  return lang === 'es' ? 'es-ES' : 'en-US';
}

export async function isSpeechAvailable(language: SpeechLanguage): Promise<boolean> {
  if (!SpeechModule) return false;
  try {
    return !!(await SpeechModule.isAvailable(language));
  } catch {
    return false;
  }
}

/** Resolves true when the utterance finished, false if it was interrupted/unavailable. */
export async function speak(text: string, language: SpeechLanguage, rate = 1): Promise<boolean> {
  if (!SpeechModule || !text) return false;
  try {
    return !!(await SpeechModule.speak(text, language, rate));
  } catch (e) {
    // A missing voice is an expected, user-fixable condition (handled by voiceNotice.ts), not an error.
    if ((e as { code?: string })?.code !== 'LANG_UNAVAILABLE') logError('voice:speak', e, { language });
    return false;
  }
}

const CLOUD_TIMEOUT_MS = 4000;

/**
 * Cloud voice: asks our backend's /tts proxy (the API key lives there) for an mp3 and
 * plays it natively. Returns false on ANY failure — disabled, not configured, slow,
 * provider error — so the caller can fall back to the on-device voice immediately.
 */
export async function speakCloud(text: string): Promise<boolean> {
  if (!SpeechModule || !text) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
  try {
    const res = await fetch(`${SHARING_URL}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const audio = arrayBufferToBase64(await res.arrayBuffer());
    clearTimeout(timer);
    return !!(await SpeechModule.playAudio(audio));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function stopSpeaking(): void {
  try {
    SpeechModule?.stop();
  } catch {
    // nothing to stop
  }
}
