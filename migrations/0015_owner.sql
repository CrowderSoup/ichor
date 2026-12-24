-- A new site has someone whose site it is. Without them a card that is saved has nobody to belong to, and is never shown.
-- A site that has people already, because it was brought over, stays as it is.
INSERT INTO users (id, username, is_staff) SELECT 1, 'owner', 1 WHERE NOT EXISTS (SELECT 1 FROM users);
UPDATE site SET site_author_id = 1 WHERE site_author_id IS NULL AND (SELECT group_concat(username) FROM users) = 'owner';
-- A card that was saved before this: the newest is the one that was meant.
UPDATE hcards SET user_id = 1 WHERE id = (SELECT MAX(id) FROM hcards)
  AND NOT EXISTS (SELECT 1 FROM hcards WHERE user_id IS NOT NULL) AND (SELECT group_concat(username) FROM users) = 'owner';
-- Bots aren't counted as people from the start. The rule is COMMON_BOTS in visits.blood, and Numbers, Bots can change it.
UPDATE site SET bot_rule = '(?i)(bot|spider|crawl|slurp|fetcher|feed|rss|archive|curl|wget|python-|httpx|go-http-client|okhttp|java/|libwww|scrapy|headless|mastodon|misskey|akkoma|friendica|gptbot|claude|perplexity|monitor|preview)', filters_bots = 1
  WHERE bot_rule = '' AND filters_bots = 0 AND NOT EXISTS (SELECT 1 FROM visits) AND (SELECT group_concat(username) FROM users) = 'owner';
