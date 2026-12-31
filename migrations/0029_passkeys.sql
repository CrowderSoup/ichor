-- Passkeys, which sign the owner in next to the owner's key. docs/design/passkeys.md has the whole of it.
CREATE TABLE passkeys (
  id INTEGER PRIMARY KEY,
  -- What the browser calls it.
  credential TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL, kind INTEGER NOT NULL,
  -- The only place where it works.
  host TEXT NOT NULL,
  name TEXT NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0, is_synced INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_used_at TEXT
);

-- What waits for an answer, by its sha256, and is good for one: a link from the terminal, a passkey that is being made, a sign-in.
CREATE TABLE passkey_asks (
  hash TEXT PRIMARY KEY,
  what TEXT NOT NULL CHECK (what IN ('link', 'make', 'use')),
  -- For one that is made with a link: the link's hash. "" for one that the owner makes while signed in.
  link TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL
) WITHOUT ROWID;

-- What someone signed in with. NULL is the owner's key.
ALTER TABLE sessions ADD COLUMN passkey_id INTEGER REFERENCES passkeys(id) ON DELETE CASCADE;
CREATE INDEX sessions_passkey ON sessions (passkey_id) WHERE passkey_id IS NOT NULL;
