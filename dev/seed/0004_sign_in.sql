-- The owner's key here is "local-owner-key".
INSERT INTO owner_key VALUES (1, 'df4279f0bed5a8bef012f48f4db09dc983d85af5bc39f0bb30384fc6f52f4240', '2026-12-22T00:00:00.000+00:00');
INSERT INTO posts (title, slug, kind, author_id, content, published_on) VALUES
  ('Not yet', 'a-draft', 'article', 1, 'Still thinking.', NULL),
  ('Soon', 'scheduled', 'article', 1, 'Wait for it.', '2099-01-01T09:00:00.000+00:00');
