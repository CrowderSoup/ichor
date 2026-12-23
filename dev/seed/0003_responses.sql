-- Responses to the post "Hello from Blood" (1), with one of each status, and a few elsewhere.
INSERT INTO webmentions (id, source, target, kind, status, incoming, post_id, created_at, updated_at) VALUES
  (1, 'https://Alice.example/likes/1', 'http://localhost:8787/blog/post/hello-from-blood/', 'like', 'accepted', 1, 1, '2026-12-20T10:00:00.000+00:00', '2026-12-20T10:00:00.000+00:00'),
  (2, 'https://bob.example/note', 'http://localhost:8787/blog/post/hello-from-blood/', 'reply', 'accepted', 1, 1, '2026-12-21T10:00:00.000+00:00', '2026-12-21T10:00:00.000+00:00'),
  (3, 'https://carol.example/quiet', 'http://localhost:8787/blog/post/hello-from-blood/', 'reply', 'accepted', 1, 1, '2026-12-20T11:00:00.000+00:00', '2026-12-20T11:00:00.000+00:00'),
  (4, 'https://dan.example/repost', 'http://localhost:8787/blog/post/hello-from-blood/', 'repost', 'accepted', 1, 1, '2026-12-20T12:00:00.000+00:00', '2026-12-20T12:00:00.000+00:00'),
  (5, 'https://eve.example/pending', 'http://localhost:8787/blog/post/hello-from-blood/', 'reply', 'pending', 1, 1, '2026-12-20T12:00:00.000+00:00', '2026-12-20T12:00:00.000+00:00'),
  (6, 'https://eve.example/rejected', 'http://localhost:8787/blog/post/hello-from-blood/', 'like', 'rejected', 1, 1, '2026-12-20T12:00:00.000+00:00', '2026-12-20T12:00:00.000+00:00'),
  (7, 'https://brid.gy/like/mastodon/@me@example.social/1/2', 'http://localhost:8787/blog/post/hello-from-blood/', 'like', 'accepted', 1, 1, '2026-12-20T09:00:00.000+00:00', '2026-12-20T09:00:00.000+00:00'),
  (8, 'https://brid.gy/like/bluesky/did:plc:x/1/2', 'http://localhost:8787/blog/post/hello-from-blood/', 'mention', 'accepted', 1, 1, '2026-12-20T09:30:00.000+00:00', '2026-12-20T09:30:00.000+00:00'),
  (9, 'http://localhost:8787/blog/post/a-reply/', 'https://example.org/post', 'reply', 'accepted', 0, 5, '2026-12-18T09:30:00.000+00:00', '2026-12-18T09:30:00.000+00:00'),
  -- Its post isn't known, but its address is.
  (10, 'https://frank.example/bookmark', 'http://localhost:8787/blog/post/an-older-one/', 'bookmark', 'accepted', 1, NULL, '2026-12-01T00:00:00.000+00:00', '2026-12-01T00:00:00.000+00:00'),
  (11, 'https://frank.example/path', '/blog/post/an-older-one/', 'like', 'accepted', 1, NULL, '2026-12-02T00:00:00.000+00:00', '2026-12-02T00:00:00.000+00:00');
INSERT INTO comments (id, post_id, author_name, author_url, content, created_at, status) VALUES
  (1, 1, 'Grace', 'https://grace.example/', 'Nice & short.' || char(10) || '<b>Really</b>', '2026-12-20T13:00:00.000+00:00', 'approved'),
  (2, 1, 'Spammer', 'https://spam.example/', 'Buy it.', '2026-12-20T13:30:00.000+00:00', 'spam'),
  (3, 1, 'Heidi', '', 'Later.', '2026-12-22T01:00:00.000+00:00', 'approved'),
  (4, 1, 'Ivan', '', 'Waiting.', '2026-12-22T02:00:00.000+00:00', 'pending');
INSERT INTO social_posts (id, network, remote_id, url, role, post_id, published_on, gone_at, created_at) VALUES
  (1, 'mastodon', 'example.social/1', 'https://example.social/@me/1', 'syndicated', 1, '2026-12-20T08:00:00.000+00:00', NULL, '2026-12-20T08:00:00.000+00:00'),
  (2, 'mastodon', 'example.social/2', 'https://example.social/@me/2', 'syndicated', 1, '2026-12-20T09:00:00.000+00:00', NULL, '2026-12-20T09:00:00.000+00:00'),
  (3, 'mastodon', 'example.social/77', 'https://example.social/77', 'origin', 3, '2026-12-21T09:30:00.000+00:00', NULL, '2026-12-21T09:30:00.000+00:00'),
  (4, 'bluesky', 'at://x/3', 'https://bsky.app/profile/x/post/3', 'crosspost', 3, '2026-12-21T09:31:00.000+00:00', NULL, '2026-12-21T09:31:00.000+00:00'),
  (5, 'bluesky', 'at://x/4', 'https://bsky.app/profile/x/post/4', 'syndicated', 2, '2026-12-21T09:31:00.000+00:00', '2026-12-22T00:00:00.000+00:00', '2026-12-21T09:31:00.000+00:00');
INSERT INTO social_authors (id, network, remote_id, name, handle, url, avatar_key) VALUES
  (1, 'mastodon', 'https://example.social/users/judy', 'Judy', '@judy@example.social', 'https://example.social/@judy', 'seed/trail.jpg'),
  (2, 'mastodon', 'https://example.social/users/me', 'Avery', '@me@example.social', 'https://example.social/@me', '');
INSERT INTO social_responses (id, post_id, social_post_id, network, remote_id, kind, author_id, is_owner, content, url, published_on, parent_id, status, created_at) VALUES
  (1, 1, 1, 'mastodon', 'l1', 'like', 1, 0, '', '', NULL, NULL, 'approved', '2026-12-20T14:00:00.000+00:00'),
  (2, 1, 1, 'mastodon', 'b1', 'repost', 1, 0, '', '', NULL, NULL, 'approved', '2026-12-20T14:01:00.000+00:00'),
  (3, 1, 1, 'mastodon', 'r1', 'reply', 1, 0, 'See https://example.com/a?b=1&c=2' || char(10) || 'ok?', 'https://example.social/@judy/3', '2026-12-20T15:00:00.000+00:00', NULL, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (4, 1, 1, 'mastodon', 'r2', 'reply', 2, 1, 'Yes!', 'https://example.social/@me/4', '2026-12-20T15:30:00.000+00:00', 3, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (5, 1, 1, 'mastodon', 'r3', 'reply', 1, 0, 'Two', 'https://example.social/@judy/5', '2026-12-20T15:40:00.000+00:00', 4, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (6, 1, 1, 'mastodon', 'r4', 'reply', 1, 0, 'Three', 'https://example.social/@judy/6', '2026-12-20T15:50:00.000+00:00', 5, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (7, 1, 1, 'mastodon', 'r5', 'reply', 1, 0, 'Four', 'https://example.social/@judy/7', '2026-12-20T16:00:00.000+00:00', 6, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (8, 1, 1, 'mastodon', 'r6', 'reply', 1, 0, 'Too deep', 'https://example.social/@judy/8', '2026-12-20T16:10:00.000+00:00', 7, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (9, 1, 1, 'mastodon', 'r7', 'reply', 1, 0, 'Hidden', '', '2026-12-20T16:20:00.000+00:00', NULL, 'rejected', '2026-12-20T16:00:00.000+00:00'),
  (10, 1, 1, 'mastodon', 'r8', 'reply', 1, 0, 'To someone hidden', '', '2026-12-20T14:30:00.000+00:00', 9, 'approved', '2026-12-20T16:00:00.000+00:00'),
  (11, 1, 1, 'mastodon', 'r9', 'reply', NULL, 0, 'By nobody', '', '2026-12-20T14:40:00.000+00:00', NULL, 'approved', '2026-12-20T16:00:00.000+00:00');
INSERT INTO posts (id, title, slug, kind, author_id, content, published_on, like_of, bookmark_of) VALUES
  (370, 'A page elsewhere', 'like-elsewhere', 'like', 1, 'Liked https://example.net/page', '2026-12-11T12:00:00.000+00:00', 'https://example.net/page', ''),
  (371, 'A mute page', 'bookmark-elsewhere', 'bookmark', 1, 'Read it.', '2026-12-11T13:00:00.000+00:00', '', 'https://example.net/mute');
INSERT INTO link_targets (url, data, fetched_at) VALUES
  ('https://bob.example/note', '{"original_url":"https://bob.example/note","summary_excerpt":"I <3 this","summary_truncated":false,"summary_text":"I <3 this","summary_html":null,"title":null,"author_name":"Bob","author_url":"https://bob.example/","author_photo":"https://bob.example/me.jpg"}', '2026-12-21T10:00:00.000+00:00'),
  ('https://carol.example/quiet', NULL, '2026-12-20T11:00:00.000+00:00'),
  ('https://example.org/post', '{"original_url":"https://example.org/post","summary_excerpt":"A \"quoted\" start...","summary_truncated":true,"summary_text":"A \"quoted\" start and more","summary_html":"<p>x</p>","title":"The post","author_name":"Ken","author_url":"https://example.org/","author_photo":"/static/img/default-avatar.svg"}', '2026-12-18T09:30:00.000+00:00'),
  ('https://example.net/page', '{"original_url":"https://example.net/page","summary_excerpt":"","summary_truncated":false,"summary_text":"","summary_html":null,"title":"A title"}', '2026-12-11T12:00:00.000+00:00'),
  ('https://example.net/mute', NULL, '2026-12-11T13:00:00.000+00:00');
