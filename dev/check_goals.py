#!/usr/bin/env python3
"""Check the goals plugin on a site: its pages in the admin, which are drawn from what it says, its tools, and that off is off.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_goals.py [http://localhost:8787]
"""
import hashlib
import html
import json
import re
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from checks import check, db, done, http_, one, plugins_ready, until

PLUGIN_JSON = Path(__file__).parent.parent / "plugins/goals/plugin.json"
SAME = {"Sec-Fetch-Site": "same-origin"}
AT = "/admin/goals/"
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


db.execute("INSERT INTO plugin_goals_goals (title, slug, mode, target, starts, ends, active, options) VALUES ('Long walk', 'long-walk', 'items', 1, '2022-03-01', '2023-06-30', 1, '{\"kinds\":[],\"metric\":\"\",\"sports\":[]}')")
# The day where the site is, whose year isn't that of UTC for some hours.
today = datetime.now(ZoneInfo(one("SELECT time_zone FROM site")["time_zone"]))
year = str(today.year)
db.execute("INSERT INTO plugin_goals_goals (title, slug, mode, target, unit, year, active, options) VALUES ('Forty hikes', 'forty-hikes', 'linked_posts', 40, 'hikes', ?, 1, '{\"kinds\":[],\"metric\":\"\",\"sports\":[]}')", (year,))
for n, (title, when) in enumerate((("Solstice hike", "+0 days"), ("Hike to nowhere", "-1 hours"), ("Soup today", "+0 days"), ("Old hike", "-60 days"))):
    db.execute("INSERT INTO posts (title, slug, kind, content, published_on) VALUES (?, ?, 'article', 'x', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-1 seconds', ?))", (title, f"hike-{n}", when))
plugins_ready()
until("the plugin is ready", "SELECT is_on, EXISTS (SELECT 1 FROM plugin_shown WHERE plugin = 'goals') AS shown FROM plugins WHERE name = 'goals'", want={"is_on": 1, "shown": 1})


# --- The list
body = get(AT)
check("the goals of this year are there", "Run a half" in body and "Last year" not in body and "Last year" in get(AT + "?year=2025") and "not on your site" in body)
check("a goal between two dates can be found by its years", all("Long walk" in get(AT + f"?year={y}") for y in (2022, 2023)) and "Long walk" not in body)
check("it is in the menu, and on Today", f'href="{AT}"' in body and "<h2>Goals</h2>" in get("/admin/") and "7 / 25 books" in get("/admin/"))

# --- The tools. check_agent.py has more
ALL = "read site"
for scopes in (ALL, "read"):
    raw = "goals-" + scopes
    db.execute("INSERT INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', ?, '2026-01-01')", (hashlib.sha256(raw.encode()).hexdigest(), scopes))


def rpc(at, method, params, scopes=ALL):
    db.execute("DELETE FROM agent_log")  # which is what the limit counts
    status, answer, _ = http_(at, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), {"Authorization": f"Bearer goals-{scopes}", "Content-Type": "application/json"})
    check(f"{method} {params} answers", status == 200, (status, answer))
    return json.loads(answer)


MCP = "/mcp"
names = lambda scopes: {t["name"] for t in rpc(MCP, "tools/list", {}, scopes)["result"]["tools"]}
TOOLS = {"list_goals", "upsert_goal", "add_goal_item", "remove_goal_item"}
check("its tools are there, as far as a token may", TOOLS <= names(ALL) and names("read") & TOOLS == {"list_goals"})


def tool(name, /, **args):
    """What it gives, or the text of its refusal. A plan is confirmed."""
    answer = rpc(MCP, "tools/call", {"name": name, "arguments": args})["result"]
    given = answer.get("structuredContent") or answer["content"][0]["text"]
    if isinstance(given, dict) and "confirm_token" in given:
        return given["plan"], tool(name, **args, confirm_token=given["confirm_token"])
    return given


draft = "draft-for-goals"
db.execute("INSERT INTO posts (title, slug, kind, content) VALUES ('Draft', ?, 'note', 'x')", (draft,))
live = [r[0] for r in rows("SELECT slug FROM posts WHERE deleted = 0 AND went_live_at IS NOT NULL ORDER BY id LIMIT 2")]
plan, made = tool("upsert_goal", slug="chosen", title="Chosen", mode="linked_posts", target=2, tag="Slow Food", posts=[live[1], f"https://example.com/blog/post/{live[0]}/", draft])
check("a draft can be picked, and counts once it is out", plan["after"]["posts"] == sorted([*live, draft]) and made["goal"]["items_total"] == 2, (plan, made))
check("the order of posts is no change", "Nothing would change" in tool("upsert_goal", slug="chosen", posts=[draft, *live])["message"])
plan, made = tool("upsert_goal", slug="chosen", posts=[live[0]], tag=None)
check("fewer posts and no tag", plan["changed"] == ["tag", "posts"] and plan["after"]["tag"] is None and made["goal"]["items_total"] == 1, plan)
for args, why in (({"slug": "so ups", "title": "x", "mode": "items", "target": 1}, "slug: Use only letters"), ({"slug": "chosen", "title": "x" * 256}, "title: Use at most 255"), ({"slug": "chosen", "ends_on": "soon"}, "ends_on: Enter a valid date"), ({"slug": "chosen", "mode": "strava_best"}, "Pass target too"),
                  ({"slug": "chosen", "mode": "strava_best", "metric": "distance", "target": 5, "activity_types": ["Jog"]}, "activity_types: Jog isn't"), ({"slug": "chosen", "year": 26}, "year: Enter a four-digit")):
    check(f"{args}: {why}", why in (said := tool("upsert_goal", **args)), said)
tool("upsert_goal", slug="soups", title="Soups\r\n", mode="items", target=20.5, year=2026, note="a\r\nb", order=-3, is_active=False)
check("words are cleaned", (goal("soups")["title"], goal("soups")["note"], goal("soups")["place"], goal("soups")["active"]) == ("Soups", "a\nb", -3, 0), goal("soups"))
added = tool("add_goal_item", goal="soups", title=" Pho & 'co' ")
check("a title is kept as it is", added["message"].startswith("Added \"Pho & 'co'\" to Soups (item ") and added["goal"]["items"][0]["title"] == "Pho & 'co'", added)
for args, why in (({"title": " "}, "must not be empty"), ({"title": "é" * 513}, "at most 512"), ({"title": "x", "creator": "x" * 256}, "at most 255"), ({"title": "x", "url": "ftp://x"}, "valid URL")):
    check(f"{why}", why in (said := tool("add_goal_item", goal="soups", **args)), said)
# A plan is only good for what it saw.
plan = rpc(MCP, "tools/call", {"name": "upsert_goal", "arguments": {"slug": "soups", "target": 30}})["result"]["structuredContent"]
db.execute("UPDATE plugin_goals_goals SET note = 'other', revision = revision + 1 WHERE slug = 'soups'")
late = rpc(MCP, "tools/call", {"name": "upsert_goal", "arguments": {"slug": "soups", "target": 30, "confirm_token": plan["confirm_token"]}})["result"]
check("not when it changed since", late["isError"] and "fresh plan" in late["content"][0]["text"] and one("SELECT target FROM plugin_goals_goals WHERE slug = 'soups'")["target"] == 20.5, late)
check("and the log has what it said", one("SELECT tool, status FROM agent_log ORDER BY id DESC LIMIT 1") == {"tool": "upsert_goal", "status": "tool_error"})

# --- The form
for (n,) in rows("SELECT id FROM plugin_goals_goals ORDER BY id"):
    all_of = lambda: [[{k: v for k, v in dict(r).items() if k != "revision"} for r in db.execute(f"SELECT * FROM plugin_goals_{t} ORDER BY id")] for t in ("goals", "items", "picks")]
    before = all_of()
    do(fill(f"{AT}{n}/"))
    check(f"saving goal {n} as it is changes nothing", before == all_of(), [(a, b) for x, y in zip(before, all_of()) for a, b in zip(x, y) if a != b])
form = fill(AT + "new/")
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

if today.month >= 11:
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
get("/admin/bluesky/", 404)
check("an address says nothing on the page", "<script>alert" not in http_(AT + "?year=%3Cscript%3Ealert(1)%3C/script%3E", headers=owner)[1])
check("a page to go back to stays inside", do({**log, "title": "", "_page": "//evil.example/"}, 302, accept="text/html")["Location"] == AT)
# --- Off is off
public = lambda: get("/", who={})
seen = json.loads(one("SELECT json_group_object(at, json(value)) AS shown FROM plugin_shown WHERE plugin = 'goals'")["shown"])
check("it says what it shows", len(seen["goals"]) > 3)
kept = [r[0] for r in rows("SELECT id FROM plugin_goals_goals ORDER BY id")]
said = do({"section": "goals", "on": "0"}, at="/admin/site/sections/")
check("it goes, and says that nothing is lost", "Goals is off" in said["text"], said)
check("it isn't in the menu or on Today", f'href="{AT}"' not in get("/admin/") and "<h2>Goals</h2>" not in get("/admin/"))
get(AT, 404)
do(log, 404)
check("agents don't have it", not TOOLS & names(ALL) and "Unknown tool" in rpc(MCP, "tools/call", {"name": "list_goals", "arguments": {}})["error"]["message"])
changes = "UPDATE posts SET kind = 'article' WHERE id = 1"
db.execute("UPDATE plugins SET shown_day = 'never'")
db.execute(changes)
plugins_ready()
plugins_ready()
check("it doesn't run", one("SELECT shown_day FROM plugins WHERE name = 'goals'")["shown_day"] == "never")
do({"section": "goals", "on": "1"}, at="/admin/site/sections/")
check("and all of it comes back at once", [r[0] for r in rows("SELECT id FROM plugin_goals_goals ORDER BY id")] == kept and "<h2>Goals</h2>" in get("/admin/") and TOOLS <= names(ALL) and one("SELECT shown_day FROM plugins")["shown_day"] != "never")
time.sleep(1)  # What was woken by all of this is done then.
db.execute("UPDATE plugins SET version = '0.0.1'")
check("with another version it waits for its tables", "still being set up" in get(AT) and "still being set up" in do(log, 400)["text"] and "still being set up" in tool("list_goals"))
plugins_ready()
until("then it works", "SELECT version FROM plugins", want={"version": json.load(open(PLUGIN_JSON))["version"]})
check("and all of it is still there", [r[0] for r in rows("SELECT id FROM plugin_goals_goals ORDER BY id")] == kept)
check("it all went well", one("SELECT * FROM collector_states WHERE name = 'plugin-goals'") is None)
done()
