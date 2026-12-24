-- The reader: sites the owner follows, and what they post. Nobody else sees any of it.
CREATE TABLE feeds (
  id INTEGER PRIMARY KEY,
  -- What was asked for, and which site that turned out to be. A site can have moved in between.
  address TEXT NOT NULL UNIQUE,
  site_url TEXT NOT NULL DEFAULT '',
  -- "" until it is found. For a site without a feed it is the page whose marked-up posts are read.
  feed_url TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'feed' CHECK (kind IN ('feed', 'page')),
  -- The feeds the site offers: [[address, what it is called], ...]
  choices TEXT NOT NULL DEFAULT '[]',
  name TEXT NOT NULL DEFAULT '',
  -- Whether the owner chose the name. If not, the site's own takes its place once it is known.
  is_named INTEGER NOT NULL DEFAULT 0,
  photo TEXT NOT NULL DEFAULT '',
  -- 'gone' is no longer followed, but posts of it may be kept.
  level TEXT NOT NULL DEFAULT 'edition' CHECK (level IN ('front', 'edition', 'passing', 'paused', 'gone')),
  -- What to ask with, so that a feed that didn't change isn't sent again, and its digest for those that send it anyway.
  etag TEXT NOT NULL DEFAULT '',
  modified TEXT NOT NULL DEFAULT '',
  digest TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL,
  -- When it last answered.
  fetched_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  next_try_at TEXT,
  tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX feeds_due ON feeds (next_try_at) WHERE next_try_at IS NOT NULL;

CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  -- Cleaned: only tags and attributes that packages/html/clean.blood writes.
  html TEXT NOT NULL DEFAULT '',
  lead TEXT NOT NULL DEFAULT '',
  words INTEGER NOT NULL DEFAULT 0,
  shape TEXT NOT NULL CHECK (shape IN ('long', 'note', 'passing')),
  photo TEXT NOT NULL DEFAULT '',
  alt TEXT NOT NULL DEFAULT '',
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  -- Null when its feed doesn't say.
  published_at TEXT,
  -- Which edition it is in: the first one to come out from this moment on.
  out_at TEXT NOT NULL,
  digest TEXT NOT NULL DEFAULT '',
  -- What is still to be asked for: 'page' for the rest of a text, 'photo' for the size of its picture.
  look TEXT NOT NULL DEFAULT '',
  kept_at TEXT,
  UNIQUE (feed_id, uid)
);
CREATE INDEX entries_out ON entries (out_at);
CREATE INDEX entries_look ON entries (id) WHERE look <> '';
CREATE INDEX entries_kept ON entries (kept_at) WHERE kept_at IS NOT NULL;

-- When editions come out, in minutes after midnight on the site's clock, and when the owner last read one.
CREATE TABLE reader (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  days TEXT NOT NULL DEFAULT 'daily' CHECK (days IN ('daily', 'weekdays', 'sundays')),
  minute INTEGER NOT NULL DEFAULT 360,
  read_at TEXT
);
INSERT INTO reader (id) VALUES (1);
