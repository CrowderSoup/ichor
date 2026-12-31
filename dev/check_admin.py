#!/usr/bin/env python3
"""Check the admin: every screen, and what its buttons do.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_admin.py [http://localhost:8787]
"""
import html
import json
import re
import urllib.parse

from checks import BASE, THERE, answers, check, db, done, got, http_, one, pages, plugins_again, plugins_ready, png

SAME = {"Sec-Fetch-Site": "same-origin"}
AKISMET = "/akismet-key.rest.akismet.com/1.1/"
owner = {}


def get(path, status=200, who=None):
    s, body, headers = http_(path, headers=owner if who is None else who)
    check(f"{path} is {status}", s == status, (s, body[-1500:]))
    return html.unescape(body) if s == 200 else headers


def act(path, expect=200, /, **fields):
    """A button as admin.js presses it."""
    s, body, _ = http_(path, [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])] or b"", {**owner, "Accept": "application/json"})
    check(f"{path} {fields} answers {expect}", s == expect, (s, body[:800]))
    return json.loads(body) if body.startswith("{") else body


def undo(answer):
    return act(answer["undo"]["url"], **answer["undo"]["fields"])


def press(path, /, **fields):
    """The same without scripts: where it leads, and what that page says."""
    s, body, headers = http_(path, [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])] or b"", owner)
    check(f"{path} leads on", s == 302, (s, body[:800]))
    note = headers["Set-Cookie"].split(";")[0]
    page = http_(headers["Location"], headers={**owner, "Cookie": f"{owner['Cookie']}; {note}"})[1]
    said = re.search(r'id="site-admin-messages-data"[^>]*>(.*?)</script>', page, re.S)
    return headers["Location"], json.loads(said[1])[0] if said else {}


def form(path, fields, files, status=200, accept="application/json"):
    edge = "----edge7"
    body = b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields)
    body += b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"; filename="{n}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + b + b"\r\n" for k, n, b in files)
    s, text, headers = http_(path, body + f"--{edge}--\r\n".encode(), {**owner, "Accept": accept, "Content-Type": f"multipart/form-data; boundary={edge}"})
    check(f"{path} answers {status}", s == status, (s, text[:800]))
    return json.loads(text) if text.startswith("{") else headers


# --- Who gets in
headers = get("/admin/inbox/?q=a", 302, {})
check("a visitor is asked to sign in", headers["Location"] == "/admin/login/?next=/admin/inbox/%3Fq%3Da", headers["Location"])
check("nobody else sees the bar", http_("/admin/bar/")[0] == 204)
check("a button without a session", http_("/admin/posts/bulk/", {"action": "remove", "post_ids": "1"}, SAME)[0] == 302 and http_("/admin/posts/bulk/", {"action": "remove"}, {**SAME, "Accept": "application/json"})[0] == 401)
body = get("/admin/login/", who={})
check("the sign-in page has the logo", "site_admin/logo.svg" in body and 'name="key"' in body, body)
s, body, headers = http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)
owner = {**SAME, "Cookie": headers["Set-Cookie"].split(";")[0]}
check("another site can't press buttons", http_("/admin/posts/bulk/", {"action": "remove", "post_ids": "1"}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
body, headers = http_("/admin/", headers=owner)[1:]
check("no frames, no caches", headers["X-Frame-Options"] == "DENY" and "no-store" in headers["Cache-Control"])
check("the bar", 'class="site-admin-bar"' in get("/admin/bar/") and "Avery Example" in get("/admin/bar/"))
check("the bar is no wider than the page, which 100vw is next to a scrollbar", "100vw" not in get("/admin/bar/"))
check("no such screen", http_("/admin/nope/", headers=owner)[0] == 404)
for link in set(re.findall(r'(?:src|href)="(/static/[^"]+)"', body)):
    check(f"{link} is there", http_(link)[0] == 200)

plugins_ready()
# --- The frame
offers = re.findall(r'<a [^>]*href="([^"]+)"[^>]*>([^<]+)<span[^>]*>([^<]*)</span></a>', body[body.index('id="admin-palette"'):])
check("the palette", ("/admin/connections/", "Connections", "go") in offers and len(offers) > 25, offers)
found = json.loads(get("/admin/find/?q=colo"))["results"]
check("finding", found == [{"label": "Colophon", "url": "/admin/pages/colophon/", "hint": "page"}], found)
for where in ("find", "posts", "pages", "files", "inbox", "site/redirects", "connections/webmentions", "connections/requests"):
    get(f"/admin/{where}/?q=" + "abcdefghij" * 8)  # more than D1 takes in a LIKE
check("finding escapes", json.loads(get("/admin/find/?q=%25%25"))["results"] == [])
where, said = press("/admin/site/sections/", section="projects", on="0")
check("a section goes", where == "/admin/site/sections/" and "Projects is off." in said["text"] and 'href="/admin/projects/"' not in get("/admin/posts/"), (where, said))
press("/admin/site/sections/", section="projects", on="1")
check("and comes back", 'href="/admin/projects/"' in get("/admin/posts/"))

# --- Today
db.execute("INSERT INTO plugin_projects_commits (project, sha, subject, at) SELECT 1, 'busy' || value, 'Do thing ' || value, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-14 days') FROM json_each('[1,2,3,4,5,6,7,8,9]')")
db.execute("UPDATE plugin_projects_projects SET skipped = NULL")
db.execute("UPDATE posts SET subject_id = NULL WHERE kind IN ('article', 'note')")
db.execute("INSERT OR REPLACE INTO collector_states (name, last_error, last_success_at) VALUES ('strava-activity', 'Status 500', '2026-12-01T00:00:00.000+00:00'), ('mastodon', '', '2026-12-02T00:00:00.000+00:00')")
plugins_again()
body = get("/admin/")
check("a greeting", re.search(r"<h1>(Morning|Afternoon|Evening), Avery\.</h1>", body), body[:3000])
check("what needs the owner", "Strava isn't working" in body and "You haven't written about Ichor" in body and re.search(r"1 of \d sources need a look", body), re.sub(r"<[^>]+>|\s+", " ", body)[-3500:])
week = re.search(r'name="week" value="([\d-]+)"', body)[1]
skipped = act("/admin/projects/do/", _act="skip", _id=1, week=week)
check("skipping a week", "You haven't written about Ichor" not in get("/admin/"))
undo(skipped)
check("and not", "You haven't written about Ichor" in get("/admin/"))
answer = form("/admin/quick-post/", [("content", "From *today*"), ("project", "ichor"), ("action", "publish"), ("alts", "Red")], [("photos", "a.png", png())])
row = one("SELECT p.*, f.alt_text FROM posts p JOIN attachments a ON a.owner_id = p.id AND a.owner_type = 'post' JOIN files f ON f.id = a.file_id ORDER BY p.id DESC")
check("a quick photo", answer["text"] == "Posted." and row["kind"] == "photo" and row["alt_text"] == "Red" and row["subject_id"] == 1 and http_(answer["link"]["url"])[0] == 200, (answer, row))
answer = act("/admin/quick-post/", content="Later", action="draft")
draft = answer["link"]["url"].split("/")[-2]
check("a quick draft", answer["text"] == "Saved as a draft." and one("SELECT published_on FROM posts WHERE slug = ?", draft)["published_on"] is None and "Later" in get("/admin/"))
check("nothing isn't a note", act("/admin/quick-post/", 400, content=" ")["level"] == "error")
form("/admin/quick-post/", [("content", "x")], [("photos", "a.png", b"<svg onload=alert(1)>")], 400)

# --- The inbox
db.execute("DELETE FROM comments")
db.execute("DELETE FROM webmentions")
db.execute("DELETE FROM social_responses")
db.execute("INSERT INTO comments (id, post_id, author_name, author_email, content, created_at, status, akismet_classification) VALUES (1, 1, 'Ada <b>', 'ada@example.com', 'A thoughtful response', '2026-12-20T00:00:00.000+00:00', 'pending', 'ham'), (2, 1, 'Bo', '', 'cheap pills', '2026-12-19T00:00:00.000+00:00', 'spam', 'spam')")
db.execute(f"INSERT INTO webmentions (id, source, target, kind, status, incoming, post_id, created_at, updated_at, next_try_at) VALUES (1, '{THERE}/note', '{BASE}/blog/post/hello-from-blood/', 'reply', 'pending', 1, 1, '2026-12-21T00:00:00.000+00:00', '2026-12-21T00:00:00.000+00:00', NULL), (2, 'https://unread.example/', '{BASE}/', 'mention', 'pending', 1, NULL, '2026-12-21T00:00:00.000+00:00', '2026-12-21T00:00:00.000+00:00', '2199'), (3, '{BASE}/a', 'https://out.example/', 'mention', 'pending', 0, NULL, '2026-12-21T00:00:00.000+00:00', '2026-12-21T00:00:00.000+00:00', NULL)")
body = get("/admin/inbox/")
check("what waits", "Ada <b>" in body and "127.0.0.1" in body and "replied to your post" in body and "unread.example" not in body and "out.example" not in body and "First comment from this person." in body and ">2</span>" in body, body[4000:])
check("names are escaped", "Ada &lt;b&gt;" in http_("/admin/inbox/", headers=owner)[1])
check("searching", "Ada" not in get("/admin/inbox/?q=pills&status=spam") and "Bo" in get("/admin/inbox/?q=pills&status=spam") and "Nothing matches" in get("/admin/inbox/?q=zzz"))
answers[AKISMET + "submit-ham"] = answers[AKISMET + "submit-spam"] = b"Thanks"
for kind, approved in (("comment", "approved"), ("webmention", "accepted")):
    table = kind + "s"
    answer = act(f"/admin/inbox/{kind}/1/", action="approve")
    check(f"approving a {kind}", answer["waiting"] == 1 and one(f"SELECT status FROM {table} WHERE id = 1")["status"] == approved, answer)
    check("undoing it", undo(answer)["waiting"] == 2 and one(f"SELECT status FROM {table} WHERE id = 1")["status"] == "pending")
check("Akismet heard", [p for p, _ in got].count(AKISMET + "submit-ham") == 1)
act("/admin/inbox/webmention/1/", 400, action="spam")
answer = act("/admin/inbox/comment/1/", action="spam")
undo(answer)
sent = [(p, f) for p, f in got if AKISMET in p]
check("spam and taking it back", [p.split("/")[-1] for p, _ in sent] == ["submit-ham", "submit-spam", "submit-ham"] and sent[1][1]["permalink"] == BASE + "/blog/post/hello-from-blood/", sent)
answer = act("/admin/inbox/comment/1/", action="approve", reply="Thanks, Ada")
row = one("SELECT * FROM comments WHERE content = 'Thanks, Ada'")
check("a reply under the post", row["status"] == "approved" and row["author_name"] == "Avery Example" and "undo" not in answer, (row, answer))
answer = act("/admin/inbox/webmention/1/", action="approve", reply="Nice")
row = one("SELECT * FROM posts WHERE kind = 'reply' ORDER BY id DESC")
check("a reply that is a post", row["in_reply_to"] == THERE + "/note" and row["content"] == "Nice" and row["published_on"], (row, answer))
act("/admin/inbox/comment/1/", 400, action="nonsense")
act("/admin/inbox/comment/1/", 400, action="restore", status="nonsense")
act("/admin/inbox/comment/999/", 404, action="approve")
act("/admin/inbox/fax/1/", 404, action="approve")
act("/admin/inbox/comment/2/", action="delete")
act("/admin/inbox/comment/2/", 400, action="approve")
where, said = press("/admin/inbox/comment/1/", action="reject", next="/admin/inbox/?q=a")
check("without scripts", where == "/admin/inbox/?q=a" and said == {"level": "success", "text": "Kept off your site."}, (where, said))
check("and never elsewhere", press("/admin/inbox/comment/1/", action="approve", next="https://evil.example/")[0] == "/admin/inbox/")
get("/admin/inbox/?status=approved")

# --- Posts
body = get("/admin/posts/")
check("every post but the deleted", "Hello from Blood" in body and "Secret v1" in body and draft in body and "deleted-post" not in body, body[5000:])
check("drafts", draft in get("/admin/posts/?status=draft") and "hello-from-blood" not in get("/admin/posts/?status=draft"))
check("scheduled", "from-the-future" in get("/admin/posts/?status=scheduled&kind=article&q=tom"))
check("by whom", ">Forgejo<" in get("/admin/posts/?status=collected") and "wb-you" not in get("/admin/posts/?status=collected"))
check("searching text", "Nothing matches “100%”" in get("/admin/posts/?q=100%25"))
body = get("/admin/posts/?status=mine&page=99")
check("paging keeps the filter", "?status=mine&page=1" in body and "of " in body, re.findall(r"[^\"]*page=[^\"]*", body))
ids = [r["id"] for r in db.execute("SELECT id FROM posts WHERE slug IN ('hello-from-blood', 'a-reply')")]
where, said = press("/admin/posts/bulk/", action="draft", post_ids=ids, next="/admin/posts/?q=x")
check("making drafts", where == "/admin/posts/?q=x" and said["text"] == "2 posts now drafts." and http_("/blog/post/a-reply/")[0] == 404, (where, said))
check("removing several", press("/admin/posts/bulk/", action="remove", post_ids=ids)[1]["text"] == "Moved 2 posts to the trash.")
check("putting back", press("/admin/posts/bulk/", action="restore", post_ids=ids)[1]["text"] == "Put back 2 posts.")
check("picking none", press("/admin/posts/bulk/", action="remove")[1]["level"] == "warning")
answer = act("/admin/posts/a-like/trash/")
check("the trash", "a-like" in get("/admin/trash/") and http_("/blog/post/a-like/")[0] == 404)
act("/admin/posts/a-reply/delete-permanent/", 400)
undo(answer)
check("and back", http_("/blog/post/a-like/")[0] == 200)
act("/admin/posts/a-like/trash/")
act("/admin/posts/a-like/delete-permanent/")
check("for good", not one("SELECT 1 FROM posts WHERE slug = 'a-like'") and not one("SELECT 1 FROM post_revisions WHERE post_id = 4"))
act("/admin/posts/nope/trash/", 404)

# --- Pages
body = get("/admin/pages/")
check("pages and their links", "Colophon" in body and "In the menu" in body and "Not in a menu" in body, body[5000:])
check("a page goes", press("/admin/pages/now/delete/")[1]["text"] == "Page deleted." and not one("SELECT 1 FROM pages WHERE slug = 'now'"))

# --- Media
answer = form("/admin/files/upload/", [], [("files", "one.png", png()), ("files", "Notes.PDF", b"%PDF-1.4 x")])
two = [dict(r) for r in db.execute("SELECT * FROM files ORDER BY id DESC LIMIT 2")]
check("uploading", answer["text"] == "Uploaded 2 files." and [f["kind"] for f in two] == ["doc", "image"] and two[0]["key"].endswith(".pdf"), (answer, two))
check("with their types", http_("/media/" + two[0]["key"])[2]["Content-Type"] == "application/pdf")
for name, body in (("x.html", b"<script>"), ("x.svg", b"<svg>"), ("x.js", b"alert(1)")):
    form("/admin/files/upload/", [], [("files", "ok.png", png()), ("files", name, body)], 400)
check("all or none", one("SELECT MAX(id) AS n FROM files")["n"] == two[0]["id"])
image, doc = two[1]["id"], two[0]["id"]
body = get("/admin/files/?show=unused")
check("unused files", f"/admin/files/{image}/" in body and "/admin/files/1/" not in body, body[5000:])
check("undescribed ones", f"/admin/files/{image}/" in get("/admin/files/?show=undescribed") and act(f"/admin/files/{image}/", alt_text="A dot")["text"] == "Described." and f"/admin/files/{image}/" not in get("/admin/files/?show=undescribed"))
body = get(f"/admin/files/{image}/?next=/admin/files/%3Fshow=unused")
form("/admin/files/upload/", [], [("files", "walk.mov", b"....ftypqt  xyz+40.5042-111.8889+1400.1/")])
walk = one("SELECT id, key FROM files WHERE kind = 'video' ORDER BY id DESC LIMIT 1")
check("a film doesn't say where it was made", http_("/media/" + walk["key"])[1].endswith("xyz+00.0000-000.0000+0000.0/"))
press(f"/admin/files/{walk['id']}/delete/")
lost = http_("/media/" + walk["key"], headers={"Sec-Fetch-Dest": "image"})
check("a lost picture has something in its place", lost[0] == 404 and "has been lost" in lost[1] and lost[2]["Content-Type"] == "image/svg+xml", lost)
lost = http_("/media/uploads/image/2025/11/gone.png")
check("whoever asks for one with the name of a picture", lost[0] == 404 and "has been lost" in lost[1] and lost[2]["Cache-Control"] == "no-store", lost)
check("and only for pictures", "<svg" not in http_("/media/" + walk["key"])[1])
check("a file", "A dot</textarea>" in body and "Nothing on the site shows it." in body and 'value="/admin/files/?show=unused"' in body, body[5000:])
where, said = press(f"/admin/files/{image}/", alt_text="A red dot", caption="It's red", next="/admin/files/?show=unused")
check("saving it", where == "/admin/files/?show=unused" and one("SELECT caption FROM files WHERE id = ?", image)["caption"] == "It's red")
db.execute("UPDATE pages SET content = content || ? WHERE slug = 'colophon'", (f"\n![](/media/{two[1]['key']})",))
where, said = press(f"/admin/files/{image}/delete/")
check("one in use stays", where == f"/admin/files/{image}/" and "In the text of a page: Colophon" in said["text"], said)
check("another goes", press(f"/admin/files/{doc}/delete/")[1]["text"] == "File deleted." and http_("/media/" + two[0]["key"])[0] == 404)
get("/admin/files/9999/", 404)
done()
