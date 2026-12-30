-- A small site to look at locally. Never run this against a real one.
UPDATE users SET username = 'reader', first_name = 'Avery', last_name = 'Example', is_staff = 0 WHERE id = 1;
INSERT INTO menus (id, title) VALUES (1, 'Main'), (2, 'Footer');
INSERT INTO menu_items (menu_id, text, url, weight) VALUES (1, 'Blog', '/blog/', 1), (1, 'Colophon', '/page/colophon/', 2), (2, 'Feed', '/blog/feed/', 1);
UPDATE site SET title = 'Ichor', tagline = 'What the gods bleed', site_author_id = 1, main_menu_id = 1, footer_menu_id = 2, robots_txt = 'User-agent: *' || char(10) || 'Allow: /' || char(10);
INSERT INTO hcards (id, user_id, name, note, locality) VALUES (1, 1, 'Avery Example', 'I write *things*.', 'Somewhere');
INSERT INTO hcard_urls (hcard_id, value, kind) VALUES (1, 'https://example.com/@avery', 'profile'), (1, 'avery@example.com', 'email');
INSERT INTO pages (title, slug, author_id, content, published_on) VALUES
  ('Colophon', 'colophon', 1, '## Made of' || char(10) || char(10) || 'Blood, Artery and D1.' || char(10) || char(10) || '## Parts' || char(10) || '' || char(10) || '| Part | For | `a|b` |' || char(10) || '|:-----|:---:|------:|' || char(10) || '| Blood | *the* language | 1 |' || char(10) || '| [D1](https://d1.example/) | rows \| more | <b>2</b> |' || char(10) || '| short |' || char(10) || '| # not a heading | - nor a list | 1. nor this |' || char(10) || '' || char(10) || 'a | b' || char(10) || '--|--' || char(10) || 'x & y | z' || char(10) || '' || char(10) || '| One |' || char(10) || '|-----|' || char(10) || '| `c` |' || char(10) || '' || char(10) || 'not | a table' || char(10) || 'here' || char(10) || '' || char(10) || '![A jar](/static/jar.png)', '2026-01-02T03:04:05.000+00:00'),
  ('Now', 'now', 1, 'Writing a site in **Blood**.', '2026-12-01T00:00:00.000+00:00');
INSERT INTO projects (id, name, slug, is_public, description, stack, color) VALUES
  (1, 'Ichor', 'ichor', 1, 'A site in Blood.', '["blood","sql"]', '#b8860b'), (2, 'Secret', 'secret', 0, 'Hidden.', '[]', '');
-- Written as they were before projects were a plugin, which then takes them over.
INSERT INTO subjects (id, plugin, row_id, name, slug, path, is_public, place) SELECT id, 'projects', id, name, slug, '/projects/' || slug || '/', is_public, sort_order FROM projects WHERE id NOT IN (SELECT id FROM subjects);
INSERT INTO posts (id, title, slug, kind, author_id, content, mf2, published_on, like_of, in_reply_to, subject_id, source, source_id, source_url) VALUES
  (1, 'Hello from Blood', 'hello-from-blood', 'article', 1, 'First words, with `code` & <em>HTML</em>.' || char(10) || char(10) || '## Why' || char(10) || char(10) || 'Because.' || char(10) || char(10) || '## Why' || char(10) || char(10) || '```python' || char(10) || 'print("$5 {{ not a tag }}")' || char(10) || '```', '{}', '2026-12-20T15:04:05.000+00:00', '', '', 1, 'manual', '', ''),
  (2, 'An older one', 'an-older-one', 'article', 1, 'Older — but café ☕.' || char(10) || char(10) || '![Broth](https://cdn.example/broth.jpg)' || char(10) || char(10) || '| a | b |' || char(10) || '|---|---|' || char(10) || '| 1 | 2 |', '{}', '2025-06-01T08:00:00.000+00:00', '', '', NULL, 'manual', '', ''),
  (3, '', 'a-note', 'note', 1, 'Just a note.', '{}', '2026-12-21T09:30:00.000+00:00', '', '', NULL, 'mastodon', '77', 'https://example.social/77'),
  (4, 'Liked', 'a-like', 'like', 1, 'Liked /blog/post/hello-from-blood/', '{}', '2026-12-19T09:30:00.000+00:00', '/blog/post/hello-from-blood/', '', NULL, 'manual', '', ''),
  (5, 'A reply', 'a-reply', 'reply', 1, 'I agree.', '{}', '2026-12-18T09:30:00.000+00:00', '', 'https://example.org/post', NULL, 'manual', '', ''),
  (6, 'Morning run', 'morning-run', 'activity', 1, 'Cold.', '{"activity":[{"type":["h-activity"],"properties":{"name":["Morning run"],"activity-type":["Run"],"x-total-time":["31:02"]}}]}', '2026-12-17T07:00:00.000+00:00', '', '', NULL, 'strava', '9', 'https://example.com/9'),
  (7, 'Ichor v0.1', 'ichor-v0-1', 'release', 1, '## What''s Changed' || char(10) || '* It runs by @avery in https://example.com/1', '{}', '2026-12-16T07:00:00.000+00:00', '', '', 1, 'forgejo', '1', 'https://example.com/r/1'),
  (8, 'Secret v1', 'secret-v1', 'release', 1, 'Shh.', '{}', '2026-12-16T08:00:00.000+00:00', '', '', 2, 'forgejo', '2', 'https://example.com/r/2'),
  (9, 'Tomorrow', 'from-the-future', 'article', 1, 'Not yet.', '{}', '2199-01-01T00:00:00.000+00:00', '', '', NULL, 'manual', '', ''),
  (10, 'Gone', 'deleted-post', 'article', 1, 'Deleted.', '{}', '2026-01-01T00:00:00.000+00:00', '', '', NULL, 'manual', '', '');
UPDATE posts SET deleted = 1 WHERE id = 10;
INSERT INTO tags (id, tag) VALUES (1, 'blood'), (2, 'start-here'), (3, 'web');
INSERT INTO post_tags (post_id, tag_id) VALUES (1, 1), (1, 3), (1, 2), (3, 1);
INSERT INTO redirects (from_path, to_path, permanent) VALUES ('/old', '/page/colophon/', 1);
-- The token "local-dev-token", for local MCP only.
INSERT INTO tokens (hash, name, scopes, created_at) VALUES ('0cd48eed49739dfdd99efaef37d251aae5a80866e5954763c6597943fff5ce9b', 'local', 'read themes', '2026-12-22T00:00:00.000+00:00');
