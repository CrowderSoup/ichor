-- What other people say about posts, and what is known about pages elsewhere.

-- Both directions. Incoming: pending until the source is checked, and then until someone accepts it,
-- unless its site is trusted. Outgoing: `status` is how the last attempt went, `queued` before the first.
CREATE TABLE webmentions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, target TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'mention' CHECK (kind IN ('mention', 'reply', 'repost', 'like', 'bookmark')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('queued', 'pending', 'accepted', 'rejected', 'timed_out')),
  incoming INTEGER NOT NULL DEFAULT 1, post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL, error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  -- When there is something to do for it, and how often that was tried.
  next_try_at TEXT, tries INTEGER NOT NULL DEFAULT 0,
  UNIQUE (source, target)
);
CREATE INDEX webmentions_post ON webmentions (post_id) WHERE incoming = 1 AND status = 'accepted';
CREATE INDEX webmentions_due ON webmentions (next_try_at) WHERE next_try_at IS NOT NULL;

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, author_name TEXT NOT NULL,
  author_email TEXT NOT NULL DEFAULT '', author_url TEXT NOT NULL DEFAULT '', content TEXT NOT NULL, created_at TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '', user_agent TEXT NOT NULL DEFAULT '', referrer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'spam', 'rejected', 'deleted')),
  akismet_classification TEXT NOT NULL DEFAULT '', akismet_submit_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX comments_post ON comments (post_id, status);

-- The owner's posts on other networks, and which post each is here. A row stays when the post goes,
-- so that it isn't imported again.
CREATE TABLE social_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, network TEXT NOT NULL, remote_id TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', role TEXT NOT NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL, copy_of_id INTEGER REFERENCES social_posts(id) ON DELETE SET NULL,
  published_on TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', content TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', images TEXT NOT NULL DEFAULT '[]', images_pending INTEGER NOT NULL DEFAULT 0, gone_at TEXT,
  counts TEXT NOT NULL DEFAULT '', synced_at TEXT, next_sync_at TEXT, created_at TEXT NOT NULL,
  UNIQUE (network, remote_id)
);
CREATE INDEX social_posts_post ON social_posts (post_id);

CREATE TABLE social_authors (
  id INTEGER PRIMARY KEY AUTOINCREMENT, network TEXT NOT NULL, remote_id TEXT NOT NULL, name TEXT NOT NULL, handle TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '', avatar_url TEXT NOT NULL DEFAULT '',
  -- A copy under media/, because showing the original would tell that server about every visitor here.
  avatar_key TEXT NOT NULL DEFAULT '', avatar_source TEXT NOT NULL DEFAULT '', avatar_tried_at TEXT,
  UNIQUE (network, remote_id)
);

CREATE TABLE social_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  social_post_id INTEGER NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE, network TEXT NOT NULL, remote_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('like', 'repost', 'reply')), author_id INTEGER REFERENCES social_authors(id) ON DELETE SET NULL,
  is_owner INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', published_on TEXT,
  parent_id INTEGER REFERENCES social_responses(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'spam', 'rejected', 'deleted')),
  akismet_classification TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  UNIQUE (network, remote_id)
);
CREATE INDEX social_responses_post ON social_responses (post_id, status);

-- What a page elsewhere says about itself: the page a like is about, or the one a reply is on. It is
-- asked for once and kept. `data` is null until then, and stays null when it says nothing.
CREATE TABLE link_targets (
  url TEXT PRIMARY KEY, data TEXT, error TEXT NOT NULL DEFAULT '', fetched_at TEXT, next_try_at TEXT, tries INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX link_targets_due ON link_targets (next_try_at) WHERE next_try_at IS NOT NULL;
