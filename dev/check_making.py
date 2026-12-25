#!/usr/bin/env python3
"""Check the Projects and Goals parts of the admin.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_making.py [http://localhost:8787]
"""
import base64
import html
import json
import re

from checks import BASE, answers, check, db, done, got, http_, one, pages, png

SAME = {"Sec-Fetch-Site": "same-origin"}
PROJECTS, GOALS = "/admin/projects/", "/admin/goals/"
headers = http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]
owner = {**SAME, "Cookie": headers["Set-Cookie"].split(";")[0]}


def get(path, status=200, who=None):
    s, body, _ = http_(path, headers=owner if who is None else who)
    check(f"{path} is {status}", s == status, (s, body[-1500:]))
    return html.unescape(body)


def send(path, status, fields, files=(), accept="application/json"):
    edge = "----edge7"
    pairs = [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])]
    body = b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in pairs)
    body += b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"; filename="{n}"\r\n\r\n'.encode() + b + b"\r\n" for k, n, b in files)
    s, text, _ = http_(path, body + f"--{edge}--\r\n".encode(), {**owner, "Accept": accept, "Content-Type": f"multipart/form-data; boundary={edge}"})
    check(f"{path} {fields} answers {status}", s == status, (s, text[-1500:]))
    return json.loads(text) if text.startswith("{") else html.unescape(text)


def rows(sql, *args):
    return [tuple(r) for r in db.execute(sql, args)]


# --- Projects
FORGE = "/git.example.com/api/v1/repos/"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


def project(slug):
    return one("SELECT * FROM projects WHERE slug = ?", slug)


def as_json(x, status=200, **headers):
    return (status, json.dumps(x).encode(), {"X-Kind": "json", **headers})


for path in (PROJECTS, PROJECTS + "new/", PROJECTS + "ichor/", GOALS, GOALS + "1/"):
    check(f"{path} needs the owner", http_(path)[0] == 302)
check("so does deleting", http_(PROJECTS + "ichor/delete/", {}, SAME)[0] == 302 and http_(GOALS + "1/delete/", {}, SAME)[0] == 302 and project("ichor") and one("SELECT 1 FROM goals WHERE id = 1"))
body = get(PROJECTS)
check("private ones are listed for the owner", "private</span>" in body and "Kettle" in body)
new = {"name": "vTodo", "status": "active"}
said = send(PROJECTS + "new/", 200, {**new, "stack_text": "Django, Postgres, ", "related_projects": ["3", "999"], "description": "It *does* things"})
check("a new project is private", said["text"] == "Saved vTodo. It is private." and project("vtodo")["is_public"] == 0 and json.loads(project("vtodo")["stack"]) == ["Django", "Postgres"], said)
pk = project("vtodo")["id"]
check("related goes both ways", rows("SELECT project_id, other_id FROM related_projects WHERE project_id = ? OR other_id = ?", pk, pk) == [(3, pk), (pk, 3)])
page = get(PROJECTS + "vtodo/")
check("the form has it", 'value="Django, Postgres"' in page and re.search(r'value="3" checked', page) and "It does things" in page)
for bad in ({"name": ""}, {"repo": "not a repo"}, {"slug": "new"}, {"slug": "kettle"}, {"slug": "a b"}, {"color": "red"}, {"status": "x"}, {"family": "x"}, {"live_url": "javascript:x"}, {"started_on": "2026-02-30"}, {"stack_text": "x" * 41}, {"repo": "github.com/AVERY/Kettle"}):
    check(f"{bad} is refused", "Nothing was saved." in send(PROJECTS + "vtodo/", 200, {**new, "slug": "vtodo", "name": "vTodo 2", **bad}, accept="text/html"), bad)
check("and nothing was saved", project("vtodo")["name"] == "vTodo")
db.execute("UPDATE projects SET repo_id = '9', forge = 'github', repo_name = 'me/old', repo_url = 'https://github.com/me/old' WHERE id = ?", (pk,))
keep = {**new, "slug": "vtodo", "repo": "https://github.com/me/old"}
send(PROJECTS + "vtodo/", 200, keep)
check("a repo that isn't touched keeps its id", project("vtodo")["repo_id"] == "9")
send(PROJECTS + "vtodo/", 200, {**keep, "name": "vTodo 2", "repo": "git@git.example.com:me/vtodo.git"})
row = project("vtodo")
check("another one is another", (row["name"], row["forge"], row["repo_name"], row["repo_url"], row["repo_id"]) == ("vTodo 2", "forgejo", "me/vtodo", "https://git.example.com/me/vtodo", ""), row)
keep["repo"] = row["repo_url"]

for name, data in (("x.svg", b"<html><svg></svg></html>"), ("x.png", b"nope"), ("x.png", png() + b"x" * 1048577)):
    check(f"{name} is refused as a logo", "Nothing was saved." in send(PROJECTS + "vtodo/", 200, keep, [("logo_upload", name, data)], accept="text/html"))
send(PROJECTS + "vtodo/", 200, keep, [("logo_upload", "logo.svg", SVG)])
logo = one("SELECT f.* FROM projects p JOIN files f ON f.id = p.logo_id WHERE p.id = ?", pk)
s, text, h = http_("/media/" + logo["key"])
check("an SVG can be a logo", s == 200 and text == SVG.decode() and logo["alt_text"] == "vTodo logo", logo)
check("but nothing in it runs", "sandbox" in h["Content-Security-Policy"] and h["X-Content-Type-Options"] == "nosniff", h)
send(PROJECTS + "vtodo/", 200, keep)
check("a form without one keeps it", project("vtodo")["logo_id"] == logo["id"])
send(PROJECTS + "vtodo/", 200, {**keep, "remove_logo": "on"})
check("it can go", project("vtodo")["logo_id"] is None)

send(PROJECTS + "vtodo/visibility/", 200, {"public": "1"})
check("public is a choice of its own", project("vtodo")["is_public"] == 1)
send(PROJECTS + "vtodo/", 200, keep)
check("that saving doesn't undo", project("vtodo")["is_public"] == 1)
send(PROJECTS + "vtodo/visibility/", 200, {"public": "0"})
check("and can be taken back", project("vtodo")["is_public"] == 0)
send(PROJECTS + "vtodo/feature/", 200, {"featured": "on"})
check("on the homepage", project("vtodo")["featured"] == 1)
send(PROJECTS + "vtodo/feature/", 200, {})
check("and off", project("vtodo")["featured"] == 0)
send(PROJECTS + "order/", 200, {"order": f"{pk},3"})
order = [r[0] for r in rows("SELECT id FROM projects ORDER BY sort_order, name")]
check("the order is kept, with others first", order[-2:] == [pk, 3], order)

about = {"id": 7, "name": "soup", "full_name": "me/soup", "html_url": "https://git.example.com/me/soup", "default_branch": "dev", "private": False, "description": "Makes soup", "website": "https://soup.example/", "language": "Go", "created_at": "2025-03-04T05:06:07Z"}
pages[FORGE + "me/soup"] = as_json(about)
pages[FORGE + "me/soup/git/trees/dev"] = as_json({"tree": [{"type": "blob", "path": "a/b/logo.svg", "sha": "s1", "size": 9}, {"type": "blob", "path": "web/Logo.svg", "sha": "s2", "size": 9}, {"type": "blob", "path": "logo.png", "sha": "s3", "size": 9}, {"type": "blob", "path": "x/logo.svg", "sha": "s4", "size": 99999999}, {"type": "tree", "path": "logo.svg", "sha": "s5"}]})
packed = base64.b64encode(SVG).decode()
pages[FORGE + "me/soup/git/blobs/s2"] = as_json({"content": packed[:60] + "\n" + packed[60:]})
send(PROJECTS + "from-repo/", 200, {"repo": "https://git.example.com/me/soup"})
row = project("soup")
check("a project starts from its repo", (row["description"], json.loads(row["stack"]), row["default_branch"], row["is_public"], row["started_on"], row["live_url"]) == ("Makes soup", ["Go"], "dev", 0, "2025-03-04", "https://soup.example/"), row)
check("with its logo", one("SELECT key FROM files WHERE id = ?", row["logo_id"])["key"].endswith(".svg"))
pages["/api.github.com/repos/me/limited"] = as_json({}, 403, **{"X-RateLimit-Remaining": "0"})
for repo, why in (("https://git.example.com/me/soup", "soup already uses"), ("https://gitlab.com/me/x", "Add it by hand"), ("me/none", "GitHub has no such repository"), ("me/limited", "rate limit is used up"), ("what", "doesn't look like a repo")):
    check(f"{repo}: {why}", why in send(PROJECTS + "from-repo/", 200, {"repo": repo}, accept="text/html"))
send(PROJECTS + "soup/", 200, {"name": "soup", "slug": "soup", "status": "active", "repo": row["repo_url"], "default_branch": "dev", "remove_logo": "on"})
check("the logo can be fetched again", send(PROJECTS + "soup/logo/", 200, {})["text"] == "Got the logo from the repo." and project("soup")["logo_id"])
send(PROJECTS + "vtodo/logo/", 400, {})
send(PROJECTS + "attic/logo/", 404, {})
db.execute("UPDATE posts SET project_id = ? WHERE slug = 'a-draft'", (pk,))
check("a draft about it is there", "wb-mono\">draft" in get(PROJECTS + "vtodo/"))
send(PROJECTS + "vtodo/delete/", 200, {})
check("deleting keeps the posts", not project("vtodo") and one("SELECT project_id FROM posts WHERE slug = 'a-draft'")["project_id"] is None)
get(PROJECTS + "vtodo/", 404)


# --- Goals
def goal(slug):
    return one("SELECT * FROM goals WHERE slug = ?", slug)


def items(n):
    return [r[0] for r in rows("SELECT title FROM goal_items WHERE goal_id = ? ORDER BY id", n)]


def fill(path):
    """What a browser would send for the goal's form."""
    body = get(path)
    inner = body[body.index("data-goal-form"):]
    inner = inner[:inner.index("</form>")]
    out = {}
    for tag in re.findall(r"<input [^>]*>", inner):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
        if a.get("type") in ("checkbox", "radio"):
            if re.search(r"\schecked", tag):
                out.setdefault(a["name"], []).append(a.get("value", "on"))
        else:
            out[a["name"]] = a.get("value", "")
    for name, inside in re.findall(r'<select name="([^"]*)"[^>]*>(.*?)</select>', inner, re.S):
        chosen = re.search(r'value="([^"]*)" selected', inside)
        out[name] = chosen[1] if chosen else ""
    for name, inside in re.findall(r'<textarea name="([^"]*)"[^>]*>\n(.*?)</textarea>', inner, re.S):
        out[name] = inside
    return out


body = get(GOALS)
check("the goals of this year are there", "Run a half" in body and "Last year" not in body and "Last year" in get(GOALS + "?year=2025") and "not on your site" in body)
for n in range(1, 9):
    before = [rows("SELECT * FROM goals WHERE id = ?", n), rows("SELECT * FROM goal_items WHERE goal_id = ? ORDER BY id", n), rows("SELECT * FROM goal_posts WHERE goal_id = ?", n)]
    send(f"{GOALS}{n}/", 200, fill(f"{GOALS}{n}/"))
    after = [rows("SELECT * FROM goals WHERE id = ?", n), rows("SELECT * FROM goal_items WHERE goal_id = ? ORDER BY id", n), rows("SELECT * FROM goal_posts WHERE goal_id = ?", n)]
    check(f"saving goal {n} as it is changes nothing", before == after, (before, after))

form = fill(GOALS + "new/")
check("a new one starts with this year", form["year"] == "2026" and form["mode"] == ["items"] and form["is_active"] == ["on"], form)
form.update({"title": "Read more", "target": "12", "unit": "books"})
send(GOALS + "new/", 200, {**form, "items-TOTAL_FORMS": "2", "items-0-title": "Piranesi", "items-0-creator": "Susanna Clarke", "items-0-date": "2026-02-01", "items-1-title": ""})
it = goal("read-more")
check("with what was logged", items(it["id"]) == ["Piranesi"] and '1<small class="wb-mono"> /12' in get(GOALS))
edit = fill(f"{GOALS}{it['id']}/")
send(f"{GOALS}{it['id']}/", 200, {**edit, "items-0-DELETE": "on", "items-1-title": "Dune"})
check("things come and go", items(it["id"]) == ["Dune"], items(it["id"]))
half = {**form, "title": "Half", "mode": "strava_best", "target": "13.1", "metric": "distance", "activity_types": "run, TrailRun, run"}
send(GOALS + "new/", 200, half)
check("a distance is typed in miles and kept in meters", (goal("half")["target"], json.loads(goal("half")["activity_types"])) == (21082.354, ["Run", "TrailRun"]), goal("half"))
db.execute("UPDATE goals SET target = 21097 WHERE slug = 'half'")
edit = fill(f"{GOALS}{goal('half')['id']}/")
check("it shows rounded", edit["target"] == "13.11", edit)
send(f"{GOALS}{goal('half')['id']}/", 200, {**edit, "title": "Half!"})
check("and rounding doesn't change it", (goal("half")["title"], goal("half")["target"]) == ("Half!", 21097))
first, second = [r[0] for r in rows("SELECT slug FROM posts WHERE deleted = 0 ORDER BY id LIMIT 2")]
send(GOALS + "new/", 200, {**form, "title": "Picked", "mode": "linked_posts", "tag_text": "Day Hike", "posts_text": f"{first}\r\nhttps://example.com/blog/post/{second}/"})
check("posts are named by slug or address", len(rows("SELECT * FROM goal_posts WHERE goal_id = ?", goal("picked")["id"])) == 2 and one("SELECT tag FROM tags WHERE id = ?", goal("picked")["tag_id"])["tag"] == "day-hike")
count = one("SELECT COUNT(*) AS n FROM goals")["n"]
for bad, why in (({"mode": "post_kinds"}, "Pick at least one kind"), ({"mode": "strava_best"}, "Pick what to measure"), ({"activity_types": "Jog"}, "Jog isn't a Strava sport type"), ({"year": ""}, "Set a year, or a start date"),
                 ({"starts_on": "2026-01-01", "ends_on": "2026-02-01"}, "Set a year, or a start date"), ({"year": "", "starts_on": "2026-03-01", "ends_on": "2026-02-01"}, "isn't before it"), ({"posts_text": "nope"}, "No post found for: nope"),
                 ({"target": "0"}, "above zero"), ({"target": "nan"}, "above zero"), ({"slug": "read"}, "has this name"), ({"items-0-creator": "x"}, "Give it a title"), ({"year": "26"}, "four-digit")):
    body = send(GOALS + "new/", 200, {**form, "title": "Bad", **bad}, accept="text/html")
    check(f"{bad}: {why}", "Nothing was saved yet." in body and why in body, bad)
check("and nothing was saved", one("SELECT COUNT(*) AS n FROM goals")["n"] == count)

answer = send(f"{GOALS}{it['id']}/log/", 200, {"title": "Emma", "creator": "Jane Austen"})
check("logging says how far along it is", answer["text"] == "Logged. That's 2 of 12." and items(it["id"]) == ["Dune", "Emma"], answer)
send(answer["undo"]["url"], 200, answer["undo"]["fields"])
check("and can be undone", items(it["id"]) == ["Dune"])
send(f"{GOALS}{it['id']}/log/", 400, {"title": " "})
send(f"{GOALS}2/log/", 404, {"title": "x"})

send(GOALS + "new/", 200, {**form, "title": "40 hikes", "mode": "linked_posts", "unit": "hikes", "target": "40"})
hikes = goal("40-hikes")["id"]
for n, (title, when) in enumerate((("Solstice hike", "now"), ("Hike to nowhere", "-1 hours"), ("Soup today", "now"), ("Old hike", "-60 days"))):
    db.execute("INSERT INTO posts (title, slug, kind, content, published_on) VALUES (?, ?, 'article', 'x', strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-1 seconds', ?))", (title, f"hike-{n}", "+0 days" if when == "now" else when))


def offered():
    body = get(GOALS)
    return re.findall(r'href="/blog/post/(hike-\d)/', body[body.index(f'id="goal-{hikes}"'):].split("</section>")[0].split("wb-plain")[0])


check("recent posts that sound like it are offered", offered() == ["hike-0", "hike-1"], offered())
ids = [r[0] for r in rows("SELECT id FROM posts WHERE slug LIKE 'hike-_' ORDER BY slug")]
said = send(f"{GOALS}{hikes}/count/", 200, {"post": ids[0], "answer": "yes"})
check("yes counts it", said["text"] == "Counted. That's 1 of 40.", said)
no = send(f"{GOALS}{hikes}/count/", 200, {"post": ids[1], "answer": "no"})
check("no stops asking", offered() == [], offered())
send(no["undo"]["url"], 200, no["undo"]["fields"])
check("until that is undone", offered() == ["hike-1"], offered())
send(f"{GOALS}{hikes}/count/", 404, {"post": 99999, "answer": "yes"})
send(f"{GOALS}{hikes}/count/", 404, {"post": ids[1], "answer": "maybe"})

db.execute("INSERT INTO goals (title, slug, mode, target, starts_on, ends_on) VALUES ('Long walk', 'long-walk', 'items', 1, '2022-03-01', '2023-06-30')")
check("a goal between two dates can be found by its years", all("Long walk" in get(GOALS + f"?year={y}") for y in (2022, 2023)) and "Long walk" not in get(GOALS))
db.execute("DELETE FROM goals WHERE slug = 'long-walk'")
today = one("SELECT strftime('%Y-%m', 'now') AS m")["m"]
if today[5:] >= "11":
    year = int(today[:4]) + 1
    db.execute("UPDATE goals SET title = 'Read in 2026', slug = 'read-2026' WHERE id = 1")
    active = one("SELECT COUNT(*) AS n FROM goals WHERE year = ? AND is_active = 1", year - 1)["n"]
    check("the next year can start", f"Start {year}" in get(GOALS))
    send(GOALS + "start-year/", 200, {})
    send(GOALS + "start-year/", 400, {})
    copy = goal(f"read-{year}")
    check("as a copy with nothing counted", copy and copy["title"] == f"Read in {year}" and items(copy["id"]) == [] and one("SELECT COUNT(*) AS n FROM goals WHERE year = ?", year)["n"] == active, copy)
    check("which the site doesn't show yet", "from January 1" in get(GOALS + f"?year={year}") and f"Read in {year}" not in get("/", who={}))
send(f"{GOALS}{it['id']}/delete/", 200, {})
check("a goal can go", not goal("read-more") and items(it["id"]) == [])
get(GOALS + "9999/", 404)
done()
