# Kakao and Naver patterns for the BelizeMap pilot

## What the official sources show

- Kakao Maps describes a flow from nearby discovery through route selection
  to integrated guidance. Kakao's separate Local API supports keyword and
  category search with a reference point, radius, viewport and choice of sort.
  The product and the API are documented independently.
  [Kakao Map](https://www.kakaocorp.com/page/service/service/KakaoMap?lang=en),
  [Kakao Local API](https://developers.kakao.com/docs/en/local/dev-guide)
- Kakao Mobility's engineering team describes a shared native C++ renderer
  and streaming tile loading in its Kakao Navi SDK. The post documents
  Kakao Navi's renderer specifically.
  [Kakao Mobility mobile map SDK](https://developers.kakaomobility.com/techblogs/knmsdk-mapv2.html)
- Naver's consumer product combines discovery, places, routes, and guidance.
  The Android SDK exposes separate map types and camera animations with
  completion and cancellation callbacks. The Directions API documents route
  options and returns distance, duration, and instructions using its traffic
  data. Its public docs cover the API contract and SDK behavior.
  [Naver Map](https://navercorp.com/en/service/map),
  [Naver camera movement](https://navermaps.github.io/android-map-sdk/guide-en/3-2.html),
  [Naver route options](https://api.ncloud-docs.com/docs/en/ai-naver-mapsdirections15-driving),
  [Naver map options](https://navermaps.github.io/android-map-sdk/guide-en/2-3.html)

## BelizeMap decisions

Use map-center bias for place search, alongside exact name and locality.
Show partial results while the second provider responds. Distinguish ferry
terminals by town or island and display the operator on each timetable.
Keep the map visible behind the place and route sheets. Apply a restrained
camera move when selecting a place or route and observe the device's reduced
motion setting. Render groups of map points with MapLibre source layers.

Keep the native MapLibre renderer, Typesense, Nominatim, and Valhalla for the
pilot. Evaluate storage and delivery changes using the same map tiles and
viewports. Use real ferry and bus schedules from operators for itinerary work.
Driving estimates have no live traffic inputs.

## Device checks

[Remote replay and device test matrix](../remote-pilot.md)

Use a signed or internal release build on a budget Android and an iPhone.
Record the device, OS, map release, connection, and whether the cache was warm.
Collect cold time to a usable map, search latency, route latency, gesture
frame drops, and battery usage during foreground and background navigation.

Exercise Belize City search, San Ignacio mainland directions, duplicate ferry
terminals, a deliberately missed turn, a paved-road preference, and a rural
Toledo destination. Test that a downloaded area reopens in airplane mode.
Repeat search and route changes under a slowed connection. Check the
place-to-route transition, larger text, screen readers, and reduced motion.

## Local tile benchmark

The December 1 candidate used Martin 1.16.1 and the same four vector layers
for all three delivery modes. The prebuilt sample used Martin's tile copier
and MBTiles. Each timing is the median of seven groups of requests to the
same zoom-14 tile through loopback. This measures HTTP delivery with a
warm service. Device rendering and mobile-network latency are separate checks.

| Area | Four parallel sources | One live composite | One prebuilt tile |
|---|---:|---:|---:|
| Belize City | 10.0 ms | 15.1 ms | 3.5 ms |
| San Pedro | 6.7 ms | 4.9 ms | 1.7 ms |
| San Ignacio | 4.0 ms | 12.0 ms | 2.4 ms |
| Punta Gorda | 7.0 ms | 6.9 ms | 3.0 ms |

Compressed payload sizes stayed within about 1% for these samples.
Keep the live source configuration for the device pilot and compare a
versioned archive over the same connection used by pilot devices. Run
`scripts/benchmark_tiles.py` with both candidate URLs to repeat the delivery
comparison. Validate the style layer names, offline downloads, and full
archive size before a broader switch.

## iPhone interface review — December 1, 2026

NAVER Maps 6.12.3 and KakaoMap 6.32.5 were opened on the same connected iPhone. The review used the installed customer apps and their official documentation. Screens and controls are described here without copying their artwork or recording personal history. The review did not start live guidance, book a service, contact a business, or edit any saved lists.

| Area | NAVER Maps on iPhone | KakaoMap on iPhone | BelizeMap change |
| --- | --- | --- | --- |
| Browse | Search and a contrasting directions shortcut share the top row. Horizontal suggestions and categories sit below. Layers, saved markers, and a pin tool sit to the right. A discover sheet can move between smaller and larger positions. | Similar top-row search and directions shortcut. The first chips include places and other location features. Roadview and layers sit down the right edge. Browse, transport, bookmarks, and tools have a compact bottom dock. | Search and Directions now share a safe-area-aware row. Categories remain horizontally scrollable. Map style and Map tools stay independently reachable. Saved has a labeled shortcut. |
| Zoom and orientation | Double-tap enlarged the map and briefly exposed a distance scale. More building outlines, street names, and category icons appeared. The map settings expose label size, building height, and north lock. | Double-tap enlarged the map from a district view and exposed a 500 m scale. The official SDK documents pinch, two-finger tap to zoom out, one-finger quick zoom, rotation, and north reset. | Visible, accessible +/− buttons respond to successive taps, disable at their limits, and preserve native map gestures. The scale uses the existing metric/miles preference. Native compass is placed clear of search. |
| Map colors and labels | In Light, warm arterials and pale side streets create a road hierarchy. Transit and public-place colors remain distinct. In Dark, roads read as lighter neutral strokes on charcoal and slate, and map labels have contrasting outlines. NAVER's previous Light choice was restored. | The standard browse map rendered in Light. Gold arterials, pale streets, blue water, green parks, and category color make city versus street content easy to distinguish. Hybrid and 3D Skyview are separate map options. A dark browsing palette was not observed. | Existing light and dark road palettes remain. Transit/fuel, health, food/shopping, visitor places, and other points use separate tones in both modes. Important labels win collision priority at street zoom. |
| Location and layers | Locate is near the bottom of the exposed map. The layers sheet separates basemap options from traffic, cycling, walking, CCTV, and other layers. | Locate moves above contextual panels. The map settings sheet has named basemaps, visual selected states, and distinct overlay options. Long-press opens pin actions including From, Via, To, Ruler and Share. | Locate stays above the compact place preview and gives a coverage message outside the Belize map area. Long-press drops a pin immediately. Reverse geocoding adds a nearby address when available. The drop remains usable without geocoding. |
| History and saved places | The search view presents Home, Work, and Saved above separate history filters. Rows show type, date, and individual removal. The saved view manages lists, counts, sharing visibility, and saved routes separately. | The search view has dated Recent, Place, Address, Transit and Route filters. Home and Work/School sit ahead of them. Bookmarks are grouped and can be shown on the map individually by group. | Your places separates Saved and Recent. Recent places are deduplicated and removable individually or together. Saved places and the existing Saved lists entry stay available independently. The main search also offers per-entry removal. |
| Directions | A single shortcut leads to separate start and destination fields, swap, recent routes, Home/Work, and transport icons. Place previews provide independent departure and arrival actions. | A single shortcut leads to car, transit, foot and cycle modes, origin and destination, swap, and mode-specific route history. The place page keeps From and To prominent. | Existing endpoint search and trip modes are reused. The compact preview opens Directions to the place. The full page can also set that place as the origin. |
| Compact place preview | Tapping a labeled business showed name, type, review count, hours, distance, area, photos, save, directions, booking, share and phone as supplied. A dropped address instead showed address information and relevant actions. | The sampled park showed type, rating and review count, opening status, distance, address, photo strip, bookmark, share, phone, street view, and From/To. | The preview keeps the map interactive and shows available name, category, locality or address, opening status and travel estimate. It gives direct Directions, Save and Share actions with a Place details entry. |
| Full place page | The sampled business offered photos, menu, reservations, reviews, nearby places and information via tabs. The information section showed address, nearby transit, hours, phone, links, and business amenities. | The sampled park offered photo, review, blog, ranking and information sections, hours, address, website, phone, admission, accessibility, and a correction link. The details shown depend on the place. | The full page groups photos, hours, location, coordinates, Plus Code, and place actions where backed by data. The first photo set is an attributed, bundled pilot for the canonical St. John's Anglican Cathedral. No ratings or business contact fields are inferred from category. |
| Weather | A small temperature and air-quality badge opens a sheet with area, condition, temperature, feels-like, particulate conditions, hourly/daily views, source and update time. | A discreet map weather badge opens area conditions, PM10/PM2.5, hourly/daily forecasts, source and update time. | Where the existing weather integration is enabled, the map now opens a weather sheet with condition, temperature, humidity, wind, Celsius/Fahrenheit, a Belize-local condition time, attribution and retry. |
| Advertising | Clearly labeled search-history banner ads and a labeled sponsored business tag were visible. The map also showed an advertising indication where relevant. | An AD-labeled search panel banner appeared. A city-event promotional banner was visible lower in the sampled place view. Kakao also documents advertising placements in map search. | BelizeMap keeps the browsing, history, and place surfaces ad-free. |

Review boundaries and data follow-up

- Direct iPhone zoom-in observations and visible scale changes are recorded above. Two-finger zoom-out and compass reset were checked against official behavior, not verified on both installed apps through the desktop device preview. BelizeMap button limits were exercised independently in the iOS simulator. [NAVER map UI documentation](https://navermaps.github.io/android-map-sdk/guide-en/4-1.html) · [Kakao gestures](https://apis.map.kakao.com/android_v2/docs/api-guide/gesture/) · [Kakao compass and scale](https://apis.map.kakao.com/android_v2/docs/api-guide/mapwidget/compass-scalebar/)
- NAVER's app theme directly controls its browse map and interface. Kakao's SDK FAQ covers its developer API separately from the installed consumer app. [NAVER app appearance](https://help.naver.com/service/5637/contents/24999?osType=MOBILE) · [Kakao iOS SDK FAQ](https://apis.map.kakao.com/ios_v2/docs/faq/)
- Both apps depend on maintained business data for images, listings, contacts, facilities and reviews. BelizeMap's initial photo registry keys directly to reviewed OSM features. Files for the cathedral are resized for display and carry their original licenses and author attribution. A local Typesense search also surfaced a misplaced Overture duplicate at 17.49509, -88.18730. The canonical OSM building and entrance are beside the House of Culture, as described by the Belize Tourism Board. New staged index builds exclude the identified duplicate. Existing indexes require a normal build and promotion to pick up that correction. [Belize Tourism Board guide](https://belizetourismboard.org/wp-content/uploads/2022/08/BTB_WEB_TRAVELGUIDE-ENGLISH1.pdf#page=37) · [OSM cathedral](https://www.openstreetmap.org/way/130793100) · [Exterior photo](https://commons.wikimedia.org/wiki/File:St-Johns-Cathedral-Belize-City-2010.jpg) · [Interior photo](https://commons.wikimedia.org/wiki/File:Interior_of_St._John%27s_Cathedral%2C_Belize_City.jpg)
- The existing hosted free Open-Meteo API is development-only because its terms restrict that tier to noncommercial use. MET Norway Locationforecast is a plausible commercial-use alternative for the weather layer. It covers Belize and documents request identification, caching, and attribution requirements. No provider switch was made in this pass. [Open-Meteo pricing and access terms](https://open-meteo.com/en/pricing) · [MET Norway API documentation](https://api.met.no/doc/GettingStarted) · [MET Norway coverage and license](https://api.met.no/)
- Product documentation cross-checks the histories, browse tabs, brand advertising and place information observed on the phone. [NAVER home and saved tabs](https://help.naver.com/service/5637/contents/20776?osType=MOBILE) · [NAVER history controls](https://help.naver.com/service/5637/contents/21409) · [NAVER SmartPlace information](https://help.naver.com/service/30026/contents/20379) · [NAVER ad labeling](https://help.naver.com/service/5637/contents/14410?lang=ko) · [Kakao search and favorites](https://kakaomap.tistory.com/414) · [Kakao place details](https://www.kakaocorp.com/page/detail/11167) · [Kakao ad placements](https://www.kakaocorp.com/page/detail/11593)
