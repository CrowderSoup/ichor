-- What the stream, the project pages and the homepage count: commits, versions, activities, goals.

ALTER TABLE projects ADD COLUMN default_branch TEXT NOT NULL DEFAULT 'main';
ALTER TABLE projects ADD COLUMN forge TEXT NOT NULL DEFAULT '';
-- owner/name on the forge, and the forge's own id for it, which survives renames.
ALTER TABLE projects ADD COLUMN repo_name TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN repo_id TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX projects_repo_name ON projects (forge, lower(repo_name)) WHERE repo_name <> '';
CREATE UNIQUE INDEX projects_repo_id ON projects (forge, repo_id) WHERE repo_id <> '';

-- The zone that days begin and end in, and its clock changes: [[seconds since 1970, minutes east of
-- UTC from then on], ..]. Without any it is UTC.
ALTER TABLE site ADD COLUMN time_zone TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE site ADD COLUMN clock_changes TEXT NOT NULL DEFAULT '[]';

-- When a post's mentions were sent, so that they are sent once. Null until it is live.
ALTER TABLE posts ADD COLUMN went_live_at TEXT;

-- Both directions are stored, so one lookup finds them.
CREATE TABLE related_projects (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, other_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, other_id)
) WITHOUT ROWID;

-- Commits on a project's default branch.
CREATE TABLE commits (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, sha TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '', authored_at TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', UNIQUE (project_id, sha)
);
CREATE INDEX commits_newest ON commits (authored_at DESC);
CREATE INDEX commits_project ON commits (project_id, authored_at DESC);

-- Versions: a release on the forge, or only a version tag. Only releases have a post.
CREATE TABLE releases (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, tag TEXT NOT NULL,
  prerelease INTEGER NOT NULL DEFAULT 0, url TEXT NOT NULL DEFAULT '', released_at TEXT NOT NULL, sha TEXT NOT NULL DEFAULT '', tagged_at TEXT,
  release_id TEXT NOT NULL DEFAULT '', source_id TEXT NOT NULL DEFAULT '', post_id INTEGER UNIQUE REFERENCES posts(id) ON DELETE SET NULL,
  UNIQUE (project_id, tag)
);
CREATE INDEX releases_newest ON releases (project_id, released_at DESC);

-- That a collector made a post, kept after the post is gone. A digest's source_id starts with the
-- Monday of its week, and data.projects has the ids of the projects in it.
CREATE TABLE collected_posts (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL, post_id INTEGER UNIQUE REFERENCES posts(id) ON DELETE SET NULL,
  fingerprint TEXT NOT NULL DEFAULT '', withdrawn INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', UNIQUE (source, source_id)
);

-- Strava's own numbers in meters and seconds. Null is unknown, which isn't zero.
CREATE TABLE activities (
  id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE, strava_id TEXT NOT NULL UNIQUE,
  activity_type TEXT NOT NULL DEFAULT '', started_at TEXT, distance_m REAL, moving_time_s INTEGER, elevation_m REAL,
  metrics_synced_at TEXT, synced_photo_ids TEXT NOT NULL DEFAULT '[]', imported_at TEXT NOT NULL
);
CREATE INDEX activities_started ON activities (started_at);

-- Something to reach in a year, or between two dates. A Strava target is in meters or seconds.
CREATE TABLE goals (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, note TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'items' CHECK (mode IN ('linked_posts', 'post_kinds', 'items', 'strava_best')),
  target REAL NOT NULL CHECK (target > 0), unit TEXT NOT NULL DEFAULT '', year INTEGER, starts_on TEXT, ends_on TEXT,
  tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL, kinds TEXT NOT NULL DEFAULT '[]', metric TEXT NOT NULL DEFAULT '',
  activity_types TEXT NOT NULL DEFAULT '[]', sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1,
  CHECK ((year IS NOT NULL AND starts_on IS NULL AND ends_on IS NULL) OR (year IS NULL AND starts_on IS NOT NULL AND ends_on >= starts_on))
);
CREATE TABLE goal_items (
  id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE, title TEXT NOT NULL, creator TEXT NOT NULL DEFAULT '',
  date TEXT, url TEXT NOT NULL DEFAULT ''
);
CREATE INDEX goal_items_goal ON goal_items (goal_id);
-- Posts picked for a goal, and ones the owner said don't count.
CREATE TABLE goal_posts (
  goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  declined INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (goal_id, post_id, declined)
) WITHOUT ROWID;
