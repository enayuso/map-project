# NAVER Map and Kakao Map follow-up

December 3, 2026 in Korea Standard Time

## Patterns implemented in BelizeMap

| Reference | Documented behavior | BelizeMap change |
| --- | --- | --- |
| NAVER Map SDK | Navigation paths distinguish passed and remaining portions. A repeated pattern shows travel direction. | Live navigation now fades the completed geometry using BelizeMap's existing GPS-to-route matching. The remaining geometry keeps its direction arrows and confirmed ferry coloring. |
| Kakao Map Local API | Category search supports a center and radius or a rectangle, with distance-based ordering. | Browse on map preserves the selected category and pins. Search this area reruns the existing radius query at the current map center. Results reopens the list without another lookup. |
| NAVER Cloud and Kakao Mobility | Directions APIs document alternatives and provider-specific driving options. | Choosing an alternative now refits the preview to the selected route. The current BelizeMap routing service provides modeled route times and ferry maneuvers. |
| NAVER Map help | Saved places can carry aliases, notes and links. The app can also save directions and travel modes. | The Routes tab keeps saved endpoints and travel preferences on the device. Reopening one calculates a fresh preview. A GPS endpoint is stored as an explicitly labeled saved location. Place notes and links are candidates for a subsequent pass. |

Sources [NAVER path overlays](https://navermaps.github.io/android-map-sdk/guide-en/5-7.html) · [Kakao Local API](https://developers.kakao.com/docs/en/kakaomap/rest-api) · [NAVER Directions 15](https://api.ncloud-docs.com/docs/en/ai-naver-mapsdirections15-driving) · [Kakao Mobility Directions](https://developers.kakaomobility.com/en/affiliate/navi-api/directions.html) · [NAVER saved items help](https://help.naver.com/service/5637/contents/692?lang=ko)

NAVER Cloud publishes real-time-traffic route options. Kakao Mobility documents both routes that use traffic and a priority mode that omits traffic. BelizeMap's observed Valhalla responses contain travel-time estimates, route shape and maneuvers. Traffic coloring needs a Belize traffic feed. Waypoint support would require handling multiple Valhalla leg shapes and recalculating remaining stops during reroutes.

## Release weather options

| Option | Fit for BelizeMap |
| --- | --- |
| Licensed Open-Meteo customer API | Keeps the existing forecast and particulate-estimate schema. The implemented gateway is opt-in, keeps its key on the server, rounds requests to a grid cell, shares in-flight work and caches responses. Air quality is an independent capability. |
| Self-hosted Open-Meteo | A viable option if ongoing infrastructure and model operations fit the project. The provider publishes an AGPLv3 server and describes how it can fetch and cache model data. A production evaluation should measure storage, bandwidth and update latency for the selected models. |
| Belize's meteorological service | Its public forecasts and advisories provide an official local reference. A machine-readable feed and terms for redistributing it would need to be confirmed before using it as an app source. |

Open-Meteo documents CAMS Global at roughly 45 km grid spacing. BelizeMap labels PM10 and PM2.5 as regional modeled estimates. The free hosted forecast endpoint remains limited to the development build. Release activation requires a configured customer key in the app backend. [Open-Meteo pricing](https://open-meteo.com/en/pricing) · [Open-Meteo self-hosting](https://github.com/open-meteo/open-meteo/blob/main/docs/getting-started.md) · [CAMS coverage and attribution](https://open-meteo.com/en/docs/air-quality-api)

## Orange Walk Town search audit

Eight public place queries were tested against the local development POI index and geocoder. The POI query used a 6 km radius centered near the town. The geocoder used a town viewbox as a ranking bias, so it could still return results farther away. These checks describe discoverability in the development data. Entrance and road-access checks require independent verification.

| Query | Local result | Candidate follow-up |
| --- | --- | --- |
| Northern Regional Hospital | Both sources returned the exact name. | Confirm the public vehicle entrance before treating the campus center as the navigation endpoint. |
| Northern Medical Plaza | Both sources returned Northern Medical Speciality Plaza. | Add the operator's published Orange Walk name as an alias for the verified feature. |
| La Asuncion | Both sources matched the radio-diagnostic center. | Verify the facility's current preferred display name and map its public entrance. |
| Orange Walk Police Station | The POI result was Orange Walk Police. The geocoder returned Blue Creek Police Station. | Add the common town-specific alias after verifying the station identity. |
| Orange Walk Town Council | Town Hall was second in the POI index after a generic town result. The council lists Queen Victoria Avenue. | Add the council name as an alias on the Town Hall candidate and verify the entrance on that street. |
| Orange Walk Post Office | Both sources returned two same-name records about 48 m apart. The node is close to the Town Hall location. | The Postal Service confirms an Orange Walk branch. Check the public entrance before merging, redirecting or suppressing either map pin. |
| Queen Elizabeth Park | The POI index used Queen Elizabeth Park, Orange Walk Town. The geocoder returned Queen Elizabeth II Park. | Verify the official spelling and decide whether both should be searchable aliases. |
| Orange Walk Market | The POI index ranked Fort Cairns Market first. The geocoder ranked Market Lane ahead of the market. | Verify that the common query refers to Fort Cairns Market before assigning an alias. |

Public references [Orange Walk Town Council](https://owtc.org/town-council/) · [Belize Postal Service branches](https://www.belizepostalservice.gov.bz/contact-us) · [Northern Medical Plaza contact](https://www.belizenorthernmedical.com/contact-us) · [Northern Regional Hospital context](https://documents1.worldbank.org/curated/en/099031924101527106/pdf/P1781921665e680e81a7a81bf31d5298276.pdf#page=222) · [Orange Walk post office building](https://www.openstreetmap.org/way/376471353) · [Orange Walk post office point](https://www.openstreetmap.org/node/9741978956)

Geofabrik's Belize extract remains a reproducible input while the Land Information Centre portal is being overhauled. The first Orange Walk candidate can use the existing review and release pipeline. Separately verify entrances, names and access before promoting the candidate. [Belize extract](https://download.geofabrik.de/central-america/belize.html) · [OpenStreetMap data licensing](https://www.openstreetmap.org/copyright)

## Orange Walk pilot candidate

The pilot applied seven reviewed profiles to a separate Typesense collection
built from the current development index. The active search collection kept
its existing alias. The same place-page code serves iOS and Android.

| Place | Result |
| --- | --- |
| Orange Walk Town Council | The council and Town Hall names now resolve to its Queen Victoria Avenue listing. The official split business hours and contact details are displayed. |
| Northern Medical Plaza | The official Orange Walk name and older names resolve to the Orchid Drive listing. The place page shows its phone, website and clinic hours. The operator describes separate main and emergency entrances without coordinates. |
| Orange Walk Police Station | The exact town station name ranks above Blue Creek. |
| Orange Walk Central Park | Central Park and both Queen Elizabeth variants resolve to one search result. The tourism board relates both names and the indexed point is inside the matching OpenStreetMap park polygon. |
| Northern Regional Hospital, La Asuncion, Fort Cairns Market | The existing places retain their mapped locations and link to institutional sources. Search ranked the expected location first for each audited query. |
| Orange Walk Post Office | The Postal Service confirms the branch. Both indexed features remain searchable while the building and entrance are checked. |

Seven of the eight audited searches returned the expected record first in
the staged collection. The post office's two pins still require verification.
On the iOS and Android simulators, the clinic search opened the reviewed
place page with the published address, phone, website and clinic schedule.
Native gesture tests opened the page on both simulators. Android also
returned to the compact card by swiping and kept the clinic as the
destination in Directions.

The local router returned walking directions from the market vicinity to both
the council and the medical plaza at their existing map locations. Those
responses verify a route can be calculated. Entrance accuracy needs a
separate location check.

[Council hours and contacts](https://owtc.org/about-us/) · [Medical plaza contact](https://www.belizenorthernmedical.com/contact-us) · [Medical plaza patient guide](https://nmphms.com/page/patient-guide) · [Belize Tourism Board destination plan](https://belizetourismboard.org/wp-content/uploads/2019/10/OW-TDDP-10-1-19.pdf#page=100) · [Belize Postal Service branches](https://www.belizepostalservice.gov.bz/contact-us)

## Simulator and backend verification

| Check | Observed result |
| --- | --- |
| Android offline launch | A bundled build cold-started in airplane mode with Wi-Fi disabled and no ADB port reversals. The saved Belize City area rendered streets and labels. |
| iOS offline launch | An iPhone 17 Pro simulator downloaded a 2.7 MB Belize City area through an isolated test gateway. After the gateway began returning HTTP 503, a cold launch drew the saved area. Weather was still reachable from its development endpoint. |
| Map resource caching | The initial iOS launch during the outage logged font and tile errors despite rendering the map. The updated edge configuration supplies default freshness for successful glyph and tile responses. The same outage test with both resource types freshly cached showed neither a debug overlay nor a MapLibre glyph or tile error. Caddy served the configured headers locally and left the health, style and error responses on their existing policies. |
| Slow routing and Retry | The iOS route preview exposed Retry during a forced 503. With a three-second delay on the recovered route service, Retry showed the loading state and returned a usable preview. |
| Navigation and arrival | Simulated GPS showed shaded completed geometry and arrows on the remaining route. Overview and Recenter were usable beside the speedometer after the layout fix. The Lock Screen and expanded Dynamic Island displayed Belize-local arrival time on iOS 26.5. |
| Directions and nearby places | Saved directions survived a cold launch and reopened as a route preview. An airport trip returned two real driving alternatives and selecting the second updated the map. The nearby food filter remained selected after closing its list and Search this area refreshed results after zooming. |
| Weather | The iOS build populated current conditions, precipitation and both forecast tabs. The daily labels used the Belize calendar date while the simulator used Korea time. |
| Place card | Native touch tests on the iPhone 17 Pro simulator opened the full page with an upward swipe and returned to the same compact card with a downward swipe after scrolling. A sideways gesture left the compact card open. The full page now settles at the measured compact-card position. |

The mobile checks passed 207 tests across 53 suites and TypeScript completed
without errors. Four weather gateway tests passed against a mocked upstream.
The shipping widget target built successfully for the simulator. The latest
prepared map candidate's OpenStreetMap and Overture input checksums matched
its manifest. Voice guidance was left out of the simulator pass.

The simulator uses its host's network connection. An isolated app gateway
allows deterministic latency and backend failure testing while keeping the
host network available. [Apple Simulator networking guidance](https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/TestingontheiOSSimulator/TestingontheiOSSimulator.html) · [Caddy response header policies](https://caddyserver.com/docs/caddyfile/directives/header)

## Orange Walk release verification

The staged place index returned the expected record first on ten queries
biased toward Orange Walk Town. The sample covered Northern Regional Hospital,
Northern Medical Plaza, the police station, Town Council, post office, Fort
Cairns Market, the bus terminal, Sandy Hunter Public Library, Las Banquitas
House of Culture, and Central Park under its Queen Elizabeth II Park alias.
The replay router calculated walking routes from Central Park to the two
medical facilities, station, council, post office, market, and bus terminal.
This exercise verified search ranking and route calculation to mapped pins.
An on-site check is needed to confirm public entrances and bus boarding points.

The Belize Police Department publishes the station's Queen Victoria Avenue
address and phone number. The reviewed record now carries that street address.
The Postal Service confirms the branch phone. Keep the postal entrance and
the clinic's second same-name search result on the field-check list until
their roles are clear. The official market construction tender and a report
of temporary vendor relocation also warrant a check of where shoppers should
go before changing the market's routing destination.

[Belize Police Department](https://www.belizepolice.bz/contact-us/) · [Belize Postal Service](https://www.belizepostalservice.gov.bz/contact-us) · [Market procurement](https://procurement.gov.bz/mof-siudp-request-for-bids-design-and-construction-of-market-complex-orange-walk-town-belize-0037-mof2025/) · [Report on market construction and temporary relocation](https://wp.caribscopeonline.com/2026/09/04/orange-walk-undergoing-transformation-through-idb-projects/)
