import { useEffect, useRef, useState } from 'react';
import type { Costing, RouteResult } from '../routing/api';
import type { UpcomingManeuver } from '../routing/navigation';
import { translate } from '../i18n/translate';
import type { RemoteConfig } from '../remoteConfig/types';
import { logError } from '../errors/logger';
import { openingAnnouncement, planAnnouncements } from './voicePlanner';
import { isSpeechAvailable, languageTag, speak, speakCloud, stopSpeaking } from './speech';
import { shouldShowVoiceNotice, showVoiceUnavailableAlert } from './voiceNotice';

type Args = {
  active: boolean;
  arrived: boolean;
  route: RouteResult | null;
  upcoming: UpcomingManeuver | null;
  costing: Costing;
  lang: 'en' | 'es';
  config: RemoteConfig;
  /** Increments when the route was replaced because the user left it (not a new trip). */
  rerouteCount?: number;
};

/**
 * Speaks navigation instructions (see voicePlanner.ts for what/when). Returns
 * the on/off state for the nav bar's 🔊 toggle. Does nothing unless the
 * `voiceGuidance` feature flag is on; each announcement is spoken at most once
 * per trip.
 */
export function useVoiceGuidance({ active, arrived, route, upcoming, costing, lang, config, rerouteCount = 0 }: Args) {
  const enabledFlag = config.features.voiceGuidance;
  const [voiceOn, setVoiceOn] = useState(config.voice.enabledByDefault);
  const spokenRef = useRef<Set<string>>(new Set());
  const routeRef = useRef<RouteResult | null>(null);
  const arrivedSpokenRef = useRef(false);
  const lastRerouteCountRef = useRef(0);

  const say = (key: string, text: string) => {
    spokenRef.current.add(key);
    const deviceVoice = () => speak(text, languageTag(lang), config.voice.rate);
    // 'cloud' is optional and must never leave the driver in silence: any failure falls
    // straight back to the phone's own voice.
    (config.voice.engine === 'cloud' ? speakCloud(text).then(ok => (ok ? true : deviceVoice())) : deviceVoice()).catch(e =>
      logError('voice:say', e, { key }),
    );
  };

  // A new trip (navigation started, or a different route) starts from scratch: default
  // voice setting, nothing spoken yet, and the opening line.
  useEffect(() => {
    if (!active || !route) {
      stopSpeaking();
      return;
    }
    if (routeRef.current === route) return;
    routeRef.current = route;
    spokenRef.current = new Set();
    arrivedSpokenRef.current = false;
    // A reroute is the same trip: keep the user's mute choice, and say so out loud.
    const isReroute = rerouteCount !== lastRerouteCountRef.current;
    lastRerouteCountRef.current = rerouteCount;
    if (!isReroute) setVoiceOn(config.voice.enabledByDefault);
    if (enabledFlag && (isReroute ? voiceOn : config.voice.enabledByDefault)) {
      const opening = openingAnnouncement(route.maneuvers);
      const speakOpening = () => {
        if (opening) say(opening.key, isReroute ? `${translate('Rerouting.')} ${opening.text}` : opening.text);
      };
      if (isReroute || config.voice.engine === 'cloud') {
        speakOpening(); // a trip already checked, or a cloud voice that speaks any language
      } else {
        // Don't read Spanish text with an English voice: check for the voice first, mute with a
        // one-time explanation if it's missing.
        isSpeechAvailable(languageTag(lang)).then(async ok => {
          if (ok) {
            speakOpening();
          } else {
            setVoiceOn(false);
            if (await shouldShowVoiceNotice(lang)) showVoiceUnavailableAlert(lang);
          }
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, route]);

  useEffect(() => {
    if (!active) routeRef.current = null;
  }, [active]);

  const distanceM = upcoming ? Math.round(upcoming.distanceToManeuverKm * 100) * 10 : null; // 10 m steps: re-plan only when it changes meaningfully
  useEffect(() => {
    if (!active || !enabledFlag || !voiceOn || !route || !upcoming || distanceM === null) return;
    const n = config.navigation;
    const items = planAnnouncements({
      maneuvers: route.maneuvers,
      upcomingIndex: upcoming.index,
      distanceToManeuverM: distanceM,
      costing,
      thresholds: { driveFarM: n.driveAnnounceFarM, driveNearM: n.driveAnnounceNearM, walkFarM: n.walkAnnounceFarM, walkNearM: n.walkAnnounceNearM },
      spoken: spokenRef.current,
    });
    // Everything due is marked spoken, but only the latest is spoken — if we skipped
    // past a heads-up (fast driver, short block) the stale one is useless.
    items.forEach(i => spokenRef.current.add(i.key));
    const latest = items[items.length - 1];
    if (latest) say(latest.key, latest.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, enabledFlag, voiceOn, route, upcoming?.index, distanceM, costing]);

  useEffect(() => {
    if (!active || !arrived || !enabledFlag || !voiceOn || arrivedSpokenRef.current) return;
    arrivedSpokenRef.current = true;
    say('arrived', translate("You've arrived"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, arrived, enabledFlag, voiceOn]);

  const toggleVoice = () => {
    if (!voiceOn) {
      // Turning it back on: make sure there is a voice to speak with, and say so if not.
      if (config.voice.engine === 'cloud') {
        setVoiceOn(true);
        return;
      }
      isSpeechAvailable(languageTag(lang)).then(ok => {
        if (ok) setVoiceOn(true);
        else showVoiceUnavailableAlert(lang);
      });
      return;
    }
    stopSpeaking();
    setVoiceOn(false);
  };

  /** Speaks a one-off line (e.g. the speed warning) if voice is on; same engine and fallbacks as turn prompts. */
  const announce = (key: string, text: string) => {
    if (active && enabledFlag && voiceOn) say(key, text);
  };

  return { voiceOn: voiceOn && enabledFlag, voiceAvailable: enabledFlag, toggleVoice, announce };
}
