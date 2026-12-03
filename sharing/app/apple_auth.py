"""Sign in with Apple credentials are held by the sharing service."""
import hashlib
import logging
import os
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import jwt
import requests
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException

ISSUER = "https://appleid.apple.com"
CHALLENGE_SECONDS = 300
UNAVAILABLE = "Sign in with Apple is temporarily unavailable."


@dataclass
class AppleAuth:
    bundle_id: str
    team_id: str
    key_id: str
    private_key: str
    encryption: Fernet | None

    @classmethod
    def from_environment(cls):
        encryption_key = os.environ.get("APPLE_TOKEN_ENCRYPTION_KEY", "").strip()
        try:
            encryption = Fernet(encryption_key.encode()) if encryption_key else None
        except ValueError:
            logging.getLogger(__name__).error("Apple sign-in encryption key is invalid")
            encryption = None
        return cls(
            bundle_id=os.environ.get("APPLE_BUNDLE_ID", "").strip(),
            team_id=os.environ.get("APPLE_TEAM_ID", "").strip(),
            key_id=os.environ.get("APPLE_KEY_ID", "").strip(),
            private_key=os.environ.get("APPLE_PRIVATE_KEY", "").strip().replace("\\n", "\n"),
            encryption=encryption,
        )

    @property
    def enabled(self) -> bool:
        return bool(self.bundle_id and self.team_id and self.key_id and self.private_key and self.encryption)

    def require_enabled(self) -> Fernet:
        if not self.enabled or self.encryption is None:
            raise HTTPException(503, UNAVAILABLE)
        return self.encryption

    def challenge(self) -> dict:
        encryption = self.require_enabled()
        nonce = secrets.token_urlsafe(32)
        return {"nonce": nonce, "challenge": encryption.encrypt(b"nonce:" + nonce.encode()).decode()}

    def _identity(self, identity_token: str) -> dict:
        try:
            key = _APPLE_KEYS.get_signing_key_from_jwt(identity_token)
            claims = jwt.decode(
                identity_token,
                key=key.key,
                algorithms=["RS256"],
                audience=self.bundle_id,
                issuer=ISSUER,
                options={"require": ["exp", "sub", "iat", "iss", "aud"], "strict_aud": True},
            )
            if not claims["sub"]:
                raise jwt.InvalidTokenError()
            return claims
        except jwt.PyJWKClientConnectionError:
            raise HTTPException(503, UNAVAILABLE) from None
        except (jwt.InvalidTokenError, jwt.PyJWKClientError, ValueError):
            raise HTTPException(401, "Could not verify the Apple sign-in.") from None

    def authenticate_challenge(self, identity_token: str, nonce: str, challenge: str) -> str:
        encryption = self.require_enabled()
        try:
            expected = encryption.decrypt(challenge.encode(), ttl=CHALLENGE_SECONDS)
            if not secrets.compare_digest(expected, b"nonce:" + nonce.encode()):
                raise InvalidToken()
        except InvalidToken:
            raise HTTPException(401, "Could not verify the Apple sign-in.") from None
        claims = self._identity(identity_token)
        expected_nonce = hashlib.sha256(nonce.encode()).hexdigest()
        received_nonce = claims.get("nonce")
        if not isinstance(received_nonce, str) or not secrets.compare_digest(received_nonce.encode(), expected_nonce.encode()):
            raise HTTPException(401, "Could not verify the Apple sign-in.")
        return claims["sub"]

    def _post(self, endpoint: str, **form):
        now = datetime.now(timezone.utc)
        try:
            client_secret = jwt.encode(
                {"iss": self.team_id, "sub": self.bundle_id, "aud": ISSUER, "iat": now, "exp": now + timedelta(minutes=5)},
                self.private_key,
                algorithm="ES256",
                headers={"kid": self.key_id},
            )
            return requests.post(
                f"{ISSUER}/auth/{endpoint}",
                data={"client_id": self.bundle_id, "client_secret": client_secret, **form},
                timeout=8,
                allow_redirects=False,
            )
        except (requests.RequestException, jwt.PyJWTError, ValueError, TypeError):
            raise HTTPException(503, UNAVAILABLE) from None

    def exchange(self, code: str, subject: str) -> str:
        encryption = self.require_enabled()
        response = self._post("token", grant_type="authorization_code", code=code)
        try:
            payload = response.json()
            if not isinstance(payload, dict):
                raise ValueError()
        except ValueError:
            raise HTTPException(503, UNAVAILABLE) from None
        if response.status_code == 400 and payload.get("error") == "invalid_grant":
            raise HTTPException(401, "Could not verify the Apple sign-in.")
        refresh_token = payload.get("refresh_token")
        if not 200 <= response.status_code < 300 or not isinstance(payload.get("id_token"), str):
            raise HTTPException(503, UNAVAILABLE)
        if not isinstance(refresh_token, str) or not refresh_token:
            raise HTTPException(503, UNAVAILABLE)
        if self._identity(payload["id_token"])["sub"] != subject:
            raise HTTPException(401, "Could not verify the Apple sign-in.")
        return encryption.encrypt(b"refresh:" + refresh_token.encode()).decode()

    def revoke(self, stored_token: str) -> None:
        encryption = self.require_enabled()
        try:
            token = encryption.decrypt(stored_token.encode())
            if not token.startswith(b"refresh:"):
                raise InvalidToken()
        except InvalidToken:
            raise HTTPException(503, "Could not disconnect Apple. Try again later.") from None
        response = self._post("revoke", token=token.removeprefix(b"refresh:").decode(), token_type_hint="refresh_token")
        if not 200 <= response.status_code < 300:
            raise HTTPException(503, "Could not disconnect Apple. Try again later.")


_APPLE_KEYS = jwt.PyJWKClient(f"{ISSUER}/auth/keys", timeout=5)
