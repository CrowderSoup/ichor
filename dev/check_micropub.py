#!/usr/bin/env python3
"""Check Micropub: writing, changing and asking for posts, and uploads.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_micropub.py [http://localhost:8787]
"""
import hashlib
import json
import urllib.parse

from checks import BASE, THERE, check, cron, db, done, http_, one, pages, png, until

ALL = "create update delete undelete read media"


def token(scopes, resource=""):
    raw = "tok-" + scopes.replace(" ", "-") + resource
    db.execute("INSERT OR IGNORE INTO tokens (hash, name, scopes, created_at, client_id, resource) VALUES (?, 'check', ?, '2026-01-01', 'https://app.example/', ?)",
               (hashlib.sha256(raw.encode()).hexdigest(), scopes, resource))
    return {"Authorization": f"Bearer {raw}"}


def form(fields, who=None, **headers):
    return http_("/micropub", fields, {**(token(ALL) if who is None else who), **headers})


def send(data, who=None):
    return http_("/micropub", json.dumps(data).encode(), {**(token(ALL) if who is None else who), "Content-Type": "application/json"})


def multipart(path, fields, files, who=None):
    edge = "----edge7"
    body = b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields)
    body += b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"; filename="{n}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + b + b"\r\n" for k, n, b in files)
    return http_(path, body + f"--{edge}--\r\n".encode(), {**(who or token(ALL)), "Content-Type": f"multipart/form-data; boundary={edge}"})


def made(reply, status=201):
    check("made", reply[0] == status and reply[2]["Location"].startswith(f"{BASE}/blog/post/"), reply[:2])
    return reply[2]["Location"]


def row(url):
    slug = url.rstrip("/").split("/")[-1]
    r = one("SELECT p.*, s.state FROM posts p JOIN post_states s USING (id) WHERE p.slug = ?", slug)
    r["state"] = json.loads(r["state"])
    r["tags"] = r["state"]["tags"]
    r["photos"] = r["state"]["attachments"]
    return r


def source(url, *props, who=None):
    q = [("q", "source"), ("url", url), *(("properties[]", p) for p in props)]
    status, body, _ = http_("/micropub?" + urllib.parse.urlencode(q), headers=who or token(ALL))
    return status, json.loads(body)["properties"] if status == 200 else body


# --- Who may
check("no token", form({"h": "entry", "content": "x"}, {})[0] == 401)
check("a wrong token", form({"content": "x"}, {"Authorization": "Bearer nope"})[0] == 401)
check("one for MCP", form({"content": "x"}, token(ALL, BASE + "/mcp"))[0] == 401)
check("two that differ", form({"content": "x", "access_token": "other"})[0] == 400)
raw = token(ALL)["Authorization"][7:]
made(form({"content": "a token in the form", "access_token": raw}, {}))
check("not enough scope", form({"content": "x"}, token("read"))[0] == 403)
before = one("SELECT COUNT(*) AS n FROM posts")["n"]
for body in (b'{"type":["h-entry"],', b"", b"[]", b"{}"):
    check("what can't be read isn't a post", http_("/micropub", body, {**token(ALL), "Content-Type": "application/json"})[0] == 400)
check("nor is an action nobody knows", form({"action": "foo", "content": "x"})[0] == 400)
check("so there are none", one("SELECT COUNT(*) AS n FROM posts")["n"] == before)

# --- Writing
ask = lambda **q: json.loads(http_("/micropub?" + urllib.parse.urlencode({"q": "source", "url": "/blog/post/hello-from-blood/", **q}), headers=token(ALL))[1])
check("a post says that it is one", ask()["type"] == ["h-entry"] and "type" not in ask(**{"properties[]": "content"}))
url = made(form([("h", "entry"), ("content", "Hello *there*"), ("category[]", "Big Things"), ("category[]", "café"), ("category[]", "big-things")]))
r = row(url)
check("a note", r["kind"] == "note" and r["content"] == "Hello *there*" and r["title"].startswith("Note: ") and r["slug"].startswith("note-") and r["tags"] == ["big-things", "cafe"] and r["author_id"] == 1, r)
check("is public", "Hello <em>there</em>" in http_(urllib.parse.urlparse(url).path)[1])
rev = one("SELECT * FROM post_revisions WHERE post_id = ?", r["id"])
check("and written down", rev["action"] == "create" and rev["snapshot"] is None and rev["source"] == "micropub" and rev["client_id"] == "https://app.example/" and rev["token_id"], rev)
until("it goes live once", "SELECT went_live_at IS NOT NULL AS live FROM posts WHERE id = ?", r["id"], want={"live": 1})
cite = {"type": ["h-cite"], "properties": {"name": ["Theirs"]}}
url = made(send({"type": ["h-entry"], "properties": {"name": ["A Title: ünï"], "content": [{"html": "<p>One <b>two</b></p><p>three</p>"}], "x-cite": [cite], "category": ["a"], "mp-slug": ["My Slug!"], "mp-syndicate-to": ["x"]}}))
r = row(url)
check("an article from HTML", r["kind"] == "article" and r["slug"] == "my-slug" and r["title"] == "A Title: ünï" and r["content"] == "One **two**\n\nthree" and json.loads(r["mf2"]) == {"x-cite": [cite]}, r)
check("a taken slug gets a number", row(made(send({"type": ["h-entry"], "mp-slug": "my slug", "properties": {"content": ["x"]}})))["slug"] == "my-slug-2")
check("a title makes the slug", row(made(form({"name": "Some Long Title", "content": "x"})))["slug"].startswith("some-long-title-1"))
r = row(made(form({"like-of": f"{THERE}/liked?a=1&b=2"})))
check("a like", r["kind"] == "like" and r["content"] == f"Liked {THERE}/liked?a=1&b=2" and r["like_of"] == f"{THERE}/liked?a=1&b=2", r)
for prop, kind, column in (("repost-of", "repost", "repost_of"), ("in-reply-to", "reply", "in_reply_to"), ("bookmark-of", "bookmark", "bookmark_of")):
    r = row(made(form({prop: f"{THERE}/x", "content": "said"})))
    check(kind, r["kind"] == kind and r[column] == f"{THERE}/x" and r["content"] == "said", r)
url = checkin = made(form({"location": "geo:45.5231,-122.6765;u=35", "name": "A place"}))
r = row(url)
check("a checkin", r["kind"] == "checkin" and json.loads(r["mf2"])["checkin"] == {"latitude": 45.5231, "longitude": -122.6765, "name": "A place"} and r["content"] == "Checked in", r)
check("a date", row(made(form({"content": "old", "published": "2020-02-03T04:05:06-07:00"})))["published_on"] == "2020-02-03T11:05:06.000+00:00")
url = made(form({"content": "soon", "published": "2099-01-01T00:00:00Z"}))
check("one for later isn't public", http_(urllib.parse.urlparse(url).path)[0] == 404)
check("a wrong status", form({"content": "x", "post-status": "nope"})[0] == 400)
draft = made(form({"content": "not yet", "post-status": "draft", "published": "2020-01-01"}))
check("a draft", row(draft)["published_on"] is None and http_(urllib.parse.urlparse(draft).path)[0] == 404)
check("a draft token only drafts", row(made(form({"content": "x"}, token("draft"))))["published_on"] is None)

# --- Photos
tricky = png() + b"\r\n------edg\r\n\r\n\xff\x00"
status, _, headers = multipart("/micropub/media", [("alt", "A cat")], [("file", "x.bin", tricky)])
photo = headers["Location"]
check("an upload", status == 201 and photo.startswith(f"{BASE}/media/uploads/image/") and photo.endswith(".png"), (status, photo))
import urllib.request  # noqa: E402

check("comes back byte for byte", urllib.request.urlopen(photo).read() == tricky)
check("what is no image is refused", multipart("/micropub/media", [], [("file", "x.png", b"<script>alert(1)</script>")])[0] == 400)
check("nothing is refused", multipart("/micropub/media", [("alt", "x")], [])[0] == 400)
check("uploading takes a scope", multipart("/micropub/media", [], [("file", "x.png", png())], token("read"))[0] == 403)
url = made(multipart("/micropub", [("h", "entry"), ("content", "pics")], [("photo[]", "a.png", png()), ("photo[]", "b.png", png()), ("photo", "", b"")]))
r = row(url)
check("a post with files", r["kind"] == "photo" and [p["sort_order"] for p in r["photos"]] == [0, 1] and all(p["role"] == "photo" for p in r["photos"]), r)
pages["/far.png"] = png()
url = made(send({"type": ["h-entry"], "properties": {"content": ["mixed"], "photo": [photo, {"value": f"{THERE}/far.png", "alt": "Far"}, "![x](/y.png)"]}}))
until("a photo from elsewhere is copied", "SELECT COUNT(*) AS n FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.owner_type = 'post' AND a.owner_id = ?", row(url)["id"], want={"n": 2})
props = source(url)[1]
check("one that is here is used as it is", props["photo"][0] == {"value": photo, "alt": "A cat"} and props["photo"][1]["alt"] == "Far" and props["content"] == ["mixed\n![x](/y.png)\n"], props)


# --- Changing
def update(url, who=None, **ops):
    return send({"action": "update", "url": url, **ops}, who)[0]


url = made(form([("content", "first"), ("name", "T"), ("category[]", "a"), ("category[]", "b")]))
other = made(form([("content", "other"), ("category[]", "a")]))
check("replacing", update(url, replace={"content": ["second"], "name": ["U"], "category": ["b", "c"]}) == 204)
r = row(url)
check("replaced", (r["content"], r["title"], r["tags"]) == ("second", "U", ["b", "c"]), r)
rev = one("SELECT * FROM post_revisions WHERE post_id = ? ORDER BY id DESC", r["id"])
check("what was there is kept", rev["action"] == "update" and rev["summary"] == "replace content, name, category" and json.loads(rev["snapshot"])["content"] == "first" and json.loads(rev["snapshot"])["tags"] == ["a", "b"], rev)
check("an empty name changes nothing", update(url, replace={"name": [""]}) == 204 and row(url)["title"] == "U")
check("adding", update(url, add={"category": ["D d"]}) == 204 and row(url)["tags"] == ["b", "c", "d-d"])
check("taking away", update(url, delete={"category": ["b"]}) == 204 and row(url)["tags"] == ["c", "d-d"])
check("taking all away", update(url, delete=["category"]) == 204 and row(url)["tags"] == [] and row(other)["tags"] == ["a"])
check("photos", update(url, add={"photo": [photo]}) == 204 and len(row(url)["photos"]) == 1 and update(url, delete={"photo": ["https://x.example/uploads/no.png"]}) == 204 and len(row(url)["photos"]) == 1)
check("and off again", update(url, delete={"photo": [photo]}) == 204 and row(url)["photos"] == [] and one("SELECT 1 FROM files WHERE key LIKE ?", "%" + photo[-20:]))
check("moving a checkin", update(checkin, replace={"location": ["geo:1,2"]}) == 204 and json.loads(row(checkin)["mf2"])["checkin"] == {"latitude": 1.0, "longitude": 2.0, "name": "A place"})
check("but not a note", update(url, replace={"location": ["geo:1,2"]}) == 400)
check("a wrong payload", update(url, replace="x") == 400 and update(url, replace={"post-status": ["gone"]}) == 400)
check("no such post", update(BASE + "/blog/post/nope/", replace={"content": ["x"]}) == 400 and update(BASE + "/blog/post/nope/", token("read"), replace={"content": ["x"]}) == 403)
drafter = token("draft")
check("a draft token changes drafts", update(draft, drafter, replace={"content": ["better"]}) == 204 and row(draft)["content"] == "better")
check("and nothing else", update(url, drafter, replace={"content": ["x"]}) == 403 and update(draft, drafter, replace={"post-status": ["published"]}) == 403 and form({"action": "delete", "url": url}, drafter)[0] == 403)
check("publishing a draft", update(draft, replace={"post-status": ["published"]}) == 204 and row(draft)["published_on"] and http_(urllib.parse.urlparse(draft).path)[0] == 200)
check("deleting", form({"action": "delete", "url": url})[0] == 204 and row(url)["deleted"] == 1 and http_(urllib.parse.urlparse(url).path)[0] == 404 and source(url)[0] == 404)
n = one("SELECT COUNT(*) AS n FROM post_revisions")["n"]
check("deleting twice is once", form({"action": "delete", "url": url})[0] == 204 and one("SELECT COUNT(*) AS n FROM post_revisions")["n"] == n)
check("undeleting", form({"action": "undelete", "url": url}, token("delete"))[0] == 403 and form({"action": "undelete", "url": url})[0] == 204 and row(url)["deleted"] == 0)

# --- Asking
config = json.loads(http_("/micropub?q=config", headers=token("read"))[1])
check("the config", config["media-endpoint"] == f"{BASE}/micropub/media" and len(config["post-types"]) == 7 and config["syndicate-to"] == [], config)
check("another question", http_("/micropub?q=nope", headers=token("read"))[0] == 400)
check("only some of a post", source(url, "content", "category") == (200, {"content": ["second"], "category": []}), source(url, "content", "category"))
check("reading takes a scope", source(url, who=token("create"))[0] == 403)
check("a place", source(checkin, "location")[1] == {"location": ["geo:1.0,2.0"]}, source(checkin, "location"))

# --- What it sends, once turned on
db.execute("UPDATE site SET sends_webmentions = 1, site_url = ?", (BASE,))
db.execute("UPDATE posts SET went_live_at = published_on WHERE went_live_at IS NULL AND published_on < '2027'")
pages["/hooked"] = (200, b"x", {"Link": '</hook>; rel="webmention"'})
url = made(form({"content": f"see {THERE}/hooked", "post-status": "draft"}))
cron()
check("a draft tells nobody", not one("SELECT 1 FROM webmentions WHERE source = ?", url))
update(url, replace={"post-status": ["published"]})
until("publishing does", "SELECT * FROM webmentions WHERE source = ?", url, want={"status": "accepted", "target": f"{THERE}/hooked"})
update(url, add={"category": ["x"]})
pages["/more"] = (200, b"x", {"Link": '</hook>; rel="webmention"'})
update(url, replace={"content": [f"see {THERE}/hooked and {THERE}/more"]})
until("and so does a new link", "SELECT * FROM webmentions WHERE source = ? AND target = ?", url, f"{THERE}/more", want={"status": "accepted"})
db.execute("UPDATE site SET sends_webmentions = 0")
done()
