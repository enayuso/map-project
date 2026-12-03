# Location Sharing, Shared Lists, Hazard Reports, POI Corrections & Curated Reference Data (Phase 4.5)

Six things, one small service: live "share my location with someone" (Naver/Kakao both have this — Kakao's own "친구위치" just had its time limit removed entirely, per [docs/research/09-kakao-naver-feature-audit.md](../docs/research/09-kakao-naver-feature-audit.md)), shareable saved-place lists (Naver's own Dec 2022 favorites-folder upgrade), crowdsourced road hazard reports (Waze's core idea, added 2026-09-10 per [docs/research/10-remaining-feature-gaps.md](../docs/research/10-remaining-feature-gaps.md) — a genuinely undocumented-anywhere-digital gap for Belize's flooding/washouts/checkpoints), a crowd-sourced POI correction queue (added 2026-09-10 per [docs/research/11-kakao-naver-poi-data-sourcing.md](../docs/research/11-kakao-naver-poi-data-sourcing.md) — Tier 2 of how Kakao/Naver actually source their own place data: anyone can suggest a correction, but a human reviews it before anything publishes), and curated ferry-schedule/dive-site/border-crossing reference data (added 2026-09-11 per [docs/research/12-ferry-dive-site-data-sourcing.md](../docs/research/12-ferry-dive-site-data-sourcing.md) — extensive research found no API/feed/database exists anywhere for any of the three, government or otherwise, so this project maintains its own). None is blocked by any Belize-specific data problem the way most of this project's remaining feature gaps are — all of it is pure product engineering on top of infrastructure that already exists.

## Live location access

A random six-character code gives the recipient access to view the latest
shared location. The app receives a separate owner token when it creates
the share and uses it to update the position or stop sharing. Older view
codes remain readable until they expire.

A successful position update extends the share by six hours. Stopping
sharing ends local uploads immediately. If the device is offline, BelizeMap
retries the server request and tells the owner that the last position may
still be visible. After a cold launch, the owner can explicitly resume an
active share. Expired rows can be removed with
`scripts/cleanup_expired_shares.sh`.

**Shared lists have no expiry at all**, deliberately — unlike a live location, a saved list of places isn't inherently ephemeral, and Naver's own version doesn't expire shared lists either. They persist until their owner explicitly deletes them (`DELETE /lists/{code}`).

**Hazard reports use a different secret entirely**: not a short human-readable code (nobody needs to read a hazard report's ID out loud), but a longer `deleteToken` bearer secret returned only to the reporter, kept on-device, needed to retract the report early. Anyone (not just the reporter) can "confirm" a report is still valid — that's the whole point, it's a shared signal. Each hazard type gets its own default lifetime (a checkpoint moves on faster than a real flood does), and every confirmation slides that expiry forward again, capped at 3 days from the original report — same idea as location shares' sliding TTL, just driven by the community instead of the original reporter's own activity.

**POI corrections have no per-submitter secret at all** — unlike everything else in this service, nobody needs to retract or manage their own submission afterward, and there's no per-user identity here to gate on anyway (submissions are anonymous). What's different is the *moderation* model: a correction starts `pending` and stays that way until a human explicitly approves or rejects it via a **local admin script**, never an HTTP endpoint (see the API table below and `scripts/review_poi_corrections.py`'s own header comment for why that's a deliberate choice, not an oversight).

**Ferry routes, dive sites, and border crossings aren't Postgres rows at all** — they're hand-maintained JSON files (`sharing/data/ferry_routes.json`, `sharing/data/dive_sites.json`, `sharing/data/border_crossings.json`), read fresh off disk on every request. Neither dataset is crowd-submitted or mutable through this API (both are GET-only); they change on a months-long cadence by someone directly editing the file and re-checking sources, not through any UI or database write — a relational schema would be pure overhead for content that's essentially a maintained document, not user-generated data. Editing a file and running `docker compose restart sharing` (no rebuild) picks up the change immediately.

## Why a custom service, not an off-the-shelf tool

Every other backend piece in this project is a proven, self-hosted OSS tool (Nominatim, Typesense, Valhalla, Martin) — deliberately, per this project's own established pattern of reaching for a real tool before writing custom code. This one's different on purpose: the actual logic here (four small endpoints over one Postgres table) is genuinely too small to justify standing up unfamiliar new infrastructure just to keep that pattern intact — e.g. Redis + a Redis-to-HTTP bridge (`webdis`) would be two brand-new pieces of infrastructure this project has never touched, in service of a feature this size. A small [FastAPI](https://fastapi.tiangolo.com/) app (MIT-licensed, consistent with Locked Decision 4) reusing the **same** `belize` Postgres database every other service already writes to was the simpler choice in practice, not just in principle.

## Accounts

The iOS and Android apps share the same email account. Users accept the terms,
receive a six-digit email verification code, and can sign out on one device
or delete their account from Profile. Password recovery uses an eight-digit
code. A successful reset verifies ownership of the address and invalidates
every existing session. Recovery requests return the same acknowledgement
for registered and unregistered addresses.

Verification and reset codes expire after 15 minutes. Resend issues a new
code subject to per-account and per-IP limits. Session tokens expire after
30 days. The API stores session digests and the app stores the corresponding
tokens in protected device storage, including on upgrade from the earlier
AsyncStorage-based build.

Public delivery requires a verified Resend domain, a sender on that domain,
and a server-side API key. The production service also requires the public
support address and governing jurisdiction before opening registration.
`GET /auth/options` reports whether setup is present without exposing
credentials or claiming a delivery test has passed. Existing password login
remains available if account email is unavailable.

Apple is optional and iOS-only. It requires a build and App ID with Apple's
capability and matching backend credentials. The service validates a
short-lived nonce, exchanges the one-time authorization code with Apple,
and encrypts the refresh token for revocation on deletion. Email addresses
from Apple are never used to merge accounts. See [the deployment guide](../deploy/README.md).

## Setup

1. All seven tables must exist in the shared `belize` database first (one-time, same pattern as every other schema change in this project):
   ```bash
   scripts/create_location_shares_table.sh
   scripts/create_shared_lists_table.sh
   scripts/create_hazard_reports_table.sh
   scripts/create_poi_corrections_table.sh
   scripts/create_profiles_table.sh
   ```
2. Start the service (joins the Phase 1 backend's Docker network to reach `postgis` by hostname, same as `search/` and `geocoding/`):
   ```bash
   cd sharing && docker compose up -d --build
   ```
3. The local API runs at **http://127.0.0.1:8090**. Open the console at
   [the local admin URL](http://127.0.0.1:8090/admin) or at `/api/admin` on the deployed HTTPS origin.

## API

| Endpoint | Purpose |
|---|---|
| `POST /shares/owned` — body `{lat, lon, label?, access: "owner-token"}` | Start sharing a location. Returns `{code, expiresAt, ownerToken}`. The earlier owner-aware `POST /shares` route shares the same limit. |
| `PUT /shares/{code}` — body `{lat, lon}` | Push a new position with `X-Share-Owner-Token` and refresh `expires_at`. 404 if the code doesn't exist or already expired. |
| `GET /shares/{code}` | Read the current position. Returns `{lat, lon, label, updatedAt, expiresAt}`. 404 if not found/expired — the viewer side polls this. |
| `DELETE /shares/{code}` | Stop sharing with `X-Share-Owner-Token`. |
| `POST /lists` — body `{label, places, access: "owner-token"}` | Create a shared list. Returns the view code and a separate `ownerToken`. The client stores the owner token locally. |
| `PUT /lists/{code}` — body `{label, places}` | Update a shared list. Requires the `X-List-Owner-Token` header. |
| `GET /lists/{code}` | Read a shared list. Returns `{label, places, updatedAt}`. 404 if not found — the viewer side calls this. |
| `DELETE /lists/{code}` | Stop sharing. Requires the `X-List-Owner-Token` header. Older lists without an owner token remain readable and should be recreated to manage sharing. |
| `POST /hazards` — body `{type, lat, lon, note?}` | Report a hazard. Returns `{id, deleteToken, expiresAt}` — TTL depends on `type` (see `HAZARD_TYPE_TTL` in `app/main.py`). |
| `GET /hazards?min_lat=&max_lat=&min_lon=&max_lon=` | List non-expired reports in a bbox. Returns `{hazards: [...]}`. |
| `POST /hazards/{id}/confirm` | "Still here" — bumps `expires_at` forward (capped at 3 days from the original report) and increments `confirm_count`. |
| `DELETE /hazards/{id}?delete_token=` | Retract a report. 404 if the token doesn't match (or the report doesn't exist). |
| `POST /hazards/{id}/report` — body `{reason}` | Flags a report for a human to review (`reason` is one of `not_here`\|`spam`\|`duplicate`\|`inappropriate`) — never auto-hides anything, see `scripts/review_hazard_reports.py`. Anyone can report, no `delete_token` needed. 404 if the report doesn't exist or has expired. |
| `POST /poi-corrections` — body `{poi_id, poi_name, field, current_value?, suggested_value?, note?}` | Submit a correction (`field` is `name`\|`category`\|`closed`\|`other`). Returns `{id}`. Always lands as `pending` — never applied here. |
| `GET /poi-corrections?status=pending` | List corrections and their notes for review. Requires the `X-Admin-Token` header. |
| `GET /ferry-routes` | Returns the curated water-taxi/ferry route list — read straight from `data/ferry_routes.json`, not a database. |
| `GET /dive-sites` | Returns the curated dive-site list — read straight from `data/dive_sites.json`, not a database. |
| `GET /border-crossings` | Returns the curated border-crossing info (hours/fees/documents/scam warnings) — read straight from `data/border_crossings.json`, not a database. |
| `POST /auth/signup` — body `{email, password, termsAccepted}` | Creates a new email/password profile. `termsAccepted` must be `true` (422 otherwise — see the Terms of Service/Privacy Policy follow-up below). Returns `{sessionToken, profile}`. 409 if that email is already registered, 422 for an invalid email or a too-short password. |
| `POST /auth/login` — body `{email, password}` | Signs in with email/password. Returns `{sessionToken, profile}`. 401 (identical wording for both cases, to avoid email enumeration) for a wrong password or a nonexistent email. |
| `POST /auth/apple` | Exchanges the native Apple authorization code, identity token and challenge for a BelizeMap session. |
| `DELETE /auth/session` | Signs out this device only (deletes the session token in the `Authorization: Bearer` header). Always `{ok: true}`, even with no/an invalid token — signing out is never itself an error. |
| `GET /profile` (auth) | Returns `{nickname, avatarEmoji, memberSince}` for the signed-in profile. |
| `PUT /profile` (auth) — body `{nickname?, avatarEmoji?}` | Updates the nickname (trimmed, 1-24 chars) and/or avatar (must be one of the fixed emoji choices — see main.py's `AVATAR_EMOJI_CHOICES`). 400 if neither is given or the avatar isn't a valid choice. |
| `GET /auth/options` | Account features configured on this server. |
| `POST /auth/password-reset/request` | Accepts an email address and optional language. The generic acknowledgement is identical for addresses with and without an account. |
| `POST /auth/password-reset/confirm` | Exchanges an eight-digit code for a new password and revokes all prior sessions. |
| `POST /auth/apple/challenge` | Returns a short-lived Apple sign-in challenge when configured. |
| `DELETE /profile` (auth) | Revokes linked Apple credentials when present, immediately removes account details and sessions, and leaves a deletion record for the 30-day purge. |
| `POST /auth/verify-email` (auth) — body `{code}` | Checks the 6-digit code against the pending one for this profile. Sets `emailVerified` on success. 400 for a wrong/expired code or too many attempts, 422 if not exactly 6 digits. |
| `POST /auth/resend-verification` (auth) | Sends a new verification code, subject to cooldown and attempt limits. |
| `GET /privacy-policy` | Returns the Privacy Policy as HTML — read straight from `data/privacy_policy.html`. Unauthenticated, so an App Store reviewer (or anyone) can open it with no account. |
| `GET /terms-of-service` | Returns the Terms of Service as HTML — read straight from `data/terms_of_service.html`. Unauthenticated, same reasoning as above. |
| `GET /health` | `{ok: true}` |
| `GET /admin` | The moderation page (HTML/JS, no secrets baked in) — see "Moderation page" below. |
| `GET /admin/hazard-reports` (admin token) | Every flagged, non-expired hazard report, worst-first. |
| `POST /admin/hazard-reports/{id}/dismiss` (admin token) | Clears the flag(s) on a report; it stays live. |
| `DELETE /admin/hazard-reports/{id}` (admin token) | Hard-deletes a hazard report. |
| `POST /admin/poi-corrections/{id}/approve` (admin token) | Approves a correction — auto-patches Typesense for `name`/`category`, otherwise marks reviewed and returns a `manualAction` string. |
| `POST /admin/poi-corrections/{id}/reject` (admin token) | Rejects a pending correction. |

Approving/rejecting a POI correction, and dismissing/removing a flagged hazard report, can still be done via `scripts/review_poi_corrections.py`/`scripts/review_hazard_reports.py` (unchanged — see their own header comments) — the `/admin/*` routes above are an additional way to do the same moderation, gated behind a shared-secret token instead of being open on this otherwise no-auth service. See "Moderation page" below.

## Hardening (2026-09-11)

Picked as the next priority after a full engineering audit flagged this as the service most worth hardening before any real users touch it — it's the one thing in this project handling live GPS data and public writes with no auth at all. Four changes, all in `app/main.py` unless noted:

- **Cryptographically random codes/tokens**: `generate_code()` and `generate_delete_token()` used `random.choices()` — Python's Mersenne Twister, a fine PRNG for simulations but not a cryptographic one, and predictable if its internal state is ever recovered. Both now use `secrets.choice()` (the `secrets` module wraps the OS's own CSPRNG) instead — same alphabet, same length, no behavior change, just a real security property where there wasn't one. This matters here specifically because a share code or delete token *is* the entire access model — there's no account behind it to fall back on.
- **Rate limiting** via [slowapi](https://github.com/laurentS/slowapi) (MIT, in-memory counters — no Redis needed at this scale, one process), keyed by client IP, on every endpoint. Not one blanket number: `MUTATE_LIMIT` (10/minute) for creating/deleting a share, list, hazard report, or correction; `POLL_LIMIT` (30/minute) for the reads/updates that happen every few seconds during genuinely active use (an in-progress location share, a viewer watching one); `STATIC_LIMIT` (20/minute) for the curated ferry/dive-site/border-crossing content. `/health` is deliberately exempt — a health check should never be the thing that starts failing under load.
  - **`POLL_LIMIT` is shared across every feature polling from the same device, not per-code** — found later (2026-09-15), when the mobile app's Meet Up live-location-sharing fusion (see `mobile/README.md`) started polling `GET /shares/{code}` for up to 5 participants at once: at a 10s interval, 5 codes alone is 5 × 6 = 30 requests/minute, the *entire* budget for that client IP, with no headroom left for anything else (this same service's own "view a share" feature, polled from the same device). Confirmed by directly bursting 31 requests against a real share — the 31st gets a real 429. The fix landed client-side (a wider poll interval, plus correctly treating a 429 as "try again next tick," not "the share is gone") rather than raising this limit — see `mobile/README.md`'s own follow-up note for why.
- **Input validation** that was previously minimal: every lat/lon field across every request body and query string now has real `ge`/`le` range constraints (`-90..90`, `-180..180`) instead of accepting any float; `GET /hazards`'s bbox additionally rejects `min > max` and caps the span at 10° per side (Belize's own bounds are roughly 1° × 1.5° — this is generous room to zoom out, not a functional limit, while still refusing an unbounded/planet-scale range scan); every previously-unconstrained free-text field (list place names, correction fields, hazard notes) now has a `max_length`; a POI correction's `field` and a hazards-queue `status` filter are now `Literal` types matching the mobile client's own TypeScript union exactly, rejecting anything else, rather than silently accepting garbage a client should never have sent.
- **Docker ports bound to loopback only**: every `docker-compose.yml` in this project (`backend/`, `sharing/`, `geocoding/`, `search/`, `routing/`) now publishes its ports as `127.0.0.1:<port>:<port>` instead of just `<port>:<port>` (which Docker defaults to all interfaces). The Simulator/host already reach every service over `127.0.0.1` — this was true before and needed no client-side change — so this only removes exposure to the local network, with zero functional difference. Confirmed via `docker ps`: every belize-* container now shows `127.0.0.1:PORT->PORT/tcp`, not `0.0.0.0:PORT->PORT/tcp`.

**Deliberately not changed today**: the `devpass123` dev password's actual value. It's a local-only Postgres instance never exposed to a real network (doubly so now that every port above is loopback-only) — rotating the literal string right now provides no real security benefit and would just require touching several files for nothing. What *did* change: every credential across `backend/`, `sharing/`, `search/`, and `geocoding/`'s `docker-compose.yml` files was a hardcoded literal with no way to override it short of editing the compose file directly — now each reads `${VAR:-dev-default}`, and a `.env.example` in each of those four directories documents exactly what to set. Copy one to `.env` (already `.gitignore`d) and docker compose picks it up automatically; leave it alone and dev keeps working with zero setup. Tested this actually works, not just that the syntax looks right — `docker compose config` with a throwaway `.env` present showed the override taking effect, and reverted correctly once removed. One coupling to know about: `sharing/.env`'s `DB_PASSWORD` must match `backend/.env`'s `POSTGRES_PASSWORD` exactly, since `sharing` connects to that same shared Postgres instance over the Docker network — both `.env.example` files say so.

**Verified**: rebuilt and restarted the service, then tested directly against the running container (not just code review) — a valid `/shares` create still works; an out-of-range lat is rejected with a clear 422; an oversized `/hazards` bbox and a `min > max` bbox are both rejected with clear 400s; an invalid `poi-corrections` status and an invalid correction `field` are both rejected; 12 rapid `POST /shares` calls succeed 10 times then get a 429 for the rest, confirming the 10/minute limit actually engages; a full report → confirm → delete hazard cycle still works end-to-end with the new `secrets`-based 24-character token, and a wrong-length token is rejected before ever reaching the database. Confirmed all 6 backend containers came back on loopback-only ports via `docker ps` and still answer real requests over `127.0.0.1`. Relaunched the mobile app itself afterward and confirmed the map, search, and every backend-dependent feature still work with no regression. Test data created during this pass was cleaned up afterward.

## Verified

All resource types tested directly against the running service (not just code review):
- **Shares**: created a share, confirmed `GET` returns exactly what was set, confirmed `PUT` both updates position and pushes `expires_at` forward, confirmed `GET` on a `DELETE`d code returns 404, confirmed `GET`/`PUT` on a code that was never created returns 404.
- **Lists**: created a list, confirmed `GET` returns exactly what was set, confirmed `PUT` updates both the label and the places, confirmed `GET` after that reflects the change, confirmed `GET` on a `DELETE`d code returns 404.
- **Hazards**: reported a flooding hazard (confirmed 24h TTL) and a checkpoint (confirmed 4h TTL), confirmed bbox filtering both includes and excludes correctly, confirmed `/confirm` bumps `expires_at` forward, confirmed `DELETE` 404s with a wrong token and succeeds with the right one. Then confirmed live end-to-end through the actual mobile app (report → marker appears → info card shows it correctly).
- **POI corrections**: submitted a real name correction against a real POI, approved it via `review_poi_corrections.py`, confirmed via a direct Typesense read that the document actually changed — then reverted it the same way and confirmed the revert. Confirmed a `closed`-type report doesn't touch Typesense at all (just prints the manual delete command), confirmed `reject` and confirmed approving an already-decided correction is refused.
- **Ferry routes / dive sites / border crossings**: confirmed all three endpoints return the real curated JSON content. Ferries and dive sites confirmed live in the mobile app (both panels open with correct data, real operator links, and the dive-site "Directions" button correctly starts routing) — the border-crossing markers/card weren't re-confirmed visually in this same pass (the Simulator's screenshot capture became unreliable partway through), but use the identical `Marker`+Modal-card pattern already visually verified for the other two. Also directly verified the "edit the file, `docker compose restart`, no rebuild needed" maintenance workflow — changed a value, restarted, confirmed the API reflected it, reverted, restarted again, confirmed reverted.

See `mobile/README.md`'s location-sharing, shared-lists, search-along-route, hazard-reporting, POI-correction, ferry-schedule, dive-site, and border-crossing sections for the client-side UI and its own verification notes.

## Tests (2026-09-13)

`app/test_main.py` — a real pytest suite, the first automated tests anywhere in this project (everything above was verified by hand, one curl/session at a time). 22 tests across every resource type: full create→read→update→delete cycles for shares and lists, a full report→confirm→delete cycle for hazards plus bbox edge cases (oversized span, inverted min/max), POI correction submission + listing, every input-validation rule added in the hardening pass above (out-of-range coordinates, an oversized list, an invalid correction `field`/status filter, a too-short delete token), the three static-content endpoints, `/health`, and a direct test that the rate limiter actually engages (10 requests succeed, the 11th gets a real 429).

**Why these run inside the container, not on the host**: they use FastAPI's `TestClient` to call `main.py` in-process (no network hop to the running server), but `main.py` itself still opens a real `psycopg2` connection to `postgis` — and a direct Postgres connection from the host hits the same Colima-networking bug `scripts/db_exec.sh`'s header comment already documents (HTTP is unaffected, only Postgres's own wire protocol). Running the suite inside the `sharing` container sidesteps it the same way that script does.

These are genuine integration tests against the real dev database, not mocks — consistent with how this whole project has been verified throughout, not a new testing philosophy introduced just for this. Every test that creates a row deletes it again before finishing (confirmed after a full run: `location_shares`/`shared_lists`/`hazard_reports` all back to the counts they started at) — the one deliberate exception is a single `pending` POI correction, since that resource has no delete endpoint at all by design (approve/reject only, via the admin script); it's harmless leftover for that script to skip past, not a bug.

Run them:
```bash
docker exec belize-sharing pip install -r requirements-dev.txt   # once per container lifecycle
docker exec belize-sharing pytest -v
```

## Moderation page (2026-09-16)

`scripts/review_poi_corrections.py` and `scripts/review_hazard_reports.py` were CLI-only from the start, deliberately — see their own header comments. Researched how a much larger internal reference product (an unrelated company's AI chat platform, used purely as an architecture comparison, not affiliated with this project) builds its own admin console before building this: separate small surface, auth enforced server-side rather than trusted from the UI, and a config/content store the running service reads live rather than one baked into a deploy. The right-sized version of that here isn't a new app — it's a static page this same service already serves, gated by one new dependency.

**`ADMIN_TOKEN`** (`sharing/.env`, see `.env.example`) gates every mutating `/admin/*` route via `require_admin` — a single long random secret compared in constant time (`secrets.compare_digest`), not the profile/bcrypt system used elsewhere in this file (there's no "admin profile" concept in this schema, and building one for a single operator would be more auth system than a one-person tool needs). Unset by default, so these routes fail closed rather than open — consistent with this service's own "wide-open CORS/no auth, called out explicitly" posture for everything else: a mutation was never going to be safe to leave open the way a plain read already is.

`GET /admin` serves the moderation page. The reviewer enters the token at runtime, and the page sends it in the `X-Admin-Token` header when reading either queue or taking action. The page stores it in `sessionStorage`. The CLI scripts use the database directly.

**A real bug this surfaced, not a hypothetical one**: the first version used `window.confirm()`/`window.alert()` for the destructive actions (reject, remove) and the Typesense-manual-action notice. Testing it live in this session's own Browser tool, its dialog policy silently suppresses native `confirm()`/`alert()` — `confirm()` just returns `false` with a console warning, no dialog ever shown — which would have made Reject/Remove appear to do nothing, and the manual-Typesense-delete instructions never appear at all. This is the exact failure mode the the reference system research (the same comparison referenced above) had already turned up independently: their admin console's own delete-confirmation modal has a comment noting `window.confirm()` was found to no-op under some browser security policies, so they built a custom modal instead. Fixed here the same way: a two-click inline confirm (`armConfirm` in `admin.html` — first click relabels the button and arms it for 3 seconds, a second click within that window actually runs the action) replaces `confirm()`, and a dismissible inline banner replaces `alert()` for the manual-Typesense-delete message.

**Verified**: rebuilt/restarted the container, ran the full suite (58 passed, up from 49 — 9 new tests covering `require_admin`'s token check, the fail-closed-when-unset case, all four new mutation routes, and the auto-applied-vs-manual approve branches). Then tested live: set a real `ADMIN_TOKEN` in `sharing/.env`, confirmed `/admin/hazard-reports` 401s with no/wrong token; created and flagged a real hazard report via curl, loaded `/admin` in the Browser tool, unlocked with the token, confirmed the flagged report appeared, dismissed it (flag cleared, report stayed live), created another and removed it outright (gone from `GET /hazards` after). Approved a real pending `closed`-field correction through the page — confirmed it returned the manual Typesense-delete instructions in the new inline banner (not `alert()`) and the row moved to the `approved` filter; rejected another through the two-click inline confirm (verified via direct DOM event dispatch, since this session's own browser automation's coordinate/ref clicking couldn't reliably land a second click on a button that visually widens between clicks — a testing-tool limitation, not a page bug, confirmed by triggering the same click handler directly and watching the request/response/re-render all happen correctly). Also caught and fixed a real CSS bug while doing this: the dark-mode `@media` block was written before the base light-theme rules it was meant to override, so — same specificity, later source wins — the base rules won and cards rendered light-on-dark; moved dark-mode overrides after the base rules they override, confirmed correct in the Browser tool afterward. Cleaned up 25 leftover `pytest-poi` pending-correction rows (accumulated across many earlier test-suite runs across this whole project, predating this change) through the page itself and a direct SQL pass — none were real data.
`test_main.py` and `requirements-dev.txt` are mounted read-only by `docker-compose.yml` (same pattern as `scripts/`'s own mount) — editing a test needs no image rebuild.

## Remote config console (2026-10-12)

`GET /config` (public) returns one typed document — `app/app_config.py`'s `AppConfig`: feature switches, voice, navigation announcement distances, map limits, a top-of-app banner and a default language. The closed schema (bounds, enums, `extra="forbid"`) means a typo in the console is a 422, not a broken app, and it can carry **no URLs or secrets by design**. It lives in one `app_config` row, created lazily; an empty table means "defaults". The console is the "App configuration" section of `/admin` (same `ADMIN_TOKEN` as moderation): the form is generated from the model's JSON schema, highlights unsaved changes and has a two-click Reset. Routes: `GET/PUT /admin/config`, `POST /admin/config/reset`. The app bundles the same defaults and caches the last fetched config, so it works with this service down.

## Client error reports (2026-10-12)

`POST /client-errors` (anonymous, 10/min, off unless the console's `errorReporting` flag is on): scope, message (300), stack (1500), app version, platform, language — never location, identity, search text or IP. Capped at 5,000 rows (pruned to 4,000). The console lists them grouped by identical error. See the Privacy Policy's "Anonymous diagnostics" and docs/research/15 §8.

## Optional cloud voice proxy (2026-10-12)

`POST /tts {text}` forwards to an OpenAI-compatible `/audio/speech` endpoint (OpenRouter by default, or e.g. a self-hosted OmniRoute via `TTS_BASE_URL`) using the server-side `TTS_API_KEY`. 404 unless the console's voice engine is `cloud`; 503 without a key; the model is taken from the stored config, never the request; text ≤ 300 chars; 30/min; any failure makes the app fall back to the phone's own voice. Verified end to end against a local stub standing in for the paid provider.

## Festivals & opening hours (2026-10-12)

`data/seasonal_highlights.json` entries now carry `kind` (`season` | `festival`); festivals include per-entry sources and honest confidence (only public holidays are firm; Lobster Fest / Costa Maya / Carnival dates are approximate). `poi_corrections` accepts a new `hours` field that is auto-applied to the Typesense `hours` field on approve (no schema change needed — the column is plain text).

## Deployment hardening (2026-10-12)

`TRUSTED_PROXIES` (comma list or `*`; default none): only a trusted proxy's `X-Forwarded-For` is believed, and only its **last** entry, so the rate limiter keys on the real client behind Caddy — verified through the real edge (a spoofed header does not evade the limit). `CORS_ORIGINS` (default `*` for dev; empty = none, the production setting). `TYPESENSE_API_KEY` is read from the environment, and the admin console's "manual action" hint no longer contains it. Spanish drafts (`…Es` fields) now live in the curated JSON files, guarded by a test.

## Tests

83 pytest tests (`docker compose exec sharing python -m pytest -q test_main.py`; `docker compose up -d --build` after editing `main.py`/`app_config.py`).

