-- Times are UTC text, 2026-12-22T15:04:05.000+00:00, so they sort as they read.

CREATE TABLE users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, first_name TEXT NOT NULL DEFAULT '', last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', is_staff INTEGER NOT NULL DEFAULT 0
);

-- Uploads. The bytes are in R2 under media/<key>.
CREATE TABLE files (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'image', key TEXT NOT NULL, alt_text TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);

CREATE TABLE menus (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
CREATE TABLE menu_items (
  id INTEGER PRIMARY KEY, menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE, text TEXT NOT NULL, url TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE pages (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  content TEXT NOT NULL, published_on TEXT NOT NULL, updated_at TEXT, is_gallery INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE redirects (id INTEGER PRIMARY KEY, from_path TEXT NOT NULL, to_path TEXT NOT NULL, permanent INTEGER NOT NULL DEFAULT 0);

CREATE TABLE themes (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
  published_revision_id INTEGER REFERENCES theme_revisions(id), draft_revision_id INTEGER REFERENCES theme_revisions(id),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- Immutable. `files` maps a path to its sha256, size and content type; `bundle` is the sha256 of
-- the JSON in R2 that holds every template and theme.json.
CREATE TABLE theme_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, theme_id INTEGER NOT NULL REFERENCES themes(id) ON DELETE CASCADE, number INTEGER,
  files TEXT NOT NULL, metadata TEXT NOT NULL, bundle TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  published_at TEXT, UNIQUE (theme_id, number)
);
-- Publishing is one UPDATE of the pointer. The number comes with it, or neither happens.
CREATE TRIGGER theme_published AFTER UPDATE OF published_revision_id ON themes WHEN NEW.published_revision_id IS NOT NULL
BEGIN
  UPDATE theme_revisions SET
    number = (SELECT COALESCE(MAX(number), 0) + 1 FROM theme_revisions WHERE theme_id = NEW.id),
    published_at = strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')
  WHERE id = NEW.published_revision_id AND number IS NULL;
END;

CREATE TABLE site (
  id INTEGER PRIMARY KEY CHECK (id = 1), title TEXT NOT NULL DEFAULT '', tagline TEXT NOT NULL DEFAULT '', site_url TEXT NOT NULL DEFAULT '',
  home_page_id INTEGER REFERENCES pages(id) ON DELETE SET NULL, home_feed_mode TEXT NOT NULL DEFAULT 'blog',
  home_feed_redirect INTEGER NOT NULL DEFAULT 0, favicon_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  site_author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, active_theme TEXT NOT NULL DEFAULT '', robots_txt TEXT NOT NULL DEFAULT '',
  main_menu_id INTEGER REFERENCES menus(id) ON DELETE SET NULL, footer_menu_id INTEGER REFERENCES menus(id) ON DELETE SET NULL,
  comments_enabled INTEGER NOT NULL DEFAULT 0, feed_placement TEXT NOT NULL DEFAULT '{}', activity_units TEXT NOT NULL DEFAULT 'imperial',
  -- Signs preview links and confirm tokens.
  secret TEXT NOT NULL
);
INSERT INTO site (id, secret) VALUES (1, lower(hex(randomblob(32))));

CREATE TABLE hcards (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL DEFAULT '', nickname TEXT NOT NULL DEFAULT '',
  given_name TEXT NOT NULL DEFAULT '', family_name TEXT NOT NULL DEFAULT '', uid TEXT NOT NULL DEFAULT '', org_name TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', locality TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '',
  country_name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE hcard_urls (id INTEGER PRIMARY KEY, hcard_id INTEGER NOT NULL REFERENCES hcards(id) ON DELETE CASCADE, value TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'other');
CREATE TABLE hcard_photos (
  id INTEGER PRIMARY KEY, hcard_id INTEGER NOT NULL REFERENCES hcards(id) ON DELETE CASCADE, file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  value TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, family TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active',
  is_public INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '', stack TEXT NOT NULL DEFAULT '[]', color TEXT NOT NULL DEFAULT '',
  logo_id INTEGER REFERENCES files(id) ON DELETE SET NULL, featured INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
  started_on TEXT, runs_on TEXT NOT NULL DEFAULT '', live_url TEXT NOT NULL DEFAULT '', repo_url TEXT NOT NULL DEFAULT ''
);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'article',
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, content TEXT NOT NULL, mf2 TEXT NOT NULL DEFAULT '{}', deleted INTEGER NOT NULL DEFAULT 0,
  published_on TEXT, like_of TEXT NOT NULL DEFAULT '', repost_of TEXT NOT NULL DEFAULT '', in_reply_to TEXT NOT NULL DEFAULT '',
  bookmark_of TEXT NOT NULL DEFAULT '', project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, source TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT NOT NULL DEFAULT '', source_url TEXT NOT NULL DEFAULT ''
);
CREATE INDEX posts_listing ON posts (kind, published_on DESC) WHERE deleted = 0;
CREATE INDEX posts_newest ON posts (published_on DESC) WHERE deleted = 0;
CREATE UNIQUE INDEX posts_source ON posts (source, source_id) WHERE source_id <> '';

CREATE TABLE tags (id INTEGER PRIMARY KEY, tag TEXT NOT NULL UNIQUE);
CREATE TABLE post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX post_tags_tag ON post_tags (tag_id);

CREATE TABLE attachments (
  id INTEGER PRIMARY KEY, owner_type TEXT NOT NULL CHECK (owner_type IN ('post', 'page')), owner_id INTEGER NOT NULL,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX attachments_owner ON attachments (owner_type, owner_id, sort_order);

-- Bearer tokens, by the sha256 of the token. The token itself is never stored.
CREATE TABLE tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', scopes TEXT NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT, revoked INTEGER NOT NULL DEFAULT 0
);

-- A theme file on its way to a draft. The bytes are in R2 under uploads/<id>, once they arrive.
CREATE TABLE uploads (
  id TEXT PRIMARY KEY, token_id INTEGER NOT NULL REFERENCES tokens(id) ON DELETE CASCADE, size INTEGER, expires_at TEXT NOT NULL
);
