#!/usr/bin/env python3
"""Check webmentions, both ways, and the rest of the background work, against a pretend other site.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_background.py [http://localhost:8787]

It needs dev/seed and changes the local database, which it reads as a file. Nothing here leaves this
machine: seed posts are marked as announced, and the pages they are about as known.
"""
import json
import time
import urllib.request

from checks import BASE, THERE, check, cron, db, done, got, http_, one, pages, png, until

POST = f"{BASE}/blog/post/hello-from-blood/"


def mention(path, target=POST, **more):
    status, body, headers = http_("/webmention", {"source": THERE + path, "target": target, **more})
    check("the work header stays inside", "x-ichor-work" not in headers)
    return status, body


def came(path, **want):
    return until(f"mention from {path}", "SELECT * FROM webmentions WHERE source = ?", THERE + path, want=want)


# --- Mentions of this site
link = f'<a href="{POST}">it</a>'
card = '<a class="p-author h-card" href="/ann">Ann</a>'
pages["/reply"] = f'<div class="h-entry">{card}<div class="e-content">So true! {link}</div></div>'
pages["/no-link"] = "<p>Nothing here</p>"
pages["/loose"] = f'<a href="{POST.rstrip("/")}?utm=1#top">x</a>'
pages["/there"] = (302, b"", {"Location": "/reply"})
check("a mention is taken in", mention("/reply", **{"wm-property": "reply"}) == (202, ""))
came("/reply", status="pending", next_try_at=None, kind="reply", incoming=1, post_id=1, error="")
about = until("what the reply's page says is kept", "SELECT * FROM link_targets WHERE url = ?", THERE + "/reply", want={"error": ""})
check("it has the author", json.loads(about["data"])["author_name"] == "Ann", about["data"])
check("a waiting mention isn't shown", "So true!" not in http_("/blog/post/hello-from-blood/")[1])
mention("/no-link")
came("/no-link", status="rejected", error="Source does not link to target")
mention("/loose", **{"wm-property": "nonsense"})
came("/loose", status="pending", next_try_at=None, kind="mention", error="")
mention("/there")
came("/there", status="pending", next_try_at=None, error="")
mention("/missing")
came("/missing", status="pending", error="Source answered with status 404", tries=1)
db.execute("UPDATE site SET trusted_domains = '[\"127.0.0.1\"]'")
mention("/reply", **{"wm-property": "reply"})
came("/reply", status="accepted")
check("one from a trusted site is shown", "So true!" in http_("/blog/post/hello-from-blood/")[1])
db.execute("UPDATE site SET trusted_domains = '[]'")
mention("/reply", **{"wm-property": "reply"})
came("/reply", status="accepted", next_try_at=None)
pages["/reply"] = "<p>I took the link out</p>"
mention("/reply", **{"wm-property": "reply"})
came("/reply", status="rejected", error="Source does not link to target")
db.execute("UPDATE webmentions SET status = 'rejected', error = '' WHERE source = ?", (THERE + "/loose",))
mention("/loose")
time.sleep(1)
came("/loose", status="rejected", error="", next_try_at=None)
for name, target in {"another site": THERE + "/x", "no such post": BASE + "/blog/post/nope/", "no such page": BASE + "/nowhere/", "a draft": BASE + "/blog/post/a-draft/"}.items():
    status, body = mention("/reply", target)
    check(f"a mention of {name} is refused", status == 400, (status, body))
check("a mention needs a source", http_("/webmention", {"target": POST})[0] == 400)
check("a source must be on the web", http_("/webmention", {"source": "file:///etc/passwd", "target": POST})[0] == 400)
check("the jobs address is closed", http_("/_ichor/work", {})[0] == 404)

# --- Mentions by this site
pages["/liked"] = (200, b"<title>Liked page</title>", {"Link": '</hook>; rel="webmention"'})
pages["/linked"] = '<link rel="webmention" href="/slow-hook?a=1"><p>x</p>'
pages["/plain"] = "<p>No endpoint</p>"


def write(slug, content, like="", at="strftime('%Y-%m-%dT%H:%M:%f+00:00','now')"):
    db.execute(f"INSERT OR REPLACE INTO posts (title, slug, kind, author_id, content, published_on, like_of) VALUES ('', ?, ?, 1, ?, {at}, ?)", (slug, "like" if like else "note", content, like))


write("quiet", f"See {THERE}/linked")
cron()
until("a post that went live is marked", "SELECT went_live_at IS NOT NULL AS live FROM posts WHERE slug = 'quiet'", want={"live": 1})
check("nothing is sent while sending is off", not got and not one("SELECT 1 FROM webmentions WHERE incoming = 0 AND source LIKE '%quiet%'"), got)
db.execute("UPDATE site SET site_url = ?, sends_webmentions = 1", (BASE,))
write("loud", f"Read [this]({THERE}/linked), {THERE}/plain. And {POST} <{THERE}/angled> <a href=\"{THERE}/quoted\">x</a>", THERE + "/liked")
write("later", f"{THERE}/linked", at="strftime('%Y-%m-%dT%H:%M:%f+00:00','now','+1 day')")
cron()
sql = "SELECT * FROM webmentions WHERE incoming = 0 AND source LIKE '%/loud/' AND target = ?"
until("a like is sent", sql, THERE + "/liked", want={"status": "accepted", "kind": "like"})
until("a link is sent, and waits there", sql, THERE + "/linked", want={"status": "pending", "kind": "mention", "next_try_at": None})
for path in ("/angled", "/quoted"):
    until("an address ends where its link does", sql, THERE + path, want={"status": "rejected"})
until("a page without an endpoint", sql, THERE + "/plain", want={"status": "rejected", "error": "No webmention endpoint found"})
source = f"{BASE}/blog/post/loud/"
check("they got the right fields", ("/hook", {"source": source, "target": THERE + "/liked", "wm-property": "like"}) in got, got)
check("a query in the endpoint is kept", any(p == "/slow-hook?a=1" for p, _ in got), got)
check("this site isn't told about itself", not one(sql, POST))
check("a scheduled post waits", not one("SELECT 1 FROM webmentions WHERE source LIKE '%/later/'"))
n = len(got)
cron()
time.sleep(1)
check("each is sent once", len(got) == n, got)
until("a liked page is asked about itself", "SELECT data ->> 'title' AS title FROM link_targets WHERE url = ?", THERE + "/liked", want={"title": "Liked page"})

# A reply that came with an old site was accepted there, so it never went through the work above.
pages["/old-reply"] = f'<div class="h-entry">{card}<div class="e-content">From before {link}</div></div>'
db.execute("INSERT INTO webmentions (source, target, kind, status, incoming, post_id, created_at, updated_at) VALUES (?, ?, 'reply', 'accepted', 1, 1, '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00')", (THERE + "/old-reply", POST))
cron()
until("a reply from the old site is asked who wrote it", "SELECT data ->> 'author_name' AS name FROM link_targets WHERE url = ?", THERE + "/old-reply", want={"name": "Ann"})

# --- Photos
pages["/cat.png"] = png()
db.execute("INSERT INTO photo_downloads (post_id, url, alt_text, next_try_at) SELECT id, ?, 'A cat', '2020' FROM posts WHERE slug = 'loud'", (THERE + "/cat.png",))
db.execute("INSERT INTO photo_downloads (post_id, url, next_try_at, tries) SELECT id, ?, '2020', 3 FROM posts WHERE slug = 'loud'", (THERE + "/gone.png",))
cron()
row = until("a photo is copied here", "SELECT f.alt_text, f.key FROM attachments a JOIN files f ON f.id = a.file_id JOIN posts p ON p.id = a.owner_id WHERE a.owner_type = 'post' AND p.slug = 'loud'", want={"alt_text": "A cat"})
with urllib.request.urlopen(f"{BASE}/media/{row['key']}") as r:
    check("and is served", r.read() == png() and r.headers["Content-Type"] == "image/png")
until("one that can't be had stays as a link", "SELECT content LIKE '%![Photo](%/gone.png)%' AS linked FROM posts WHERE slug = 'loud'", want={"linked": 1})
db.execute("UPDATE site SET sends_webmentions = 0")
done()
