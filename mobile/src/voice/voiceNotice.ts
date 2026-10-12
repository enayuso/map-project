/**
 * What to do when the phone has no installed voice for the app's language (typically Spanish on
 * a fresh Android/emulator image): mute spoken guidance and explain once, rather than read
 * Spanish text with an English voice. Android can jump straight to the voice-data installer;
 * iOS has no public deep link into Spoken Content, so it gets written instructions.
 */
import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { translate } from '../i18n/translate';

const KEY = (lang: string) => `belizemap:voice-notice:${lang}`;
// TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA
export const INSTALL_TTS_DATA_ACTION = 'android.speech.tts.engine.INSTALL_TTS_DATA';

/** True the first time for a language (and remembers it); `force` always shows (user tapped unmute). */
export async function shouldShowVoiceNotice(lang: string, force = false): Promise<boolean> {
  if (force) return true;
  try {
    if (await AsyncStorage.getItem(KEY(lang))) return false;
    await AsyncStorage.setItem(KEY(lang), '1');
  } catch {
    // storage trouble: showing it is the safe side
  }
  return true;
}

export function showVoiceUnavailableAlert(lang: 'en' | 'es'): void {
  const language = lang === 'es' ? 'Español' : 'English';
  const title = translate('No {language} voice installed', { language });
  if (Platform.OS === 'android') {
    Alert.alert(title, translate('Spoken directions are off. Install the {language} voice data to hear them.', { language }), [
      { text: translate('Not now'), style: 'cancel' },
      {
        text: translate('Install voice'),
        onPress: () => Linking.sendIntent(INSTALL_TTS_DATA_ACTION).catch(() => Linking.openSettings()),
      },
    ]);
  } else {
    Alert.alert(
      title,
      translate('Spoken directions are off. Add a {language} voice in Settings › Accessibility › Spoken Content › Voices.', { language }),
      [{ text: translate('OK') }],
    );
  }
}
