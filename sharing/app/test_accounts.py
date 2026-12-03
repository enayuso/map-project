"""Integration coverage for account mail, sessions and credentials."""
import re
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi.testclient import TestClient

import apple_auth
import main

client = TestClient(main.app, client=("10.2.3.5", 50000))
OLD_PASSWORD = "fixture-first-password"
NEW_PASSWORD = "fixture-different-password"


@pytest.fixture(autouse=True)
def limits():
    main.limiter.reset()


@pytest.fixture
def mailbox(monkeypatch):
    """Act as Resend and capture only the messages addressed to test fixtures."""
    messages = []
    monkeypatch.setattr(main, "PRODUCTION", True)
    monkeypatch.setattr(main, "LEGAL_INFO_READY", True)
    monkeypatch.setattr(main, "RESEND_API_KEY", "test-key")
    monkeypatch.setattr(main, "RESEND_FROM_EMAIL", "accounts@example.com")
    monkeypatch.setattr(
        main.requests,
        "post",
        lambda url, **kwargs: messages.append((url, kwargs["json"])) or SimpleNamespace(status_code=200),
    )
    return messages


@pytest.fixture
def address():
    email = f"belizemap-fixture-{uuid4().hex}@example.com"
    yield email
    with main.get_conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM profiles WHERE email = %s", (email,))


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def signup(email, password=OLD_PASSWORD, **kwargs):
    return client.post("/auth/signup", json={"email": email, "password": password, "termsAccepted": True, **kwargs})


def last_code(mailbox, size):
    return re.search(rf"\b[0-9]{{{size}}}\b", mailbox[-1][1]["text"]).group()


def test_signup_delivery_failure_rolls_back_and_can_retry(address, mailbox, monkeypatch):
    monkeypatch.setattr(main.requests, "post", lambda *_a, **_kw: SimpleNamespace(status_code=403))
    assert signup(address).status_code == 503
    with main.get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT 1 FROM profiles WHERE email = %s", (address,))
        assert cur.fetchone() is None
    monkeypatch.setattr(
        main.requests, "post",
        lambda url, **kwargs: mailbox.append((url, kwargs["json"])) or SimpleNamespace(status_code=200),
    )
    response = signup(address.upper(), language="es")
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    token = response.json()["sessionToken"]
    assert mailbox[0][1]["to"] == [address]
    assert "verificar tu correo" in mailbox[0][1]["subject"]
    with main.get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT token FROM profile_sessions JOIN profiles ON profiles.id = profile_id WHERE email = %s", (address,))
        assert cur.fetchone() == (main.session_digest(token),)
    assert client.get("/profile", headers=auth(token)).status_code == 200


def test_verification_resend_rotates_code_and_retains_attempts(address, mailbox, monkeypatch):
    values = iter([16, 42])
    monkeypatch.setattr(main.secrets, "randbelow", lambda n: 12 if n == 9000 else next(values))
    token = signup(address).json()["sessionToken"]
    first = last_code(mailbox, 6)
    assert first == "000016"
    assert client.post("/auth/verify-email", json={"code": "123456"}, headers=auth(token)).status_code == 400
    assert client.post("/auth/resend-verification", headers=auth(token)).status_code == 429
    with main.get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE email_verification_codes SET last_sent_at = now() - INTERVAL '31 seconds' "
            "WHERE profile_id = (SELECT id FROM profiles WHERE email = %s)", (address,),
        )
    assert client.post("/auth/resend-verification", headers=auth(token)).status_code == 200
    second = last_code(mailbox, 6)
    assert second == "000042"
    assert client.post("/auth/verify-email", json={"code": first}, headers=auth(token)).status_code == 400
    with main.get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT code, window_attempts FROM email_verification_codes JOIN profiles ON profile_id = id WHERE email = %s",
            (address,),
        )
        hashed, attempts = cur.fetchone()
        assert hashed != second and main.verify_password(second, hashed)
        assert attempts == 2
    assert client.post("/auth/verify-email", json={"code": second}, headers=auth(token)).status_code == 200
    assert client.get("/profile", headers=auth(token)).json()["emailVerified"] is True


def test_recovery_hides_account_existence_and_revokes_every_old_session(address, mailbox):
    first = signup(address).json()["sessionToken"]
    verification_code = last_code(mailbox, 6)
    second = client.post("/auth/login", json={"email": address, "password": OLD_PASSWORD}).json()["sessionToken"]
    known = client.post("/auth/password-reset/request", json={"email": address, "language": "es"})
    unknown = client.post("/auth/password-reset/request", json={"email": f"unknown-{uuid4().hex}@example.com"})
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json()) == (202, {"ok": True})
    assert len(mailbox) == 2
    assert "restablecer tu contraseña" in mailbox[-1][1]["subject"]
    assert client.post("/auth/password-reset/request", json={"email": address}).status_code == 202
    assert len(mailbox) == 2
    response = client.post("/auth/password-reset/confirm", json={"email": address, "code": verification_code, "password": NEW_PASSWORD})
    assert response.status_code == 422 and NEW_PASSWORD not in response.text
    code = last_code(mailbox, 8)
    body = {"email": address, "code": code, "password": NEW_PASSWORD}
    assert client.post("/auth/password-reset/confirm", json=body).status_code == 200
    assert client.post("/auth/password-reset/confirm", json=body).status_code == 400
    for token in (first, second):
        assert client.get("/profile", headers=auth(token)).status_code == 401
    assert client.post("/auth/login", json={"email": address, "password": OLD_PASSWORD}).status_code == 401
    current = client.post("/auth/login", json={"email": address, "password": NEW_PASSWORD})
    assert current.json()["profile"]["emailVerified"] is True


def test_expired_sessions_and_no_validation_echo(address, mailbox):
    token = signup(address).json()["sessionToken"]
    with main.get_conn() as conn, conn.cursor() as cur:
        cur.execute("UPDATE profile_sessions SET created_at = now() - INTERVAL '31 days' WHERE token = %s", (main.session_digest(token),))
    assert client.get("/profile", headers=auth(token)).status_code == 401
    huge_password = "é" * 50
    response = signup(address, password=huge_password)
    assert response.status_code == 422
    assert huge_password not in response.text


def test_production_auth_options_keep_login_independent_of_email(address, mailbox, monkeypatch):
    assert client.get("/auth/options").json()["emailSignup"]
    signup(address)
    monkeypatch.setattr(main, "RESEND_FROM_EMAIL", "onboarding@resend.dev")
    assert client.get("/auth/options").json() == {"emailSignup": False, "emailRecovery": False, "appleSignIn": False}
    assert client.post("/auth/password-reset/request", json={"email": address}).status_code == 503
    assert client.post("/auth/login", json={"email": address, "password": OLD_PASSWORD}).status_code == 200


def test_apple_requires_matching_issued_nonce_and_one_time_grant_then_revokes_on_deletion(monkeypatch):
    signing_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    provider = apple_auth.AppleAuth(
        "org.belizemap.fixture", "fake-team", "fake-key",
        ec.generate_private_key(ec.SECP256R1()), Fernet(Fernet.generate_key()),
    )
    monkeypatch.setattr(main, "apple_auth", provider)
    monkeypatch.setattr(apple_auth._APPLE_KEYS, "get_signing_key_from_jwt", lambda _: SimpleNamespace(key=signing_key.public_key()))
    subject = f"apple-fixture-{uuid4().hex}"
    challenge = client.post("/auth/apple/challenge").json()
    now = datetime.now(timezone.utc)
    fake_refresh = str(uuid4())
    exchanged = False
    revoked = []
    allow_revoke = False

    def sign_token(**extra):
        return jwt.encode(
            {"sub": subject, "aud": provider.bundle_id, "iss": apple_auth.ISSUER,
             "iat": now, "exp": now + timedelta(minutes=5), **extra},
            signing_key, algorithm="RS256", headers={"kid": "fixture"},
        )

    def apple_provider(url, *, data, **_kwargs):
        nonlocal exchanged
        if url.endswith("/token"):
            if exchanged:
                return SimpleNamespace(status_code=400, ok=False, json=lambda: {"error": "invalid_grant"})
            exchanged = True
            return SimpleNamespace(status_code=200, ok=True, json=lambda: {"id_token": sign_token(), "refresh_token": fake_refresh})
        assert url.endswith("/revoke")
        revoked.append(data["token"])
        return SimpleNamespace(status_code=200 if allow_revoke else 503, ok=allow_revoke)

    monkeypatch.setattr(apple_auth.requests, "post", apple_provider)
    body = {
        **challenge,
        "identityToken": sign_token(nonce=main.hashlib.sha256(challenge["nonce"].encode()).hexdigest()),
        "authorizationCode": "one-use-fixture",
        "termsAccepted": True,
    }
    try:
        assert client.post("/auth/apple", json={**body, "nonce": "incorrect"}).status_code == 401
        assert client.post("/auth/apple", json={**body, "termsAccepted": False}).status_code == 422
        result = client.post("/auth/apple", json=body)
        assert result.status_code == 200
        assert client.post("/auth/apple", json=body).status_code == 401
        token = result.json()["sessionToken"]
        with main.get_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT apple_refresh_token FROM profiles WHERE apple_user_id = %s", (subject,))
            assert fake_refresh not in cur.fetchone()[0]
        assert client.delete("/profile", headers=auth(token)).status_code == 503
        assert client.get("/profile", headers=auth(token)).status_code == 200
        allow_revoke = True
        assert client.delete("/profile", headers=auth(token)).status_code == 200
        assert revoked == [fake_refresh, fake_refresh]
        assert client.get("/profile", headers=auth(token)).status_code == 401
    finally:
        with main.get_conn() as conn, conn.cursor() as cur:
            cur.execute("DELETE FROM profiles WHERE apple_user_id = %s", (subject,))
