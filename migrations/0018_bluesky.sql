-- Bluesky is an account like the others now, and its posts know whose they are: at://<account>/...
DROP INDEX accounts_one_each;
CREATE UNIQUE INDEX accounts_one_each ON accounts (network) WHERE network IN ('mastodon', 'bluesky', 'strava');
UPDATE social_posts SET account = substr(remote_id, 6, instr(substr(remote_id, 6), '/') - 1) WHERE network = 'bluesky' AND account = '' AND remote_id LIKE 'at://%/%';
