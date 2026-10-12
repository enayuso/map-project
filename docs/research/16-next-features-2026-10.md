# 16 — What Else Could the App Do? (2026-10-12)

Fresh pass after the Android work, deliberately checking what Kakao Map and Naver Map shipped *recently* (2025–26) rather than re-covering [09](09-kakao-naver-feature-audit.md) / [10](10-remaining-feature-gaps.md). Searches were press/app-store/community-level — neither company publishes a clean changelog, so treat dates as approximate and verify before quoting.

## What the references have shipped lately

**Kakao Map** (App Store listing, v6.2x–6.29): Friend Location now also used for meetups and group runs; favorites as shareable/subscribable groups, bulk-remove closed businesses; walking routes saved/loaded as **GPX**; bicycle navigation with voice and Health-app logging; an **event/festival layer** on the map; a swipeable place panel for browsing several places; multi-region search; boarding/alighting alerts for transit; **live ferry positions and routes** and a new map style (6.29, Sept 2026). AI: "ChatGPT for Kakao" (Oct 2025) routes location questions into Kakao Map.

**Naver Map**: real-time **voice-guided walking** (June 2026, Android first) incl. voice for the walk to a transit stop; **indoor AR navigation** (Oct 2025); **pre-arrival open/closed warning** for the destination, "no parking at destination" notice and parking search/pay (Mar 2025); driving score with weekly/monthly trend (2024–25); live traffic-light info even without a destination, and PIP mode (2026). AI: an assistant ("Agent N") announced to use schedule/location/history for route planning — shopping first, maps later.

## Where this app stands against that list

| Reference feature | Here |
|---|---|
| Friend/live location, shared favorite groups, measure, offline, meetup | Built |
| Event/festival layer | Same mechanism as the seasonal-highlights + dive-site layers (curated JSON); Belize candidates: Carnival, Garifuna Settlement Day, lobsterfest, Sidewalk Arts — each needs a sourced date |
| GPX import/export | Not built; cheap (polyline ↔ GPX), useful for hikers/cyclists |
| Voice guidance (walk + drive) | Not built (already deferred in PLAN.md) |
| Pre-arrival open/closed warning | **Blocked by data**: only ~6% of OSM POIs have `opening_hours` (203 of 3,363 named amenity/shop/tourism points) |
| Live ferry positions | **Blocked**: no public AIS source found for Belize water taxis; schedules (already built) are the realistic ceiling |
| Swipeable multi-place panel | Not built; small UI polish on the category-results flow |
| Driving score | Not built; needs trip logging; low value here |
| Indoor AR / traffic lights | Not applicable |

## Candidates, ranked for this project

1. **Spanish UI (and Spanish POI/category names).** 2022 census: English ~75%, Spanish ~54%, Kriol ~49% of residents (2010 figures differ; the Statistical Institute of Belize is the authoritative source). The app has no localization layer at all, so over half the population is served only in their second language. Naver/Kakao both ship English for visitors; here Spanish is the *domestic* language. Medium effort (string extraction + a lightweight i18n, ~26 features of copy).
2. **Plus Codes** (already deferred by choice — still the strongest data-independent fix for thin addressing). Google's `open-location-code` JS package is Apache-2.0 and encodes/decodes offline; no React Native-specific wrapper was found, but it is plain JS so should work (unverified). Small: show a code on the place card, accept one in search.
3. **Voice-guided navigation** (both references now have it, incl. walking). Needs a TTS bridge; native speech APIs exist on both platforms. Medium. Also the one gap most likely to be noticed in real driving use.
4. **Saved Home/Work one-tap shortcuts.** Small; two named favorites + a chip row. Mentioned in doc 10, never picked.
5. **GPX import/export of routes and measured paths.** Small–medium; Kakao ships it for walking.
6. **Event/festival layer**, curated like the seasonal highlights (low build cost, high tourist value, each entry needs a source and a verified date — see doc 13's sourcing standard).
7. **Speed-limit display.** ~16% of road ways carry `maxspeed` (6,293 of 38,237 highways) so coverage would be main-highway-only; honest label needed.
8. **Crowdsourced opening hours** as a new correction type in the existing POI-correction flow — the only realistic route to an "open when you arrive" feature, since OSM/Overture hours are sparse.

## Not about Kakao/Naver, but matters for "a real app"

- **Everything runs on localhost.** No hosting, HTTPS, auth rate limits, backups or monitoring exist; every mobile build points at `127.0.0.1` via `adb reverse` / the Simulator. Deployment (a small VPS or similar, HTTPS, the style/tile URLs, Resend domain) is the real gate before any outside user can touch the app.
- **Crash/error reporting beyond the local log.** The app has a local error log only. Sentry's hosted free tier (reported ~5,000 errors/month) or the open-source Sentry-compatible GlitchTip would give real visibility; not tested with this app's React Native version.
- **Data freshness pipeline**: OSM re-import, Overture merge and Nominatim/Valhalla rebuilds are all manual scripts today.
- **Hurricane/shelter info**: NEMO's shelter list exists only as a web page (and a separate 2024 Belize City list); advisories are text bulletins; no GIS/API found. Scrape-or-curate, with the same "last verified" honesty as the ferry cards.

## Sources
Kakao Map App Store listing (apps.apple.com id304608425); Korea Times, "Naver, Kakao bet on agentic AI to defend map stronghold" (2026-03-10); Sisa/Bizwatch coverage of Naver Map updates (2025-03-14, 2026-06-19); APKMirror KakaoMap release notes; Wikipedia, Languages of Belize (2022 census); NEMO shelter list reporting (The Reporter, Channel 5); Google open-location-code (Apache-2.0).


## Addendum — what was built, and one correction (2026-10-12)

Everything in the ranked list was built (see PLAN.md, "Next-feature build"), plus the "bigger than any feature" items that were buildable without your server: opt-in anonymous error reporting and deployment artifacts (`deploy/`).

**Correction on voice.** An earlier message said OpenRouter has no free text-to-speech and called it unsuited to speech. Checked properly: OpenRouter *does* expose `/api/v1/audio/speech` (OpenAI-compatible; models such as `openai/gpt-4o-mini-tts-2025-12-15` at ~$0.60/M characters, `mistralai/voxtral-mini-tts-2603`, a Gemini TTS preview) — but every listing found was paid, and no free TTS tier was found. OmniRoute is a real MIT-licensed, self-hosted OpenAI-compatible gateway over many providers' free LLM tiers; whether it routes speech models was not verified. Design consequence: on-device speech stays the default (free, instant, offline — a network round trip per turn would be slow and fail without signal), and the cloud voice is an optional engine behind a console toggle, proxied through the backend so no key ships in the app.

**Not done / still yours:** actually deploying (needs a server and domain — `deploy/README.md`), a native-speaker review of the Spanish strings, translating the curated backend content, and a real-device check of Spanish voice (the emulator's TTS has no Spanish voice data).
