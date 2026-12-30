-- There can be more than one account on a network. An id of its own is what tells them apart.
CREATE TABLE new_accounts (
  id INTEGER PRIMARY KEY, network TEXT NOT NULL, account_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', token TEXT NOT NULL DEFAULT '', refresh_token TEXT NOT NULL DEFAULT '', expires_at TEXT,
  -- Only for Strava: whether new activities post themselves, its webhook, and when it was last asked.
  auto_post INTEGER NOT NULL DEFAULT 0, webhook_id TEXT NOT NULL DEFAULT '', webhook_token TEXT NOT NULL DEFAULT '', checked_at TEXT, created_at TEXT NOT NULL,
  UNIQUE (network, server, account_id)
);
INSERT INTO new_accounts (network, account_id, name, username, photo_url, server, token, refresh_token, expires_at, auto_post, webhook_id, webhook_token, checked_at, created_at)
SELECT network, account_id, name, username, photo_url, server, token, refresh_token, expires_at, auto_post, webhook_id, webhook_token, checked_at, created_at FROM accounts;
DROP TABLE accounts;
ALTER TABLE new_accounts RENAME TO accounts;
-- The admin only knows one of these each, so far. Without this index there could be more.
CREATE UNIQUE INDEX accounts_one_each ON accounts (network) WHERE network IN ('mastodon', 'strava');

-- Whose post it is there, as the collector knows the account, which stays the same when it is connected again.
-- "" until the next run of the collector finds it.
ALTER TABLE social_posts ADD COLUMN account TEXT NOT NULL DEFAULT '';
CREATE INDEX social_posts_unclaimed ON social_posts (network) WHERE account = '';
