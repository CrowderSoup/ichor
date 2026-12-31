-- Files on their way from someone's device to storage. One is at pending/<id> until it is complete, and then it is a file of the site, or
-- something that a theme, a post or a list of feeds is made from. docs/design/uploads.md has the whole of it.
CREATE TABLE incoming (
  id TEXT PRIMARY KEY,
  -- What it is for: file, photo, picture, track, theme, theme-file, feeds.
  purpose TEXT NOT NULL,
  name TEXT NOT NULL, kind TEXT NOT NULL, extension TEXT NOT NULL, size INTEGER NOT NULL CHECK (size > 0),
  -- The agent that sends it. NULL for the owner.
  token_id INTEGER REFERENCES tokens(id) ON DELETE CASCADE,
  -- sending, then ready. A film is cleaning in between, and one that can't be kept is refused.
  state TEXT NOT NULL DEFAULT 'sending' CHECK (state IN ('sending', 'cleaning', 'ready', 'refused')),
  why TEXT NOT NULL DEFAULT '',
  file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE INDEX incoming_old ON incoming (expires_at);

-- What agents sent for themes, which goes the same way now.
DROP TABLE uploads;
