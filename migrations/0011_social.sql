-- Accounts elsewhere that this site reads. Tokens are encrypted with CONNECTION_KEY, which is a secret of
-- the Worker and never in the database.
CREATE TABLE accounts (
  network TEXT PRIMARY KEY CHECK (network IN ('mastodon', 'strava')), account_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', token TEXT NOT NULL, refresh_token TEXT NOT NULL DEFAULT '', expires_at TEXT,
  -- Only for Strava: whether new activities post themselves, its webhook, and when it was last asked.
  auto_post INTEGER NOT NULL DEFAULT 0, webhook_id TEXT NOT NULL DEFAULT '', webhook_token TEXT NOT NULL DEFAULT '', checked_at TEXT, created_at TEXT NOT NULL
) WITHOUT ROWID;

-- This site as an app on a Mastodon server.
CREATE TABLE mastodon_apps (
  server TEXT PRIMARY KEY, client_id TEXT NOT NULL, client_secret TEXT NOT NULL, scopes TEXT NOT NULL, redirect_uri TEXT NOT NULL
) WITHOUT ROWID;

-- New and changed posts from other networks, until each is worked into a post here, oldest first.
CREATE TABLE social_waiting (
  network TEXT NOT NULL, remote_id TEXT NOT NULL, published_on TEXT NOT NULL, data TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (network, remote_id)
) WITHOUT ROWID;
CREATE INDEX social_posts_due ON social_posts (network, next_sync_at);
CREATE INDEX social_posts_time ON social_posts (network, published_on);
CREATE INDEX social_responses_author ON social_responses (author_id);
