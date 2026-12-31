#!/usr/bin/env python3
"""Check the writer: saving while typing, publishing, tracks, history, and pages.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_writer.py [http://localhost:8787]
"""
import html
import json
import re

from checks import BASE, THERE, check, db, done, http_, one, pages, plugins_ready, png, taken_somewhere

SAME = {"Sec-Fetch-Site": "same-origin"}
NEW = "/admin/posts/new/"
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
    s, text, headers = http_(path, body + f"--{edge}--\r\n".encode(), {**owner, "Accept": accept, "Content-Type": f"multipart/form-data; boundary={edge}"})
    check(f"{path} {fields} answers {status}", s == status, (s, text[:1500]))
    return json.loads(text) if text.startswith("{") else (text, headers)


def save(path=NEW, expect=200, /, files=(), **fields):
    return send(path, expect, {"kind": "article", "title": "", "content": "", **fields}, files)


def auto(path=NEW, expect=200, /, **fields):
    return save(path, expect, **{"autosave": "1", "slug_follows": "1", **fields})


def post(slug):
    return one("SELECT * FROM posts WHERE slug = ?", slug)


def entries(slug):
    return [dict(r) for r in db.execute("SELECT r.* FROM post_revisions r JOIN posts p ON p.id = r.post_id WHERE p.slug = ? ORDER BY r.id DESC", (slug,))]


# --- Saving while someone types
first = auto(title="Soup", slug="soup", content="A")
check("the first autosave makes a draft", first["edit_url"] == "/admin/posts/soup/" and not first["go"] and post("soup")["published_on"] is None and post("soup")["author_id"] == 1, first)
second = auto(first["edit_url"], title="Soup season", slug="soup-season", content="AB", version=first["version"])
check("the next one changes it", second["slug"] == "soup-season" and post("soup-season")["content"] == "AB" and not post("soup"))
check("close together they share an entry", [e["action"] for e in entries("soup-season")] == ["create"], entries("soup-season"))
db.execute("UPDATE post_revisions SET created_at = '2026-01-01T00:00:00.000+00:00' WHERE summary = 'autosave'")
auto(second["edit_url"], title="Soup season", slug="soup-season", content="ABC")
check("far apart they don't", json.loads(entries("soup-season")[0]["snapshot"])["content"] == "AB")
check("an address that follows the title never clashes", auto(title="Soup season", slug="soup-season")["slug"] == "soup-season-2")
check("a chosen one can", "slug" in save(NEW, 400, title="x", slug="soup-season", content="x")["errors"] and "slug" in save(NEW, 400, slug="a b", content="x")["errors"])
note = auto(kind="note", content="Hi")
title = post(note["slug"])["title"]
again = auto(note["edit_url"], kind="note", content="Hi there")
check("a note keeps its address and made-up title", again["slug"] == note["slug"] and post(note["slug"])["title"] == title and re.fullmatch(r"Note: \d+", title), title)
body = get(note["edit_url"])
check("which isn't shown", re.search(r'<textarea [^>]*name="title"[^>]*>\s*</textarea>', body), body[3000:6000])
half = auto(kind="bookmark")
check("half finished is fine", post(half["slug"])["content"] == "")
check("until it goes out", save(half["edit_url"], 400, kind="bookmark", publishing_action="publish")["errors"] == {"bookmark_of": ["Provide a URL to bookmark."]})
out = save(half["edit_url"], kind="bookmark", bookmark_of="https://a.example/", publishing_action="publish")
check("a stand-in text", post(out["slug"])["content"] == "Bookmarked https://a.example/" and out["go"] and "not the main feed" in out["text"], out)
for deleted in (0, 1):
    db.execute("UPDATE posts SET deleted = ? WHERE slug = 'an-older-one'", (deleted,))
    check("what people can see never saves itself", auto("/admin/posts/an-older-one/", 409, content="oops")["live"] and post("an-older-one")["content"] != "oops")
db.execute("UPDATE posts SET deleted = 0 WHERE slug = 'an-older-one'")
sly = auto(content="A", publishing_action="publish")
check("an autosave never publishes", post(sly["slug"])["published_on"] is None)
due = "2027-02-03T04:05:06.789+00:00"
db.execute("UPDATE posts SET published_on = ? WHERE slug = 'scheduled'", (due,))
auto("/admin/posts/scheduled/", content="y", title="Later", slug="scheduled", published_on="")
check("nor moves what is scheduled", (post("scheduled")["published_on"], post("scheduled")["content"]) == (due, "y"), post("scheduled"))
db.execute("UPDATE posts SET content = 'Theirs' WHERE slug = ?", (note["slug"],))
lost = auto(note["edit_url"], 409, kind="note", content="Mine", version=again["version"])
check("someone else's change stays", lost["changed"] and post(note["slug"])["content"] == "Theirs")
save(note["edit_url"], kind="note", content="Mine", version=lost["version"], publishing_action="draft")
check("until you say so, and then it is kept", post(note["slug"])["content"] == "Mine" and json.loads(entries(note["slug"])[0]["snapshot"])["content"] == "Theirs")

# --- Photos
photo = send("/admin/posts/upload-photo/", 200, {}, [("photo", "a.png", png())])
check("a photo arrives", http_(photo["url"])[0] == 200)
phone = http_(send("/admin/posts/upload-photo/", 200, {}, [("photo", "phone.jpg", taken_somewhere())])["url"])[1]
check("where it was taken isn't in it anymore, and which way is up is", len(phone) > 80 and "\x12\x01\x03\0\x01\0\0\0\x06" in phone and "\x28\0\0\0\x01" not in phone, phone)
send("/admin/posts/upload-photo/", 400, {}, [("photo", "a.svg", b"<svg onload='alert(1)'/>")])
sent = {"uploaded_ids": photo["id"], "uploaded_positions": 0, "uploaded_alts": "Soup", "uploaded_captions": "Hot"}
a = auto(kind="photo", **sent)
b = auto(a["edit_url"], kind="photo", **sent)
check("sent twice, attached once", [(p["kind"], p["alt"], p["caption"]) for p in b["photos"]] == [("existing", "Soup", "Hot")], b)
other = send("/admin/posts/upload-photo/", 200, {}, [("photo", "b.png", png())])
c = auto(a["edit_url"], kind="photo", existing_ids=photo["id"], existing_positions=1, existing_alts="Soup", existing_captions="", uploaded_ids=other["id"], uploaded_positions=0, uploaded_alts="", uploaded_captions="")
check("in a new order", [p["id"] for p in c["photos"]] == [other["id"], photo["id"]], c)
send("/admin/posts/delete-photo/", 409, {"id": photo["id"]})
d = auto(a["edit_url"], kind="photo", existing_remove_ids=photo["id"])
check("taken off, but kept", [p["id"] for p in d["photos"]] == [other["id"]] and http_(photo["url"])[0] == 200, d)
send("/admin/posts/delete-photo/", 200, {"id": photo["id"]})
check("dropped when unused", http_(photo["url"])[0] == 404)
page, headers = send(NEW, 302, {"kind": "photo", "content": "No scripts", "publishing_action": "publish"}, [("photos", "a.png", png())], "text/html")
row = one("SELECT p.* FROM posts p JOIN attachments a ON a.owner_type = 'post' AND a.owner_id = p.id WHERE p.content = 'No scripts'")
check("the kind and the tags have fields without scripts", re.search(r'<noscript>.*<select [^>]*name="kind"[^>]*form="writer".*name="tags_text".*</noscript>.*<form', get(NEW), re.S))
check("without scripts", row and row["published_on"] and headers["Location"] == f"/admin/posts/{row['slug']}/", row)

# --- Shared from a phone
SHARE = "/admin/write/share/"
_, headers = send(SHARE, 303, {"title": "A page", "text": "look https://a.example/x?y=1"}, [], "text/html")
same_place = lambda said, wanted: check(said, headers["Location"] == NEW + "?" + wanted, headers["Location"])
same_place("a link becomes a bookmark", "kind=bookmark&about=https%3A%2F%2Fa.example%2Fx%3Fy%3D1")
_, headers = send(SHARE, 303, {"title": "A thought", "text": "A thought"}, [], "text/html")
same_place("words become a note, once", "kind=note&text=A%20thought")
_, headers = send(SHARE, 303, {"text": "Look at this"}, [("photos", "a.png", png()), ("photos", "phone.jpg", taken_somewhere())], "text/html")
shared = re.search(r"photos=(\d+)%2C(\d+)&text=Look%20at%20this$", headers["Location"])
check("pictures wait in the writer", shared and "kind=photo" in headers["Location"], headers["Location"])
page = http_(headers["Location"], headers=owner)[1]
keys = [one("SELECT key FROM files WHERE id = ?", shared[n])["key"] for n in (1, 2)]
check("which shows them in their order", 0 < page.find(f'src="/media/{keys[0]}"') < page.find(f'src="/media/{keys[1]}"') and "Look at this" in page, page[-3000:])
send(SHARE, 302, {"text": "x"}, [("photos", "a.svg", b"<svg/>")], "text/html")

# --- Publishing
now = save(content="x", title="Out", publishing_action="publish", tags_text="Red Soup, soup,, red-soup", project="1")
check("it says where it went", now["text"] == "Published to the main feed." and http_("/blog/post/" + now["slug"] + "/")[0] == 200, now)
check("tags and project", [r[0] for r in db.execute("SELECT t.tag FROM post_tags x JOIN tags t ON t.id = x.tag_id WHERE x.post_id = ? ORDER BY 1", (post(now["slug"])["id"],))] == ["red-soup", "soup"] and post(now["slug"])["subject_id"] == 1)
exact = "2026-12-01T10:11:12.345+00:00"
db.execute("UPDATE posts SET published_on = ? WHERE slug = ?", (exact, now["slug"]))
shown = re.search(r'name="published_on"[^>]* value="([^"]+)"', get(now["go"]))[1]
kept = save(now["go"], title="Out", slug=now["slug"], content="y", published_on=shown, publishing_action="save")
check("saving a live post keeps its exact time", post(now["slug"])["published_on"] == exact and post(now["slug"])["content"] == "y" and kept["go"] == "" and kept["text"] == "Saved.", (post(now["slug"]), kept))
check("no time to schedule", "published_on" in save(NEW, 400, content="x", publishing_action="schedule")["errors"] and "published_on" in save(NEW, 400, content="x", publishing_action="schedule", published_on="2020-01-01T00:00")["errors"] and "published_on" in save(NEW, 400, content="x", publishing_action="schedule", published_on="2027-02-31T00:00")["errors"])
late = save(NEW, content="x", title="Late", publishing_action="schedule", published_on="2027-12-31T19:00")
check("scheduling", late["text"] == "It goes out Dec 31, 7:00 PM." and post(late["slug"])["published_on"] > "2027-12-31T18" and http_("/blog/post/" + late["slug"] + "/")[0] == 404 and "2027-12-31T19:00" in get(late["go"]), (late, post(late["slug"])))
check("a private link", late["preview_url"].startswith(BASE) and http_(late["preview_url"])[0] == 200 and http_(late["preview_url"] + "0")[0] == 404)
back = save(now["go"], title="Out", content="y", publishing_action="draft")
check("off the site again", back["text"].startswith("Taken off the site") and http_("/blog/post/" + now["slug"] + "/")[0] == 404)
bad = save(NEW, 400, kind="like", like_of="javascript:alert(1)", project="99", rsvp_value="x", publishing_action="publish")
check("what is wrong", set(bad["errors"]) == {"like_of", "project", "rsvp_value"}, bad)
page, _ = send(NEW, 200, {"kind": "article", "title": "Kept <b>", "content": "", "publishing_action": "publish"}, (), "text/html")
check("told without scripts", "Write something first." in page and "Kept &lt;b&gt;</textarea>" in page, page[2000:5000])

# --- What kinds have of their own
event = save(NEW, kind="event", title="Soup night", content="x", event_start="2026-12-31T19:00", event_location="Shed", publishing_action="publish")
check("an event's times come back", 'value="2026-12-31T19:00"' in get(event["go"]) and json.loads(post(event["slug"])["mf2"])["event"]["location"] == "Shed" and "Shed" in get("/blog/post/" + event["slug"] + "/"), post(event["slug"])["mf2"])
place = save(NEW, kind="checkin", checkin_name="Soup shed", checkin_latitude="45.5", checkin_longitude="-122.6", publishing_action="publish")
check("a check-in", post(place["slug"])["content"] == "Checked in at Soup shed" and json.loads(post(place["slug"])["mf2"])["checkin"] == {"name": "Soup shed", "latitude": 45.5, "longitude": -122.6}, post(place["slug"]))
near = json.loads(get("/admin/posts/nearby-places/?lat=45.51&lng=-122.6"))["places"]
check("places nearby", near[0]["name"] == "Soup shed" and 1.0 < near[0]["distance_km"] < 1.2, near)
check("and none far away", json.loads(get("/admin/posts/nearby-places/?lat=10&lng=10"))["places"] == [] and json.loads(get("/admin/posts/nearby-places/?lat=x"))["places"] == [])
save(NEW, 400, kind="checkin", checkin_latitude="99", checkin_longitude="1", publishing_action="publish")
points = "".join(f'<trkpt lat="45.5" lon="-122.{600 + n}"><time>2026-01-01T00:00:0{n}Z</time></trkpt>\n' for n in range(10))
track = f'<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>{points}</trkseg></trk></gpx>'.encode()
hike = {"kind": "activity", "content": "Up", "activity_type": "Hike", "publishing_action": "publish"}
check("an activity needs a track", "__all__" in save(NEW, 400, **hike)["errors"])
for name, body in (("a.txt", track), ("a.gpx", b"<gpx>")):
    check("a bad track", "__all__" in save(NEW, 400, files=[("gpx_file", name, body)], **hike)["errors"])
walk = save(NEW, files=[("gpx_file", "home.gpx", track)], gpx_trim="1", gpx_trim_distance="100", gpx_remove_timestamps="1", **hike)
file = one("SELECT f.* FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.owner_type = 'post' AND a.owner_id = ? AND a.role = 'gpx'", post(walk["slug"])["id"])
kept = http_("/media/" + file["key"])[1]
check("the track without its ends", "-122.600" not in kept and "-122.609" not in kept and "-122.604" in kept and "<time>" not in kept and "home" not in file["key"], kept)
check("its details", json.loads(post(walk["slug"])["layers"]) == {"activity": {"sport": "Hike", "name": "Hike"}}, post(walk["slug"])["layers"])
save(walk["go"], 400, gpx_remove="1", **hike)
note2 = save(walk["go"], kind="note", content="Up", publishing_action="save")
check("another kind drops them", json.loads(post(walk["slug"])["layers"]) == {})

# --- Addresses of screens
newer = auto(title="New", slug="new", content="A")
check("a post can't be where the empty writer is", newer["slug"] == "new-2", newer)
check("nor when that is typed", "slug" in save(newer["edit_url"], 400, title="New", content="A", slug="new", publishing_action="draft")["errors"])

# --- History
db.execute("INSERT INTO auth_clients (client_id, name, fetched_at) VALUES ('https://claude.example/', 'Claude <i>', '2026-01-01')")
h = save(NEW, kind="note", slug="hist", content="one two", publishing_action="draft")
save(h["go"], kind="note", content="one three", tags_text="soup", publishing_action="draft")
db.execute("UPDATE post_revisions SET source = 'mcp', client_id = 'https://claude.example/' WHERE id = ?", (entries("hist")[0]["id"],))
body = http_("/admin/posts/hist/history/", headers=owner)[1]
check("who changed what", "<b>Claude &lt;i&gt;</b> edited it" in body and "<del>two</del><ins>three</ins>" in body and "<b>Tags</b> <del>none</del> <ins>soup</ins>" in body, body[3000:])
save(h["go"], kind="note", content="<script>x</script>", publishing_action="draft")
change = entries("hist")[1]["id"]
body = http_(f"/admin/posts/hist/history/?change={change}", headers=owner)[1]
check("an older one is compared with the next", "<ins>three</ins>" in body and "<script>x" not in body and "<script>x" not in http_("/admin/posts/hist/history/", headers=owner)[1])
check("the last change is shown", "Last by You, just now." in get("/admin/posts/hist/"))
s, body, headers = http_(f"/admin/posts/hist/history/{change}/", b"", owner)
check("going back", s == 302 and post("hist")["content"] == "one two" and entries("hist")[0]["action"] == "revert", (s, body, post("hist")))
check("which can be undone", http_(f"/admin/posts/hist/history/{entries('hist')[0]['id']}/", b"", owner)[0] == 302 and post("hist")["content"] == "<script>x</script>")
check("only its own changes", http_(f"/admin/posts/soup-season/history/{change}/", b"", owner)[0] == 404 and http_("/admin/posts/nope/history/", headers=owner)[0] == 404)

# --- Material
plugins_ready()
for n, subject in enumerate(["Add a *wall*", "Merge branch 'x'"]):
    db.execute("INSERT INTO plugin_projects_commits (project, sha, subject, at) VALUES (2, ?, ?, '2026-10-07T12:00:00.000+00:00')", (f"wall{n}", subject))
db.execute("DELETE FROM plugin_projects_commits WHERE project = 2 AND sha NOT LIKE 'wall%'")
found = json.loads(get("/admin/write/commits/?project=2"))
check("the latest commits when it was quiet", found == {"label": "Latest commits", "commits": [{"subject": "Add a *wall*", "markdown": "- Add a \\*wall\\*"}]}, found)
found = json.loads(get("/admin/write/commits/?project=2&week=2026-10-08"))
check("a week's", found["label"] == "Week of Oct 5" and len(found["commits"]) == 1 and json.loads(get("/admin/write/commits/?project=2&week=9999-12-31"))["commits"] == [], found)
get("/admin/write/commits/?project=999", 404)
page = get(NEW + "?project=ichor&week=2026-10-08")
check("an article about a project", re.search(r'<option value="1"[^>]* selected[^>]*>Ichor', page) and "Secret (private)</option>" in page and re.search(r'data-kind-value="article"[^>]*aria-pressed="true"', page), page[3000:])
pages["/soup"] = "<title>Soup</title><article class=h-entry><h1 class=p-name>Soup</h1><a class='p-author h-card' href=/ada>Ada</a><p class=e-content>Hot</p></article>"
found = json.loads(get(f"/admin/write/link/?url={THERE}/soup"))
check("a link's title", (found["title"], found["author"]) == ("Soup", "Ada"), found)
check("no link, no title", json.loads(get("/admin/write/link/?url=file:///etc/passwd"))["title"] == "")
s, body, _ = http_("/blog/tags/suggest-for-content/", json.dumps({"title": "", "content": "All about SOUP"}).encode(), {**owner, "Content-Type": "application/json"})
check("suggesting tags", json.loads(body)["tags"][0] == "soup", body)
check("only to the owner", http_("/blog/tags/suggest-for-content/", b"{}", SAME)[0] == 403 and http_("/admin/write/link/?url=x")[0] == 302 and http_(NEW, {"content": "x"}, SAME)[0] == 302)

# --- Pages
get("/admin/pages/new/")
made = send("/admin/pages/new/", 200, {"title": "Uses  this", "content": "Stuff", "published_on": "2026-12-01T08:00", "is_gallery": "on", "uploaded_ids": other["id"], "uploaded_positions": 0, "uploaded_alts": "Pot", "uploaded_captions": ""})
check("a page", made["go"] == "/admin/pages/uses-this/" and [p["alt"] for p in made["photos"]] == ["Pot"] and "Stuff" in get("/page/uses-this/"), made)
check("the same name twice", send("/admin/pages/new/", 200, {"title": "Uses this", "content": "x", "published_on": "2026-12-01T08:00"})["slug"] == "uses-this-2")
version = made["version"]
db.execute("UPDATE pages SET content = 'Theirs' WHERE slug = 'uses-this'")
fields = {"title": "Uses", "slug": "uses-this", "content": "Mine", "published_on": "2026-12-01T08:00"}
check("someone else's page stays", send(made["go"], 409, {**fields, "version": version})["changed"] and one("SELECT content FROM pages WHERE slug = 'uses-this'")["content"] == "Theirs")
gone = send(made["go"], 200, {**fields, "existing_remove_ids": other["id"]})
check("a page's photo goes", gone["photos"] == [] and gone["go"] == "" and one("SELECT is_gallery FROM pages WHERE slug = 'uses-this'")["is_gallery"] == 0, gone)
check("what a page needs", set(send("/admin/pages/new/", 400, {})["errors"]) == {"title", "content", "published_on"} and "slug" in send(made["go"], 400, {**fields, "slug": "colophon"})["errors"])
get("/admin/pages/nope/", 404)
get("/admin/posts/nope/", 404)

# --- The trash and back
s, _, headers = http_("/admin/posts/hist/trash/", {"next": "/admin/posts/hist/"}, owner)
check("in the trash", "Put it back" in get("/admin/posts/hist/"))
check("and back", http_("/admin/posts/hist/trash/", {"restore": "1", "next": "/admin/posts/hist/"}, owner)[2]["Location"] == "/admin/posts/hist/" and not post("hist")["deleted"])

# --- An activity that came without a track, as one from a treadmill does
db.execute("INSERT INTO posts (title, slug, kind, content, layers, published_on) VALUES ('Treadmill', 'treadmill', 'activity', '', ?, '2026-12-01T00:00:00.000+00:00')", (json.dumps({"activity": {"name": "Treadmill", "sport": "Run"}}),))
save("/admin/posts/treadmill/", 200, kind="activity", title="Treadmill", slug="treadmill", content="Sweaty", activity_type="Run", published_on="2026-11-30T17:00", publishing_action="save")
check("it can still be edited", post("treadmill")["content"] == "Sweaty" and post("treadmill")["published_on"].startswith("2026-12-01"), post("treadmill"))
check("a new one needs a track", "GPX" in str(save(NEW, 400, kind="activity", title="Run", activity_type="Run", publishing_action="publish")))
done()
