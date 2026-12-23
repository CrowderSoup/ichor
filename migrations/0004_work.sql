-- Off until the owner turns it on, so that a copy of a site never writes to anyone.
ALTER TABLE site ADD COLUMN sends_webmentions INTEGER NOT NULL DEFAULT 0;
-- Webmentions from these sites, and from sites below them, need no moderation.
ALTER TABLE site ADD COLUMN trusted_domains TEXT NOT NULL DEFAULT '[]';

-- Photos that a post was made with by address, until they are copied here.
CREATE TABLE photo_downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '', next_try_at TEXT, tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX photo_downloads_due ON photo_downloads (next_try_at) WHERE next_try_at IS NOT NULL;
