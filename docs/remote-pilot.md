# Testing BelizeMap from outside Belize

Use recorded routes and controlled network conditions for routine regression checks.
A short field pilot in Belize can focus on carrier behavior, actual roads and
terminals, and GPS and battery performance in everyday use.

## Automated replay

From the project root, using Node 22.11 or later:

```bash
node --experimental-strip-types scripts/remote_pilot.mjs
node --experimental-strip-types scripts/remote_pilot.mjs --gpx-dir /tmp/belizemap-gpx
```

The script feeds simulated fixes into the app's route-progress code using its
default navigation settings. It verifies a normal Belize City drive, recovery
after a 61-second gap between fixes, and a missed turn on Lakeview Street.
Both paths follow Valhalla geometry. The [detour fixture](../scripts/fixtures/belize-city-detour.json)
records the graph version, OSM snapshot, and turn instructions. The replay
uses a fixed playback speed, independent of the device's actual location.
It also checks that the same arrival instant is displayed in Belize time in
English and Spanish. Run it with `TZ=Asia/Seoul` and `TZ=America/Belize` to
verify that the host time zone has no effect.

With a local or staging Valhalla service running, add
`--router http://127.0.0.1:8302` to verify that the detected off-route fix and
heading yield replacement guidance to the original destination. The automated
check exercises the navigation calculation and the routing service. Native
location delivery, camera movement, audio, and notification behavior need an
app session.

## Remote checks completed

| Check | Result |
|---|---|
| Retry after a weak or lost connection | A local HTTP proxy stalled a route body and dropped the next connection. Each failure exposed Retry in the rendered directions panel. A delayed, throttled response from live Valhalla returned a 2.56 km route and enabled Start. All three requests carried identical endpoints and options. |
| Belize-local arrival | The same replay showed 2:05 PM in English and 14:05 in Spanish with the process set to Seoul and Belize. The guidance bar and both native notification payloads use the same labeled time. Swift decoded an older Live Activity state without the new field. |
| Android notification content | On an Android 16 emulator set to `Asia/Seoul`, the app and both forms of the system notification displayed `Arrive 10:39 PM (Belize time)` during live Belize City guidance. In the collapsed view, the ETA remained fully visible and Android shortened the text that followed it. |
| Active guidance offline | With network requests failing, the loaded drive reached arrival after a 61-second gap between fixes. On the detour the original guidance stayed active while a replacement route was unavailable. |
| Search offline | Exact coordinates and a full Plus Code resolved locally. Place-name search failed when both remote providers were unavailable. |
| Offline map resources | Live Martin served the styles, vector tiles, satellite imagery, and glyphs for a small Belize City area at zooms 14–16. The server and bundled styles agreed on resource URLs. The app handled an interrupted download and listed a completed pack after remounting with simulated MapLibre callbacks. |
| Android airplane-mode cold launch | A fresh install showed an empty basemap offline. After a 5.0 MB Belize City vector download, the bundled app drew roads, shoreline, neighborhood labels, and buildings after a force-stop in airplane mode. Android reported no default network, and the backend port reverses were removed. Zooming in showed additional buildings and place labels while disconnected. |
| iOS Live Activity | On an iPhone 17 Pro simulator running iOS 26.5, the app, Lock Screen, and expanded Dynamic Island all showed `Arrive 11:32 PM (Belize time)` while the simulator clock showed 2:26 PM in Seoul. The compact Island showed `7m`. The Lock Screen originally used a pale tint that washed out the text. The rebuilt widget used iOS's adaptive background and the ETA was legible on the same wallpaper. |
| iOS offline cold launch | The 5.0 MB Belize City download persisted after terminating the app. With Martin stopped and the tile endpoint refusing connections, the app rendered shoreline, roads, neighborhood labels, and buildings after a cold launch and when zooming in. MapLibre's store recorded 636 tiles at zooms 11–16 for the downloaded region. |
| Offline coverage and saved-place search | On the iOS 26.5 pilot, the download showed its coverage outline, suggested Belize City as its name, and saved a 5.0 MB region. After stopping the map service and cold-launching, the app showed the downloaded-map status. With Nominatim and Typesense also absent, a typed `coor` query found and opened the saved Belize City coordinate. Android 16 drew the saved map and showed the same status after an airplane-mode cold launch with no active default network. |
| iOS search input and route recovery | Typing a full coordinate was interrupted as soon as the old search modal opened. Moving search results into the app's existing root overlay kept the input focused. Retesting returned the complete typed coordinate and opened its place card. Both Directions fields accepted typed coordinates, then Retry returned a 2.6 km, 7-minute route when Valhalla was restored. |

The React Native regression tests can be run from `mobile`.

```bash
TZ=Asia/Seoul npm test -- --runInBand --runTestsByPath \
  src/routing/useRoutePreview.test.tsx src/routing/arrivalTime.test.tsx \
  src/search/api.test.ts src/offline/useOfflineMaps.test.tsx
TZ=America/Belize npm test -- --runInBand --runTestsByPath src/routing/arrivalTime.test.tsx
```

## Simulator pass

Enter origin `17.496142, -88.197593` and destination
`17.510000, -88.190020` in Directions. Preview a car route and check that
its first turn is right onto Lakeview Street. Start guidance before playing
the trace. The normal trace should reach arrival. The detour turns left on
the same street and should trigger rerouting while still in Belize City.

- **Android:** Open the emulator's Extended Controls, then Location. Load
  the `-android.gpx` track and play it once. Verify that BelizeMap's
  location dot actually follows the trace. A previous project emulator
  accepted console GPS commands without a visible position change, so this
  confirmation matters before evaluating navigation. [Android emulator controls](https://developer.android.com/studio/run/emulator-extended-controls)
- **iOS:** Use Xcode's simulated location and import the `-ios.gpx` file.
  In Xcode 27, open the simulated device screen in Device Hub. Apple also
  supports GPX replay in a test plan and documents separate location
  injection for UI automation. [Apple Device Hub](https://developer.apple.com/documentation/xcode/device-hub/), [Apple location testing](https://developer.apple.com/documentation/xcode/simulating-location-in-tests)
- **Connectivity:** Repeat search and directions with emulator delay and
  transfer-rate controls or Apple's Network Link Conditioner on an iPhone.
  Establish whether the requests are actually slower before interpreting
  results. For local development, verify the endpoint from the device,
  especially if traffic is forwarded over `adb reverse`. Interrupt a route
  request, restore the connection, then tap Retry and check that the same
  endpoints and travel options produce directions. Use an installed bundle
  for the airplane-mode test. Download a small area, disconnect, cold-open
  the app, and pan and zoom within the downloaded area. Test exact
  coordinates, place names, and new directions while disconnected.
  [Android network commands](https://developer.android.com/studio/run/emulator-console), [Apple network conditioning](https://developer.apple.com/videos/play/tech-talks/111378/)
- **Arrival time:** Run guidance with the device set to Seoul. Check the
  Belize-time label in the app, the Android notification or the iOS Lock
  Screen and expanded Dynamic Island, and the share sheet.

### Airplane-mode cold launch

Start with a new test profile and an installed app with its JavaScript bundle.
Use the default Belize City view for the first download because the camera
starts there on every launch. Wait for the pack to finish. Capture the online
map and record the pack name, style, size, bounds, and zoom range. The first
native pass used the `BelizeMap_Pilot_API36` arm64 emulator with Android 16.

On the Android test emulator, force-stop the package, enable airplane mode,
disable Wi-Fi, and remove the Martin port reverse if one was set up. Confirm
no active default network and that Martin is unreachable from the emulator.
Then cold-open the app and keep the download in place.

```bash
adb shell am force-stop com.belizemap
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb reverse --remove tcp:3000
adb shell settings get global airplane_mode_on
adb shell am start -W -n com.belizemap/.MainActivity
```

Compare the online and offline screens for streets, labels, and water at the
same position and zoom. Pan within the pack and into a nearby area that was
never loaded. Record the first usable map frame separately from the native
activity launch time. Repeat in a clean test profile without a pack and
offline to rule out map data supplied by an earlier run. Use a real iPhone for
the iOS airplane-mode pass. On the iOS simulator, blocking access to Martin
tests loss of the tile server.

### Native arrival notification

Give the Android test app location and notification permission. Start the
Belize City drive with the emulator time zone set to `Asia/Seoul`. Wait for a
GPS fix and a displayed ETA, then open the notification shade with the app in
the background. Capture both collapsed and expanded states. The collapsed
body should begin with the Belize-local time and the expanded body should
include remaining distance and time. Check that all guidance surfaces agree
while fixes advance. On iOS, use the Lock Screen and expanded Dynamic Island.
[Android notifications](https://developer.android.com/develop/ui/compose/notifications#expandable-notifications), [Apple ActivityKit](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities)

The Xcode 27.2 simulator build used `IPHONEOS_DEPLOYMENT_TARGET=16.2` on the
command line because the generated AsyncStorage resource target specifies
iOS 13.0, below Xcode 27.2's simulator minimum. The MapLibre 6.26.0 binary
used for the build matched the package's published checksum.
The iOS 27.2 device stalled during system startup. After restarting the
per-user CoreSimulator service and initializing the iOS 26.5 pilot device,
the next boot reached a ready state in 9 seconds. [Apple simulator testing](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices), [Apple Live Activity styling](https://developer.apple.com/documentation/activitykit/creating-custom-views-for-live-activities)

## Improve the next pilot

| Check | What to measure |
|---|---|
| Airplane-mode cold launch | Repeat the Android check on a physical phone, then test a pack on an iPhone with Wi-Fi and cellular disconnected. |
| Native arrival display | Repeat the iOS Lock Screen and expanded Dynamic Island check on a physical iPhone, including when the display dims. |
| Performance on a budget phone | Use a release build on physical hardware for startup, frames, and battery. A handset in Korea with the same replay is useful for this comparison. Use simulated network conditions as repeatable profiles. |
| Belize ground truth | Ask local testers to verify a short list of ferry docks, rural road access, and weak-coverage routes. Record the handset, carrier, map release, and observed issue so it can be reproduced. |

Hosted physical Android devices are another option for device coverage once
there is an installable build and an instrumentation test. Use local field
checks for Belize networks and real journeys. [Firebase Test Lab](https://firebase.google.com/docs/test-lab/android/get-started), [Android Macrobenchmark](https://developer.android.com/topic/performance/benchmarking/macrobenchmark-overview), [Apple power profiling](https://developer.apple.com/documentation/xcode/measuring-your-app-s-power-use-with-power-profiler)

## Efficiency benchmark

Google documents offline driving when the entire route lies in the download.
Apple documents offline map browsing, place details, directions, and ETA in
supported areas, plus a mode that uses only downloaded maps. BelizeMap
currently requires the server to calculate a fresh route. Downloaded map
rendering and offline route calculation need separate tests. MapLibre can
revalidate changed pack resources without deleting and downloading the whole
pack again. [Google Maps offline help](https://support.google.com/maps/answer/6291838?hl=en), [Apple Maps offline guide](https://support.apple.com/guide/iphone/download-offline-maps-iphcfb5f5bc6/ios), [MapLibre OfflineManager](https://maplibre.org/maplibre-react-native/docs/modules/offline-manager/)

Apple lists Belize for turn-by-turn directions and traffic. Google Maps
Platform lists Belize for driving, walking, and traffic. Check whether a
specific Belize region can be downloaded in each consumer app before using
it as an offline comparison. [Apple feature availability](https://www.apple.com/ios/feature-availability/#maps-turn-by-turn-navigation), [Google Maps Platform coverage](https://developers.google.com/maps/coverage)

NAVER documents native vector rendering and traffic-driven updates to ETA.
Kakao's Android SDK draws the map in a native `MapView`. Kakao Mobility
exposes trip duration, live traffic speeds, and route summaries.
Measure BelizeMap's ETA error against recorded local trips before evaluating
how much traffic data would improve it. [NAVER Maps Android SDK](https://navermaps.github.io/android-map-sdk/guide-en/0.html), [NAVER ETA help](https://help.naver.com/service/5637/contents/8286?lang=ko&osType=MOBILE), [Kakao Android MapView](https://apis.map.kakao.com/android_v2/reference/com/kakao/vectormap/MapView.html), [Kakao Mobility driving directions](https://developers.kakaomobility.com/en/guide/navi-api/directions)

On the local Belize map candidate, seven runs per sample at zoom 14 compared
four parallel layer requests against a live composite. The four requests took
2.8–3.6 ms at the median across Belize City, San Pedro, San Ignacio, and Punta
Gorda. The composite took 4.1–11.2 ms and transferred within 1.3% of the
original bytes at each site. Keep the existing sources until a test over a
high-latency link or against a prebuilt composite shows an improvement. These
are service timings from the local host.

The Belize routing graph used for the November 30 OSM replay is 15.6 MB
uncompressed and 6.0 MB gzipped. These are graph download sizes. A prototype
with the MIT-licensed Valhalla mobile wrapper would need separate measurements
for installed size, cold route calculation, peak memory, and rerouting.
[Valhalla license](https://github.com/valhalla/valhalla/blob/master/COPYING), [Valhalla mobile wrapper](https://github.com/Rallista/valhalla-mobile)

### Tile delivery on a constrained link

Martin 1.16.1 served the same four vector layers in three forms. The test used
nine matching zoom-14 tiles per viewport, six concurrent requests, one warm-up,
and five timed runs with rotating delivery order. The benchmark adds delay to
each request and paces actual compressed payload bytes through one shared
throughput limit. It uses HTTP/1.1 requests and measures completion of the
tile group. Native rendering, HTTP/2 multiplexing, and carrier behavior need
separate measurements.

| Profile and viewport | Four sources | Live composite | Prebuilt MBTiles |
|---|---:|---:|---:|
| 180 ms · 1 Mbps · Belize City | 5.92 s | 5.91 s | 5.96 s |
| 180 ms · 1 Mbps · San Pedro | 2.68 s | 2.41 s | 2.41 s |
| 180 ms · 1 Mbps · San Ignacio | 4.10 s | 4.05 s | 4.09 s |
| 180 ms · 1 Mbps · Punta Gorda | 2.03 s | 1.55 s | 1.57 s |
| 250 ms · 5 Mbps · Belize City | 2.12 s | 1.45 s | 1.44 s |
| 250 ms · 5 Mbps · San Pedro | 1.84 s | 0.72 s | 0.71 s |
| 250 ms · 5 Mbps · San Ignacio | 1.94 s | 1.03 s | 1.04 s |
| 250 ms · 5 Mbps · Punta Gorda | 1.75 s | 0.59 s | 0.60 s |

Both composites reduced each group from 36 requests to nine. Their best-case
gains came from avoiding extra request waves. In dense Belize City, roughly
714 KB of payload took about 5.7 seconds to transfer at 1 Mbps, so both
composites finished close to the four-source baseline. Live and prebuilt
composites finished within 54 ms of each other across the profiles. Measure
render-ready time and download migration with an app build over the same
connection before changing the production tile configuration.

```bash
python3 scripts/benchmark_tiles.py --tiles "${MARTIN_URL}" --archive "${ARCHIVE_SOURCE_URL}" \
  --radius 1 --parallelism 6 --latency-ms 180 --rate-kbps 1000 --runs 5
python3 scripts/benchmark_tiles.py --tiles "${MARTIN_URL}" --archive "${ARCHIVE_SOURCE_URL}" \
  --radius 1 --parallelism 6 --latency-ms 250 --rate-kbps 5000 --runs 5
```

### Native launch and frame measurements

The native `firstUsableMapMs` marker records from iOS app delegate or Android
activity construction until a MapLibre rendered-frame callback confirms that
a place label is present. This checks for usable map content on the default Belize City
launch. Android also calls `reportFullyDrawn` so Macrobenchmark can capture
system launch-to-full-display time. The marker emits one local OS log entry
per launch and collects no location or user data.

With the map service stopped and the Belize City pack installed, the final
iPhone 17 Pro simulator build logged 1,605 ms and 1,371 ms in two cold launches.
The Android 16 emulator logged 2,640 ms on an airplane-mode cold launch with
the downloaded area. Android also reported 4,739 ms from its own launch origin
to `reportFullyDrawn`. Use these as simulator smoke-test samples.

On Android use `adb logcat -s MapPerformance:I ActivityTaskManager:I`. On iOS
filter the device console for subsystem `com.belizemap`, category
`MapPerformance`. The simulator equivalent is `xcrun simctl spawn <device>
log show --last 5m --predicate 'category == "MapPerformance"'`.

Compare release builds on the same physical device and network profile. Record
time to the first usable map frame, p95 frame time during a fixed pan and zoom,
download bytes and on-disk size for the same bounds, and power use for a fixed
navigation replay. Compare route quality and ETA error on journeys supported
by each app. Android Macrobenchmark and Apple's launch and power metrics
provide repeatable measurements. [Android benchmark metrics](https://developer.android.com/topic/performance/benchmarking/macrobenchmark-metrics), [Apple launch metrics](https://developer.apple.com/documentation/xcode/reducing-your-app-s-launch-time), [Apple Power Profiler](https://developer.apple.com/documentation/xcode/measuring-your-app-s-power-use-with-power-profiler)

Inspect the Android MapLibre surface itself in a SurfaceFlinger trace because
React Native's view timing omits it. For iOS, record the equivalent gesture in
Instruments with Animation Hitches. Instruments reported that Hitches was
unsupported on the iOS 26.5 simulator. The startup marker ran on both test
platforms. Use physical hardware for frame pacing and power comparisons.
[Android SurfaceFlinger timing](https://developer.android.com/topic/performance/issues/slow-session)
