"""
Phase 4.5: live location sharing, and shareable saved-place lists —
Naver/Kakao both have location sharing (Kakao's own "친구위치" just had its
time limit removed entirely in Nov 2025, per docs/research/
09-kakao-naver-feature-audit.md), and Naver has named/shareable favorites
folders (Dec 2022). Both are pure product engineering, not dependent on
Belize-specific data the way most of this project's remaining gaps are.

A short code grants access to a location share or saved-place list. Shared
lists use a separate owner token for edits and deletion. The creating app
stores the token and shares only the read code. Older lists remain readable.

A location share's expiry is sliding, not fixed: every position update
pushes expires_at forward by TTL again, so an actively-shared location
stays valid indefinitely in practice (matching the *spirit* of Kakao's
newest version), while one nobody's updating anymore (app closed, forgot
to stop sharing) cleans itself up on its own rather than a leaked code
staying valid forever — a real privacy consideration a fixed-forever code
would have. See scripts/cleanup_expired_shares.sh for the actual
row-deletion side of this (queries here just filter expired rows out;
something still has to eventually DELETE them).

Shared lists (place folders) have no scheduled expiry. The owner stops
sharing by deleting the list with the owner token.

Profiles (added 2026-09-15, see docs/research/14-naver-kakao-profile-
systems.md) are the one exception to "no accounts" above — the first
feature in this app needing real identity rather than a device-local
preference or a shareable code. Deliberately NOT a Naver/Kakao-style
account system. Two sign-in methods, both optional per profile row:

- Sign in with Apple, built first, keyed by Apple's own stable per-app
  user identifier (the identity token's `sub` claim) — this service
  never sees or stores the user's real Apple ID email. Needs the paid
  Apple Developer Program membership to actually enable the capability,
  which turned out to be a real blocker (a genuine recurring cost, see
  Locked Decision 3 in docs/PLAN.md) before a single real sign-in ever
  completed — the code stays fully in place for whenever that membership
  exists, it just isn't the only option anymore.
- Email + password (added the same day, once the above blocker showed
  up) — this app's own first-party account system, not a third-party
  login, so it doesn't trigger App Store Review Guideline 4.8's "must
  also offer Sign in with Apple" rule at all (that rule only applies to
  third-party/social logins — Google, Facebook, etc. — not an app's own
  email/password system). No email-verification or password-reset flow
  yet — both would need an email-sending service this project doesn't
  have; a deliberate, dev-stage-appropriate gap, not an oversight.

Either method ends the same way: mint an opaque session token (same
"random bearer secret" trust pattern as every other table here —
location_shares' code, a hazard report's delete_token) and use that for
every request after, rather than re-verifying a password/JWT on every
single API call. A profile is keyed by its own internal `id`, not by
either auth method directly, specifically so both can coexist in the
schema without a rework.
"""

import hashlib
from html import escape
from ipaddress import ip_address, ip_network
import json
import os
import re
import secrets
import string
import time
from datetime import datetime, timedelta, timezone
from typing import Literal

import bcrypt
import jwt
import psycopg2
import psycopg2.errors
import psycopg2.extras
from urllib.parse import quote
import requests
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field, field_validator
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app_config import DEFAULTS as CONFIG_DEFAULTS, AppConfig
from weather_proxy import WeatherProxy, WeatherUnavailable

DB_HOST = os.environ.get("DB_HOST", "postgis")
DB_NAME = os.environ.get("DB_NAME", "belize")
DB_USER = os.environ.get("DB_USER", "belize")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "devpass123")
PRODUCTION = os.environ.get("BELIZEMAP_ENVIRONMENT", "development").strip().lower() == "production"
SUPPORT_EMAIL = os.environ.get("BELIZEMAP_SUPPORT_EMAIL", "").strip()
GOVERNING_JURISDICTION = os.environ.get("BELIZEMAP_GOVERNING_JURISDICTION", "").strip()
LEGAL_INFO_READY = bool(
    re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", SUPPORT_EMAIL)
    and GOVERNING_JURISDICTION
)

TTL = timedelta(hours=6)
CODE_LENGTH = 6
# Uppercase + digits only, no lowercase — codes need to be readable and
# nameable out loud/by hand ("share code Bravo-Two-Four...") without
# ambiguity, the same reasoning most short-code systems (confirmation
# codes, gift cards) use.
CODE_ALPHABET = string.ascii_uppercase + string.digits

app = FastAPI(title="Belize Map — Location Sharing")
weather_proxy = WeatherProxy.from_environment()

# --- Deployment settings (see deploy/README.md) ---------------------------------------
# CORS: the mobile app is not a browser and the /admin console is served by this same
# service (same origin), so production needs NO cross-origin access at all. Dev keeps "*"
# for convenience (the web-preview and ad-hoc browser tools); set CORS_ORIGINS to a
# comma-separated allow-list, or to an empty string for none, in a real deployment.
def parse_cors_origins(value: str) -> list[str]:
    """Comma-separated allow-list -> list; empty/whitespace -> [] (no cross-origin access)."""
    return [o.strip() for o in value.split(",") if o.strip()]


CORS_ORIGINS = parse_cors_origins(os.environ.get("CORS_ORIGINS", "*"))
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])

# Reverse-proxy trust: behind Caddy every request's TCP peer is the proxy, so without this the
# rate limiter (keyed on the client address) would put ALL users in one bucket. Only when the
# peer is a trusted proxy do we believe its X-Forwarded-For — and then only its LAST entry (the
# one the proxy itself appended), never a client-supplied earlier one. Default: trust nobody
# (local dev has no proxy). In production set TRUSTED_PROXIES to the proxy's address/subnet
# host or "*" (safe only because the port is bound to loopback / the internal docker network).
TRUSTED_PROXIES = [h.strip() for h in os.environ.get("TRUSTED_PROXIES", "").split(",") if h.strip()]
TRUSTED_PROXY_NETWORKS = [ip_network(value, strict=False) for value in TRUSTED_PROXIES if value != "*"]


def trusted_proxy(peer: str) -> bool:
    try:
        address = ip_address(peer)
    except ValueError:
        return False
    return "*" in TRUSTED_PROXIES or any(address in network for network in TRUSTED_PROXY_NETWORKS)


class ForwardedForMiddleware:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket") and TRUSTED_PROXIES:
            peer = (scope.get("client") or ("", 0))[0]
            if trusted_proxy(peer):
                forwarded = dict(scope["headers"]).get(b"x-forwarded-for")
                if forwarded:
                    real = forwarded.decode("latin-1").split(",")[-1].strip()
                    try:
                        scope = {**scope, "client": (str(ip_address(real)), 0)}
                    except ValueError:
                        pass
        await self.inner(scope, receive, send)


app.add_middleware(ForwardedForMiddleware)


# Rate limiting, keyed by client IP — this service has no accounts, so a
# share code or delete token is the only thing gating a write, and with no
# limiter at all any of these endpoints could be spammed freely (fill the
# hazards table, brute-force a delete_token, etc.). In-memory storage
# (slowapi's default) is fine at this scale: one process, no need for a
# shared Redis-backed counter across replicas. Per-route limits below are
# grouped by how the endpoint is actually used, not a single blanket
# number — a location share's PUT/GET are polled every few seconds during
# active use and need real headroom, while a hazard report or POI
# correction is a deliberate, occasional user action and doesn't.
limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

MUTATE_LIMIT = "10/minute"  # creating/deleting a share, list, hazard report, correction
POLL_LIMIT = "30/minute"  # reading/updating an active location share or list
STATIC_LIMIT = "20/minute"  # ferry/dive-site/border-crossing content, fetched ~once per session
AUTH_LIMIT = "5/minute"  # sign-up/log-in/Apple sign-in attempts — tighter than a plain mutation specifically to slow down password-guessing against /auth/login
VERIFY_LIMIT = "5/minute"  # code-verify/resend attempts — same reasoning as AUTH_LIMIT, applied to guessing a 6-digit code instead of a password


def get_conn():
    return psycopg2.connect(host=DB_HOST, dbname=DB_NAME, user=DB_USER, password=DB_PASSWORD)


def generate_code() -> str:
    # secrets.choice, not random.choice — this code is the entire access
    # model for a share/list (no accounts), so it needs to be
    # unguessable, not just well-distributed. random's Mersenne Twister
    # is a fine PRNG for simulations; it's not a cryptographic one, and
    # its output is predictable if an attacker ever recovers its internal
    # state. secrets wraps the OS's own CSPRNG instead.
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


class CreateShareBody(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    label: str | None = Field(default=None, max_length=80)
    access: Literal["owner-token"]


class UpdateShareBody(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


def share_owner_digest(x_share_owner_token: str | None = Header(default=None)) -> str:
    if not x_share_owner_token or not re.fullmatch(r"[A-Za-z0-9_-]{43}", x_share_owner_token):
        raise HTTPException(403, "Share owner access is required")
    return hashlib.sha256(x_share_owner_token.encode("ascii")).hexdigest()


def require_share_owner(cur, code: str, owner_digest: str, now: datetime) -> None:
    cur.execute(
        "SELECT owner_token_hash FROM location_shares WHERE code=%s AND expires_at > %s FOR UPDATE",
        (code, now),
    )
    row = cur.fetchone()
    if row is None:
        raise HTTPException(404, "Share not found or expired")
    if not row[0] or not secrets.compare_digest(row[0], owner_digest):
        raise HTTPException(403, "Share owner access is required")


@app.post("/shares/owned")
@app.post("/shares")
@limiter.shared_limit(MUTATE_LIMIT, scope="create_location_share")
def create_share(request: Request, response: Response, body: CreateShareBody):
    now = datetime.now(timezone.utc)
    expires_at = now + TTL
    code = generate_code()
    owner_token = secrets.token_urlsafe(32)
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO location_shares (code, lat, lon, label, updated_at, expires_at, owner_token_hash) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s)",
                (code, body.lat, body.lon, body.label, now, expires_at, share_owner_digest(owner_token)),
            )
        response.headers["Cache-Control"] = "no-store"
        return {"code": code, "expiresAt": expires_at.isoformat(), "ownerToken": owner_token}
    except psycopg2.errors.UniqueViolation:
        # CODE_LENGTH=6 over a 36-character alphabet is ~2.2 billion
        # combinations — a genuine collision at hobby scale is remote
        # enough to just surface as a clear, retriable error rather than
        # adding retry-loop complexity for it.
        raise HTTPException(500, "Code collision, please try again") from None
    finally:
        conn.close()


@app.put("/shares/{code}")
@limiter.limit(POLL_LIMIT)
def update_share(request: Request, code: str, body: UpdateShareBody, owner_digest: str = Depends(share_owner_digest)):
    now = datetime.now(timezone.utc)
    expires_at = now + TTL
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            require_share_owner(cur, code, owner_digest, now)
            cur.execute(
                "UPDATE location_shares SET lat=%s, lon=%s, updated_at=%s, expires_at=%s "
                "WHERE code=%s AND expires_at > %s",
                (body.lat, body.lon, now, expires_at, code, now),
            )
            if cur.rowcount == 0:
                raise HTTPException(404, "Share not found or expired")
        return {"expiresAt": expires_at.isoformat()}
    finally:
        conn.close()


@app.get("/shares/{code}")
@limiter.limit(POLL_LIMIT)
def get_share(request: Request, response: Response, code: str):
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT lat, lon, label, updated_at, expires_at FROM location_shares "
                "WHERE code=%s AND expires_at > %s",
                (code, now),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Share not found or expired")
        response.headers["Cache-Control"] = "no-store"
        return {
            "lat": row["lat"],
            "lon": row["lon"],
            "label": row["label"],
            "updatedAt": row["updated_at"].isoformat(),
            "expiresAt": row["expires_at"].isoformat(),
        }
    finally:
        conn.close()


@app.delete("/shares/{code}")
@limiter.limit(MUTATE_LIMIT)
def delete_share(request: Request, code: str, owner_digest: str = Depends(share_owner_digest)):
    """The explicit "stop sharing" action — deletes immediately rather
    than waiting for expiry, since the whole point is the sharer's own
    control over when it ends."""
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            require_share_owner(cur, code, owner_digest, datetime.now(timezone.utc))
            cur.execute("DELETE FROM location_shares WHERE code=%s", (code,))
        return {"ok": True}
    finally:
        conn.close()


class ListPlace(BaseModel):
    id: str = Field(max_length=200)
    name: str = Field(max_length=200)
    subtitle: str = Field(max_length=200)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


# Caps how many places one shared list can hold — a Kakao/Naver-style saved
# list is a human-curated handful of favorites, not a bulk data channel;
# without a cap, one request could otherwise insert an arbitrarily large
# places_json blob.
MAX_LIST_PLACES = 200


class UpdateListBody(BaseModel):
    label: str = Field(max_length=80)
    places: list[ListPlace] = Field(max_length=MAX_LIST_PLACES)


class CreateListBody(UpdateListBody):
    access: Literal["owner-token"]


def list_owner_digest(x_list_owner_token: str | None = Header(default=None)) -> str:
    if not x_list_owner_token or len(x_list_owner_token) != 43 or not x_list_owner_token.isascii():
        raise HTTPException(403, "List owner access is required")
    return hashlib.sha256(x_list_owner_token.encode("ascii")).hexdigest()


def require_list_owner(cur, code: str, owner_digest: str) -> None:
    cur.execute("SELECT owner_token_hash FROM shared_lists WHERE code=%s FOR UPDATE", (code,))
    row = cur.fetchone()
    if row is None:
        raise HTTPException(404, "List not found")
    if not row[0] or not secrets.compare_digest(row[0], owner_digest):
        raise HTTPException(403, "List owner access is required")


@app.post("/lists")
@limiter.limit(MUTATE_LIMIT)
def create_list(request: Request, response: Response, body: CreateListBody):
    code = generate_code()
    owner_token = secrets.token_urlsafe(32)
    owner_digest = list_owner_digest(owner_token)
    now = datetime.now(timezone.utc)
    places_json = json.dumps([p.model_dump() for p in body.places])
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO shared_lists (code, label, places_json, updated_at, owner_token_hash) VALUES (%s, %s, %s, %s, %s)",
                (code, body.label, places_json, now, owner_digest),
            )
        response.headers["Cache-Control"] = "no-store"
        return {"code": code, "ownerToken": owner_token}
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(500, "Code collision, please try again") from None
    finally:
        conn.close()


@app.put("/lists/{code}")
@limiter.limit(POLL_LIMIT)
def update_list(request: Request, code: str, body: UpdateListBody, owner_digest: str = Depends(list_owner_digest)):
    """The owner's device calls this whenever the list's contents change
    locally — a viewer polling GET /lists/{code} then sees the update,
    matching Naver's own "shared lists stay live" behavior (Dec 2022)."""
    now = datetime.now(timezone.utc)
    places_json = json.dumps([p.model_dump() for p in body.places])
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            require_list_owner(cur, code, owner_digest)
            cur.execute(
                "UPDATE shared_lists SET label=%s, places_json=%s, updated_at=%s WHERE code=%s",
                (body.label, places_json, now, code),
            )
        return {"ok": True}
    finally:
        conn.close()


@app.get("/lists/{code}")
@limiter.limit(POLL_LIMIT)
def get_list(request: Request, response: Response, code: str):
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT label, places_json, updated_at FROM shared_lists WHERE code=%s", (code,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "List not found")
            response.headers["Cache-Control"] = "no-store"
        return {
            "label": row["label"],
            "places": json.loads(row["places_json"]),
            "updatedAt": row["updated_at"].isoformat(),
        }
    finally:
        conn.close()


@app.delete("/lists/{code}")
@limiter.limit(MUTATE_LIMIT)
def delete_list(request: Request, code: str, owner_digest: str = Depends(list_owner_digest)):
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            require_list_owner(cur, code, owner_digest)
            cur.execute("DELETE FROM shared_lists WHERE code=%s", (code,))
        return {"ok": True}
    finally:
        conn.close()


# A basic, deliberately small first line of defense against obviously
# abusive/spam free text in a hazard report's `note` field — added
# 2026-09-16 for App Store Guideline 1.2's "filter objectionable content
# before posting" requirement (see docs/research/15-belize-legal-
# compliance-audit.md and sharing/README.md's own follow-up for the full
# Kakao/Naver/Tmap comparison this was scaled down from). Not attempting
# Kakao-grade fake-review/profanity detection — a static substring
# blocklist covers the realistic abuse surface for this app's real scale
# (a handful of reports a day, not thousands), and anything subtler than
# this is exactly what the new report_count/review_hazard_reports.py flow
# right below exists to catch after the fact instead.
BLOCKED_NOTE_SUBSTRINGS = (
    "fuck", "shit", "asshole", "bitch", "cunt", "nigger", "faggot",
    "http://", "https://", "www.",
)


def contains_blocked_content(text: str) -> bool:
    lowered = text.lower()
    return any(term in lowered for term in BLOCKED_NOTE_SUBSTRINGS)


class ReportHazardBody(BaseModel):
    # Not constrained to a fixed enum on purpose — HAZARD_TYPE_TTL below
    # already falls back to a plain default for any type it doesn't
    # recognize, a deliberate extensibility choice; max_length just caps
    # abuse (a garbage 10KB string), not the set of valid values.
    type: str = Field(max_length=30)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    note: str | None = Field(default=None, max_length=140)

    @field_validator("note")
    @classmethod
    def note_must_not_contain_blocked_content(cls, v: str | None) -> str | None:
        if v and contains_blocked_content(v):
            raise ValueError("That note can't be posted — remove any links or inappropriate language")
        return v


# Per-type default lifetime — a checkpoint or crash is usually gone within a
# few hours, while a real flood/washout tends to stay impassable much
# longer (per docs/research/10-remaining-feature-gaps.md's own note on this).
# Anything not in this map falls back to a plain 6h default (HAZARD_TTL).
HAZARD_TTL = timedelta(hours=6)
HAZARD_TYPE_TTL: dict[str, timedelta] = {
    "flooding": timedelta(hours=24),
    "washout": timedelta(hours=48),
    "checkpoint": timedelta(hours=4),
    "crash": timedelta(hours=3),
    "hazard": timedelta(hours=6),
}
# Every "still here" confirmation pushes expiry forward by this much (capped
# at MAX_HAZARD_AGE from the original report) — same sliding-TTL idea as
# location_shares, applied to community reinforcement instead of a single
# owner's own activity.
CONFIRM_BUMP = timedelta(hours=3)
MAX_HAZARD_AGE = timedelta(days=3)


def generate_delete_token() -> str:
    # Longer and full-alphabet unlike the 6-char share/list codes — this is
    # a bearer secret meant to be copied by the app, never read aloud by a
    # person, so there's no benefit to a short/unambiguous alphabet here.
    # secrets.choice, not random.choice — see generate_code's own comment;
    # this one matters even more, since it's the only thing gating who can
    # delete someone else's hazard report.
    return "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(24))


@app.post("/hazards")
@limiter.limit(MUTATE_LIMIT)
def report_hazard(request: Request, body: ReportHazardBody):
    now = datetime.now(timezone.utc)
    ttl = HAZARD_TYPE_TTL.get(body.type, HAZARD_TTL)
    expires_at = now + ttl
    delete_token = generate_delete_token()
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO hazard_reports (type, lat, lon, note, delete_token, reported_at, expires_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
                (body.type, body.lat, body.lon, body.note, delete_token, now, expires_at),
            )
            new_id = cur.fetchone()[0]
        return {"id": new_id, "deleteToken": delete_token, "expiresAt": expires_at.isoformat()}
    finally:
        conn.close()


# Belize's own bounding box is roughly 1deg lat x 1.5deg lon (see
# backend/martin-config.yaml's table bounds) — 10deg a side is already
# ~10x that in each direction, generously covering "zoomed all the way out
# to look at the whole country" with room to spare, while still rejecting
# a query for an unbounded/planet-scale box (each degree of bbox width is
# real work for the DB: a wider box means a full-table range scan instead
# of one that only touches nearby rows).
MAX_BBOX_SPAN_DEG = 10.0


@app.get("/hazards")
@limiter.limit(POLL_LIMIT)
def list_hazards(
    request: Request,
    min_lat: float = Query(ge=-90, le=90),
    max_lat: float = Query(ge=-90, le=90),
    min_lon: float = Query(ge=-180, le=180),
    max_lon: float = Query(ge=-180, le=180),
):
    """Bbox query, same shape as the mobile client already computes for
    offline-pack downloads (mapRef.getBounds()) — no PostGIS geography type
    needed at this scale, a plain lat/lon range is exact enough for a bbox
    filter and keeps this service's schema as simple as location_shares'."""
    if min_lat > max_lat or min_lon > max_lon:
        raise HTTPException(400, "min must not exceed max")
    if (max_lat - min_lat) > MAX_BBOX_SPAN_DEG or (max_lon - min_lon) > MAX_BBOX_SPAN_DEG:
        raise HTTPException(400, f"bbox span must not exceed {MAX_BBOX_SPAN_DEG} degrees per side")
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT id, type, lat, lon, note, confirm_count, reported_at, expires_at "
                "FROM hazard_reports "
                "WHERE expires_at > %s AND lat BETWEEN %s AND %s AND lon BETWEEN %s AND %s "
                "ORDER BY reported_at DESC",
                (now, min_lat, max_lat, min_lon, max_lon),
            )
            rows = cur.fetchall()
        return {
            "hazards": [
                {
                    "id": r["id"],
                    "type": r["type"],
                    "lat": r["lat"],
                    "lon": r["lon"],
                    "note": r["note"],
                    "confirmCount": r["confirm_count"],
                    "reportedAt": r["reported_at"].isoformat(),
                    "expiresAt": r["expires_at"].isoformat(),
                }
                for r in rows
            ]
        }
    finally:
        conn.close()


@app.post("/hazards/{hazard_id}/confirm")
@limiter.limit(MUTATE_LIMIT)
def confirm_hazard(request: Request, hazard_id: int):
    """"Still here" — any other user can confirm a report is still valid,
    which both bumps its expiry forward (capped at MAX_HAZARD_AGE from the
    original report, so a confirmed-forever report can't outlive that cap)
    and increments confirm_count for future ranking/trust use."""
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            # RETURNING avoids a second round-trip to read back the very
            # value the UPDATE just computed.
            cur.execute(
                "UPDATE hazard_reports SET "
                "expires_at = LEAST(reported_at + %s, GREATEST(expires_at, %s) + %s), "
                "confirm_count = confirm_count + 1 "
                "WHERE id = %s AND expires_at > %s "
                "RETURNING expires_at",
                (MAX_HAZARD_AGE, now, CONFIRM_BUMP, hazard_id, now),
            )
            row = cur.fetchone()
            if row is None:
                raise HTTPException(404, "Report not found or expired")
            expires_at = row[0]
        return {"expiresAt": expires_at.isoformat()}
    finally:
        conn.close()


@app.delete("/hazards/{hazard_id}")
@limiter.limit(MUTATE_LIMIT)
def delete_hazard(request: Request, hazard_id: int, delete_token: str = Query(min_length=24, max_length=24)):
    """The reporter's own retract action — requires the delete_token only
    they received back from report_hazard, same bearer-secret trust model
    as everything else in this service."""
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "DELETE FROM hazard_reports WHERE id = %s AND delete_token = %s",
                (hazard_id, delete_token),
            )
            if cur.rowcount == 0:
                raise HTTPException(404, "Report not found or wrong token")
        return {"ok": True}
    finally:
        conn.close()


# Fixed, small reason set — no free-text "why are you reporting this"
# field, deliberately: this is a lightweight flag for a human to look at,
# not a legal complaint (see sharing/README.md's own follow-up for why
# that's the right scale here, versus Kakao/Naver's ID-verified
# rights-infringement pipeline for map reviews). Anyone can report — no
# account, no delete_token needed, same as confirm_hazard below; reporting
# someone else's report isn't a privileged action the way retracting your
# own is.
HazardReportReason = Literal["not_here", "spam", "duplicate", "inappropriate"]


class ReportHazardIssueBody(BaseModel):
    reason: HazardReportReason


@app.post("/hazards/{hazard_id}/report")
@limiter.limit(MUTATE_LIMIT)
def report_hazard_issue(request: Request, hazard_id: int, body: ReportHazardIssueBody):
    """App Store Guideline 1.2's "mechanism to report offensive content"
    for this app's one always-live, unmoderated UGC surface (hazard
    reports post immediately — unlike poi_corrections, which never go
    live without a human approving first). Bumps report_count and
    overwrites last_report_reason; never auto-hides or auto-deletes
    anything — scripts/review_hazard_reports.py is where a human (you, at
    this scale) actually acts on it, same "queue, not auto-mutation"
    philosophy as review_poi_corrections.py."""
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE hazard_reports SET report_count = report_count + 1, last_report_reason = %s "
                "WHERE id = %s AND expires_at > %s",
                (body.reason, hazard_id, datetime.now(timezone.utc)),
            )
            if cur.rowcount == 0:
                raise HTTPException(404, "Report not found or expired")
        return {"ok": True}
    finally:
        conn.close()


# An unset token disables access to the moderation queues and actions.
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "")


def require_admin(x_admin_token: str | None = Header(default=None)) -> None:
    if not ADMIN_TOKEN or not x_admin_token or not secrets.compare_digest(x_admin_token, ADMIN_TOKEN):
        raise HTTPException(401, "Missing or invalid admin token")


class SubmitCorrectionBody(BaseModel):
    poi_id: str = Field(max_length=200)
    poi_name: str = Field(max_length=200)
    # Literal, not a plain str — unlike a hazard report's `type` (which
    # deliberately tolerates unknown values via a fallback default), the
    # mobile client's own CorrectionField union (src/poi-corrections/api.ts)
    # is exactly these four values with no extensibility fallback, so
    # rejecting anything else here is the correct behavior, not just
    # incidental hardening.
    field: Literal["name", "category", "closed", "hours", "other"]
    current_value: str | None = Field(default=None, max_length=200)
    suggested_value: str | None = Field(default=None, max_length=200)
    note: str | None = Field(default=None, max_length=200)


@app.post("/poi-corrections")
@limiter.limit(MUTATE_LIMIT)
def submit_correction(request: Request, body: SubmitCorrectionBody):
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO poi_corrections (poi_id, poi_name, field, current_value, suggested_value, note, submitted_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
                (body.poi_id, body.poi_name, body.field, body.current_value, body.suggested_value, body.note, now),
            )
            new_id = cur.fetchone()[0]
        return {"id": new_id}
    finally:
        conn.close()


@app.get("/poi-corrections")
@limiter.limit(POLL_LIMIT)
def list_corrections(
    request: Request, response: Response, status: Literal["pending", "approved", "rejected"] = "pending",
    _admin: None = Depends(require_admin),
):
    response.headers["Cache-Control"] = "no-store"
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT id, poi_id, poi_name, field, current_value, suggested_value, note, status, submitted_at "
                "FROM poi_corrections WHERE status = %s ORDER BY submitted_at ASC",
                (status,),
            )
            rows = cur.fetchall()
        return {
            "corrections": [
                {
                    "id": r["id"],
                    "poiId": r["poi_id"],
                    "poiName": r["poi_name"],
                    "field": r["field"],
                    "currentValue": r["current_value"],
                    "suggestedValue": r["suggested_value"],
                    "note": r["note"],
                    "status": r["status"],
                    "submittedAt": r["submitted_at"].isoformat(),
                }
                for r in rows
            ]
        }
    finally:
        conn.close()


# --- Local moderation page (added 2026-09-16) ---------------------------
#
# scripts/review_poi_corrections.py and scripts/review_hazard_reports.py
# were deliberately CLI-only when those two flows were first built,
# specifically because this service has no auth system and wide-open CORS
# (see this file's own top-of-file comment) — fine for a mobile client
# that only ever submits/reads, not fine for an unauthenticated "apply
# this edit"/"delete this row" action reachable from any browser. That
# reasoning still holds; what's different below is that these routes
# aren't unauthenticated — require_admin gates every mutation behind one
# shared secret, so exposing them is no more risky than /profile already
# being reachable with a valid session token. Both CLI scripts still work
# unmodified: this is an additional way to do the same moderation (a
# three-button web page instead of `docker exec` + remembering flags),
# not a replacement.
TYPESENSE_URL = os.environ.get("TYPESENSE_URL", "http://typesense:8108")
# Server-side (write) key: the dev default for local use; a real deployment sets its own and gives
# the *app* only a search-only scoped key (scripts/create_typesense_search_key.sh).
TYPESENSE_API_KEY = os.environ.get("TYPESENSE_API_KEY", "typesense_dev_local_only")

# Same set scripts/review_poi_corrections.py auto-applies to Typesense on
# approve. Duplicated rather than imported from one shared module — the
# two run in different processes (this app vs. a stdlib-only CLI script)
# and duplicating one small literal set is cheaper than wiring a shared
# import path between app/ and scripts/ for it.
AUTO_APPLIED_FIELDS = {"name", "category", "hours"}


@app.get("/admin")
@limiter.limit(STATIC_LIMIT)
def get_admin_page(request: Request):
    """The page itself is static HTML/JS with no secrets baked in — the
    reviewer enters the admin token to read queues and take action."""
    return read_html_data("admin.html")


# --- Remote app configuration (added 2026-10-12) -------------------------
#
# One typed document (app_config.py's AppConfig) in a single-row table: the
# mobile app fetches it on launch (GET /config, public — it carries no
# secrets and no URLs by design), and the /admin console edits it (PUT,
# admin-token gated). The table is created lazily here rather than by a
# separate scripts/create_*_table.sh like the older tables, since there is
# exactly one row and nothing to migrate. Defaults live in code, so an
# empty table (or a stored document missing newer fields) just means "use
# the defaults" — the app works the same with this table never written.
_config_table_ready = False


def _ensure_config_table(conn) -> None:
    global _config_table_ready
    if _config_table_ready:
        return
    with conn, conn.cursor() as cur:
        cur.execute(
            "CREATE TABLE IF NOT EXISTS app_config ("
            "id integer PRIMARY KEY CHECK (id = 1), "
            "config jsonb NOT NULL, "
            "updated_at timestamptz NOT NULL DEFAULT now())"
        )
    _config_table_ready = True


def _load_config() -> tuple[AppConfig, datetime | None]:
    conn = get_conn()
    try:
        _ensure_config_table(conn)
        with conn.cursor() as cur:
            cur.execute("SELECT config, updated_at FROM app_config WHERE id = 1")
            row = cur.fetchone()
    finally:
        conn.close()
    if not row:
        return CONFIG_DEFAULTS, None
    try:
        return AppConfig.model_validate(row[0]), row[1]
    except Exception:
        # A stored document that no longer validates (a field was removed
        # or tightened in code) must never take the app's config down.
        return CONFIG_DEFAULTS, row[1]


@app.get("/config")
@limiter.limit(STATIC_LIMIT)
def get_public_config(request: Request, response: Response):
    cfg, updated_at = _load_config()
    response.headers["Cache-Control"] = "public, max-age=60"
    return {
        "config": cfg.model_dump(),
        "updatedAt": updated_at.isoformat() if updated_at else None,
        "capabilities": weather_proxy.capabilities(),
    }


@app.get("/weather/{product}")
@limiter.shared_limit("16/minute", scope="weather")
def get_weather(
    request: Request,
    response: Response,
    product: Literal["forecast", "air-quality"],
    lat: float = Query(ge=15.75, le=18.6),
    # Allow one cell of rounding at either edge of the map bounds.
    lon: float = Query(ge=-89.37, le=-86.73),
):
    if not weather_proxy.available(product):
        raise HTTPException(404, "Weather product unavailable")
    try:
        payload = weather_proxy.fetch(product, lat, lon)
    except WeatherUnavailable:
        raise HTTPException(502, "Weather provider unavailable") from None
    response.headers["Cache-Control"] = "private, max-age=60"
    return payload


@app.get("/admin/config")
@limiter.limit(POLL_LIMIT)
def admin_get_config(request: Request, _admin: None = Depends(require_admin)):
    cfg, updated_at = _load_config()
    return {
        "config": cfg.model_dump(),
        "defaults": CONFIG_DEFAULTS.model_dump(),
        "schema": AppConfig.model_json_schema(),
        "updatedAt": updated_at.isoformat() if updated_at else None,
    }


@app.put("/admin/config")
@limiter.limit(MUTATE_LIMIT)
def admin_put_config(request: Request, body: AppConfig, _admin: None = Depends(require_admin)):
    """FastAPI validates `body` against AppConfig (bounds, enums, unknown
    keys forbidden) before this runs — an invalid document is a 422 and
    nothing is stored."""
    conn = get_conn()
    try:
        _ensure_config_table(conn)
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO app_config (id, config) VALUES (1, %s) "
                "ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()",
                (json.dumps(body.model_dump()),),
            )
        return {"ok": True}
    finally:
        conn.close()


@app.post("/admin/config/reset")
@limiter.limit(MUTATE_LIMIT)
def admin_reset_config(request: Request, _admin: None = Depends(require_admin)):
    conn = get_conn()
    try:
        _ensure_config_table(conn)
        with conn, conn.cursor() as cur:
            cur.execute("DELETE FROM app_config WHERE id = 1")
        return {"ok": True}
    finally:
        conn.close()


# --- Anonymous client error reports (added 2026-10-12) -------------------
#
# Off by default (the `errorReporting` console flag gates the app side). Own
# endpoint instead of a third-party SDK: no new data processor, no DSN, and
# the payload is deliberately minimal — an error scope + message + short
# stack, the app version/platform/language. NO location, user id, email,
# search text or other context (the app strips logError()'s `context` before
# sending), and no IP is stored. Rows are capped and pruned so a buggy or
# hostile client can't fill the database. See privacy_policy.html's
# "Diagnostics" paragraph and docs/research/15 §8.
_client_errors_ready = False
CLIENT_ERROR_MAX_ROWS = 5000
CLIENT_ERROR_PRUNE_TO = 4000


def _ensure_client_errors_table(conn) -> None:
    global _client_errors_ready
    if _client_errors_ready:
        return
    with conn, conn.cursor() as cur:
        cur.execute(
            "CREATE TABLE IF NOT EXISTS client_errors ("
            "id SERIAL PRIMARY KEY, "
            "received_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "scope TEXT NOT NULL, message TEXT NOT NULL, stack TEXT, "
            "app_version TEXT, platform TEXT, language TEXT)"
        )
    _client_errors_ready = True


class ClientErrorBody(BaseModel):
    scope: str = Field(max_length=60)
    message: str = Field(max_length=300)
    stack: str | None = Field(default=None, max_length=1500)
    appVersion: str | None = Field(default=None, max_length=20)
    platform: Literal["ios", "android"] | None = None
    language: Literal["en", "es"] | None = None


@app.post("/client-errors", status_code=204)
@limiter.limit("10/minute")
def submit_client_error(request: Request, body: ClientErrorBody):
    conn = get_conn()
    try:
        _ensure_client_errors_table(conn)
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO client_errors (scope, message, stack, app_version, platform, language) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (body.scope, body.message, body.stack, body.appVersion, body.platform, body.language),
            )
            cur.execute("SELECT count(*) FROM client_errors")
            if cur.fetchone()[0] > CLIENT_ERROR_MAX_ROWS:
                cur.execute(
                    "DELETE FROM client_errors WHERE id NOT IN "
                    "(SELECT id FROM client_errors ORDER BY id DESC LIMIT %s)",
                    (CLIENT_ERROR_PRUNE_TO,),
                )
    finally:
        conn.close()


@app.get("/admin/client-errors")
@limiter.limit(POLL_LIMIT)
def admin_list_client_errors(request: Request, _admin: None = Depends(require_admin)):
    conn = get_conn()
    try:
        _ensure_client_errors_table(conn)
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT scope, message, platform, language, app_version, count(*) AS n, max(received_at) AS last_seen, "
                "(array_agg(stack ORDER BY id DESC))[1] AS stack "
                "FROM client_errors GROUP BY scope, message, platform, language, app_version "
                "ORDER BY max(received_at) DESC LIMIT 100"
            )
            rows = cur.fetchall()
        return {
            "errors": [
                {
                    "scope": r["scope"],
                    "message": r["message"],
                    "platform": r["platform"],
                    "language": r["language"],
                    "appVersion": r["app_version"],
                    "count": r["n"],
                    "lastSeen": r["last_seen"].isoformat(),
                    "stack": r["stack"],
                }
                for r in rows
            ]
        }
    finally:
        conn.close()


@app.delete("/admin/client-errors")
@limiter.limit(MUTATE_LIMIT)
def admin_clear_client_errors(request: Request, _admin: None = Depends(require_admin)):
    conn = get_conn()
    try:
        _ensure_client_errors_table(conn)
        with conn, conn.cursor() as cur:
            cur.execute("DELETE FROM client_errors")
        return {"ok": True}
    finally:
        conn.close()


# --- Optional cloud text-to-speech proxy (added 2026-10-12) --------------
#
# The default navigation voice is the phone's own TTS (free, instant,
# offline). This endpoint backs the *optional* "cloud" engine selectable in
# the /admin console: it forwards a short instruction to an OpenAI-compatible
# /audio/speech endpoint — OpenRouter, or a self-hosted gateway such as
# OmniRoute — so the API key lives only here, never in the app bundle. Locked
# down on purpose: disabled unless the console selects the cloud engine AND
# TTS_API_KEY is set; the model comes from the stored config (the client can't
# choose one); text is capped; rate-limited; and the app falls back to the
# device voice on any failure. OpenRouter's TTS models are paid (no free TTS
# tier was found) — see docs/research/16-next-features-2026-10.md.
TTS_API_KEY = os.environ.get("TTS_API_KEY", "")
TTS_BASE_URL = os.environ.get("TTS_BASE_URL", "https://openrouter.ai/api/v1").rstrip("/")
TTS_VOICE = os.environ.get("TTS_VOICE", "alloy")


class TtsBody(BaseModel):
    text: str = Field(min_length=1, max_length=300)


@app.post("/tts")
@limiter.limit("30/minute")
def cloud_tts(request: Request, body: TtsBody):
    cfg, _ = _load_config()
    if cfg.voice.engine != "cloud":
        raise HTTPException(404, "Cloud voice is not enabled")
    if not TTS_API_KEY:
        raise HTTPException(503, "Cloud voice is not configured on the server")
    try:
        upstream = requests.post(
            f"{TTS_BASE_URL}/audio/speech",
            headers={"Authorization": f"Bearer {TTS_API_KEY}"},
            json={"model": cfg.voice.cloudModel, "input": body.text, "voice": TTS_VOICE, "response_format": "mp3"},
            timeout=10,
        )
    except requests.RequestException:
        raise HTTPException(502, "Voice provider unreachable")
    if upstream.status_code != 200 or not upstream.content:
        raise HTTPException(502, "Voice provider error")
    if len(upstream.content) > 1_000_000:
        raise HTTPException(502, "Voice provider returned an unexpectedly large response")
    return Response(content=upstream.content, media_type="audio/mpeg")


@app.get("/admin/hazard-reports")
@limiter.limit(POLL_LIMIT)
def admin_list_hazard_reports(request: Request, _admin: None = Depends(require_admin)):
    """Same query as scripts/review_hazard_reports.py's own cmd_list: every
    non-expired report with report_count > 0, worst-first."""
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT id, type, lat, lon, note, report_count, last_report_reason, reported_at, expires_at "
                "FROM hazard_reports WHERE report_count > 0 AND expires_at > now() "
                "ORDER BY report_count DESC, reported_at ASC"
            )
            rows = cur.fetchall()
        return {
            "reports": [
                {
                    "id": r["id"],
                    "type": r["type"],
                    "lat": r["lat"],
                    "lon": r["lon"],
                    "note": r["note"],
                    "reportCount": r["report_count"],
                    "lastReportReason": r["last_report_reason"],
                    "reportedAt": r["reported_at"].isoformat(),
                    "expiresAt": r["expires_at"].isoformat(),
                }
                for r in rows
            ]
        }
    finally:
        conn.close()


@app.post("/admin/hazard-reports/{hazard_id}/dismiss")
@limiter.limit(MUTATE_LIMIT)
def admin_dismiss_hazard_report(request: Request, hazard_id: int, _admin: None = Depends(require_admin)):
    """Same as scripts/review_hazard_reports.py's cmd_dismiss — clears the
    flag(s) on a report you looked at and decided was fine; the report
    itself stays live, untouched otherwise."""
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE hazard_reports SET report_count = 0, last_report_reason = NULL WHERE id = %s",
                (hazard_id,),
            )
            if cur.rowcount == 0:
                raise HTTPException(404, "Report not found")
        return {"ok": True}
    finally:
        conn.close()


@app.delete("/admin/hazard-reports/{hazard_id}")
@limiter.limit(MUTATE_LIMIT)
def admin_remove_hazard_report(request: Request, hazard_id: int, _admin: None = Depends(require_admin)):
    """Same as scripts/review_hazard_reports.py's cmd_remove — hard-delete,
    the admin equivalent of the reporter's own retract action."""
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("DELETE FROM hazard_reports WHERE id = %s", (hazard_id,))
            if cur.rowcount == 0:
                raise HTTPException(404, "Report not found")
        return {"ok": True}
    finally:
        conn.close()


@app.post("/admin/poi-corrections/{correction_id}/approve")
@limiter.limit(MUTATE_LIMIT)
def admin_approve_correction(request: Request, correction_id: int, _admin: None = Depends(require_admin)):
    """Same behavior as scripts/review_poi_corrections.py's cmd_approve:
    'name'/'category' corrections patch Typesense automatically and are
    marked approved; every other field is marked reviewed WITHOUT
    auto-deleting or auto-editing anything — removing a POI outright is a
    bigger, less reversible action than this endpoint takes lightly, so it
    comes back as a manualAction string for the operator to run themselves
    if they read it and agree."""
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            # Serializes approvals with staging replay and the alias switch.
            cur.execute("SELECT pg_advisory_xact_lock(64420001)")
            cur.execute("SELECT * FROM poi_corrections WHERE id = %s FOR UPDATE", (correction_id,))
            row = cur.fetchone()
        if not row:
            raise HTTPException(404, "Correction not found")
        if row["status"] != "pending":
            raise HTTPException(409, f"Correction is already {row['status']}")

        manual_action = None
        if row["field"] in AUTO_APPLIED_FIELDS:
            try:
                headers = {"X-TYPESENSE-API-KEY": TYPESENSE_API_KEY}
                alias = requests.get(f"{TYPESENSE_URL}/aliases/pois_live", headers=headers, timeout=5)
                if alias.status_code != 404:
                    alias.raise_for_status()
                collection = "pois" if alias.status_code == 404 else "pois_live"
                resp = requests.patch(
                    f"{TYPESENSE_URL}/collections/{collection}/documents/{quote(row['poi_id'], safe='')}",
                    json={row["field"]: row["suggested_value"]},
                    headers=headers,
                    timeout=5,
                )
                resp.raise_for_status()
            except requests.RequestException as e:
                raise HTTPException(502, f"Typesense patch failed — not marking approved: {e}")
        else:
            manual_action = (
                f"'{row['field']}' reports don't auto-apply — if you agree the POI should go, delete it "
                f"directly: curl -X DELETE {TYPESENSE_URL}/collections/pois/documents/{row['poi_id']} "
                f"-H \"X-TYPESENSE-API-KEY: $TYPESENSE_API_KEY\""
            )

        with conn, conn.cursor() as cur2:
            cur2.execute(
                "UPDATE poi_corrections SET status='approved', reviewed_at=now() WHERE id=%s",
                (correction_id,),
            )
        return {"ok": True, "manualAction": manual_action}
    finally:
        conn.close()


@app.post("/admin/poi-corrections/{correction_id}/reject")
@limiter.limit(MUTATE_LIMIT)
def admin_reject_correction(request: Request, correction_id: int, _admin: None = Depends(require_admin)):
    """Same as scripts/review_poi_corrections.py's cmd_reject."""
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE poi_corrections SET status='rejected', reviewed_at=now() WHERE id=%s AND status='pending'",
                (correction_id,),
            )
            if cur.rowcount == 0:
                raise HTTPException(404, "No pending correction with that id")
        return {"ok": True}
    finally:
        conn.close()


APPLE_ISSUER = "https://appleid.apple.com"
APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys"
# The app's real bundle id (confirmed via `xcrun simctl listapps` against
# the running Simulator) — Sign in with Apple's identity token sets `aud`
# to this, and rejecting anything else is what stops a token minted for a
# *different* app from being replayed against this service.
APPLE_BUNDLE_ID = os.environ.get("APPLE_BUNDLE_ID", "org.reactjs.native.example.BelizeMap")
# Apple rotates its signing keys infrequently — refetching on every sign-in
# would be one avoidable outbound request per login for keys that are, in
# practice, stable for days at a time. A process-local cache with a plain
# TTL (no need for anything fancier — this service is one process, same
# reasoning as the in-memory rate limiter above) keeps that cost near zero
# while still picking up a real rotation within a day.
APPLE_KEYS_CACHE_TTL = timedelta(hours=24)
_apple_keys_cache: dict | None = None
_apple_keys_fetched_at: datetime | None = None


def get_apple_public_keys() -> dict:
    global _apple_keys_cache, _apple_keys_fetched_at
    now = datetime.now(timezone.utc)
    if _apple_keys_cache is None or _apple_keys_fetched_at is None or now - _apple_keys_fetched_at > APPLE_KEYS_CACHE_TTL:
        resp = requests.get(APPLE_KEYS_URL, timeout=10)
        resp.raise_for_status()
        _apple_keys_cache = {key["kid"]: key for key in resp.json()["keys"]}
        _apple_keys_fetched_at = now
    return _apple_keys_cache


def verify_apple_identity_token(identity_token: str) -> str:
    """Verifies a Sign in with Apple identity token against Apple's own
    published public keys and returns the stable per-app user id (the
    `sub` claim) — the only thing this service uses to identify a user,
    never the token's (optional, and possibly-relayed) email claim.
    Raises HTTPException(401) for anything that doesn't check out: wrong
    signature, wrong audience/issuer, or expired — deliberately not more
    specific than that in the response, so a malformed/forged token can't
    be used to probe which specific check it failed."""
    try:
        unverified_header = jwt.get_unverified_header(identity_token)
        kid = unverified_header.get("kid")
        keys = get_apple_public_keys()
        jwk = keys.get(kid)
        if jwk is None:
            # A real rotation could plausibly land here — refresh once
            # before giving up, rather than forcing every currently-signed-
            # in user to wait out the full cache TTL after a key rotation.
            global _apple_keys_cache
            _apple_keys_cache = None
            keys = get_apple_public_keys()
            jwk = keys.get(kid)
        if jwk is None:
            raise HTTPException(401, "Invalid identity token")
        public_key = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(jwk))
        claims = jwt.decode(
            identity_token,
            key=public_key,
            algorithms=["RS256"],
            audience=APPLE_BUNDLE_ID,
            issuer=APPLE_ISSUER,
        )
        return claims["sub"]
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(401, "Invalid identity token") from None


def generate_session_token() -> str:
    # Same reasoning as generate_delete_token above — a bearer secret the
    # app stores and replays, never something a person reads/types, so
    # secrets.token_urlsafe's full alphabet (not the 6-char share/list
    # code's constrained one) is the right tool.
    return secrets.token_urlsafe(32)


def generate_profile_id() -> str:
    # A profile's own internal id, independent of whichever auth method(s)
    # it ends up with — see create_profiles_table.sh's own header comment
    # for why this isn't apple_user_id or email directly.
    return secrets.token_urlsafe(16)


# bcrypt only ever looks at the first 72 bytes of its input — anything
# beyond that is silently ignored, which would let two different long
# passwords that happen to share a 72-byte prefix hash identically. Reject
# upfront rather than accept a false sense of security.
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 72

# Bump this (and the effective date at the top of sharing/data/privacy_
# policy.html and sharing/data/terms_of_service.html) whenever either
# document changes in a way that should prompt existing users to
# re-confirm — recorded per-profile in profiles.terms_version alongside
# terms_accepted_at, evidence-ready per the Electronic Transactions Act's
# own logic (see docs/research/15-belize-legal-compliance-audit.md §3.2):
# proving *which* version of the agreement someone accepted, not just
# that they tapped something at some point. No re-confirmation flow
# exists yet for existing users when this changes — a real gap, but out
# of scope for the first version of this (nothing has ever needed it,
# since this constant has never changed before now).
TERMS_VERSION = "2026-09-16"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def get_current_profile_id(authorization: str | None = Header(default=None)) -> str:
    """FastAPI dependency: resolves a request's `Authorization: Bearer
    <sessionToken>` header to the profile id it belongs to, or raises 401.
    Every profile-mutating endpoint below depends on this rather than
    trusting an id the client could otherwise just pass in the body —
    the session token is the only thing that proves who's asking.

    Joins through to profiles and requires deleted_at IS NULL rather than
    just checking profile_sessions on its own — today that's provably
    redundant (delete_profile deletes every session for a profile in the
    exact same transaction that sets deleted_at, so a session row for a
    soft-deleted profile can never exist once that transaction commits),
    but it turns "a valid session can never belong to a deleted profile"
    from a fact that happens to be true because nothing else currently
    violates it into one Postgres itself enforces on every call."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing or malformed Authorization header")
    token = authorization.removeprefix("Bearer ")
    conn = get_conn()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT profile_sessions.profile_id FROM profile_sessions "
                "JOIN profiles ON profiles.id = profile_sessions.profile_id "
                "WHERE profile_sessions.token = %s AND profiles.deleted_at IS NULL",
                (token,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(401, "Invalid or signed-out session")
            return row[0]
    finally:
        conn.close()


# A small, fixed set of Belize-themed emoji avatars rather than an uploaded
# photo — see docs/research/14-naver-kakao-profile-systems.md's own
# conclusion (start at lightweight identity, not Naver/Kakao's years-deep
# reviewer economy) and mobile/README.md's Profile section for the full
# reasoning. Enforced server-side (not just in the mobile UI's picker) so
# PUT /profile can't be used to stash an arbitrary string in this field.
AVATAR_EMOJI_CHOICES = ["🧭", "🐢", "🦜", "🦞", "🐬", "🌴", "🏝️", "⛵", "🦋", "🐆"]
DEFAULT_AVATAR_EMOJI = AVATAR_EMOJI_CHOICES[0]


def generate_default_nickname() -> str:
    # A friendly, anonymous-by-default starting nickname — matches this
    # app not asking for a real name anywhere else either (Sign in with
    # Apple's own `name` claim is deliberately never requested, see the
    # AppleSignInBody/sign-in flow below). Purely cosmetic collisions
    # between two users both landing on "Explorer 4821" are fine — this is
    # a display nickname, not an identifier.
    return f"Explorer {secrets.randbelow(9000) + 1000}"


# Email verification (added 2026-09-15, same day as email/password itself)
# — a 6-digit code, not a clickable link: this app has no hosted web page
# to land a link on and no deep-linking set up, so a code the user reads
# from their inbox and types back into the app is the simpler fit, not
# just the more common one.
EMAIL_VERIFICATION_TTL = timedelta(minutes=15)
# Caps guesses against a 6-digit code (1,000,000 possibilities) within its
# own lifetime — VERIFY_LIMIT's 5/minute already slows this a lot, but a
# per-code attempt cap is a second, independent backstop that survives
# even if someone found a way around the per-IP rate limit (a botnet, a
# rotating proxy) — the code becomes unusable after this many wrong
# guesses regardless of where the requests came from.
MAX_VERIFY_ATTEMPTS = 5

# A second, independent budget on top of MAX_VERIFY_ATTEMPTS — researched
# from a production reference (the reference system's own magic-link/code system, see
# mobile/README.md's Profile section) rather than invented from scratch.
# MAX_VERIFY_ATTEMPTS alone has a real hole: request a fresh code (which
# resets the per-code counter) and the previous wrong guesses are forgotten
# — repeat indefinitely and the per-code cap never actually stops anything.
# This tracks wrong guesses *cumulatively per email*, in a rolling window
# that only the wall clock resets, independent of how many codes were
# issued or resent within it — closing that hole at the root rather than
# tightening the per-code number further (which wouldn't help; the hole is
# that resetting is possible at all, not that 5 is too generous).
EMAIL_CODE_ATTEMPT_WINDOW = timedelta(minutes=15)
EMAIL_CODE_ATTEMPT_BUDGET = 10

# Caps how many times *one* code can be resent (emailed again unchanged)
# and enforces a cooldown between resends — independent of, and checked
# before, MAX_VERIFY_ATTEMPTS/EMAIL_CODE_ATTEMPT_BUDGET above. See
# issue_verification_code's own comment for why a resend reuses the
# existing code rather than minting a new one.
MAX_CODE_SENDS = 5
CODE_RESEND_COOLDOWN = timedelta(seconds=30)

# Resend (https://resend.com) — chosen after checking current free-tier
# options: 3,000 emails/month, permanently free (not a trial), a plain
# HTTP API needing no new Python dependency (requests, already added for
# Apple's JWKS fetch, is enough). Real caveat, confirmed before assuming
# it: without verifying your own domain with Resend, its shared
# onboarding@resend.dev sender can only deliver to the email address the
# Resend account itself signed up with — not to arbitrary real users. Fine
# for dev/testing (this project's current stated scope for the whole
# profile feature); real delivery to real users needs that domain
# verification step later, done in your own Resend account, not something
# committable to this repo.
RESEND_API_KEY = os.environ.get("RESEND_API_KEY")
RESEND_FROM_EMAIL = os.environ.get("RESEND_FROM_EMAIL", "").strip()


def generate_verification_code() -> str:
    # secrets.randbelow, not random — this code is a real (if short-lived)
    # access credential, same reasoning as every other secrets.choice/
    # token_urlsafe use in this file. Zero-padded to 6 digits — a code
    # like "004821" is exactly as valid as "984821", both equally likely.
    return f"{secrets.randbelow(1_000_000):06d}"


def send_verification_email(to_email: str, code: str) -> None:
    """Raise on a failed send so the caller's transaction can be retried."""
    if not RESEND_API_KEY and not PRODUCTION:
        print(f"[dev-fallback] email verification code for {to_email}: {code}")
        return
    sender = RESEND_FROM_EMAIL or ("onboarding@resend.dev" if not PRODUCTION else "")
    if not RESEND_API_KEY or not sender or (PRODUCTION and "@resend.dev" in sender.lower()):
        raise HTTPException(503, "Email verification is temporarily unavailable")
    try:
        resp = requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {RESEND_API_KEY}", "Content-Type": "application/json"},
            json={
                "from": sender,
                "to": [to_email],
                "subject": "Your Belize Map verification code",
                "text": f"Your verification code is {code}. It expires in 15 minutes.",
            },
            timeout=10,
            allow_redirects=False,
        )
        if not 200 <= resp.status_code < 300:
            raise HTTPException(503, "Could not send the verification email. Try again later.")
    except requests.RequestException:
        raise HTTPException(503, "Could not send the verification email. Try again later.") from None


def issue_verification_code(cur, profile_id: str, email: str) -> None:
    """Generates a genuinely fresh code — new value, attempts and
    send_count both reset — replacing any previous pending code for this
    profile. Used for a signup's very first code, and for a resend when
    the previous code had already expired (or never existed). Takes an
    open cursor rather than its own connection so callers can do this as
    part of their own transaction.

    Deliberately NOT used for resending a code that's still valid — see
    resend_verification, which reuses the existing code instead of calling
    this. Rotating the code on every resend (an earlier version of this
    function did exactly that) quietly resets `attempts` too, letting a
    resend-then-retry loop bypass MAX_VERIFY_ATTEMPTS as many times as
    resends are allowed.

    window_started_at/window_attempts are deliberately left untouched here
    (not listed in the ON CONFLICT SET) — seeing EMAIL_CODE_ATTEMPT_BUDGET's
    own comment for why that cumulative counter is scoped to wall-clock
    time, not to any one code's lifecycle: resetting it on every fresh
    code would reopen the exact hole that counter exists to close."""
    code = generate_verification_code()
    now = datetime.now(timezone.utc)
    expires_at = now + EMAIL_VERIFICATION_TTL
    cur.execute(
        "INSERT INTO email_verification_codes (profile_id, code, expires_at, attempts, send_count, last_sent_at) "
        "VALUES (%s, %s, %s, 0, 1, %s) "
        "ON CONFLICT (profile_id) DO UPDATE SET "
        "code = EXCLUDED.code, expires_at = EXCLUDED.expires_at, attempts = 0, "
        "send_count = 1, last_sent_at = EXCLUDED.last_sent_at",
        (profile_id, code, expires_at, now),
    )
    send_verification_email(email, code)


# Shared by SignupBody's field_validator below and sign_in_with_apple's own
# manual check (added 2026-09-16, see docs/research/15-belize-legal-
# compliance-audit.md's own action item #1) — the two paths that create a
# brand-new profile. LoginBody deliberately has no such field: a returning
# user already accepted at signup, nothing new to confirm. One shared
# message string, not a shared function: a Pydantic field_validator must
# raise ValueError for Pydantic to turn it into a clean 422, while
# sign_in_with_apple's manual, later check (see its own comment for why it
# can't run at the Pydantic-body level) needs an HTTPException instead —
# raising ValueError directly inside a route function would surface as an
# unhandled 500, not a controlled 422.
TERMS_NOT_ACCEPTED_MESSAGE = "You must accept the Terms of Service and Privacy Policy to create an account"


class AppleSignInBody(BaseModel):
    identity_token: str = Field(alias="identityToken", max_length=4096)
    # Deliberately NOT validated here the way SignupBody's own field below
    # is — unlike /auth/signup, which always creates a brand-new account,
    # this same request body serves both a first-ever sign-in (needs to
    # have accepted) and a returning user's routine sign-in (already
    # accepted once; nothing to re-confirm, same reasoning as LoginBody).
    # Pydantic validates before sign_in_with_apple ever runs, before it's
    # known which case this is — an unconditional check here would
    # wrongly reject a returning user's sign-in for not re-checking a
    # box they already checked. sign_in_with_apple itself checks this
    # field manually, only on the branch that actually creates a profile.
    terms_accepted: bool = Field(alias="termsAccepted")

    class Config:
        populate_by_name = True


class SignupBody(BaseModel):
    email: EmailStr
    password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    terms_accepted: bool = Field(alias="termsAccepted")

    class Config:
        populate_by_name = True

    @field_validator("terms_accepted")
    @classmethod
    def _validate_terms_accepted(cls, v: bool) -> bool:
        # Every /auth/signup call creates a brand-new account (a returning
        # user calls /auth/login instead, which has no such field at all)
        # — unlike AppleSignInBody, there's no "might be a returning user"
        # ambiguity here, so this can safely run unconditionally at the
        # Pydantic-body level.
        if not v:
            raise ValueError(TERMS_NOT_ACCEPTED_MESSAGE)
        return v


class LoginBody(BaseModel):
    email: EmailStr
    # Deliberately not re-enforcing PASSWORD_MIN_LENGTH here — a stored
    # hash was always created under that rule, so a too-short guess just
    # fails the hash comparison below like any other wrong password would.
    # Re-validating length here would only leak, via a 422 vs. 401
    # difference, that the *format* was wrong before even checking the
    # database — a smaller signal than a real login oracle, but free to
    # avoid by just not adding the check.
    password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


def _row_to_profile_response(row) -> dict:
    return {
        "nickname": row["nickname"],
        "avatarEmoji": row["avatar_emoji"],
        "memberSince": row["created_at"].isoformat(),
        "emailVerified": row["email_verified"],
    }


@app.post("/auth/signup")
@limiter.limit(AUTH_LIMIT)
def sign_up(request: Request, body: SignupBody):
    """Creates a new email/password profile — this app's own first-party
    account system, added 2026-09-15 specifically so profiles work without
    the Apple Developer Program's paid membership Sign in with Apple
    turned out to require (see mobile/README.md's Profile section). Not a
    replacement for Sign in with Apple below, which stays fully working
    for whenever that membership exists — just no longer the only way in.

    body.terms_accepted must already be true by the time this runs (see
    SignupBody's own field_validator) — recorded here as terms_accepted_at/
    terms_version rather than just trusted-and-discarded, since it's the
    actual moment (added 2026-09-16) this app has a real electronic
    agreement with the user at all — see docs/research/15-belize-legal-
    compliance-audit.md §3.2 for why "the app validated it electronically"
    was never the real gap; "the app never showed any terms to agree to
    in the first place" was."""
    require_legal_info()
    email = body.email.lower()
    now = datetime.now(timezone.utc)
    profile_id = generate_profile_id()
    conn = get_conn()
    try:
        with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "INSERT INTO profiles (id, email, password_hash, email_verified, nickname, avatar_emoji, "
                "created_at, updated_at, terms_accepted_at, terms_version) "
                "VALUES (%s, %s, %s, FALSE, %s, %s, %s, %s, %s, %s) "
                "RETURNING nickname, avatar_emoji, created_at, email_verified",
                (
                    profile_id,
                    email,
                    hash_password(body.password),
                    generate_default_nickname(),
                    DEFAULT_AVATAR_EMOJI,
                    now,
                    now,
                    now,
                    TERMS_VERSION,
                ),
            )
            row = cur.fetchone()
            token = generate_session_token()
            cur.execute(
                "INSERT INTO profile_sessions (token, profile_id, created_at) VALUES (%s, %s, %s)",
                (token, profile_id, now),
            )
            issue_verification_code(cur, profile_id, email)
        return {"sessionToken": token, "profile": _row_to_profile_response(row)}
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(409, "An account with that email already exists") from None
    finally:
        conn.close()


@app.post("/auth/login")
@limiter.limit(AUTH_LIMIT)
def log_in(request: Request, body: LoginBody):
    email = body.email.lower()
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT id, password_hash, nickname, avatar_emoji, created_at, email_verified FROM profiles WHERE email = %s",
                (email,),
            )
            row = cur.fetchone()
        # The exact same failure for "no such email" and "right email,
        # wrong password" — confirming which one it was would let an
        # attacker enumerate registered emails one guess at a time. A
        # profile that signed up via Apple only (password_hash is null)
        # correctly falls into this same generic rejection, not a crash.
        if not row or not row["password_hash"] or not verify_password(body.password, row["password_hash"]):
            raise HTTPException(401, "Incorrect email or password")
        now = datetime.now(timezone.utc)
        token = generate_session_token()
        with conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO profile_sessions (token, profile_id, created_at) VALUES (%s, %s, %s)",
                (token, row["id"], now),
            )
        return {"sessionToken": token, "profile": _row_to_profile_response(row)}
    finally:
        conn.close()


@app.post("/auth/apple")
@limiter.limit(AUTH_LIMIT)
def sign_in_with_apple(request: Request, body: AppleSignInBody):
    """Verifies the identity token Apple's own native Sign in with Apple
    flow returned to the client, then either finds the matching profile
    or creates one on the spot — there's no separate "create account"
    step; the first successful sign-in *is* account creation, same as the
    real Sign in with Apple UX everywhere else it's used.

    body.terms_accepted is only relevant on the account-creation branch
    below (an existing profile signing back in doesn't need to re-confirm
    anything — see AppleSignInBody's own comment) but the client sends it
    unconditionally, since it can't know in advance whether this
    particular sign-in will turn out to be a first-time one."""
    apple_user_id = verify_apple_identity_token(body.identity_token)
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT id, nickname, avatar_emoji, created_at, email_verified FROM profiles WHERE apple_user_id = %s",
                (apple_user_id,),
            )
            row = cur.fetchone()
            if row is None:
                # Only reached on a genuinely first-ever sign-in for this
                # Apple user id — exactly where this actually needs to be
                # checked (see AppleSignInBody's own comment for why it
                # can't run at the Pydantic-body level here). HTTPException,
                # not ValueError — this runs inside the route function
                # itself, not a Pydantic validator.
                if not body.terms_accepted:
                    raise HTTPException(422, TERMS_NOT_ACCEPTED_MESSAGE)
                require_legal_info()
                profile_id = generate_profile_id()
                cur.execute(
                    "INSERT INTO profiles (id, apple_user_id, nickname, avatar_emoji, created_at, updated_at, "
                    "terms_accepted_at, terms_version) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s) "
                    "RETURNING id, nickname, avatar_emoji, created_at, email_verified",
                    (profile_id, apple_user_id, generate_default_nickname(), DEFAULT_AVATAR_EMOJI, now, now, now, TERMS_VERSION),
                )
                row = cur.fetchone()
            token = generate_session_token()
            cur.execute(
                "INSERT INTO profile_sessions (token, profile_id, created_at) VALUES (%s, %s, %s)",
                (token, row["id"], now),
            )
        return {"sessionToken": token, "profile": _row_to_profile_response(row)}
    finally:
        conn.close()


@app.delete("/auth/session")
@limiter.limit(MUTATE_LIMIT)
def sign_out(request: Request, authorization: str | None = Header(default=None)):
    """Signs out *this device only* — deletes just the session token this
    request authenticated with, leaving any other signed-in device's
    session (and the profile itself) untouched. Deliberately tolerant of
    a missing/already-invalid token (signing out twice, or after the
    token already expired some other way, should never itself be an
    error) rather than depending on get_current_profile_id, which would
    401 on exactly the "already signed out" case this needs to handle
    gracefully."""
    if not authorization or not authorization.startswith("Bearer "):
        return {"ok": True}
    token = authorization.removeprefix("Bearer ")
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("DELETE FROM profile_sessions WHERE token = %s", (token,))
        return {"ok": True}
    finally:
        conn.close()


@app.get("/profile")
@limiter.limit(POLL_LIMIT)
def get_profile(request: Request, profile_id: str = Depends(get_current_profile_id)):
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            # deleted_at IS NULL closes a narrow race, not a currently-
            # reachable bug: get_current_profile_id already guarantees
            # profile_id belongs to a live profile at the moment IT ran,
            # but this query opens its own separate connection a moment
            # later — if a concurrent DELETE /profile for this same
            # profile commits in between, without this filter the row
            # would still be found (soft-delete never touches nickname/
            # avatar_emoji/created_at/email_verified) and this would
            # return a stale 200 instead of treating the account as gone.
            cur.execute(
                "SELECT nickname, avatar_emoji, created_at, email_verified FROM profiles "
                "WHERE id = %s AND deleted_at IS NULL",
                (profile_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Profile not found")
        return _row_to_profile_response(row)
    finally:
        conn.close()


class UpdateProfileBody(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=24)
    avatar_emoji: str | None = Field(default=None, alias="avatarEmoji")

    class Config:
        populate_by_name = True

    @field_validator("nickname")
    @classmethod
    def nickname_must_have_visible_content(cls, v: str | None) -> str | None:
        # min_length=1 alone still lets a nickname of pure whitespace
        # through (a single space passes it) — trim first, then re-check,
        # so this can't produce a nickname that displays as blank.
        if v is None:
            return v
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Nickname can't be blank")
        return trimmed


@app.put("/profile")
@limiter.limit(MUTATE_LIMIT)
def update_profile(request: Request, body: UpdateProfileBody, profile_id: str = Depends(get_current_profile_id)):
    if body.avatar_emoji is not None and body.avatar_emoji not in AVATAR_EMOJI_CHOICES:
        raise HTTPException(400, "Not a valid avatar choice")
    if body.nickname is None and body.avatar_emoji is None:
        raise HTTPException(400, "Nothing to update")
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            # AND deleted_at IS NULL — same narrow-race reasoning as
            # get_profile's own comment. Matters more here than there: an
            # UPDATE with no matching row (rather than a SELECT) would
            # otherwise silently succeed at editing a just-deleted
            # account's nickname/avatar and RETURNING nothing, which the
            # old code would then crash on (row.fetchone() is None,
            # row["nickname"] raises) instead of the clean 404 below.
            cur.execute(
                "UPDATE profiles SET "
                "nickname = COALESCE(%s, nickname), "
                "avatar_emoji = COALESCE(%s, avatar_emoji), "
                "updated_at = %s "
                "WHERE id = %s AND deleted_at IS NULL "
                "RETURNING nickname, avatar_emoji, created_at, email_verified",
                (body.nickname, body.avatar_emoji, now, profile_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Profile not found")
        return _row_to_profile_response(row)
    finally:
        conn.close()


@app.post("/auth/resend-verification")
@limiter.limit(VERIFY_LIMIT)
def resend_verification(request: Request, profile_id: str = Depends(get_current_profile_id)):
    conn = get_conn()
    try:
        with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            # AND deleted_at IS NULL — same narrow-race reasoning as
            # get_profile's own comment.
            cur.execute(
                "SELECT email, email_verified FROM profiles WHERE id = %s AND deleted_at IS NULL",
                (profile_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Profile not found")
            if not row["email"]:
                # An Apple-only profile has no email at all — nothing to
                # verify, so nothing to resend either.
                raise HTTPException(400, "This profile has no email to verify")
            if row["email_verified"]:
                # Not an error — the mobile UI only shows a resend button
                # while unverified, but a stale button tap (verified in the
                # meantime, e.g. from another device) shouldn't surface as
                # a failure.
                return {"ok": True}

            cur.execute(
                "SELECT code, expires_at, send_count, last_sent_at FROM email_verification_codes WHERE profile_id = %s",
                (profile_id,),
            )
            pending = cur.fetchone()
            now = datetime.now(timezone.utc)

            if pending and now <= pending["expires_at"]:
                # A still-valid code exists — resend that exact code
                # rather than minting a new one (see
                # issue_verification_code's own comment for why: rotating
                # it here would reset `attempts` too, letting a resend-
                # then-retry loop bypass MAX_VERIFY_ATTEMPTS indefinitely).
                # This resend gets its own, separate limits instead.
                if now - pending["last_sent_at"] < CODE_RESEND_COOLDOWN:
                    raise HTTPException(429, "Please wait a moment before requesting another code")
                if pending["send_count"] >= MAX_CODE_SENDS:
                    raise HTTPException(400, "Too many resend requests for this code — wait for it to expire, then request a new one")
                cur.execute(
                    "UPDATE email_verification_codes SET send_count = send_count + 1, last_sent_at = %s WHERE profile_id = %s",
                    (now, profile_id),
                )
                send_verification_email(row["email"], pending["code"])
            else:
                # No pending code, or the previous one genuinely expired —
                # a real fresh start (new code, reset per-code attempts and
                # send_count; the cumulative per-email window below is
                # untouched, on purpose, by issue_verification_code).
                issue_verification_code(cur, profile_id, row["email"])
        return {"ok": True}
    finally:
        conn.close()


class VerifyEmailBody(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


@app.post("/auth/verify-email")
@limiter.limit(VERIFY_LIMIT)
def verify_email(request: Request, body: VerifyEmailBody, profile_id: str = Depends(get_current_profile_id)):
    conn = get_conn()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT code, expires_at, attempts, window_started_at, window_attempts "
                "FROM email_verification_codes WHERE profile_id = %s",
                (profile_id,),
            )
            pending = cur.fetchone()
        if not pending:
            raise HTTPException(400, "No pending verification code — request a new one")

        now = datetime.now(timezone.utc)
        window_attempts = pending["window_attempts"]

        # The cumulative per-email budget is scoped to wall-clock time, not
        # to this one code — reset it (its own commit, before any of the
        # checks below that might raise) once the window has genuinely
        # elapsed, same "don't let a later raise roll this back" reasoning
        # as the wrong-code branch further down.
        if now - pending["window_started_at"] > EMAIL_CODE_ATTEMPT_WINDOW:
            window_attempts = 0
            with conn, conn.cursor() as cur:
                cur.execute(
                    "UPDATE email_verification_codes SET window_started_at = %s, window_attempts = 0 WHERE profile_id = %s",
                    (now, profile_id),
                )

        # Checked before the per-code cap below: this is the *outer*,
        # more restrictive budget (see EMAIL_CODE_ATTEMPT_BUDGET's own
        # comment) — once it's spent, a fresh code doesn't help, so the
        # message says so explicitly rather than the per-code message's
        # "request a new code," which would be true but useless advice here.
        if window_attempts >= EMAIL_CODE_ATTEMPT_BUDGET:
            raise HTTPException(400, "Too many incorrect attempts recently — wait a while before trying again")
        if pending["attempts"] >= MAX_VERIFY_ATTEMPTS:
            raise HTTPException(400, "Too many attempts — request a new code")
        if now > pending["expires_at"]:
            raise HTTPException(400, "That code expired — request a new one")
        if body.code != pending["code"]:
            # Committed in its own block, separate from the HTTPException
            # raised right after — raising *inside* a `with conn:` block
            # rolls the whole thing back, which would silently discard
            # these increments along with it. The success path below has
            # no such problem (nothing raises after its writes), but this
            # one does, so it gets the extra care.
            with conn, conn.cursor() as cur:
                cur.execute(
                    "UPDATE email_verification_codes SET attempts = attempts + 1, window_attempts = window_attempts + 1 "
                    "WHERE profile_id = %s",
                    (profile_id,),
                )
            raise HTTPException(400, "Incorrect code")
        with conn, conn.cursor() as cur:
            cur.execute("UPDATE profiles SET email_verified = TRUE WHERE id = %s", (profile_id,))
            cur.execute("DELETE FROM email_verification_codes WHERE profile_id = %s", (profile_id,))
        return {"ok": True}
    finally:
        conn.close()


@app.delete("/profile")
@limiter.limit(MUTATE_LIMIT)
def delete_profile(request: Request, profile_id: str = Depends(get_current_profile_id)):
    """Full account deletion — required by App Store Review Guideline
    5.1.1(v) since this app offers account creation, so it must also let
    a user delete that account from within the app, not just stop using
    it.

    A soft delete, not an immediate DELETE FROM profiles — researched from
    a production reference (the reference system's own withdraw()/UserPurgeScheduler, see
    mobile/README.md's Profile section) rather than invented from scratch,
    and kept even though Belize's own Data Protection Act, 2021 (Act No. 45
    of 2021) doesn't mandate any particular grace period — it only requires
    erasure "without undue delay" once data's no longer needed, with no
    numeric figure attached the way Korea's PIPA gives the reference system's own 30 days.
    Doing the same thing anyway, on its own merits: a short recovery window
    for an accidental or coerced deletion, before the data is actually gone
    for good (see scripts/purge_deleted_profiles.sh, the single place that
    grace-period length is defined — this endpoint doesn't need to know
    that number at all, only that deleted_at marks when the clock started).
    Everything below happens immediately and synchronously, in one
    transaction, so a "deleted" account is unreachable right away, not
    just eventually:
    - apple_user_id/email/password_hash all set NULL — see
      create_profiles_table.sh's own comment for why this alone (no
      reference-style tombstone email) is enough to free the email/Apple ID
      for a brand-new signup immediately, on Postgres.
    - deleted_at recorded, marking the row as soft-deleted (and starting
      its grace-period clock).
    - Every session for this profile deleted outright, not left for
      ON DELETE CASCADE to eventually clean up — the profile row itself
      isn't being deleted here, so cascade wouldn't fire at all; this signs
      the user out of every device in the same statement a hard delete used
      to get for free.
    - Any pending email_verification_codes row deleted too — an unverified
      account that gets deleted shouldn't leave a guessable code lying
      around against a profile_id that no longer has a real owner.

    The UPDATE's `WHERE ... AND deleted_at IS NULL` makes this idempotent —
    without it, two devices racing a near-simultaneous DELETE /profile for
    the same account (both still holding valid sessions the instant either
    request starts) could each run the UPDATE, with the second one
    silently overwriting deleted_at with a later timestamp and resetting
    scripts/purge_deleted_profiles.sh's grace-period clock. With the guard,
    a second call is a genuine no-op on the profiles row (still returns
    {"ok": True} — deleting an already-deleted account is never itself an
    error, same "no accidental error" reasoning as sign_out below), and
    updated_at is bumped alongside deleted_at, matching every other write
    to this table (see update_profile) instead of freezing at whatever it
    was before deletion."""
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE profiles SET apple_user_id = NULL, email = NULL, password_hash = NULL, "
                "deleted_at = %s, updated_at = %s "
                "WHERE id = %s AND deleted_at IS NULL",
                (now, now, profile_id),
            )
            cur.execute("DELETE FROM profile_sessions WHERE profile_id = %s", (profile_id,))
            cur.execute("DELETE FROM email_verification_codes WHERE profile_id = %s", (profile_id,))
        return {"ok": True}
    finally:
        conn.close()


DATA_DIR = os.environ.get("DATA_DIR", "/app/data")


def require_legal_info():
    if PRODUCTION and not LEGAL_INFO_READY:
        raise HTTPException(503, "BelizeMap release contact details are unavailable")


def read_json_data(filename: str):
    """Reads a curated, hand-maintained JSON file fresh on every request —
    see docs/research/12-ferry-dive-site-data-sourcing.md for why this is
    plain curated content, not a database: no API/feed exists anywhere for
    either dataset, so this project maintains its own, edited directly in
    sharing/data/*.json and re-read live (no rebuild needed, just restart
    the container) rather than modeled as mutable rows in Postgres."""
    path = os.path.join(DATA_DIR, filename)
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def read_html_data(filename: str) -> Response:
    """Same "curated file, re-read fresh on every request, no rebuild
    needed" pattern as read_json_data above, for the two legal documents
    (added 2026-09-16 per docs/research/15-belize-legal-compliance-audit.md)
    — plain hand-edited HTML rather than JSON, since these are meant to be
    read directly by a person in a browser, not consumed by the mobile
    client. Deliberately unauthenticated and served under STATIC_LIMIT: an
    App Store reviewer (or anyone else) needs to be able to open these
    with no account, matching Guideline 5.1.1(i)'s own requirement that a
    privacy policy be reachable without signing in."""
    require_legal_info()
    path = os.path.join(DATA_DIR, filename)
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    if filename == "terms_of_service.html":
        jurisdiction = (
            f"<h2>Governing law</h2><p>These terms are governed by the laws of {escape(GOVERNING_JURISDICTION)}, "
            "without regard to its conflict-of-laws principles.</p>"
            if GOVERNING_JURISDICTION else ""
        )
        text = text.replace("<!-- governing-law -->", jurisdiction)
    return Response(content=text, media_type="text/html")


@app.get("/ferry-routes")
@limiter.limit(STATIC_LIMIT)
def get_ferry_routes(request: Request):
    return read_json_data("ferry_routes.json")


@app.get("/dive-sites")
@limiter.limit(STATIC_LIMIT)
def get_dive_sites(request: Request):
    return read_json_data("dive_sites.json")


@app.get("/seasonal-highlights")
@limiter.limit(STATIC_LIMIT)
def get_seasonal_highlights(request: Request):
    return read_json_data("seasonal_highlights.json")


@app.get("/border-crossings")
@limiter.limit(STATIC_LIMIT)
def get_border_crossings(request: Request):
    return read_json_data("border_crossings.json")


@app.get("/privacy-policy")
@limiter.limit(STATIC_LIMIT)
def get_privacy_policy(request: Request):
    return read_html_data("privacy_policy.html")


@app.get("/terms-of-service")
@limiter.limit(STATIC_LIMIT)
def get_terms_of_service(request: Request):
    return read_html_data("terms_of_service.html")


@app.get("/support")
@limiter.limit(STATIC_LIMIT)
def get_support(request: Request):
    require_legal_info()
    details = f'<p>Email <a href="mailto:{quote(SUPPORT_EMAIL, safe="@")}">{escape(SUPPORT_EMAIL)}</a>.</p>' if LEGAL_INFO_READY else (
        "<p>Support contact details are unavailable in this build.</p>"
    )
    return Response(
        f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        f'<title>BelizeMap support</title><main><h1>BelizeMap support</h1>{details}</main></html>',
        media_type="text/html",
    )


@app.get("/health")
def health():
    # Deliberately not rate-limited — a health check should never be the
    # thing that starts failing under load.
    return {"ok": True}
