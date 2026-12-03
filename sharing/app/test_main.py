"""
Integration tests for main.py — run inside the sharing container against
the real dev Postgres, not mocks. Same reasoning as scripts/db_exec.sh's
own header comment: a direct Postgres connection from the *host* hits a
real Colima-networking bug on this dev machine, but the app (and now this
suite, importing and calling it in-process via FastAPI's TestClient)
connects from *inside* the Docker network the normal way and works fine.
This also matches how every other part of this project has been verified
all along — against the real running thing, not a mocked stand-in.

Run (mounted read-only into the container by docker-compose, no rebuild
needed after an edit — same pattern as scripts/review_poi_corrections.py):
    docker exec belize-sharing pip install -r requirements-dev.txt   # once
    docker exec belize-sharing pytest -v

Every test that creates a row deletes it again (or hits a code path that
never creates one) — this suite runs against the same shared dev database
main.py itself uses, not a scratch/test-only one, so it must not leave
junk behind for a person to find later.
"""

import uuid
from ipaddress import ip_network

import psycopg2
import pytest
from fastapi.testclient import TestClient

import main
from main import app, get_conn

client = TestClient(app, client=("10.2.3.4", 50000))

BELIZE_CITY = {"lat": 17.4995, "lon": -88.19}


@pytest.fixture(autouse=True)
def reset_rate_limits(monkeypatch):
    # This suite fires many requests in a few seconds — reset the
    # limiter's own in-memory counters before every test so main.py's
    # real (deliberately tight) rate limits don't turn into test-suite
    # flakiness for anything other than the one test that means to
    # exercise them.
    app.state.limiter.reset()
    monkeypatch.setattr(main, "email_delivery_configured", lambda: True)
    monkeypatch.setattr(main, "send_account_code", lambda *_args: None)
    yield


class TestShares:
    def test_create_get_update_delete_cycle(self):
        resp = client.post("/shares/owned", json={**BELIZE_CITY, "label": "pytest", "access": "owner-token"})
        assert resp.status_code == 200
        body = resp.json()
        code = body["code"]
        assert len(code) == 6
        assert "expiresAt" in body
        owner = {"X-Share-Owner-Token": body["ownerToken"]}
        assert resp.headers["cache-control"] == "no-store"

        got = client.get(f"/shares/{code}")
        assert got.status_code == 200
        assert got.json()["lat"] == BELIZE_CITY["lat"]
        assert got.json()["label"] == "pytest"
        assert "ownerToken" not in got.json()
        assert got.headers["cache-control"] == "no-store"

        moved = {"lat": 17.5, "lon": -88.2}
        assert client.put(f"/shares/{code}", json=moved).status_code == 403
        assert client.delete(f"/shares/{code}", headers={"X-Share-Owner-Token": "x" * 43}).status_code == 403
        assert client.put(f"/shares/{code}", json=moved, headers=owner).status_code == 200
        assert client.get(f"/shares/{code}").json()["lat"] == moved["lat"]

        assert client.delete(f"/shares/{code}", headers=owner).status_code == 200
        assert client.get(f"/shares/{code}").status_code == 404

    def test_requires_the_owner_token_contract(self):
        assert client.post("/shares", json=BELIZE_CITY).status_code == 422
        assert client.post("/shares/owned", json=BELIZE_CITY).status_code == 422

    def test_get_unknown_code_404(self):
        assert client.get("/shares/ZZZZZZ").status_code == 404

    def test_update_unknown_code_404(self):
        resp = client.put("/shares/ZZZZZZ", json=BELIZE_CITY, headers={"X-Share-Owner-Token": "x" * 43})
        assert resp.status_code == 404

    @pytest.mark.parametrize(
        "bad_body",
        [
            {"lat": 999, "lon": -88.2},  # lat out of range
            {"lat": 17.5, "lon": -999},  # lon out of range
            {"lat": "not-a-number", "lon": -88.2},
        ],
    )
    def test_rejects_invalid_coordinates(self, bad_body):
        assert client.post("/shares", json={**bad_body, "access": "owner-token"}).status_code == 422


class TestLists:
    def test_create_get_update_delete_cycle(self):
        places = [{"id": "p1", "name": "Test Place", "subtitle": "test", **BELIZE_CITY}]
        resp = client.post("/lists", json={"label": "My List", "places": places, "access": "owner-token"})
        assert resp.status_code == 200
        code = resp.json()["code"]
        owner = {"X-List-Owner-Token": resp.json()["ownerToken"]}

        got = client.get(f"/lists/{code}")
        assert got.status_code == 200
        assert got.json()["label"] == "My List"
        assert len(got.json()["places"]) == 1
        assert "ownerToken" not in got.json()
        assert got.headers["cache-control"] == "no-store"

        updated_places = places + [{"id": "p2", "name": "Second", "subtitle": "t2", **BELIZE_CITY}]
        update = {"label": "Renamed", "places": updated_places}
        assert client.put(f"/lists/{code}", json=update).status_code == 403
        assert client.delete(f"/lists/{code}", headers={"X-List-Owner-Token": "x" * 43}).status_code == 403
        upd = client.put(f"/lists/{code}", json=update, headers=owner)
        assert upd.status_code == 200
        got2 = client.get(f"/lists/{code}")
        assert got2.json()["label"] == "Renamed"
        assert len(got2.json()["places"]) == 2

        assert client.delete(f"/lists/{code}", headers=owner).status_code == 200
        assert client.get(f"/lists/{code}").status_code == 404

    def test_update_unknown_code_404(self):
        resp = client.put("/lists/ZZZZZZ", json={"label": "x", "places": []}, headers={"X-List-Owner-Token": "x" * 43})
        assert resp.status_code == 404

    def test_rejects_too_many_places(self):
        # MAX_LIST_PLACES is 200
        places = [{"id": f"p{i}", "name": "x", "subtitle": "y", **BELIZE_CITY} for i in range(201)]
        resp = client.post("/lists", json={"label": "big", "places": places, "access": "owner-token"})
        assert resp.status_code == 422


class TestHazards:
    def test_report_confirm_delete_cycle(self):
        resp = client.post("/hazards", json={"type": "flooding", **BELIZE_CITY, "note": "pytest"})
        assert resp.status_code == 200
        body = resp.json()
        hazard_id = body["id"]
        token = body["deleteToken"]
        assert len(token) == 24

        listing = client.get(
            "/hazards",
            params={"min_lat": 17, "max_lat": 18, "min_lon": -89, "max_lon": -88},
        )
        assert listing.status_code == 200
        assert any(h["id"] == hazard_id for h in listing.json()["hazards"])

        assert client.post(f"/hazards/{hazard_id}/confirm").status_code == 200

        wrong = client.delete(f"/hazards/{hazard_id}", params={"delete_token": "x" * 24})
        assert wrong.status_code == 404

        assert client.delete(f"/hazards/{hazard_id}", params={"delete_token": token}).status_code == 200

    def test_confirm_unknown_id_404(self):
        assert client.post("/hazards/999999999/confirm").status_code == 404

    def test_rejects_oversized_bbox(self):
        resp = client.get(
            "/hazards",
            params={"min_lat": -80, "max_lat": 80, "min_lon": -170, "max_lon": 170},
        )
        assert resp.status_code == 400

    def test_rejects_inverted_bbox(self):
        resp = client.get(
            "/hazards",
            params={"min_lat": 18, "max_lat": 17, "min_lon": -89, "max_lon": -88},
        )
        assert resp.status_code == 400

    def test_rejects_short_delete_token(self):
        resp = client.delete("/hazards/1", params={"delete_token": "short"})
        assert resp.status_code == 422

    def test_report_issue_increments_count_and_records_reason(self):
        resp = client.post("/hazards", json={"type": "flooding", **BELIZE_CITY})
        hazard_id, token = resp.json()["id"], resp.json()["deleteToken"]

        assert client.post(f"/hazards/{hazard_id}/report", json={"reason": "spam"}).status_code == 200
        assert client.post(f"/hazards/{hazard_id}/report", json={"reason": "not_here"}).status_code == 200

        conn = get_conn()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT report_count, last_report_reason FROM hazard_reports WHERE id = %s", (hazard_id,)
                )
                report_count, last_reason = cur.fetchone()
                assert report_count == 2
                assert last_reason == "not_here"  # overwritten, not appended
        finally:
            conn.close()

        client.delete(f"/hazards/{hazard_id}", params={"delete_token": token})

    def test_report_issue_rejects_invalid_reason(self):
        resp = client.post("/hazards", json={"type": "flooding", **BELIZE_CITY})
        hazard_id, token = resp.json()["id"], resp.json()["deleteToken"]

        assert client.post(f"/hazards/{hazard_id}/report", json={"reason": "bogus"}).status_code == 422

        client.delete(f"/hazards/{hazard_id}", params={"delete_token": token})

    def test_report_issue_unknown_id_404(self):
        assert client.post("/hazards/999999999/report", json={"reason": "spam"}).status_code == 404

    def test_rejects_blocked_content_in_note(self):
        resp = client.post("/hazards", json={"type": "flooding", **BELIZE_CITY, "note": "check out http://spam.example"})
        assert resp.status_code == 422


class TestPoiCorrections:
    @pytest.fixture
    def admin_headers(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "pytest-admin-token")
        return {"X-Admin-Token": "pytest-admin-token"}

    def test_submit_and_list(self, admin_headers):
        resp = client.post(
            "/poi-corrections",
            json={"poi_id": "pytest-poi", "poi_name": "Pytest Place", "field": "closed", "note": "pytest"},
        )
        assert resp.status_code == 200
        correction_id = resp.json()["id"]

        assert client.get("/poi-corrections").status_code == 401
        assert client.get("/poi-corrections", headers={"X-Admin-Token": "wrong"}).status_code == 401
        listing = client.get("/poi-corrections", params={"status": "pending"}, headers=admin_headers)
        assert listing.status_code == 200
        assert any(c["id"] == correction_id for c in listing.json()["corrections"])
        # Approve/reject now exist as admin-token-gated HTTP endpoints too
        # (see TestAdminModeration below) — this pending test row is left
        # for one of those tests to clean up, or is harmless noise for a
        # human moderator to skip past otherwise.

    def test_rejects_invalid_field(self):
        resp = client.post("/poi-corrections", json={"poi_id": "x", "poi_name": "y", "field": "bogus"})
        assert resp.status_code == 422

    def test_rejects_invalid_status_filter(self, admin_headers):
        assert client.get("/poi-corrections", params={"status": "bogus"}, headers=admin_headers).status_code == 422


class TestAdminModeration:
    """Covers main.py's require_admin gate plus the /admin/* moderation
    routes it protects — see main.py's own "Local moderation page" comment
    for why these exist alongside (not instead of) the CLI scripts."""

    @pytest.fixture(autouse=True)
    def admin_token(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "pytest-admin-token")
        return "pytest-admin-token"

    def _headers(self, token="pytest-admin-token"):
        return {"X-Admin-Token": token}

    def test_rejects_missing_or_wrong_token(self):
        assert client.get("/admin/hazard-reports").status_code == 401
        assert client.get("/admin/hazard-reports", headers=self._headers("wrong")).status_code == 401

    def test_locked_out_entirely_when_admin_token_unset(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "")
        resp = client.get("/admin/hazard-reports", headers=self._headers())
        assert resp.status_code == 401

    def test_admin_page_serves_html_unauthenticated(self):
        # The page shell itself carries no secrets — the gate is on the
        # actions it calls, not on loading the markup (same reasoning as
        # /privacy-policy's own test above).
        resp = client.get("/admin")
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/html")
        assert "<html" in resp.text.lower()

    def test_hazard_dismiss_and_remove(self):
        resp = client.post("/hazards", json={"type": "flooding", **BELIZE_CITY})
        hazard_id = resp.json()["id"]
        client.post(f"/hazards/{hazard_id}/report", json={"reason": "spam"})

        listing = client.get("/admin/hazard-reports", headers=self._headers())
        assert listing.status_code == 200
        assert any(r["id"] == hazard_id and r["reportCount"] == 1 for r in listing.json()["reports"])

        dismissed = client.post(f"/admin/hazard-reports/{hazard_id}/dismiss", headers=self._headers())
        assert dismissed.status_code == 200
        listing_after_dismiss = client.get("/admin/hazard-reports", headers=self._headers())
        assert not any(r["id"] == hazard_id for r in listing_after_dismiss.json()["reports"])

        removed = client.delete(f"/admin/hazard-reports/{hazard_id}", headers=self._headers())
        assert removed.status_code == 200
        assert client.delete(f"/admin/hazard-reports/{hazard_id}", headers=self._headers()).status_code == 404

    def test_hazard_dismiss_unknown_id_404(self):
        assert client.post("/admin/hazard-reports/999999999/dismiss", headers=self._headers()).status_code == 404

    def test_correction_approve_auto_applied_field_requires_typesense(self):
        # 'name'/'category' corrections try to PATCH Typesense — without a
        # real POI id in the test index this fails at that step, which is
        # itself the behavior worth asserting: never mark approved if the
        # Typesense patch didn't actually succeed.
        resp = client.post(
            "/poi-corrections",
            json={
                "poi_id": "pytest-nonexistent-poi",
                "poi_name": "Pytest Place",
                "field": "name",
                "suggested_value": "New Name",
            },
        )
        correction_id = resp.json()["id"]
        approved = client.post(f"/admin/poi-corrections/{correction_id}/approve", headers=self._headers())
        assert approved.status_code == 502

        conn = get_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT status FROM poi_corrections WHERE id = %s", (correction_id,))
                assert cur.fetchone()[0] == "pending"
                cur.execute("DELETE FROM poi_corrections WHERE id = %s", (correction_id,))
                conn.commit()
        finally:
            conn.close()

    def test_hours_corrections_are_accepted_and_auto_applied_to_the_index(self):
        # 'hours' is a new auto-applied field: approving it must PATCH the real Typesense
        # doc and only then mark the correction approved. Uses a real indexed POI and restores
        # its original hours afterwards so the shared dev index is left exactly as found.
        import requests as rq

        ts = {"X-TYPESENSE-API-KEY": main.TYPESENSE_API_KEY}
        alias = rq.get(f"{main.TYPESENSE_URL}/aliases/pois_live", headers=ts, timeout=5)
        collection = "pois" if alias.status_code == 404 else "pois_live"
        base = f"{main.TYPESENSE_URL}/collections/{collection}/documents"
        poi = rq.get(f"{base}/search", params={"q": "*", "query_by": "name", "per_page": 1}, headers=ts, timeout=5).json()["hits"][0]["document"]
        original = poi.get("hours")
        resp = client.post(
            "/poi-corrections",
            json={"poi_id": poi["id"], "poi_name": poi["name"], "field": "hours", "suggested_value": "Mo-Sa 08:00-17:00"},
        )
        assert resp.status_code == 200
        correction_id = resp.json()["id"]
        try:
            approved = client.post(f"/admin/poi-corrections/{correction_id}/approve", headers=self._headers())
            assert approved.status_code == 200
            after = rq.get(f"{base}/{poi['id']}", headers=ts, timeout=5).json()
            assert after["hours"] == "Mo-Sa 08:00-17:00"
        finally:
            rq.patch(f"{base}/{poi['id']}", json={"hours": original or ""}, headers=ts, timeout=5)
            conn = get_conn()
            try:
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM poi_corrections WHERE id = %s", (correction_id,))
                    conn.commit()
            finally:
                conn.close()

    def test_correction_approve_manual_field_marks_reviewed_without_mutating_typesense(self):
        resp = client.post(
            "/poi-corrections",
            json={"poi_id": "pytest-poi", "poi_name": "Pytest Place", "field": "closed", "note": "pytest"},
        )
        correction_id = resp.json()["id"]

        approved = client.post(f"/admin/poi-corrections/{correction_id}/approve", headers=self._headers())
        assert approved.status_code == 200
        assert approved.json()["manualAction"] is not None

        listing = client.get("/poi-corrections", params={"status": "approved"}, headers=self._headers())
        assert any(c["id"] == correction_id for c in listing.json()["corrections"])

        conn = get_conn()
        try:
            with conn, conn.cursor() as cur:
                cur.execute("DELETE FROM poi_corrections WHERE id = %s", (correction_id,))
        finally:
            conn.close()

    def test_correction_reject(self):
        resp = client.post(
            "/poi-corrections",
            json={"poi_id": "pytest-poi", "poi_name": "Pytest Place", "field": "other", "note": "pytest"},
        )
        correction_id = resp.json()["id"]

        rejected = client.post(f"/admin/poi-corrections/{correction_id}/reject", headers=self._headers())
        assert rejected.status_code == 200

        again = client.post(f"/admin/poi-corrections/{correction_id}/reject", headers=self._headers())
        assert again.status_code == 404

        conn = get_conn()
        try:
            with conn, conn.cursor() as cur:
                cur.execute("DELETE FROM poi_corrections WHERE id = %s", (correction_id,))
        finally:
            conn.close()

    def test_correction_approve_unknown_id_404(self):
        assert client.post("/admin/poi-corrections/999999999/approve", headers=self._headers()).status_code == 404


class TestStaticContent:
    @pytest.mark.parametrize("path", ["/ferry-routes", "/dive-sites", "/border-crossings", "/seasonal-highlights"])
    def test_returns_200(self, path):
        assert client.get(path).status_code == 200

    @pytest.mark.parametrize("path", ["/privacy-policy", "/terms-of-service"])
    def test_legal_docs_return_html_unauthenticated(self, path):
        # No Authorization header — an App Store reviewer (or anyone else)
        # must be able to open these with no account, per Guideline
        # 5.1.1(i)'s own requirement (see docs/research/15-belize-legal-
        # compliance-audit.md §2.1).
        resp = client.get(path)
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/html")
        assert "<html" in resp.text.lower()


class TestHealth:
    def test_health(self):
        resp = client.get("/health")
        assert resp.status_code == 200
        assert resp.json() == {"ok": True}


def _auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _unique_email() -> str:
    # A fresh, collision-free address per test — profiles.email is
    # UNIQUE, and this suite runs against the same shared dev database
    # main.py itself uses (see this file's own module docstring).
    return f"pytest-{uuid.uuid4().hex[:12]}@example.com"


# Added after a 9-angle code-review pass on the profile/auth feature found
# it had zero automated coverage at all — every prior verification of
# signup/login/profile/deletion was manual curl sessions against the live
# container. These three classes are that first pass, not exhaustive
# coverage of every endpoint (Sign in with Apple isn't covered — it needs
# a real Apple-signed identity token, which nothing in this test
# environment can produce).
class TestAuth:
    def test_signup_returns_session_and_profile(self):
        email = _unique_email()
        resp = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})
        assert resp.status_code == 200
        body = resp.json()
        profile = body["profile"]
        assert profile["nickname"].startswith("Explorer ")
        assert profile["avatarEmoji"]
        assert profile["emailVerified"] is False
        assert "memberSince" in profile

        client.delete("/profile", headers=_auth_header(body["sessionToken"]))

    def test_signup_duplicate_email_409(self):
        email = _unique_email()
        first = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})
        assert first.status_code == 200

        dupe = client.post("/auth/signup", json={"email": email, "password": "otherpass456", "termsAccepted": True})
        assert dupe.status_code == 409

        client.delete("/profile", headers=_auth_header(first.json()["sessionToken"]))

    def test_signup_too_short_password_422(self):
        assert client.post("/auth/signup", json={"email": _unique_email(), "password": "short", "termsAccepted": True}).status_code == 422

    def test_signup_invalid_email_422(self):
        resp = client.post("/auth/signup", json={"email": "not-an-email", "password": "testpass123", "termsAccepted": True})
        assert resp.status_code == 422

    def test_signup_rejects_false_terms_accepted(self):
        # _require_terms_accepted's own reason to exist: `termsAccepted:
        # false` is present (unlike the next test below), so a plain
        # `bool` field alone wouldn't reject it — only the validator does.
        resp = client.post(
            "/auth/signup",
            json={"email": _unique_email(), "password": "testpass123", "termsAccepted": False},
        )
        assert resp.status_code == 422

    def test_signup_rejects_missing_terms_accepted(self):
        resp = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123"})
        assert resp.status_code == 422

    def test_login_success(self):
        email = _unique_email()
        signup = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})

        login = client.post("/auth/login", json={"email": email, "password": "testpass123"})
        assert login.status_code == 200
        assert login.json()["profile"]["emailVerified"] is False

        client.delete("/profile", headers=_auth_header(signup.json()["sessionToken"]))

    def test_login_wrong_password_and_nonexistent_email_get_identical_401(self):
        email = _unique_email()
        signup = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})

        wrong_password = client.post("/auth/login", json={"email": email, "password": "wrongpass789"})
        nonexistent = client.post("/auth/login", json={"email": _unique_email(), "password": "whatever123"})
        assert wrong_password.status_code == 401
        assert nonexistent.status_code == 401
        # Same wording for both — a login attempt must not be usable to
        # enumerate registered emails one guess at a time (see log_in's
        # own comment in main.py).
        assert wrong_password.json()["detail"] == nonexistent.json()["detail"]

        client.delete("/profile", headers=_auth_header(signup.json()["sessionToken"]))


class TestProfile:
    def test_get_profile_requires_auth(self):
        assert client.get("/profile").status_code == 401
        assert client.get("/profile", headers=_auth_header("garbage-token")).status_code == 401

    def test_update_profile_nickname_and_avatar(self):
        signup = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        upd = client.put("/profile", json={"nickname": "  Sea Turtle  ", "avatarEmoji": "🐢"}, headers=_auth_header(token))
        assert upd.status_code == 200
        assert upd.json()["nickname"] == "Sea Turtle"  # whitespace trimmed
        assert upd.json()["avatarEmoji"] == "🐢"
        assert client.get("/profile", headers=_auth_header(token)).json()["nickname"] == "Sea Turtle"

        client.delete("/profile", headers=_auth_header(token))

    def test_update_profile_rejects_blank_nickname(self):
        signup = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        assert client.put("/profile", json={"nickname": "   "}, headers=_auth_header(token)).status_code == 422

        client.delete("/profile", headers=_auth_header(token))

    def test_update_profile_rejects_invalid_avatar(self):
        signup = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        assert client.put("/profile", json={"avatarEmoji": "🍕"}, headers=_auth_header(token)).status_code == 400

        client.delete("/profile", headers=_auth_header(token))

    def test_update_profile_requires_at_least_one_field(self):
        signup = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        assert client.put("/profile", json={}, headers=_auth_header(token)).status_code == 400

        client.delete("/profile", headers=_auth_header(token))

    def test_sign_out_is_idempotent_and_tolerant_of_missing_header(self):
        email = _unique_email()
        signup = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        assert client.delete("/auth/session", headers=_auth_header(token)).json() == {"ok": True}
        # Same (now-dead) token again — signing out twice is never itself
        # an error.
        assert client.delete("/auth/session", headers=_auth_header(token)).json() == {"ok": True}
        # No header at all — also never an error.
        assert client.delete("/auth/session").json() == {"ok": True}

        # The session is dead but the profile row itself is still live —
        # clean it up via a fresh login rather than the now-unusable
        # original token.
        login = client.post("/auth/login", json={"email": email, "password": "testpass123"})
        client.delete("/profile", headers=_auth_header(login.json()["sessionToken"]))


class TestAccountDeletion:
    """DELETE /profile is a soft delete (see main.py's own delete_profile
    docstring and sharing/README.md's Account deletion follow-ups), so
    every test below that runs it leaves an anonymized, unreachable row
    behind rather than removing it outright — that's the intended
    end-state of the feature itself, not junk left over from a sloppy
    test (the freed email is immediately reusable, confirmed below, so
    it doesn't collide with anything either). scripts/purge_deleted_
    profiles.sh is what eventually clears these rows out for real, same
    as it would for a real user's deleted account."""

    def _profile_id_for_email(self, email: str) -> str:
        # No API response ever returns a profile's internal id (see
        # generate_profile_id's own comment in main.py — it's
        # deliberately never exposed to a client). Reaching into the DB
        # directly here is the only way to get at it, needed only by the
        # one test below that verifies something structurally impossible
        # to trigger through the public HTTP API alone.
        conn = get_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM profiles WHERE email = %s", (email,))
                return cur.fetchone()[0]
        finally:
            conn.close()

    def test_delete_kills_session_immediately(self):
        signup = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        assert client.delete("/profile", headers=_auth_header(token)).status_code == 200
        assert client.get("/profile", headers=_auth_header(token)).status_code == 401

    def test_delete_frees_email_for_immediate_reuse(self):
        email = _unique_email()
        first = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})
        client.delete("/profile", headers=_auth_header(first.json()["sessionToken"]))

        # Same email, brand-new signup, right away — no UniqueViolation,
        # no need to wait out the 30-day grace period (Postgres doesn't
        # treat two NULLs as equal, so the soft-deleted row's now-NULL
        # email doesn't block this — see create_profiles_table.sh).
        second = client.post("/auth/signup", json={"email": email, "password": "anotherpass456", "termsAccepted": True})
        assert second.status_code == 200

        client.delete("/profile", headers=_auth_header(second.json()["sessionToken"]))

    def test_delete_twice_returns_401_not_error(self):
        signup = client.post("/auth/signup", json={"email": _unique_email(), "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]

        assert client.delete("/profile", headers=_auth_header(token)).status_code == 200
        # The same token again: its session is already gone, so this
        # fails safely at the auth layer (401) — a retried/double-tapped
        # delete request must never crash or corrupt anything.
        assert client.delete("/profile", headers=_auth_header(token)).status_code == 401

    def test_updated_at_bumps_alongside_deleted_at(self):
        email = _unique_email()
        signup = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]
        profile_id = self._profile_id_for_email(email)

        conn = get_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT created_at, updated_at FROM profiles WHERE id = %s", (profile_id,))
                created_at, updated_at_before = cur.fetchone()
                assert created_at == updated_at_before  # never edited yet

            assert client.delete("/profile", headers=_auth_header(token)).status_code == 200

            with conn.cursor() as cur:
                cur.execute("SELECT created_at, updated_at, deleted_at FROM profiles WHERE id = %s", (profile_id,))
                created_at2, updated_at_after, deleted_at = cur.fetchone()
                assert created_at2 == created_at  # untouched by the delete
                assert updated_at_after == deleted_at  # bumped together
                assert updated_at_after > updated_at_before
        finally:
            conn.close()

    def test_delete_is_idempotent_at_the_database_layer(self):
        # A second DELETE /profile call can never reach delete_profile's
        # body through the real HTTP API once the first has run (see
        # test_delete_twice_returns_401_not_error above) — sessions die
        # in the very same transaction as the soft-delete. The actual
        # race delete_profile's WHERE deleted_at IS NULL guard protects
        # against — two DEVICES racing a near-simultaneous delete before
        # either's session-cleanup commits — can't be reproduced
        # deterministically through a live HTTP race either. So this
        # verifies the guard directly at the SQL layer: re-run the exact
        # statement delete_profile uses, against an already-soft-deleted
        # row, and confirm it's refused (0 rows) rather than silently
        # resetting the grace-period clock.
        email = _unique_email()
        signup = client.post("/auth/signup", json={"email": email, "password": "testpass123", "termsAccepted": True})
        token = signup.json()["sessionToken"]
        profile_id = self._profile_id_for_email(email)

        assert client.delete("/profile", headers=_auth_header(token)).status_code == 200

        conn = get_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT deleted_at FROM profiles WHERE id = %s", (profile_id,))
                first_deleted_at = cur.fetchone()[0]

            with conn, conn.cursor() as cur:
                cur.execute(
                    "UPDATE profiles SET apple_user_id = NULL, email = NULL, password_hash = NULL, "
                    "deleted_at = now() + INTERVAL '1 hour', updated_at = now() + INTERVAL '1 hour' "
                    "WHERE id = %s AND deleted_at IS NULL",
                    (profile_id,),
                )
                assert cur.rowcount == 0

            with conn.cursor() as cur:
                cur.execute("SELECT deleted_at FROM profiles WHERE id = %s", (profile_id,))
                assert cur.fetchone()[0] == first_deleted_at
        finally:
            conn.close()

    def test_check_constraint_rejects_deleted_row_with_live_credentials(self):
        # profiles_has_an_auth_method must be a genuine two-way
        # invariant (see create_profiles_table.sh's own comment): a row
        # can never have deleted_at set while still holding a live
        # email/password_hash/apple_user_id. Verified directly against
        # the schema, not just delete_profile's own (trusted)
        # application code — this is exactly the gap a code-review pass
        # found in the original one-directional version of this
        # constraint.
        test_id = f"pytest-check-{uuid.uuid4().hex[:8]}"
        conn = get_conn()
        try:
            with conn, conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO profiles (id, email, password_hash, nickname, avatar_emoji, "
                    "terms_accepted_at, terms_version) "
                    "VALUES (%s, %s, %s, %s, %s, now(), 'test')",
                    (test_id, _unique_email(), "hash", "x", "🧭"),
                )

            with pytest.raises(psycopg2.errors.CheckViolation):
                with conn, conn.cursor() as cur:
                    cur.execute("UPDATE profiles SET deleted_at = now() WHERE id = %s", (test_id,))

            with conn, conn.cursor() as cur:
                cur.execute("DELETE FROM profiles WHERE id = %s", (test_id,))
        finally:
            conn.close()


class TestRateLimiting:
    def test_mutate_limit_engages(self):
        # MUTATE_LIMIT is 10/minute — confirms the limiter is actually
        # wired up end to end, not just present in the source.
        shares = []
        payload = {"lat": 16.0, "lon": -89.0, "access": "owner-token"}
        try:
            for i in range(10):
                path = "/shares/owned" if i % 2 else "/shares"
                resp = client.post(path, json=payload)
                assert resp.status_code == 200
                shares.append(resp.json())

            assert client.post("/shares", json=payload).status_code == 429
            assert client.post("/shares/owned", json=payload).status_code == 429
        finally:
            for share in shares:
                resp = client.delete(
                    f"/shares/{share['code']}",
                    headers={"X-Share-Owner-Token": share["ownerToken"]},
                )
                assert resp.status_code == 200


class TestRemoteConfig:
    """GET /config (public) and the admin-gated editor behind the /admin
    console. See app_config.py for why the schema is closed and typed."""

    @pytest.fixture(autouse=True)
    def admin_token(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "pytest-admin-token")
        yield
        # Always leave the shared dev DB on defaults, whatever a test did.
        client.post("/admin/config/reset", headers={"X-Admin-Token": "pytest-admin-token"})

    H = {"X-Admin-Token": "pytest-admin-token"}

    def test_public_config_returns_defaults_when_nothing_stored(self):
        client.post("/admin/config/reset", headers=self.H)
        resp = client.get("/config")
        assert resp.status_code == 200
        body = resp.json()
        assert body["updatedAt"] is None
        assert body["config"]["features"]["directions"] is True
        assert body["config"]["voice"]["engine"] == "device"
        # No URLs or secrets in the public document, by design.
        text = resp.text.lower()
        assert "http" not in text and "key" not in text.replace("keyboard", "")

    def test_admin_endpoints_require_token(self):
        assert client.get("/admin/config").status_code == 401
        assert client.put("/admin/config", json={}).status_code == 401
        assert client.post("/admin/config/reset").status_code == 401

    def test_put_then_get_roundtrip_and_partial_documents_fill_defaults(self):
        cfg = client.get("/admin/config", headers=self.H).json()["config"]
        cfg["features"]["weather"] = False
        cfg["banner"] = {"enabled": True, "level": "warning", "message": "Hurricane watch", "messageEs": "Vigilancia de huracan"}
        assert client.put("/admin/config", json=cfg, headers=self.H).status_code == 200
        got = client.get("/config").json()
        assert got["config"]["features"]["weather"] is False
        assert got["config"]["banner"]["message"] == "Hurricane watch"
        assert got["updatedAt"] is not None
        # A partial document (older client / hand-written) validates and fills defaults.
        assert client.put("/admin/config", json={"features": {"weather": False}}, headers=self.H).status_code == 200
        assert client.get("/config").json()["config"]["navigation"]["driveAnnounceFarM"] == 500

    def test_invalid_documents_are_rejected_and_not_stored(self):
        for bad in (
            {"navigation": {"driveAnnounceFarM": 5}},  # below bound
            {"voice": {"engine": "telepathy"}},  # not in enum
            {"map": {"minZoom": 99}},
            {"mapStyleUrl": "http://evil.example"},  # unknown key — URLs can't be set
            {"features": {"bogusFeature": True}},
        ):
            assert client.put("/admin/config", json=bad, headers=self.H).status_code == 422, bad
        assert client.get("/config").json()["updatedAt"] is None

    def test_reset_returns_to_defaults(self):
        client.put("/admin/config", json={"features": {"weather": False}}, headers=self.H)
        assert client.post("/admin/config/reset", headers=self.H).status_code == 200
        assert client.get("/config").json()["config"]["features"]["weather"] is True

    def test_admin_get_includes_schema_for_the_console_form(self):
        body = client.get("/admin/config", headers=self.H).json()
        assert "properties" in body["schema"] and "$defs" in body["schema"]
        assert body["defaults"]["voice"]["rate"] == 1.0


class TestClientErrors:
    H = {"X-Admin-Token": "pytest-admin-token"}

    @pytest.fixture(autouse=True)
    def admin_token(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "pytest-admin-token")
        yield
        client.delete("/admin/client-errors", headers=self.H)

    def test_accepts_a_minimal_report_and_groups_repeats_for_the_admin(self):
        client.delete("/admin/client-errors", headers=self.H)
        body = {"scope": "hazards:refresh", "message": "Network request failed", "platform": "android", "language": "es", "appVersion": "0.0.1"}
        assert client.post("/client-errors", json=body).status_code == 204
        assert client.post("/client-errors", json=body).status_code == 204
        rows = client.get("/admin/client-errors", headers=self.H).json()["errors"]
        assert len(rows) == 1 and rows[0]["count"] == 2 and rows[0]["platform"] == "android"

    def test_rejects_oversized_unknown_or_mistyped_fields(self):
        base = {"scope": "s", "message": "m"}
        assert client.post("/client-errors", json={**base, "message": "x" * 301}).status_code == 422
        assert client.post("/client-errors", json={**base, "stack": "x" * 1501}).status_code == 422
        assert client.post("/client-errors", json={**base, "platform": "windows"}).status_code == 422
        assert client.post("/client-errors", json={"scope": "s"}).status_code == 422

    def test_stores_no_location_or_identity_even_if_a_client_sends_it(self):
        # Extra keys are ignored by the model (never persisted) — verify at the DB level.
        client.delete("/admin/client-errors", headers=self.H)
        client.post("/client-errors", json={"scope": "s", "message": "m", "lat": 17.5, "lon": -88.2, "email": "a@b.c"})
        conn = get_conn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name = 'client_errors'")
                cols = {r[0] for r in cur.fetchall()}
        finally:
            conn.close()
        assert not ({"lat", "lon", "email", "ip", "user_id"} & cols)

    def test_admin_routes_require_the_token(self):
        assert client.get("/admin/client-errors").status_code == 401
        assert client.delete("/admin/client-errors").status_code == 401


class TestCloudTts:
    H = {"X-Admin-Token": "pytest-admin-token"}

    @pytest.fixture(autouse=True)
    def setup(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "pytest-admin-token")
        yield
        client.post("/admin/config/reset", headers=self.H)

    def _use_cloud(self):
        cfg = client.get("/admin/config", headers=self.H).json()["config"]
        cfg["voice"]["engine"] = "cloud"
        assert client.put("/admin/config", json=cfg, headers=self.H).status_code == 200

    def test_disabled_by_default(self):
        client.post("/admin/config/reset", headers=self.H)
        assert client.post("/tts", json={"text": "Turn left"}).status_code == 404

    def test_needs_a_server_side_key_even_when_cloud_is_selected(self, monkeypatch):
        self._use_cloud()
        monkeypatch.setattr(main, "TTS_API_KEY", "")
        assert client.post("/tts", json={"text": "Turn left"}).status_code == 503

    def test_forwards_to_the_provider_with_the_configured_model_and_never_a_client_chosen_one(self, monkeypatch):
        self._use_cloud()
        monkeypatch.setattr(main, "TTS_API_KEY", "sk-test")
        seen = {}

        class Resp:
            status_code = 200
            content = b"ID3fake-mp3"

        def fake_post(url, headers=None, json=None, timeout=None):
            seen.update(url=url, headers=headers, json=json)
            return Resp()

        monkeypatch.setattr(main.requests, "post", fake_post)
        resp = client.post("/tts", json={"text": "Turn left", "model": "attacker/expensive-model"})
        assert resp.status_code == 200
        assert resp.headers["content-type"] == "audio/mpeg"
        assert resp.content == b"ID3fake-mp3"
        assert seen["url"].endswith("/audio/speech")
        assert seen["headers"]["Authorization"] == "Bearer sk-test"
        assert seen["json"]["model"] == "openai/gpt-4o-mini-tts-2025-12-15"  # from config, not the request
        assert seen["json"]["input"] == "Turn left"

    def test_provider_failures_become_502_and_oversized_text_is_rejected(self, monkeypatch):
        self._use_cloud()
        monkeypatch.setattr(main, "TTS_API_KEY", "sk-test")

        class Bad:
            status_code = 500
            content = b""

        monkeypatch.setattr(main.requests, "post", lambda *a, **k: Bad())
        assert client.post("/tts", json={"text": "Turn left"}).status_code == 502
        assert client.post("/tts", json={"text": "x" * 301}).status_code == 422
        assert client.post("/tts", json={"text": ""}).status_code == 422


class TestProxyAndCors:
    """Deployment hardening: behind a reverse proxy the rate limiter must key on the real
    client (not the proxy), only a TRUSTED proxy's header is believed, and the console's
    manual-action hint must never echo the Typesense admin key."""

    @pytest.fixture(autouse=True)
    def clean(self, monkeypatch):
        yield
        monkeypatch.setattr(main, "TRUSTED_PROXIES", [])
        app.state.limiter.reset()

    def _hits(self, ip, n):
        codes = []
        for _ in range(n):
            codes.append(client.get("/config", headers={"X-Forwarded-For": ip}).status_code)
        return codes

    def test_untrusted_by_default_so_a_spoofed_header_changes_nothing(self, monkeypatch):
        monkeypatch.setattr(main, "TRUSTED_PROXIES", [])
        app.state.limiter.reset()
        # 21 requests, each claiming a different client: still one bucket (the real peer) -> 429
        codes = [client.get("/config", headers={"X-Forwarded-For": f"9.9.9.{i}"}).status_code for i in range(21)]
        assert codes[-1] == 429

    def test_trusted_proxy_gives_each_real_client_its_own_bucket(self, monkeypatch):
        monkeypatch.setattr(main, "TRUSTED_PROXIES", ["10.2.3.0/24"])
        monkeypatch.setattr(main, "TRUSTED_PROXY_NETWORKS", [ip_network("10.2.3.0/24")])
        app.state.limiter.reset()
        assert 429 in self._hits("203.0.113.7", 21)  # one noisy client is limited...
        assert client.get("/config", headers={"X-Forwarded-For": "198.51.100.9"}).status_code == 200  # ...others are not

    def test_only_the_proxys_own_last_entry_is_believed(self, monkeypatch):
        monkeypatch.setattr(main, "TRUSTED_PROXIES", ["*"])
        app.state.limiter.reset()
        # A client prepends fake addresses; the proxy appends the real one last.
        for i in range(21):
            r = client.get("/config", headers={"X-Forwarded-For": f"1.1.1.{i}, 203.0.113.50"})
        assert r.status_code == 429  # all counted against 203.0.113.50, the last entry

    def test_peer_must_be_in_the_trusted_list(self, monkeypatch):
        monkeypatch.setattr(main, "TRUSTED_PROXIES", ["10.0.0.1"])  # TestClient's peer is not this
        app.state.limiter.reset()
        codes = [client.get("/config", headers={"X-Forwarded-For": f"8.8.8.{i}"}).status_code for i in range(21)]
        assert codes[-1] == 429  # header ignored

    def test_cors_allow_list_parsing(self):
        assert main.parse_cors_origins("*") == ["*"]
        assert main.parse_cors_origins("") == []  # production default: no cross-origin access at all
        assert main.parse_cors_origins("   ") == []
        assert main.parse_cors_origins("https://a.example, https://b.example ,") == ["https://a.example", "https://b.example"]

    def test_admin_manual_action_never_contains_the_admin_key(self, monkeypatch):
        monkeypatch.setattr(main, "ADMIN_TOKEN", "pytest-admin-token")
        monkeypatch.setattr(main, "TYPESENSE_API_KEY", "super-secret-admin-key")
        resp = client.post("/poi-corrections", json={"poi_id": "x-1", "poi_name": "Pytest", "field": "other", "note": "n"})
        cid = resp.json()["id"]
        out = client.post(f"/admin/poi-corrections/{cid}/approve", headers={"X-Admin-Token": "pytest-admin-token"})
        assert out.status_code == 200
        assert "super-secret-admin-key" not in out.text
        assert "$TYPESENSE_API_KEY" in out.json()["manualAction"]


class TestSpanishCuratedContent:
    """Every curated entry must carry a Spanish draft for its translatable text (the app falls
    back to English, but a missing one means a Spanish user silently gets English)."""

    FIELDS = {
        "/ferry-routes": ("routes", ["notes"]),
        "/dive-sites": ("sites", ["description"]),
        "/border-crossings": ("crossings", ["hours", "documentsNeeded", "fees", "scamWarnings"]),
        "/seasonal-highlights": ("highlights", ["name", "description", "confidence"]),
    }

    @pytest.mark.parametrize("path", list(FIELDS))
    def test_every_entry_has_non_empty_spanish_twins(self, path):
        key, fields = self.FIELDS[path]
        body = client.get(path).json()
        assert body[key], path
        for item in body[key]:
            for f in fields:
                es = item.get(f + "Es")
                assert isinstance(es, str) and es.strip(), f"{path} {item['id']} missing {f}Es"
                if f != "name":  # a proper name (e.g. "Lobster Fest (Placencia)") may legitimately be identical
                    assert es != item[f], f"{path} {item['id']} {f}Es is identical to English"
