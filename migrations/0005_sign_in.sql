-- The owner's key, by its sha256. `npm run owner-key` makes one. It isn't in `site`, whose columns templates can read.
CREATE TABLE owner_key (id INTEGER PRIMARY KEY CHECK (id = 1), hash TEXT NOT NULL, created_at TEXT NOT NULL);

-- The owner's signed-in browsers, by the sha256 of their cookie.
CREATE TABLE sessions (hash TEXT PRIMARY KEY, created_at TEXT NOT NULL, expires_at TEXT NOT NULL) WITHOUT ROWID;

-- A token is one connection, which refreshing keeps: only its hash and expiry change. `resource` is
-- the only place it is good for (RFC 8707): the MCP endpoint, or "" for Micropub.
ALTER TABLE tokens ADD COLUMN client_id TEXT NOT NULL DEFAULT 'urn:ichor:pat';
ALTER TABLE tokens ADD COLUMN me TEXT NOT NULL DEFAULT '';
ALTER TABLE tokens ADD COLUMN resource TEXT NOT NULL DEFAULT '';
ALTER TABLE tokens ADD COLUMN last_used_at TEXT;

-- Used ones stay as long as the connection: one that comes back a second time has leaked.
CREATE TABLE refresh_tokens (
  hash TEXT PRIMARY KEY, token_id INTEGER NOT NULL REFERENCES tokens(id) ON DELETE CASCADE, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  used_at TEXT
) WITHOUT ROWID;
CREATE INDEX refresh_tokens_token ON refresh_tokens (token_id);

CREATE TABLE auth_codes (
  hash TEXT PRIMARY KEY, challenge TEXT NOT NULL, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, me TEXT NOT NULL, scope TEXT NOT NULL,
  resource TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
) WITHOUT ROWID;

-- What a consent page was opened for. A theme's form may leave the resource out, so it isn't taken from there.
CREATE TABLE auth_requests (
  challenge TEXT PRIMARY KEY, client_id TEXT NOT NULL, resource TEXT NOT NULL, expires_at TEXT NOT NULL
) WITHOUT ROWID;

-- What apps say about themselves at their client_id.
CREATE TABLE auth_clients (
  client_id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', logo_url TEXT NOT NULL DEFAULT '', redirect_uris TEXT NOT NULL DEFAULT '[]',
  error TEXT NOT NULL DEFAULT '', fetched_at TEXT NOT NULL
) WITHOUT ROWID;

-- Approvals that are remembered: `scope` is what was asked for, `granted` what the owner said yes to.
CREATE TABLE auth_consents (
  client_id TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL, granted TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT,
  PRIMARY KEY (client_id, scope, resource)
) WITHOUT ROWID;
