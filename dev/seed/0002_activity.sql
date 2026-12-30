-- More for the stream, the project pages and the homepage. The dates are around December 2026.
UPDATE projects SET family = 'indieweb', status = 'active', featured = 1, started_on = '2026-12-01', runs_on = 'Cloudflare Workers', forge = 'forgejo', repo_name = 'avery/ichor', repo_url = 'https://git.example.com/avery/ichor', live_url = 'https://ichor.example.com' WHERE id = 1;
INSERT INTO files (id, kind, key, alt_text, created_at) VALUES (1, 'image', 'seed/logo.png', '', '2026-12-01T00:00:00.000+00:00'), (2, 'image', 'seed/trail.jpg', 'A muddy trail', '2026-12-01T00:00:00.000+00:00');
INSERT INTO projects (id, name, slug, family, status, is_public, description, stack, color, logo_id, featured, sort_order, forge, repo_name, repo_url) VALUES
  (3, 'Kettle', 'kettle', 'hardware', 'maintained', 1, 'A kettle that *knows* things.' || char(10) || char(10) || 'It boils & beeps.', '["c","pcb","solder"]', '', 1, 0, 2, 'github', 'avery/kettle', 'https://github.com/avery/kettle'),
  (4, 'Attic', 'attic', '', 'retired', 1, '', '[]', '#336699', NULL, 0, 1, '', '', ''),
  (5, 'Notebook', 'notebook', 'indieweb', 'paused', 1, 'Notes.', '["go"]', '#aa3355', NULL, 0, 3, '', '', '');
INSERT INTO subjects (id, plugin, row_id, name, slug, path, is_public, place) SELECT id, 'projects', id, name, slug, '/projects/' || slug || '/', is_public, sort_order FROM projects WHERE id NOT IN (SELECT id FROM subjects);
INSERT INTO related_projects (project_id, other_id) VALUES (1, 5), (5, 1), (1, 2), (2, 1), (1, 3), (3, 1);
INSERT INTO commits (id, project_id, sha, subject, authored_at, url) VALUES
  (1, 1, '0000000000000000000000000000000000000001', 'Merge branch ''dev'' 1', '2026-12-22T06:30:00.000+00:00', 'https://git.example.com/c/1'),
  (2, 1, '0000000000000000000000000000000000000002', 'Fix <escaping> & quotes 2', '2026-12-22T07:30:00.000+00:00', 'https://git.example.com/c/2'),
  (3, 1, '0000000000000000000000000000000000000003', 'wip 3', '2026-12-21T08:30:00.000+00:00', 'https://git.example.com/c/3'),
  (4, 1, '0000000000000000000000000000000000000004', 'Write the docs 4', '2026-12-21T09:30:00.000+00:00', 'https://git.example.com/c/4'),
  (5, 1, '0000000000000000000000000000000000000005', 'chore(deps): bump x from 1 to 2 5', '2026-12-21T10:30:00.000+00:00', 'https://git.example.com/c/5'),
  (6, 1, '0000000000000000000000000000000000000006', 'Teach it to wait 6', '2026-12-21T11:30:00.000+00:00', 'https://git.example.com/c/6'),
  (7, 1, '0000000000000000000000000000000000000007', 'Add the parser 7', '2026-12-21T12:30:00.000+00:00', 'https://git.example.com/c/7'),
  (8, 1, '0000000000000000000000000000000000000008', 'Merge branch ''dev'' 8', '2026-12-16T13:30:00.000+00:00', 'https://git.example.com/c/8'),
  (9, 1, '0000000000000000000000000000000000000009', 'Fix <escaping> & quotes 9', '2026-12-16T14:30:00.000+00:00', 'https://git.example.com/c/9'),
  (10, 1, '000000000000000000000000000000000000000a', 'wip 10', '2026-12-16T15:30:00.000+00:00', 'https://git.example.com/c/10'),
  (11, 1, '000000000000000000000000000000000000000b', 'Write the docs 11', '2026-12-16T16:30:00.000+00:00', 'https://git.example.com/c/11'),
  (12, 1, '000000000000000000000000000000000000000c', 'chore(deps): bump x from 1 to 2 12', '2026-12-16T17:30:00.000+00:00', 'https://git.example.com/c/12'),
  (13, 1, '000000000000000000000000000000000000000d', 'Teach it to wait 13', '2026-12-16T18:30:00.000+00:00', 'https://git.example.com/c/13'),
  (14, 1, '000000000000000000000000000000000000000e', 'Add the parser 14', '2026-12-16T19:30:00.000+00:00', 'https://git.example.com/c/14'),
  (15, 1, '000000000000000000000000000000000000000f', 'Merge branch ''dev'' 15', '2026-12-16T06:30:00.000+00:00', 'https://git.example.com/c/15'),
  (16, 1, '0000000000000000000000000000000000000010', 'Fix <escaping> & quotes 16', '2026-12-16T07:30:00.000+00:00', 'https://git.example.com/c/16'),
  (17, 1, '0000000000000000000000000000000000000011', 'wip 17', '2026-12-16T08:30:00.000+00:00', 'https://git.example.com/c/17'),
  (18, 1, '0000000000000000000000000000000000000012', 'Write the docs 18', '2026-12-16T09:30:00.000+00:00', 'https://git.example.com/c/18'),
  (19, 1, '0000000000000000000000000000000000000013', 'chore(deps): bump x from 1 to 2 19', '2026-12-16T10:30:00.000+00:00', 'https://git.example.com/c/19'),
  (20, 1, '0000000000000000000000000000000000000014', 'Teach it to wait 20', '2026-12-16T11:30:00.000+00:00', 'https://git.example.com/c/20'),
  (21, 1, '0000000000000000000000000000000000000015', 'Add the parser 21', '2026-12-08T12:30:00.000+00:00', 'https://git.example.com/c/21'),
  (22, 1, '0000000000000000000000000000000000000016', 'Merge branch ''dev'' 22', '2026-12-08T13:30:00.000+00:00', 'https://git.example.com/c/22'),
  (23, 1, '0000000000000000000000000000000000000017', 'Fix <escaping> & quotes 23', '2026-12-08T14:30:00.000+00:00', 'https://git.example.com/c/23'),
  (24, 1, '0000000000000000000000000000000000000018', 'wip 24', '2026-11-11T15:30:00.000+00:00', 'https://git.example.com/c/24'),
  (25, 1, '0000000000000000000000000000000000000019', 'Write the docs 25', '2026-10-02T16:30:00.000+00:00', 'https://git.example.com/c/25'),
  (26, 1, '000000000000000000000000000000000000001a', 'chore(deps): bump x from 1 to 2 26', '2026-07-15T17:30:00.000+00:00', 'https://git.example.com/c/26'),
  (27, 3, '000000000000000000000000000000000000001b', 'Teach it to wait 27', '2026-12-03T06:30:00.000+00:00', 'https://git.example.com/c/27'),
  (28, 3, '000000000000000000000000000000000000001c', 'Add the parser 28', '2026-09-20T07:30:00.000+00:00', 'https://git.example.com/c/28'),
  (29, 3, '000000000000000000000000000000000000001d', 'Merge branch ''dev'' 29', '2025-02-02T08:30:00.000+00:00', 'https://git.example.com/c/29'),
  (30, 2, '000000000000000000000000000000000000001e', 'Fix <escaping> & quotes 30', '2026-12-22T06:30:00.000+00:00', 'https://git.example.com/c/30'),
  (31, 2, '000000000000000000000000000000000000001f', 'wip 31', '2026-12-22T07:30:00.000+00:00', 'https://git.example.com/c/31'),
  (32, 2, '0000000000000000000000000000000000000020', 'Write the docs 32', '2026-12-22T08:30:00.000+00:00', 'https://git.example.com/c/32'),
  (33, 2, '0000000000000000000000000000000000000021', 'chore(deps): bump x from 1 to 2 33', '2026-12-22T09:30:00.000+00:00', 'https://git.example.com/c/33'),
  (34, 5, '0000000000000000000000000000000000000022', 'Teach it to wait 34', '2026-06-20T06:30:00.000+00:00', 'https://git.example.com/c/34'),
  (35, 1, '0000000000000000000000000000000000000023', 'From a wrong clock', '2199-01-01T00:00:00.000+00:00', '');
INSERT INTO releases (id, project_id, tag, prerelease, url, released_at, tagged_at, release_id, post_id) VALUES
  (1, 1, 'v0.1', 0, 'https://example.com/r/1', '2026-12-16T07:00:00.000+00:00', '2026-12-16T06:45:00.000+00:00', '1', 7),
  (2, 2, 'v1', 0, 'https://example.com/r/2', '2026-12-16T08:00:00.000+00:00', NULL, '2', 8),
  (3, 1, 'v0.2-rc1', 1, 'https://example.com/r/3', '2026-12-20T07:00:00.000+00:00', '2026-12-20T07:00:00.000+00:00', '', NULL),
  (4, 3, '2024.1', 0, '', '2025-02-03T07:00:00.000+00:00', NULL, '', NULL);
INSERT INTO posts (id, title, slug, kind, author_id, content, mf2, published_on, subject_id, source, source_id, source_url) VALUES
  (20, 'Week 50 in IndieWeb', 'week-50', 'digest', 1, '### Ichor

3 commits

- Add the parser 1', '{}', '2026-12-14T07:00:00.000+00:00', NULL, 'digest', '2026-12-07:indieweb', ''),
  (21, 'Week 51 in IndieWeb', 'week-51', 'digest', 1, '### Ichor

13 commits', '{}', '2026-12-21T07:00:00.000+00:00', NULL, 'digest', '2026-12-14:indieweb', ''),
  (22, 'Notes on the kettle', 'notes-on-the-kettle', 'article', 1, 'Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling Boiling.', '{}', '2026-12-05T12:00:00.000+00:00', 3, 'manual', '', ''),
  (23, 'Ichor diary 0', 'ichor-diary-0', 'article', 1, 'Entry 0, *short*.', '{}', '2026-11-10T12:00:00.000+00:00', 1, 'manual', '', ''),
  (24, 'Ichor diary 1', 'ichor-diary-1', 'article', 1, 'Entry 1, *short*.', '{}', '2026-11-11T12:00:00.000+00:00', 1, 'manual', '', ''),
  (25, 'Ichor diary 2', 'ichor-diary-2', 'article', 1, 'Entry 2, *short*.', '{}', '2026-11-12T12:00:00.000+00:00', 1, 'manual', '', ''),
  (26, 'Ichor diary 3', 'ichor-diary-3', 'article', 1, 'Entry 3, *short*.', '{}', '2026-11-13T12:00:00.000+00:00', 1, 'manual', '', ''),
  (27, 'Ichor diary 4', 'ichor-diary-4', 'article', 1, 'Entry 4, *short*.', '{}', '2026-11-14T12:00:00.000+00:00', 1, 'manual', '', ''),
  (28, 'Ichor diary 5', 'ichor-diary-5', 'article', 1, 'Entry 5, *short*.', '{}', '2026-11-15T12:00:00.000+00:00', 1, 'manual', '', ''),
  (40, 'Run 0', 'activity-0', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Run"],"x-distance":["1 mi"]}}]}', '2026-12-22T18:00:00.000+00:00', NULL, 'strava', '100', 'https://www.strava.com/activities/100'),
  (41, 'TrailRun 1', 'activity-1', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["TrailRun"],"x-distance":["1 mi"]}}]}', '2026-12-21T18:00:00.000+00:00', NULL, 'strava', '101', 'https://www.strava.com/activities/101'),
  (42, 'Walk 2', 'activity-2', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Walk"],"x-distance":["1 mi"]}}]}', '2026-12-21T18:00:00.000+00:00', NULL, 'strava', '102', 'https://www.strava.com/activities/102'),
  (43, 'Yoga 3', 'activity-3', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Yoga"],"x-distance":["1 mi"]}}]}', '2026-12-20T18:00:00.000+00:00', NULL, 'strava', '103', 'https://www.strava.com/activities/103'),
  (44, 'Run 4', 'activity-4', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Run"],"x-distance":["1 mi"]}}]}', '2026-12-13T18:00:00.000+00:00', NULL, 'strava', '104', 'https://www.strava.com/activities/104'),
  (45, 'Hike 5', 'activity-5', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Hike"],"x-distance":["1 mi"]}}]}', '2026-12-06T18:00:00.000+00:00', NULL, 'strava', '105', 'https://www.strava.com/activities/105'),
  (46, 'Hike 6', 'activity-6', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Hike"],"x-distance":["1 mi"]}}]}', '2026-12-01T18:00:00.000+00:00', NULL, 'strava', '106', 'https://www.strava.com/activities/106'),
  (47, 'GravelRide 7', 'activity-7', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["GravelRide"],"x-distance":["1 mi"]}}]}', '2026-11-28T18:00:00.000+00:00', NULL, 'strava', '107', 'https://www.strava.com/activities/107'),
  (48, 'Run 8', 'activity-8', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Run"],"x-distance":["1 mi"]}}]}', '2026-11-26T18:00:00.000+00:00', NULL, 'strava', '108', 'https://www.strava.com/activities/108'),
  (49, 'Run 9', 'activity-9', 'activity', 1, '', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Run"],"x-distance":["1 mi"]}}]}', '2026-09-01T18:00:00.000+00:00', NULL, 'strava', '109', 'https://www.strava.com/activities/109'),
  (60, 'By hand', 'activity-by-hand', 'activity', 1, 'No numbers.', '{"activity":[{"type":["h-activity"],"properties":{"name":["x"],"activity-type":["Swim"],"x-distance":["1 mi"]}}]}', '2026-12-19T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (61, 'A party', 'a-party', 'event', 1, 'Come over.', '{"event":{"name":"A party","start":"2026-12-31T20:00:00+00:00","location":"Here"}}', '2026-12-11T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (62, 'Coming', 'coming', 'rsvp', 1, '', '{"rsvp":"yes"}', '2026-12-10T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (63, 'A photo', 'a-photo', 'photo', 1, 'Mud.', '{}', '2026-12-09T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (70, '', 'old-note-0', 'note', 1, 'Old note 0.', '{}', '2026-10-01T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (71, '', 'old-note-1', 'note', 1, 'Old note 1.', '{}', '2026-10-02T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (72, '', 'old-note-2', 'note', 1, 'Old note 2.', '{}', '2026-10-03T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (73, '', 'old-note-3', 'note', 1, 'Old note 3.', '{}', '2026-10-04T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (74, '', 'old-note-4', 'note', 1, 'Old note 4.', '{}', '2026-10-05T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (75, '', 'old-note-5', 'note', 1, 'Old note 5.', '{}', '2026-10-06T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (76, '', 'old-note-6', 'note', 1, 'Old note 6.', '{}', '2026-10-07T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (77, '', 'old-note-7', 'note', 1, 'Old note 7.', '{}', '2026-10-08T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (78, '', 'old-note-8', 'note', 1, 'Old note 8.', '{}', '2026-10-09T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (79, '', 'old-note-9', 'note', 1, 'Old note 9.', '{}', '2026-10-10T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (80, '', 'old-note-10', 'note', 1, 'Old note 10.', '{}', '2026-10-11T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (81, '', 'old-note-11', 'note', 1, 'Old note 11.', '{}', '2026-10-12T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (82, '', 'old-note-12', 'note', 1, 'Old note 12.', '{}', '2026-10-13T12:00:00.000+00:00', NULL, 'manual', '', ''),
  (83, '', 'old-note-13', 'note', 1, 'Old note 13.', '{}', '2026-10-14T12:00:00.000+00:00', NULL, 'manual', '', '');
UPDATE posts SET in_reply_to = 'https://example.org/party' WHERE id = 62;
INSERT INTO activities (id, post_id, strava_id, activity_type, started_at, distance_m, moving_time_s, elevation_m, imported_at) VALUES
  (2, 40, '100', 'Run', '2026-12-22T16:30:00.000+00:00', 8046.7, 2700, 40.2, '2026-12-22T18:00:00.000+00:00'),
  (3, 41, '101', 'TrailRun', '2026-12-21T16:30:00.000+00:00', 12070.05, 5400, 312.4, '2026-12-21T18:00:00.000+00:00'),
  (4, 42, '102', 'Walk', '2026-12-21T16:30:00.000+00:00', 3218.68, 2400, NULL, '2026-12-21T18:00:00.000+00:00'),
  (5, 43, '103', 'Yoga', '2026-12-20T16:30:00.000+00:00', NULL, 3600, NULL, '2026-12-20T18:00:00.000+00:00'),
  (6, 44, '104', 'Run', '2026-12-13T16:30:00.000+00:00', 21097.5, 7323, 120.0, '2026-12-13T18:00:00.000+00:00'),
  (7, 45, '105', 'Hike', '2026-12-06T16:30:00.000+00:00', 9656.0, 9000, 700.5, '2026-12-06T18:00:00.000+00:00'),
  (8, 46, '106', 'Hike', '2026-12-01T16:30:00.000+00:00', 1000.0, NULL, 0, '2026-12-01T18:00:00.000+00:00'),
  (9, 47, '107', 'GravelRide', '2026-11-28T16:30:00.000+00:00', 40000.0, 6000, 250.0, '2026-11-28T18:00:00.000+00:00'),
  (10, 48, '108', 'Run', '2026-11-26T16:30:00.000+00:00', 5000.0, 1500, 10.0, '2026-11-26T18:00:00.000+00:00'),
  (11, 49, '109', 'Run', '2026-09-01T16:30:00.000+00:00', 10000.0, 3000, 10.0, '2026-09-01T18:00:00.000+00:00');
INSERT INTO attachments (id, owner_type, owner_id, file_id, role, sort_order) VALUES (1, 'post', 41, 2, 'photo', 0), (2, 'post', 63, 2, 'photo', 0);
INSERT INTO collected_posts (source, source_id, post_id, data) VALUES ('digest', '2026-12-07:indieweb', 20, '{"projects":[1,5]}'), ('digest', '2026-12-14:indieweb', 21, '{"projects":[1]}');
INSERT INTO post_tags (post_id, tag_id) VALUES (41, 1), (23, 1), (24, 1), (22, 3);
INSERT INTO goals (id, title, slug, note, mode, target, unit, year, starts_on, ends_on, tag_id, kinds, metric, activity_types, sort_order, is_active) VALUES
  (1, 'Read', 'read', 'Paper counts double.', 'items', 25, 'books', 2026, NULL, NULL, NULL, '[]', '', '[]', 0, 1),
  (2, 'Run a half', 'run-a-half', '', 'strava_best', 21097.5, '', 2026, NULL, NULL, NULL, '[]', 'distance', '["Run","TrailRun"]', 1, 1),
  (3, 'Write about Blood', 'write', '', 'linked_posts', 7, 'posts', 2026, NULL, NULL, 1, '[]', '', '[]', 2, 1),
  (4, 'Publish', 'publish', '', 'post_kinds', 1200, 'posts', NULL, '2026-01-01', '2027-06-30', NULL, '["article","photo"]', '', '[]', 3, 1),
  (5, 'Keep moving', 'moving', '', 'strava_best', 10800, '', 2026, NULL, NULL, NULL, '[]', 'moving_time', '[]', 4, 1),
  (6, 'Climb', 'climb', '', 'strava_best', 1000, '', 2026, NULL, NULL, NULL, '[]', 'elevation', '["Hike"]', 5, 1),
  (7, 'Last year', 'last-year', '', 'items', 2.5, 'things', 2025, NULL, NULL, NULL, '[]', '', '[]', 6, 1),
  (8, 'Dropped', 'dropped', '', 'items', 1, '', 2026, NULL, NULL, NULL, '[]', '', '[]', 7, 0);
INSERT INTO goal_items (goal_id, title, creator, date, url) VALUES (1, 'A Book', 'A. Writer', '2026-03-04', ''), (1, 'Undated & odd', '', NULL, 'https://example.com/b'),
  (1, 'Three', 'C', '2026-05-01', ''), (1, 'Four', 'D', '2026-06-01', ''), (1, 'Five', '', '2026-07-01', ''), (1, 'Six', '', '2026-07-01', ''), (1, 'Seven', '', '2026-07-09', '');
INSERT INTO goal_posts (goal_id, post_id, declined) VALUES (3, 2, 0), (3, 22, 1);
UPDATE site SET time_zone = 'America/Denver', clock_changes = '[[-1099511627776, -420], [1710061200, -360], [1730620800, -420], [1741510800, -360], [1762070400, -420], [1772960400, -360], [1793520000, -420], [1805014800, -360], [1825574400, -420], [1836464400, -360], [1857024000, -420], [1867914000, -360], [1888473600, -420], [1899363600, -360], [1919923200, -420], [1930813200, -360]]';
-- An evening run: the next day already in UTC, but not in Denver.
UPDATE activities SET started_at = substr(started_at, 1, 10) || 'T02:30:00.000+00:00' WHERE id = (SELECT MAX(id) FROM activities);
