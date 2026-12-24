-- A new site has someone whose site it is. Without them a card that is saved has nobody to belong to, and is never shown.
-- A site that has people already, because it was brought over, stays as it is.
INSERT INTO users (id, username, is_staff) SELECT 1, 'owner', 1 WHERE NOT EXISTS (SELECT 1 FROM users);
UPDATE site SET site_author_id = 1 WHERE site_author_id IS NULL AND (SELECT group_concat(username) FROM users) = 'owner';
-- A card that was saved before this: the newest is the one that was meant.
UPDATE hcards SET user_id = 1 WHERE id = (SELECT MAX(id) FROM hcards)
  AND NOT EXISTS (SELECT 1 FROM hcards WHERE user_id IS NOT NULL) AND (SELECT group_concat(username) FROM users) = 'owner';
