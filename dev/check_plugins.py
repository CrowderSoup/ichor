#!/usr/bin/env python3
"""Check that a plugin's tables are made on a site, as D1 does it. dev/tables.test.mjs has what they can do.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_plugins.py [http://localhost:8787]
"""
from checks import check, cron, db, done, one, until

many = lambda sql: [dict(r) for r in db.execute(sql)]
db.execute("INSERT INTO goals (id, title, slug, mode, target, starts_on, ends_on, kinds, activity_types, metric, is_active) VALUES (71, 'Run', 'run', 'strava_best', 21097.5, '2026-01-01', '2026-06-30', '[]', '[\"Run\"]', 'distance', 0)")
db.execute("INSERT INTO goals (id, title, slug, mode, target, year, tag_id) VALUES (72, 'Hike', 'hike', 'linked_posts', 40, 2026, (SELECT MIN(id) FROM tags))")
db.execute("INSERT INTO goal_items (goal_id, title, date) VALUES (72, 'It''s one', '2026-02-03')")
db.execute("INSERT INTO goal_posts (goal_id, post_id, declined) VALUES (72, 1, 0), (72, 1, 1), (72, 2, 1)")
cron()
until("the goals plugin is ready", "SELECT * FROM plugins WHERE name = 'goals'", want={"version": "0.1.0"})
check("nothing went wrong", one("SELECT * FROM collector_states WHERE name LIKE 'plugin-%'") is None)
for old, new in [("goals", "goals"), ("goal_items", "items")]:
    ids = [r["id"] for r in many(f"SELECT id FROM {old} ORDER BY id")]
    check(f"every row of {old} is there, with its id", ids and ids == [r["id"] for r in many(f"SELECT id FROM plugin_goals_{new} ORDER BY id")], ids)
run = one("SELECT * FROM plugin_goals_goals WHERE id = 71")
check("a goal keeps its number and days", (run["target"], run["year"], run["starts"], run["ends"], run["active"], run["revision"]) == (21097.5, None, "2026-01-01", "2026-06-30", 0, 1), run)
check("and what it counts", run["options"] == '{"kinds":[],"metric":"distance","sports":["Run"]}', run["options"])
check("a tag is there by name", one("SELECT tag FROM plugin_goals_goals WHERE id = 72")["tag"] == one("SELECT tag FROM tags ORDER BY id")["tag"])
check("a post counts or doesn't", many("SELECT post, counts FROM plugin_goals_picks WHERE goal = 72 ORDER BY post") == [{"post": 1, "counts": 1}, {"post": 2, "counts": 0}])

# A version that can't be made says so, and nothing of it is left.
db.execute("UPDATE plugins SET version = '0.0.1'")
db.execute("DROP INDEX \"plugin_goals_goals:unique:slug\"")
db.execute("ALTER TABLE plugin_goals_items DROP COLUMN url")
db.execute("CREATE TRIGGER refuse BEFORE INSERT ON plugins BEGIN SELECT RAISE(ABORT, 'not today'); END")
cron()
until("what goes wrong is said", "SELECT last_error LIKE '%not today%' AS said FROM collector_states WHERE name = 'plugin-goals'", want={"said": 1})
check("half of it isn't there", one("SELECT 1 FROM pragma_table_info('plugin_goals_items') WHERE name = 'url'") is None and one("SELECT COUNT(*) AS n FROM plugin_goals_picks WHERE goal = 72")["n"] == 2)
db.execute("DROP TRIGGER refuse")
cron()
until("the next time it works", "SELECT version FROM plugins WHERE name = 'goals'", want={"version": "0.1.0"})
check("and what was missing is there", one("SELECT url FROM plugin_goals_items LIMIT 1") == {"url": ""} and one("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'plugin_goals_goals:unique:slug'")["n"] == 1)
check("and it isn't a problem anymore", one("SELECT * FROM collector_states WHERE name LIKE 'plugin-%'") is None)
done()
