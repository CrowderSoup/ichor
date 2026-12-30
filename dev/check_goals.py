#!/usr/bin/env python3
"""Check the pages that the goals plugin has in the admin, which are drawn from what it says. Next to Ichor's own for as long as
those are there.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_goals.py [http://localhost:8787]
"""
import hashlib
import html
import json
import re

from checks import check, cron, db, done, http_, one, until

SAME = {"Sec-Fetch-Site": "same-origin"}
AT = "/admin/plugins/goals/"
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]["Set-Cookie"].split(";")[0]}
rows = lambda sql, *args: [tuple(r) for r in db.execute(sql, args)]


def get(path, status=200, who=None):
    s, body, _ = http_(path, headers=owner if who is None else who)
    check(f"{path} is {status}", s == status, (s, body[-1500:]))
    return html.unescape(body)


def do(fields, status=200, accept="application/json", at=AT + "do/", who=None):
    pairs = [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])]
    s, text, h = http_(at, pairs, {**(owner if who is None else who), "Accept": accept})
    check(f"{fields} answers {status}", s == status, (s, text[-1500:]))
    return (json.loads(text) if text.startswith("{") else html.unescape(text)) if status != 302 else h


def fill(path):
    """What a browser would send for the form on a page."""
    inner = get(path)
    inner = inner[inner.index("data-whens"):]
    inner = inner[:inner.index("</form>")]
    out = {}
    for tag in re.findall(r"<input [^>]*>", inner):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
        if a.get("type") not in ("checkbox", "radio") or re.search(r"\schecked", tag):
            out.setdefault(a["name"], []).append(a.get("value", "on" if a.get("type") == "checkbox" else ""))
    for name, inside in re.findall(r'<select name="([^"]*)"[^>]*>(.*?)</select>', inner, re.S):
        chosen = re.search(r'value="([^"]*)" selected', inside)
        out[name] = chosen[1] if chosen else ""
    for name, inside in re.findall(r'<textarea name="([^"]*)"[^>]*>\n(.*?)</textarea>', inner, re.S):
        out[name] = inside.replace("\n", "\r\n")
    return out


def goal(slug):
    return one("SELECT * FROM plugin_goals_goals WHERE slug = ?", slug)


def items(n):
    return [r[0] for r in rows("SELECT title FROM plugin_goals_items WHERE goal = ? ORDER BY id", n)]


def undo(answer):
    return do(answer["undo"]["fields"], at=answer["undo"]["url"])


check("before it is set up, it says so", "still being set up" in get(AT) or one("SELECT 1 FROM plugins"))
db.execute("INSERT INTO goals (title, slug, mode, target, starts_on, ends_on) VALUES ('Long walk', 'long-walk', 'items', 1, '2022-03-01', '2023-06-30')")
db.execute("INSERT INTO goals (title, slug, mode, target, unit, year) VALUES ('Forty hikes', 'forty-hikes', 'linked_posts', 40, 'hikes', strftime('%Y', 'now'))")
for n, (title, when) in enumerate((("Solstice hike", "+0 days"), ("Hike to nowhere", "-1 hours"), ("Soup today", "+0 days"), ("Old hike", "-60 days"))):
    db.execute("INSERT INTO posts (title, slug, kind, content, published_on) VALUES (?, ?, 'article', 'x', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-1 seconds', ?))", (title, f"hike-{n}", when))
cron()
until("the plugin is ready", "SELECT version != '' AS ready, shown != '{}' AS shown FROM plugins WHERE name = 'goals'", want={"ready": 1, "shown": 1})


# --- The same as Ichor's own list
def cards(body):
    """The cards of a list as what is said on them, and where it leads."""
    out = []
    for card in re.findall(r'<section class="wb-card" id="[^"]*">(.*?)</section>', body, re.S):
        card = re.sub(r"/admin/(plugins/)?goals/", "GOALS/", card)
        links = re.findall(r'<a [^>]*href="([^"]*)"', card)
        parts = [" ".join(x.split()) for x in re.sub(r"<[^>]*>", "\n", card).split("\n") if x.strip()]
        out.append((sorted(" ".join(parts).replace(" ·", "").split()), links, re.findall(r'aria-valuenow="[^"]*"', card)))
    return out


for query in ("", "?year=2025", "?year=2022", "?year=1999", "?year=x"):
    old, new = get("/admin/goals/" + query), get(AT + query)
    check(f"the list {query} says the same", cards(old) == cards(new) and cards(old), "\n".join(f"{a}\n{b}" for a, b in zip(cards(old), cards(new)) if a != b))
    years = lambda body: re.findall(r'href="(?:/admin/plugins/goals/)?(\?year=\d+)"( aria-current="page")?', body)
    check("and has the same years", years(old) == years(new) and years(old), (years(old), years(new)))
    head = lambda body: re.sub(r"<[^>]*>", " ", body[body.index("<header class=\"wb-head"):body.index("</header>")]).split()
    check("and head", head(old) == head(new), (head(old), head(new)))
today = lambda body: re.search(r"<h2>Goals</h2>.*?</section>", body, re.S)[0].replace("/plugins/", "/")
check("so does its card on Today", re.sub(r"\s+", "", today(get("/admin/"))) == re.sub(r"\s+", "", today(get("/admin/?try=goals").split("<h2>Goals</h2>", 1)[1].join(["<h2>Goals</h2>", ""]).split("</section>", 1)[1])))

# --- The same as Ichor's own tools
ALL = "read site"
for scopes in (ALL, "read"):
    raw = "goals-" + scopes
    db.execute("INSERT INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', ?, '2026-01-01')", (hashlib.sha256(raw.encode()).hexdigest(), scopes))


def rpc(at, method, params, scopes=ALL):
    db.execute("DELETE FROM agent_log")  # which is what the limit counts
    status, answer, _ = http_(at, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), {"Authorization": f"Bearer goals-{scopes}", "Content-Type": "application/json"})
    check(f"{method} {params} answers", status == 200, (status, answer))
    return json.loads(answer)


OWN, PLUGIN = "/mcp", "/mcp?try=goals"
by_name = lambda at, scopes: {t["name"]: t for t in rpc(at, "tools/list", {}, scopes)["result"]["tools"]}
for scopes in (ALL, "read"):
    check(f"the same tools for {scopes}", by_name(OWN, scopes) == by_name(PLUGIN, scopes) and "list_goals" in by_name(OWN, scopes))


def both(name, scopes=ALL, /, **args):
    """What both say, which is the same. A plan is confirmed, and then it is what came of that."""
    said = [rpc(at, "tools/call", {"name": name, "arguments": args}, scopes)["result"] for at in (OWN, PLUGIN)]
    results = [r.get("structuredContent") or r["content"][0]["text"] for r in said]
    tokens = [r.pop("confirm_token", None) if isinstance(r, dict) else None for r in results]
    check(f"{name} {args} says the same", results[0] == results[1] and bool(tokens[0]) == bool(tokens[1]), "\n".join(json.dumps(r) for r in results))
    if not tokens[0]:
        return results[0]
    for at in (OWN, PLUGIN):
        check("it needs its own token", rpc(at, "tools/call", {"name": name, "arguments": {**args, "confirm_token": "x"}}, scopes)["result"]["isError"])
    done = [rpc(at, "tools/call", {"name": name, "arguments": {**args, "confirm_token": token}}, scopes)["result"] for at, token in zip((OWN, PLUGIN), tokens)]
    done = [r.get("structuredContent") or r["content"][0]["text"] for r in done]
    check(f"{name} {args} does the same", done[0] == done[1] and isinstance(done[0], dict), "\n".join(json.dumps(r) for r in done))
    return done[0]


check("all goals", len(both("list_goals", include_inactive=True)["goals"]) > len(both("list_goals")["goals"]) > 3)
both("list_goals", "read")
both("upsert_goal", "read", slug="x")
draft = "draft-for-goals"
db.execute("INSERT INTO posts (title, slug, kind, content) VALUES ('Draft', ?, 'note', 'x')", (draft,))
live = [r[0] for r in rows("SELECT slug FROM posts WHERE deleted = 0 AND went_live_at IS NOT NULL ORDER BY id LIMIT 3")]
for args in (
    {"slug": "soups"}, {"slug": "soups", "title": "Soups"}, {"slug": "soups", "title": "Soups\r\n", "mode": "items", "target": 12, "unit": "soups", "year": 2026, "note": "a\r\nb"}, {"slug": "soups", "target": 12}, {"slug": "soups"},
    {"slug": "soups", "target": 20.5, "starts_on": "2026-01-01", "ends_on": "2026-06-30"}, {"slug": "soups", "ends_on": "2026-07-30"}, {"slug": "soups", "ends_on": "2025-07-30"}, {"slug": "soups", "ends_on": "soon"}, {"slug": "soups", "year": 2026, "ends_on": "2026-01-01"},
    {"slug": "soups", "year": 26}, {"slug": "soups", "target": 0}, {"slug": "soups", "target": "x"}, {"slug": "soups", "title": "x" * 256}, {"slug": "soups", "unit": "x" * 33}, {"slug": "soups", "order": -3, "is_active": False}, {"slug": "so ups", "title": "x", "mode": "items", "target": 1},
    {"slug": "chosen", "title": "Picked", "mode": "linked_posts", "target": 2, "tag": "Slow Food", "posts": [live[1], f"https://example.com/blog/post/{live[0]}/", draft]}, {"slug": "chosen", "posts": [live[0], live[1], draft]}, {"slug": "chosen", "posts": [live[2]], "tag": None}, {"slug": "chosen", "posts": []}, {"slug": "chosen", "posts": ["none"]},
    {"slug": "far", "title": "Far", "mode": "strava_best", "metric": "distance", "activity_types": ["run", "TrailRun"], "target": 26.2}, {"slug": "far", "target": 26.2}, {"slug": "far", "title": "Farther"}, {"slug": "far", "metric": "elevation"}, {"slug": "far", "metric": "elevation", "target": 1500}, {"slug": "far", "metric": "moving_time", "target": 90},
    {"slug": "far", "activity_types": ["Naps"]}, {"slug": "far", "activity_types": []}, {"slug": "far", "mode": "items"}, {"slug": "far", "mode": "post_kinds", "kinds": ["article", "note"], "target": 7}, {"slug": "far", "kinds": []}, {"slug": "far", "kinds": ["poem"]}, {"slug": "k", "title": "k", "mode": "strava_best", "target": 1},
):
    both("upsert_goal", **args)
    both("list_goals", include_inactive=True)
for args in ({"goal": "soups", "title": ' "Pho" ', "creator": "Me", "date": "2026-02-03"}, {"goal": "soups", "title": "Ramen", "url": "https://example.com/r"}, {"goal": "far", "title": "x"}, {"goal": "none", "title": "x"}, {"goal": 'n"o', "title": "x"}, {"goal": "soups", "title": " "}, {"goal": "soups", "title": "é" * 513},
             {"goal": "soups", "title": "é" * 512}, {"goal": "soups", "title": "x", "creator": "x" * 256}, {"goal": "soups", "title": "x", "date": "then"}, {"goal": "soups", "title": "x", "url": "ftp://x"}):
    both("add_goal_item", **args)
item = next(g for g in both("list_goals", include_inactive=True)["goals"] if g["slug"] == "soups")["items"][0]["id"]
for args in ({"goal": "soups", "item_id": item}, {"goal": "soups", "item_id": item}, {"goal": "far", "item_id": item}, {"goal": "none", "item_id": 1}):
    both("remove_goal_item", **args)
both("list_goals", include_inactive=True)
# A plan is only good for what it saw.
plan = rpc(PLUGIN, "tools/call", {"name": "upsert_goal", "arguments": {"slug": "soups", "target": 30}})["result"]["structuredContent"]
db.execute("UPDATE plugin_goals_goals SET note = 'other', revision = revision + 1 WHERE slug = 'soups'")
late = rpc(PLUGIN, "tools/call", {"name": "upsert_goal", "arguments": {"slug": "soups", "target": 30, "confirm_token": plan["confirm_token"]}})["result"]
check("not when it changed since", late["isError"] and "fresh plan" in late["content"][0]["text"] and one("SELECT target FROM plugin_goals_goals WHERE slug = 'soups'")["target"] == 20.5, late)
check("and the log has what it said", one("SELECT tool, status FROM agent_log ORDER BY id DESC LIMIT 1") == {"tool": "upsert_goal", "status": "tool_error"})

# --- The form
for (n,) in rows("SELECT id FROM plugin_goals_goals ORDER BY id"):
    all_of = lambda: [[{k: v for k, v in dict(r).items() if k != "revision"} for r in db.execute(f"SELECT * FROM plugin_goals_{t} ORDER BY id")] for t in ("goals", "items", "picks")]
    before = all_of()
    do(fill(f"{AT}{n}/"))
    check(f"saving goal {n} as it is changes nothing", before == all_of(), [(a, b) for x, y in zip(before, all_of()) for a, b in zip(x, y) if a != b])
form = fill(AT + "new/")
year = one("SELECT strftime('%Y', 'now') AS y")["y"]
check("a new one starts with this year", form["year"] == [year] and form["mode"] == ["items"] and form["active"] == ["", "yes"], form)
form.update({"title": "Read more", "target": "12", "unit": "books"})
do({**form, "items[0].title": "Piranesi", "items[0].creator": "Susanna Clarke", "items[0].day": "2026-02-01"})
it = goal("read-more")
check("with what was logged", items(it["id"]) == ["Piranesi"] and '1<small class="wb-mono"> /12' in get(AT))
edit = fill(f"{AT}{it['id']}/")
do({**edit, "items[0].remove": "on", "items[1].title": "Dune"})
check("things come and go", items(it["id"]) == ["Dune"], items(it["id"]))
half = {**form, "title": "Half", "mode": "strava_best", "target": "13.1", "metric": "distance", "sports": "run, TrailRun, run"}
do(half)
check("a distance is typed in miles and kept in meters", (goal("half")["target"], json.loads(goal("half")["options"])["sports"]) == (21082.354, ["Run", "TrailRun"]), goal("half"))
db.execute("UPDATE plugin_goals_goals SET target = 21097 WHERE slug = 'half'")
edit = fill(f"{AT}{goal('half')['id']}/")
check("it shows rounded", edit["target"] == ["13.11"], edit)
do({**edit, "title": "Half!"})
check("and rounding doesn't change it", (goal("half")["title"], goal("half")["target"]) == ("Half!", 21097))
first, second = [r[0] for r in rows("SELECT slug FROM posts WHERE deleted = 0 ORDER BY id LIMIT 2")]
do({**form, "title": "Picked", "mode": "linked_posts", "tag": "Day Hike", "posts:posts": f"{first}\r\nhttps://example.com/blog/post/{second}/"})
check("posts are named by slug or address", len(rows("SELECT * FROM plugin_goals_picks WHERE goal = ?", goal("picked")["id"])) == 2 and goal("picked")["tag"] == "day-hike")
do({**form, "title": "Read more"})
check("two with one title have their own names", goal("read-more-2"))

count = lambda: [one(f"SELECT COUNT(*) AS n FROM plugin_goals_{t}")["n"] for t in ("goals", "items", "picks")]
was = count()
for bad, why in (({"mode": "post_kinds"}, "Pick at least one kind"), ({"mode": "strava_best"}, "Pick what to measure"), ({"sports": "Jog"}, "Jog isn't a Strava sport type"), ({"year": ""}, "Set a year, or a start date"),
                 ({"starts": "2026-01-01", "ends": "2026-02-01"}, "Set a year, or a start date"), ({"year": "", "starts": "2026-03-01", "ends": "2026-02-01"}, "isn't before it"), ({"posts:posts": "nope"}, "No post found for: nope"),
                 ({"target": "0"}, "above zero"), ({"target": "nan"}, "above zero"), ({"target": "0x10"}, "above zero"), ({"target": ""}, "above zero"), ({"slug": "read-more"}, "has this name"), ({"slug": "a b"}, "Use only letters"), ({"items[0].creator": "x"}, "Give it a title"),
                 ({"items[0].title": "x", "items[0].day": "2026-02-30"}, "valid date"), ({"items[0].title": "x", "items[0].url": "javascript:1"}, "valid URL"), ({"year": "26"}, "four-digit"), ({"title": ""}, "Say what you want"), ({"title": "x" * 256}, "at most 255"),
                 ({"mode": "magic"}, "Choose how it counts"), ({"kinds[]": ["", "poem"]}, "Choose from the list"), ({"metric": "mood"}, "Pick what to measure"), ({"tag": "!!!"}, "letters or numbers")):
    body = do({**form, "title": "<Bad>", **bad}, accept="text/html")
    check(f"{bad}: {why}", "Nothing was saved yet." in body and why in body, body[-4000:])
    check("what was typed is still there", "title" in bad or 'value="<Bad>"' in body, body[-4000:])
body = do({**form, "title": "Bad", "items[1].creator": "Second", "items[0].title": "", "items[2].title": "Third"}, accept="text/html")
check("a problem is with its row, without the empty ones", re.search(r'name="items\[0\]\.title"[^>]*><ul class="errorlist">', body) and 'name="items[1].title" value="Third"' in body, re.findall(r"<input[^>]*items[^>]*>", body))
check("and nothing was saved", count() == was)
for left_out in ("title", "year", "kinds[]", "active"):
    status, text, _ = http_(AT + "do/", [(k, x) for k, v in form.items() if k != left_out for x in (v if isinstance(v, list) else [v])], {**owner, "Accept": "application/json"})
    check(f"a form without {left_out} doesn't break anything", status in (200, 400), (status, text[-800:]))

# --- Small things on the list
log = {"_act": "log", "_id": it["id"], "_page": "", "title": "Emma", "creator": "Jane Austen"}
answer = do(log)
check("logging says how far along it is", answer["text"] == "Logged. That's 2 of 12." and items(it["id"]) == ["Dune", "Emma"], answer)
undo(answer)
check("and can be undone", items(it["id"]) == ["Dune"])
check("once", "can't be undone" in do(answer["undo"]["fields"], 400, at=answer["undo"]["url"])["text"])
do({**log, "title": " "}, 400)
do({**log, "_id": 9999}, 404)
do({**log, "_act": "dance"}, 404)

hikes = goal("forty-hikes")["id"]


def offered():
    body = get(AT)
    return re.findall(r'href="/blog/post/(hike-\d)/', body[body.index(f'id="card-{hikes}"'):].split("</section>")[0].split("wb-plain")[0])


check("recent posts that sound like it are offered", offered() == ["hike-0", "hike-1"], offered())
ids = [r[0] for r in rows("SELECT id FROM posts WHERE slug LIKE 'hike-_' ORDER BY slug")]
said = do({"_act": "count", "_id": hikes, "post": ids[0], "answer": "yes"})
check("yes counts it", said["text"] == "Counted. That's 1 of 40.", said)
no = do({"_act": "count", "_id": hikes, "post": ids[1], "answer": "no"})
check("no stops asking", offered() == [], offered())
undo(no)
check("until that is undone", offered() == ["hike-1"], offered())
do({"_act": "count", "_id": hikes, "post": 99999, "answer": "yes"}, 404)
do({"_act": "count", "_id": hikes, "post": ids[1], "answer": "maybe"}, 404)

if one("SELECT strftime('%m', 'now') AS m")["m"] >= "11":
    this, following = int(year), int(year) + 1
    # The list says so for the last ones too, whose names have a year in them.
    db.execute("UPDATE plugin_goals_goals SET title = ?, slug = ? WHERE id = 1", (f"Read in {this}", f"read-{this}"))
    active = one("SELECT COUNT(*) AS n FROM plugin_goals_goals WHERE year = ? AND active = 1", this)["n"]
    check("the next year can start", f"Start {following}" in get(AT))
    started = do({"_act": "start_year"})
    do({"_act": "start_year"}, 400)
    copy = goal(f"read-{following}")
    check("as a copy with nothing counted", copy and copy["title"] == f"Read in {following}" and items(copy["id"]) == [] and one("SELECT COUNT(*) AS n FROM plugin_goals_goals WHERE year = ?", following)["n"] == active, copy)
    check("which the site doesn't show yet", "from January 1" in get(AT + f"?year={following}"))
    undo(started)
    check("and all of it can be undone", one("SELECT COUNT(*) AS n FROM plugin_goals_goals WHERE year = ?", following)["n"] == 0)

# --- Going, and coming back
had = [items(it["id"]), goal("read-more")["title"]]
gone = do({"_act": "delete", "_id": it["id"], "_page": str(it["id"])}, 302, accept="text/html")
check("a goal can go", not goal("read-more") and items(it["id"]) == [] and gone["Location"] == AT, gone["Location"])
cookies = "; ".join(c.split(";")[0] for c in gone.get_all("Set-Cookie"))
body = get(AT, who={**owner, "Cookie": f"{owner['Cookie']}; {cookies}"})
offer = json.loads(re.search(r'id="site-admin-messages-data"[^>]*>(.*?)</script>', body, re.S)[1])
check("and the next page offers to bring it back", offer[0]["text"] == "Goal deleted." and offer[0]["undo"]["url"] == AT + "undo/", offer)
do(offer[0]["undo"]["fields"], at=offer[0]["undo"]["url"])
check("with all that was logged", [items(it["id"]), goal("read-more")["title"]] == had)

# --- Who may
for who in ({}, {"Cookie": owner["Cookie"], "Sec-Fetch-Site": "cross-site"}):
    status = http_(AT + "do/", log, {**who, "Accept": "application/json"})[0]
    check("only the owner, from here, changes something", status in (302, 401, 403) and items(it["id"]) == ["Dune"], status)
check("and only the owner looks", http_(AT, headers=SAME)[0] == 302)
for path in ("9999/", "0/", "new/x/", "x/", "1.5/", "../goals/"):
    if path != "../goals/":
        get(AT + path, 404)
get("/admin/plugins/none/", 404)
check("an address says nothing on the page", "<script>alert" not in http_(AT + "?year=%3Cscript%3Ealert(1)%3C/script%3E", headers=owner)[1])
check("a page to go back to stays inside", do({**log, "title": "", "_page": "//evil.example/"}, 302, accept="text/html")["Location"] == AT)
check("it all went well", one("SELECT * FROM collector_states WHERE name = 'plugin-goals'") is None)
done()
