# 17 — Improvement review: what to do next (2026-10-12)

A code/behaviour audit plus targeted research, after the big feature build ([16](16-next-features-2026-10.md)). Ordered by what would hurt users most. Nothing here is built yet.

## A. Functional gaps (users would notice)

1. **No off-route detection or rerouting in navigation.** `navigation.ts` measures straight-line distance to the next maneuver's point and advances at 30 m; it says so itself ("not precise enough for real off-route detection"). Miss a turn and the banner keeps counting toward a turn behind you, and voice stays silent. This is the biggest gap between this app and Kakao/Naver navigation.
   - *Design (from Valhalla's route API docs):* detect "off route" as distance from the live position to the route **polyline** (projection onto the segment, not to maneuver points) above ~40 m for ~5 s; then re-request `/route` from the current position with `heading` and `heading_tolerance` on that origin location so Valhalla won't send you back the way you came, debounce (one request in flight, ≥10 s apart), announce "Rerouting…", reset the voice planner's spoken set. The same projection also fixes maneuver advancing (today a GPS-jittery or short-block route can skip or double-advance), and powers a real "distance along route" for ETA.
   - I could not find Naver's or Kakao's published off-route distance/time thresholds (no official figure); treat 40 m / 5 s as a starting point to tune on a real drive, ideally as console settings.
2. **Route alternatives.** Valhalla's `alternates: N` returns extra routes, but only for exactly two locations and non-time-dependent routes, and may return fewer than asked. Show up to 3 options with time/distance (Kakao/Naver offer recommended/shortest-style choices). Fits the existing route panel.
3. **Arrival clock time** ("Arrive 3:42 pm") next to the remaining time — both references show it; trivial.
4. **Navigation when the app isn't in front.** iOS has the Live Activity; Android has nothing: no ongoing notification with the next turn and no foreground-service location, so a locked screen or app switch can stop guidance and voice. Needs a native foreground service (location type) and an ongoing notification — the Android counterpart of the three iOS-only features (Live Activity, widget, Spotlight). Offered earlier; not built.
5. **Speed-limit and voice have only been exercised with synthetic data.** Real-drive tuning (announcement distances, over-limit threshold, Spanish voice) is the main thing still needing a device.

## B. Performance and scale

6. **Per-point `<Marker>` views for category results, hazards, POI pins and dive/seasonal pins.** MapLibre React Native's own docs say Android renders Marker as native views and recommend a GeoJSON source with a SymbolLayer/CircleLayer for many points, which also gives built-in clustering (`clusterRadius`, `clusterMinPoints`) that Marker doesn't. Today's ~50 category pins ran fine on the emulator, but hazards/POIs will grow. Move the bulk to a clustered layer; keep interactive views only for the selected item. (No benchmark thresholds found — measure on a mid-range phone.)
7. **`App.tsx` is ~2,070 lines** (the earlier hook-extraction refactor helped but it has grown again with this round). Split navigation, voice/speed-limit, GPX and the overlay wiring into hooks/components before adding off-route logic on top.
8. **Test gaps:** routing, search, places, measure have tests; **meetup, sharing, hazards, offline, profile and lists have none** (sharing/profile are covered server-side by pytest only). Off-route logic should land with tests from day one (it is pure geometry).

## C. Before real users (security and operations)

9. **Dev secrets and open defaults ship in the app/backend:** the Typesense key is the dev key in two client files and `main.py`; CORS is `*`; `ADMIN_TOKEN` is a single shared secret. `deploy/README.md` lists the fixes (search-only scoped Typesense key, tightened CORS, rotate the token).
10. **Rate limiting will be wrong behind the proxy.** The limiter keys on the client address; once Caddy fronts the service, every request appears to come from Caddy, so all users share one bucket (or one abuser exhausts it for everyone). Run uvicorn with `--proxy-headers --forwarded-allow-ips` (only safe because the port stays on loopback/the docker network) and test it. A small, high-value fix to make with the deployment.
11. **No backups, no scheduled jobs, no monitoring.** Postgres dump schedule; cron for `cleanup_expired_shares.sh` / `purge_deleted_profiles.sh`; a data-refresh pipeline (OSM → Nominatim/Valhalla/Typesense are manual scripts); an uptime check on `/health`.
12. **Error reporting is off.** Turn it on only together with the Privacy Policy/App Store answers (already prepared in doc 15 §8).

## D. Content and reach

13. **Spanish for curated content:** ferries, dive sites, seasonal/festivals, border crossings and the legal documents are English only. Add `…Es` fields (or a parallel JSON) and have the app pick by language; get the Spanish UI strings reviewed by a native Belizean speaker first.
14. **Accessibility:** VoiceOver labels exist (iOS); TalkBack and large-font scaling were not checked on Android; the speed-limit sign and nav banner use fixed colours.
15. **Hurricane/NEMO shelters:** still blocked by data (web page only, no feed). A curated, dated list with the same "last verified" honesty as the ferry cards, plus the console banner for advisories, is the realistic version.
16. **Low-confidence festival dates** should be refreshed from organisers each year; consider a console field per entry so dates can be updated without a release (they live in `sharing/data` today, so a restart suffices).

## Status (2026-10-12, later the same day)

Built and verified: **A1** off-route detection + rerouting (thresholds taken from Organic Maps' source, not guessed), **A2** route alternatives, **A3** arrival time, **A4** Android foreground service + ongoing notification + native location (the research found MapLibre pauses its location on pause, which a service alone cannot fix), **B6** clustered category layer (plus an Android overlay so pins are tappable), **B7** navigation extracted from `App.tsx` (it is ~2,000 lines again but navigation is out), **C9–C11** hardening (trusted-proxy rate limiting verified through a real Caddy edge, env-driven CORS, search-only Typesense key, tested backup/restore) and **D13** Spanish drafts for curated content. Still open: real-drive tuning of the off-route thresholds, B8 (tests for meetup/sharing/hazards/offline/profile/lists), actually deploying, native-speaker review of all Spanish, the Android widget/shortcuts, translating the legal documents, D14 accessibility, D15/D16 content items.

## Suggested order
1. Off-route + rerouting + arrival time (A1, A3) — with tests, and `App.tsx` navigation extracted first (B7).
2. Route alternatives (A2).
3. Deployment hardening: proxy headers, scoped key, CORS, backups (C9–C11), then deploy.
4. Marker → clustered layers (B6).
5. Android ongoing-navigation notification (A4).
6. Spanish for curated content + native review (D13).

## Sources
Valhalla route API reference (`heading`, `heading_tolerance`, `alternates`, `date_time`); MapLibre React Native annotations/marker docs (Marker views vs layers, clustering); Mapbox navigation rerouting docs (general off-route-detection pattern); searches for Naver/Kakao reroute thresholds found no published figures.

## Status (2026-10-12, non-test improvements round)

- **Android widget + shortcuts**: done and checked on an emulator (widget pin, weather kept across restarts, static Search/Directions shortcuts, `belizemap://` deep links that never start navigation). Dynamic Home/Work/favorite shortcuts are implemented but were not confirmed in `dumpsys shortcut`; the widget's favorites line was not seen populated.
- **Spanish voice fallback**: speech modules now reject with `LANG_UNAVAILABLE` instead of reading Spanish with another voice; navigation start shows a one-time "install voice" notice. The alert itself was not exercised on the emulator.
- **Battery**: pure policy (`navPowerPolicy`) with tests; stop-after-arrival and task-removed handling in the foreground service. Measured battery draw was not taken.
- **Accessibility**: contrast of light secondary text raised to 4.9:1+ (was 3.1–3.7); 48 dp touch targets via hit slops and heights; font scale 2.0 checked on the main and directions screens (search and chip rows capped at 1.3x); navigation instruction is a polite live region on Android and announced on iOS when a screen reader is on. Not tested with a real TalkBack/VoiceOver.
- **Hurricanes & emergency**: NEMO hotline 936 (from NEMO advisories), live Atlantic storms from the NHC `CurrentStorms.json`, shelter guidance and a link to NEMO's 2025 National Shelter List PDF. The shelter list itself is NOT bundled: it has no coordinates and its two-column layout could not be parsed reliably, and wrong shelter data in an emergency is worse than a link. Police/fire/ambulance numbers were not verifiable from sources and are deliberately absent.
- **First-run tour**: three cards (language choice, location use, background navigation) with a "Welcome tour" row in More; permission prompts stay lazy.

### Follow-up verification (same day)

- Confirmed on the emulator: dynamic `home` shortcut registered, `belizemap://home` opens the saved place, the widget shows the first favorite.
- Backend: 83 pytest tests pass (pytest installed in a throwaway container; the image does not ship it).
- iOS Simulator build succeeds (SpeechModule.swift compiles) when the derived-data path is outside the cloud-synced repo; inside it codesign fails on file-attribute detritus.
- Untranslated accessibility labels (favorite star, expand/collapse directions, unit toggle, back, create account) now go through `t()`.
- Not testable on the emulator: the emulator's Google TTS has Spanish, so the "voice missing" notice was not triggered (unit-tested only); mock GPS carries no speed, so the stationary battery back-off is covered by unit tests only (navigation itself ran at the 1 s interval).
- **Open finding:** live location sharing (`useSharing`) reads MapLibre's `currentPosition` and a JS `setInterval`; MapLibre pauses location when the app is backgrounded, so sharing very likely stops updating in the background on Android unless navigation's foreground service is active. Found by reading the code, not tested; not fixed.

### Background location and further features (2026-10-12, evening)

- **Live sharing and navigation now keep working in the background, on both platforms**, the way Kakao Map and Naver Map do it (a visible "sharing your location" indicator rather than silent tracking). Finding: React Native pauses JS timers when the app is backgrounded, so the old JS `setInterval` push silently stopped (verified on the emulator: no `PUT` while backgrounded). Fix: the upload happens natively.
  - Android: `NavigationService` (foreground service, type `location`) is shared by two reasons, *navigation* and *sharing*; sharing shows a "Sharing your location" notification with a **Stop sharing** button (label localized from JS); the native listener `PUT`s `/shares/{code}` every 15 s (5 s GPS interval when only sharing), reports a 404 back to JS, and stops itself when neither reason is active. Verified on the emulator: PUTs arrive with the app in the background and the mock position follows; the Stop button deletes the share, removes the notification and releases the listener; navigation still shows its notification in the background.
  - iOS: new `BackgroundLocationModule` (background-location session with the blue indicator, `UIBackgroundModes` location + audio) with the same native upload and the same `NavLocation` events. **Compiles; not run** (no device; simulated location only).
  - Starting a share no longer needs a second tap when there is no GPS fix yet (it waits up to 20 s for one); an active share survives an app restart (verified: the same code is shown after a force-stop and relaunch).
- **Keep screen on during navigation** (Android `FLAG_KEEP_SCREEN_ON`, iOS idle timer): implemented, not measured.
- **Share my arrival time** (system share sheet), **Send the code** for live shares, **I parked here / directions to my car** (More menu + 🅿️ marker, persisted), **km/mi units** (More menu; also asks Valhalla for miles so spoken and written instructions match; lengths converted back to km internally), **search by coordinates** (decimal, hemisphere letters, DMS; Belize bounding box only so numeric queries aren't hijacked). All have unit tests where they are pure logic (jest: 158 tests).
- Known limits: the emulator cannot supply speed, so the stationary back-off and over-limit logic remain unit-tested only; real TalkBack/VoiceOver, real GPS drives and battery numbers are still outstanding.
- **Spoken speed-limit warning** (new, 2026-10-12 night): "Speed limit N. Please slow down." once speed stays >5 mph over the posted limit for 6 s, then at most every 90 s, re-armed after dropping under the limit (`voice/speedWarning.ts`, 6 unit tests); console switch `voice.speedWarnings`. Not exercised on a device (the emulator has no GPS speed).
- Scheduled follow-up run (19:52 KST): items 1–2 of that run (share survives restart; km/mi in route panel and nav banner) had already been verified on the emulator earlier; docs were already updated.
