#!/usr/bin/env python3
"""Check that a plugin's tables are made on a site, as D1 does it, and that what it shows is kept up. dev/tables.test.mjs and
dev/goals.test.mjs have the rest.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_plugins.py [http://localhost:8787]
"""
import json
import time

from checks import check, cron, db, done, http_, one, until

many = lambda sql: [dict(r) for r in db.execute(sql)]
db.execute("INSERT INTO goals (id, title, slug, mode, target, starts_on, ends_on, kinds, activity_types, metric, is_active) VALUES (71, 'Run', 'run', 'strava_best', 21097.5, '2026-01-01', '2026-06-30', '[]', '[\"Run\"]', 'distance', 0)")
db.execute("INSERT INTO goals (id, title, slug, mode, target, year, tag_id) VALUES (72, 'Hike', 'hike', 'linked_posts', 40, 2026, (SELECT MIN(id) FROM tags))")
db.execute("INSERT INTO goal_items (goal_id, title, date) VALUES (72, 'It''s one', '2026-02-03')")
db.execute("INSERT INTO goal_posts (goal_id, post_id, declined) VALUES (72, 1, 0), (72, 1, 1), (72, 2, 1)")
cron()
until("the goals plugin is ready", "SELECT * FROM plugins WHERE name = 'goals'", want={"version": "1.0.0"})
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
until("the next time it works", "SELECT version FROM plugins WHERE name = 'goals'", want={"version": "1.0.0"})
check("and what was missing is there", one("SELECT url FROM plugin_goals_items LIMIT 1") == {"url": ""} and one("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'plugin_goals_goals:unique:slug'")["n"] == 1)
check("and it isn't a problem anymore", one("SELECT * FROM collector_states WHERE name LIKE 'plugin-%'") is None)

# What it shows is made in the background, and again after what could change it.
shown = lambda: {g["goal"]["slug"]: g for g in json.loads(one("SELECT json_group_object(at, json(value)) AS shown FROM plugin_shown WHERE plugin = 'goals'")["shown"]).get("goals", [])}


def waits(what, ok):
    for _ in range(60):
        if ok(shown()):
            return check(what, True)
        time.sleep(0.25)
    check(what, False, shown())


year = one("SELECT strftime('%Y', 'now') AS y")["y"]
db.execute("UPDATE plugin_goals_goals SET active = 0")
db.execute("INSERT INTO plugin_goals_goals (id, revision, title, slug, mode, target, year, options, active) VALUES (73, 1, 'Scribble', 'scribble', 'post_kinds', 4, ?, '{\"kinds\":[\"note\"],\"metric\":\"\",\"sports\":[]}', 1)", (year,))
db.execute("UPDATE plugins SET shown_day = ''")
cron()
waits("what the plugin shows is kept", lambda s: "scribble" in s)
before = shown()["scribble"]["current"]
db.execute(f"INSERT INTO posts (id, title, slug, kind, content, published_on, went_live_at) VALUES (901, 'New', 'new-note', 'note', 'x', '{year}-01-01T12:00:00.000+00:00', '{year}-01-01T12:00:00.000+00:00')")
cron()
waits("a post counts", lambda s: s["scribble"]["current"] == before + 1)
row = lambda: one("SELECT changes, seen, shown_day FROM plugins")
until("it has seen all changes", "SELECT changes = seen AS all_seen FROM plugins", want={"all_seen": 1})
was = row()
db.execute("INSERT INTO posts (id, title, slug, kind, content) VALUES (902, 'Draft', 'draft-note', 'note', 'x')")
db.execute("UPDATE posts SET title = 'Draft 2' WHERE id = 902")
db.execute("UPDATE posts SET content = 'other words' WHERE id = 901")
check("a draft or other words change nothing", row() == was, row())
db.execute("DELETE FROM plugin_shown")
db.execute("UPDATE plugins SET shown_day = '2020-01-01'")
cron()
waits("a new day has it made again", lambda s: "scribble" in s)
# Someone changes something, and nobody waits for the next minute.
db.execute("UPDATE posts SET deleted = 1 WHERE id = 901")
same = {"Sec-Fetch-Site": "same-origin"}
owner = {**same, "Cookie": http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, same)[2]["Set-Cookie"].split(";")[0]}
db.execute("UPDATE plugin_goals_goals SET mode = 'items' WHERE id = 72")
check("a book is logged", http_("/admin/goals/do/", {"_act": "log", "_id": 72, "title": "Emma", "creator": ""}, {**owner, "Accept": "application/json"})[0] == 200)
waits("a change shows without the clock", lambda s: s["scribble"]["current"] == before)
check("it went well all along", one("SELECT * FROM collector_states WHERE name = 'plugin-goals'") is None)
done()
