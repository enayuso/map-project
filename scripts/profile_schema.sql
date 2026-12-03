CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  apple_user_id TEXT UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  nickname TEXT NOT NULL,
  avatar_emoji TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  terms_accepted_at TIMESTAMPTZ NOT NULL,
  terms_version TEXT NOT NULL,
  CONSTRAINT profiles_has_an_auth_method CHECK (
    (deleted_at IS NULL AND (apple_user_id IS NOT NULL OR (email IS NOT NULL AND password_hash IS NOT NULL)))
    OR
    (deleted_at IS NOT NULL AND apple_user_id IS NULL AND email IS NULL AND password_hash IS NULL)
  )
);
CREATE TABLE IF NOT EXISTS profile_sessions (
  token TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profile_sessions_profile_id_idx ON profile_sessions (profile_id);
CREATE TABLE IF NOT EXISTS email_verification_codes (
  profile_id TEXT PRIMARY KEY REFERENCES profiles (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  send_count INTEGER NOT NULL DEFAULT 1,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  window_attempts INTEGER NOT NULL DEFAULT 0
);

-- Existing client tokens remain valid; only their server-side form changes.
UPDATE profile_sessions SET token = 'sha256:' || encode(sha256(convert_to(token, 'UTF8')), 'hex')
WHERE token NOT LIKE 'sha256:%';
CREATE INDEX IF NOT EXISTS profile_sessions_created_at_idx ON profile_sessions (created_at);

CREATE TABLE IF NOT EXISTS password_reset_codes (
  profile_id TEXT PRIMARY KEY REFERENCES profiles (id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  send_count INTEGER NOT NULL DEFAULT 1,
  last_sent_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS apple_refresh_token TEXT;
