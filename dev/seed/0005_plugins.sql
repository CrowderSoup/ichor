-- What the plugins had made of a site's goals and projects, with their tables as they make them (plugins/*/plugin.json).
INSERT INTO plugins (name, version, is_on, seen) VALUES ('goals', '1.0.0', 1, -1), ('projects', '1.1.0', 1, -1);
CREATE TABLE "plugin_goals_goals" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "title" TEXT NOT NULL DEFAULT '', "slug" TEXT NOT NULL DEFAULT '', "note" TEXT NOT NULL DEFAULT '', "mode" TEXT NOT NULL DEFAULT '', "target" REAL NOT NULL DEFAULT 0, "unit" TEXT NOT NULL DEFAULT '', "year" INTEGER DEFAULT NULL, "starts" TEXT DEFAULT NULL, "ends" TEXT DEFAULT NULL, "tag" TEXT NOT NULL DEFAULT '', "options" TEXT NOT NULL DEFAULT 'null', "place" INTEGER NOT NULL DEFAULT 0, "active" INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX "plugin_goals_goals:unique:slug" ON "plugin_goals_goals" ("slug");
CREATE TABLE "plugin_goals_items" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "goal" INTEGER NOT NULL REFERENCES "plugin_goals_goals"(id) ON DELETE CASCADE, "title" TEXT NOT NULL DEFAULT '', "creator" TEXT NOT NULL DEFAULT '', "day" TEXT DEFAULT NULL, "url" TEXT NOT NULL DEFAULT '');
CREATE INDEX "plugin_goals_items:index:goal" ON "plugin_goals_items" ("goal");
CREATE TABLE "plugin_goals_picks" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "goal" INTEGER NOT NULL REFERENCES "plugin_goals_goals"(id) ON DELETE CASCADE, "post" INTEGER NOT NULL REFERENCES "posts"(id) ON DELETE CASCADE, "counts" INTEGER NOT NULL DEFAULT 0);
CREATE INDEX "plugin_goals_picks:index:goal" ON "plugin_goals_picks" ("goal");
CREATE INDEX "plugin_goals_picks:index:post" ON "plugin_goals_picks" ("post");
CREATE TABLE "plugin_projects_families" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "name" TEXT NOT NULL DEFAULT '', "slug" TEXT NOT NULL DEFAULT '', "place" INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX "plugin_projects_families:unique:slug" ON "plugin_projects_families" ("slug");
CREATE TABLE "plugin_projects_projects" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "name" TEXT NOT NULL DEFAULT '', "slug" TEXT NOT NULL DEFAULT '', "public" INTEGER NOT NULL DEFAULT 0, "family" INTEGER DEFAULT NULL REFERENCES "plugin_projects_families"(id) ON DELETE SET NULL, "status" TEXT NOT NULL DEFAULT '', "description" TEXT NOT NULL DEFAULT '', "stack" TEXT NOT NULL DEFAULT 'null', "color" TEXT NOT NULL DEFAULT '', "logo" INTEGER DEFAULT NULL REFERENCES "files"(id) ON DELETE SET NULL, "featured" INTEGER NOT NULL DEFAULT 0, "place" INTEGER NOT NULL DEFAULT 0, "started" TEXT DEFAULT NULL, "runs_on" TEXT NOT NULL DEFAULT '', "live_url" TEXT NOT NULL DEFAULT '', "repo_url" TEXT NOT NULL DEFAULT '', "forge" TEXT NOT NULL DEFAULT '', "repo" TEXT NOT NULL DEFAULT '', "repo_id" TEXT NOT NULL DEFAULT '', "branch" TEXT NOT NULL DEFAULT '', "hidden" INTEGER NOT NULL DEFAULT 0, "skipped" TEXT DEFAULT NULL);
CREATE INDEX "plugin_projects_projects:index:family" ON "plugin_projects_projects" ("family");
CREATE INDEX "plugin_projects_projects:index:logo" ON "plugin_projects_projects" ("logo");
CREATE UNIQUE INDEX "plugin_projects_projects:unique:slug" ON "plugin_projects_projects" ("slug");
CREATE TABLE "plugin_projects_related" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "project" INTEGER NOT NULL REFERENCES "plugin_projects_projects"(id) ON DELETE CASCADE, "other" INTEGER NOT NULL REFERENCES "plugin_projects_projects"(id) ON DELETE CASCADE);
CREATE INDEX "plugin_projects_related:index:project" ON "plugin_projects_related" ("project");
CREATE INDEX "plugin_projects_related:index:other" ON "plugin_projects_related" ("other");
CREATE UNIQUE INDEX "plugin_projects_related:unique:project,other" ON "plugin_projects_related" ("project", "other");
CREATE TABLE "plugin_projects_commits" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "project" INTEGER NOT NULL REFERENCES "plugin_projects_projects"(id) ON DELETE CASCADE, "sha" TEXT NOT NULL DEFAULT '', "subject" TEXT NOT NULL DEFAULT '', "at" TEXT NOT NULL, "url" TEXT NOT NULL DEFAULT '', "seen" INTEGER NOT NULL DEFAULT 0);
CREATE INDEX "plugin_projects_commits:index:project" ON "plugin_projects_commits" ("project");
CREATE INDEX "plugin_projects_commits:index:at" ON "plugin_projects_commits" ("at");
CREATE INDEX "plugin_projects_commits:index:project,at" ON "plugin_projects_commits" ("project", "at");
CREATE UNIQUE INDEX "plugin_projects_commits:unique:project,sha" ON "plugin_projects_commits" ("project", "sha");
CREATE TABLE "plugin_projects_releases" (id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL DEFAULT 1, "project" INTEGER NOT NULL REFERENCES "plugin_projects_projects"(id) ON DELETE CASCADE, "tag" TEXT NOT NULL DEFAULT '', "sha" TEXT NOT NULL DEFAULT '', "at" TEXT NOT NULL, "tagged" TEXT DEFAULT NULL, "prerelease" INTEGER NOT NULL DEFAULT 0, "url" TEXT NOT NULL DEFAULT '', "release_id" TEXT NOT NULL DEFAULT '', "post" INTEGER DEFAULT NULL REFERENCES "posts"(id) ON DELETE SET NULL, "source_id" TEXT NOT NULL DEFAULT '');
CREATE INDEX "plugin_projects_releases:index:project" ON "plugin_projects_releases" ("project");
CREATE INDEX "plugin_projects_releases:index:post" ON "plugin_projects_releases" ("post");
CREATE INDEX "plugin_projects_releases:index:project,at" ON "plugin_projects_releases" ("project", "at");
CREATE UNIQUE INDEX "plugin_projects_releases:unique:project,tag" ON "plugin_projects_releases" ("project", "tag");
INSERT INTO "plugin_goals_goals" (id, revision, title, slug, note, mode, target, unit, year, starts, ends, tag, options, place, active) VALUES
  (1, 1, 'Read', 'read', 'Paper counts double.', 'items', 25.0, 'books', 2026, NULL, NULL, '', '{"kinds":[],"metric":"","sports":[]}', 0, 1),
  (2, 1, 'Run a half', 'run-a-half', '', 'strava_best', 21097.5, '', 2026, NULL, NULL, '', '{"kinds":[],"metric":"distance","sports":["Run","TrailRun"]}', 1, 1),
  (3, 1, 'Write about Blood', 'write', '', 'linked_posts', 7.0, 'posts', 2026, NULL, NULL, 'blood', '{"kinds":[],"metric":"","sports":[]}', 2, 1),
  (4, 1, 'Publish', 'publish', '', 'post_kinds', 1200.0, 'posts', NULL, '2026-01-01', '2027-06-30', '', '{"kinds":["article","photo"],"metric":"","sports":[]}', 3, 1),
  (5, 1, 'Keep moving', 'moving', '', 'strava_best', 10800.0, '', 2026, NULL, NULL, '', '{"kinds":[],"metric":"moving_time","sports":[]}', 4, 1),
  (6, 1, 'Climb', 'climb', '', 'strava_best', 1000.0, '', 2026, NULL, NULL, '', '{"kinds":[],"metric":"elevation","sports":["Hike"]}', 5, 1),
  (7, 1, 'Last year', 'last-year', '', 'items', 2.5, 'things', 2025, NULL, NULL, '', '{"kinds":[],"metric":"","sports":[]}', 6, 1),
  (8, 1, 'Dropped', 'dropped', '', 'items', 1.0, '', 2026, NULL, NULL, '', '{"kinds":[],"metric":"","sports":[]}', 7, 0);
INSERT INTO "plugin_goals_items" (id, revision, goal, title, creator, day, url) VALUES
  (1, 1, 1, 'A Book', 'A. Writer', '2026-03-04', ''),
  (2, 1, 1, 'Undated & odd', '', NULL, 'https://example.com/b'),
  (3, 1, 1, 'Three', 'C', '2026-05-01', ''),
  (4, 1, 1, 'Four', 'D', '2026-06-01', ''),
  (5, 1, 1, 'Five', '', '2026-07-01', ''),
  (6, 1, 1, 'Six', '', '2026-07-01', ''),
  (7, 1, 1, 'Seven', '', '2026-07-09', '');
INSERT INTO "plugin_goals_picks" (id, revision, goal, post, counts) VALUES
  (1, 1, 3, 2, 1),
  (2, 1, 3, 22, 0);
INSERT INTO "plugin_projects_families" (id, revision, name, slug, place) VALUES
  (1, 1, 'IndieWeb', 'indieweb', 2),
  (2, 1, 'Hardware', 'hardware', 3);
INSERT INTO "plugin_projects_projects" (id, revision, name, slug, public, family, status, description, stack, color, logo, featured, place, started, runs_on, live_url, repo_url, forge, repo, repo_id, branch, hidden, skipped) VALUES
  (1, 1, 'Ichor', 'ichor', 1, 1, 'active', 'A site in Blood.', '["blood","sql"]', '#b8860b', NULL, 1, 0, '2026-12-01', 'Cloudflare Workers', 'https://ichor.example.com', 'https://git.example.com/avery/ichor', 'forgejo', 'avery/ichor', '', 'main', 0, NULL),
  (2, 1, 'Secret', 'secret', 0, NULL, 'active', 'Hidden.', '[]', '', NULL, 0, 0, NULL, '', '', '', '', '', '', 'main', 0, NULL),
  (3, 1, 'Kettle', 'kettle', 1, 2, 'maintained', 'A kettle that *knows* things.' || char(10) || '' || char(10) || 'It boils & beeps.', '["c","pcb","solder"]', '', 1, 0, 2, NULL, '', '', 'https://github.com/avery/kettle', 'github', 'avery/kettle', '', 'main', 0, NULL),
  (4, 1, 'Attic', 'attic', 1, NULL, 'retired', '', '[]', '#336699', NULL, 0, 1, NULL, '', '', '', '', '', '', 'main', 0, NULL),
  (5, 1, 'Notebook', 'notebook', 1, 1, 'paused', 'Notes.', '["go"]', '#aa3355', NULL, 0, 3, NULL, '', '', '', '', '', '', 'main', 0, NULL);
INSERT INTO "plugin_projects_related" (id, revision, project, other) VALUES
  (1, 1, 1, 2),
  (2, 1, 1, 3),
  (3, 1, 1, 5),
  (4, 1, 2, 1),
  (5, 1, 3, 1),
  (6, 1, 5, 1);
INSERT INTO "plugin_projects_commits" (id, revision, project, sha, subject, at, url, seen) VALUES
  (1, 1, 1, '0000000000000000000000000000000000000001', 'Merge branch ''dev'' 1', '2026-12-22T06:30:00.000+00:00', 'https://git.example.com/c/1', 0),
  (2, 1, 1, '0000000000000000000000000000000000000002', 'Fix <escaping> & quotes 2', '2026-12-22T07:30:00.000+00:00', 'https://git.example.com/c/2', 0),
  (3, 1, 1, '0000000000000000000000000000000000000003', 'wip 3', '2026-12-21T08:30:00.000+00:00', 'https://git.example.com/c/3', 0),
  (4, 1, 1, '0000000000000000000000000000000000000004', 'Write the docs 4', '2026-12-21T09:30:00.000+00:00', 'https://git.example.com/c/4', 0),
  (5, 1, 1, '0000000000000000000000000000000000000005', 'chore(deps): bump x from 1 to 2 5', '2026-12-21T10:30:00.000+00:00', 'https://git.example.com/c/5', 0),
  (6, 1, 1, '0000000000000000000000000000000000000006', 'Teach it to wait 6', '2026-12-21T11:30:00.000+00:00', 'https://git.example.com/c/6', 0),
  (7, 1, 1, '0000000000000000000000000000000000000007', 'Add the parser 7', '2026-12-21T12:30:00.000+00:00', 'https://git.example.com/c/7', 0),
  (8, 1, 1, '0000000000000000000000000000000000000008', 'Merge branch ''dev'' 8', '2026-12-16T13:30:00.000+00:00', 'https://git.example.com/c/8', 0),
  (9, 1, 1, '0000000000000000000000000000000000000009', 'Fix <escaping> & quotes 9', '2026-12-16T14:30:00.000+00:00', 'https://git.example.com/c/9', 0),
  (10, 1, 1, '000000000000000000000000000000000000000a', 'wip 10', '2026-12-16T15:30:00.000+00:00', 'https://git.example.com/c/10', 0),
  (11, 1, 1, '000000000000000000000000000000000000000b', 'Write the docs 11', '2026-12-16T16:30:00.000+00:00', 'https://git.example.com/c/11', 0),
  (12, 1, 1, '000000000000000000000000000000000000000c', 'chore(deps): bump x from 1 to 2 12', '2026-12-16T17:30:00.000+00:00', 'https://git.example.com/c/12', 0),
  (13, 1, 1, '000000000000000000000000000000000000000d', 'Teach it to wait 13', '2026-12-16T18:30:00.000+00:00', 'https://git.example.com/c/13', 0),
  (14, 1, 1, '000000000000000000000000000000000000000e', 'Add the parser 14', '2026-12-16T19:30:00.000+00:00', 'https://git.example.com/c/14', 0),
  (15, 1, 1, '000000000000000000000000000000000000000f', 'Merge branch ''dev'' 15', '2026-12-16T06:30:00.000+00:00', 'https://git.example.com/c/15', 0),
  (16, 1, 1, '0000000000000000000000000000000000000010', 'Fix <escaping> & quotes 16', '2026-12-16T07:30:00.000+00:00', 'https://git.example.com/c/16', 0),
  (17, 1, 1, '0000000000000000000000000000000000000011', 'wip 17', '2026-12-16T08:30:00.000+00:00', 'https://git.example.com/c/17', 0),
  (18, 1, 1, '0000000000000000000000000000000000000012', 'Write the docs 18', '2026-12-16T09:30:00.000+00:00', 'https://git.example.com/c/18', 0),
  (19, 1, 1, '0000000000000000000000000000000000000013', 'chore(deps): bump x from 1 to 2 19', '2026-12-16T10:30:00.000+00:00', 'https://git.example.com/c/19', 0),
  (20, 1, 1, '0000000000000000000000000000000000000014', 'Teach it to wait 20', '2026-12-16T11:30:00.000+00:00', 'https://git.example.com/c/20', 0),
  (21, 1, 1, '0000000000000000000000000000000000000015', 'Add the parser 21', '2026-12-08T12:30:00.000+00:00', 'https://git.example.com/c/21', 0),
  (22, 1, 1, '0000000000000000000000000000000000000016', 'Merge branch ''dev'' 22', '2026-12-08T13:30:00.000+00:00', 'https://git.example.com/c/22', 0),
  (23, 1, 1, '0000000000000000000000000000000000000017', 'Fix <escaping> & quotes 23', '2026-12-08T14:30:00.000+00:00', 'https://git.example.com/c/23', 0),
  (24, 1, 1, '0000000000000000000000000000000000000018', 'wip 24', '2026-11-11T15:30:00.000+00:00', 'https://git.example.com/c/24', 0),
  (25, 1, 1, '0000000000000000000000000000000000000019', 'Write the docs 25', '2026-10-02T16:30:00.000+00:00', 'https://git.example.com/c/25', 0),
  (26, 1, 1, '000000000000000000000000000000000000001a', 'chore(deps): bump x from 1 to 2 26', '2026-07-15T17:30:00.000+00:00', 'https://git.example.com/c/26', 0),
  (27, 1, 3, '000000000000000000000000000000000000001b', 'Teach it to wait 27', '2026-12-03T06:30:00.000+00:00', 'https://git.example.com/c/27', 0),
  (28, 1, 3, '000000000000000000000000000000000000001c', 'Add the parser 28', '2026-09-20T07:30:00.000+00:00', 'https://git.example.com/c/28', 0),
  (29, 1, 3, '000000000000000000000000000000000000001d', 'Merge branch ''dev'' 29', '2025-02-02T08:30:00.000+00:00', 'https://git.example.com/c/29', 0),
  (30, 1, 2, '000000000000000000000000000000000000001e', 'Fix <escaping> & quotes 30', '2026-12-22T06:30:00.000+00:00', 'https://git.example.com/c/30', 0),
  (31, 1, 2, '000000000000000000000000000000000000001f', 'wip 31', '2026-12-22T07:30:00.000+00:00', 'https://git.example.com/c/31', 0),
  (32, 1, 2, '0000000000000000000000000000000000000020', 'Write the docs 32', '2026-12-22T08:30:00.000+00:00', 'https://git.example.com/c/32', 0),
  (33, 1, 2, '0000000000000000000000000000000000000021', 'chore(deps): bump x from 1 to 2 33', '2026-12-22T09:30:00.000+00:00', 'https://git.example.com/c/33', 0),
  (34, 1, 5, '0000000000000000000000000000000000000022', 'Teach it to wait 34', '2026-06-20T06:30:00.000+00:00', 'https://git.example.com/c/34', 0),
  (35, 1, 1, '0000000000000000000000000000000000000023', 'From a wrong clock', '2199-01-01T00:00:00.000+00:00', '', 0);
INSERT INTO "plugin_projects_releases" (id, revision, project, tag, sha, at, tagged, prerelease, url, release_id, post, source_id) VALUES
  (1, 1, 1, 'v0.1', '', '2026-12-16T07:00:00.000+00:00', '2026-12-16T06:45:00.000+00:00', 0, 'https://example.com/r/1', '1', 7, ''),
  (2, 1, 2, 'v1', '', '2026-12-16T08:00:00.000+00:00', NULL, 0, 'https://example.com/r/2', '2', 8, ''),
  (3, 1, 1, 'v0.2-rc1', '', '2026-12-20T07:00:00.000+00:00', '2026-12-20T07:00:00.000+00:00', 1, 'https://example.com/r/3', '', NULL, ''),
  (4, 1, 3, '2024.1', '', '2025-02-03T07:00:00.000+00:00', NULL, 0, '', '', NULL, '');
INSERT INTO "collected_posts" (id, source, source_id, post_id, fingerprint, withdrawn, data) VALUES
  (1, 'digest', '2026-12-07:indieweb', 20, '', 0, '{"projects":[1,5]}'),
  (2, 'digest', '2026-12-14:indieweb', 21, '', 0, '{"projects":[1]}'),
  (3, 'forgejo', '1', 7, '', 0, '{"facts":{"id":1,"tag":"v0.1","__str__":"v0.1","url":"https://example.com/r/1","sha":"","version":"0.1","prerelease":false,"released_at":{"$date":"2026-12-16T07:00:00.000+00:00"},"tagged_at":{"$date":"2026-12-16T06:45:00.000+00:00"}}}'),
  (4, 'forgejo', '2', 8, '', 0, '{"facts":{"id":2,"tag":"v1","__str__":"v1","url":"https://example.com/r/2","sha":"","version":"1","prerelease":false,"released_at":{"$date":"2026-12-16T08:00:00.000+00:00"},"tagged_at":null}}');
UPDATE subjects SET place = 0, details = '{"id":1,"name":"Ichor","__str__":"Ichor","slug":"ichor","get_absolute_url":"/projects/ichor/","status":"active","get_status_display":"Active","description":"A site in Blood.","html":{"$safe":"<p>A site in Blood.</p>"},"summary":"A site in Blood.","family":"indieweb","get_family_display":"IndieWeb","forge":"forgejo","get_forge_display":"Forgejo","stack":["blood","sql"],"color":"#b8860b","repo_url":"https://git.example.com/avery/ichor","live_url":"https://ichor.example.com","runs_on":"Cloudflare Workers","sort_order":0,"featured":true,"started_on":{"$date":"2026-12-01"},"logo_url":""}' WHERE id = 1;
UPDATE subjects SET place = 0, details = '{}' WHERE id = 2;
UPDATE subjects SET place = 2, details = '{"id":3,"name":"Kettle","__str__":"Kettle","slug":"kettle","get_absolute_url":"/projects/kettle/","status":"maintained","get_status_display":"Maintained","description":"A kettle that *knows* things.\n\nIt boils & beeps.","html":{"$safe":"<p>A kettle that <em>knows</em> things.</p>\n<p>It boils &amp; beeps.</p>"},"summary":"A kettle that knows things.\nIt boils & beeps.","family":"hardware","get_family_display":"Hardware","forge":"github","get_forge_display":"GitHub","stack":["c","pcb","solder"],"color":"","repo_url":"https://github.com/avery/kettle","live_url":"","runs_on":"","sort_order":2,"featured":false,"started_on":null,"logo_url":"/media/seed/logo.png"}' WHERE id = 3;
UPDATE subjects SET place = 1, details = '{"id":4,"name":"Attic","__str__":"Attic","slug":"attic","get_absolute_url":"/projects/attic/","status":"retired","get_status_display":"Retired","description":"","html":{"$safe":""},"summary":"","family":"","get_family_display":"","forge":"","get_forge_display":"","stack":[],"color":"#336699","repo_url":"","live_url":"","runs_on":"","sort_order":1,"featured":false,"started_on":null,"logo_url":""}' WHERE id = 4;
UPDATE subjects SET place = 3, details = '{"id":5,"name":"Notebook","__str__":"Notebook","slug":"notebook","get_absolute_url":"/projects/notebook/","status":"paused","get_status_display":"Paused","description":"Notes.","html":{"$safe":"<p>Notes.</p>"},"summary":"Notes.","family":"indieweb","get_family_display":"IndieWeb","forge":"","get_forge_display":"","stack":["go"],"color":"#aa3355","repo_url":"","live_url":"","runs_on":"","sort_order":3,"featured":false,"started_on":null,"logo_url":""}' WHERE id = 5;
