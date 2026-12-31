#!/usr/bin/env python3
"""Check files that go straight to storage: starting, sending, completing, the sweep, and what is refused (docs/design/uploads.md)."""
import json
import struct
import time
import urllib.error
import urllib.request

from checks import BASE, check, db, done, http_, one

SAME = {"Sec-Fetch-Site": "same-origin"}
headers = http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]
owner = {**SAME, "Cookie": headers["Set-Cookie"].split(";")[0], "Accept": "application/json"}


def ask(path, expect=200, who=owner, **fields):
    status, text, _ = http_(path, fields, who)
    check(f"{path} {fields} answers {expect}", status == expect, (status, text[:800]))
    return json.loads(text) if text.startswith("{") else text


def start(name, size, purpose="file", expect=200):
    return ask("/admin/files/send/", expect, name=name, size=str(size), **{"for": purpose})


def put(to, body, kind=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(to["url"], body, {"Content-Type": kind or to["type"]}, method="PUT")) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def fetch(path):
    try:
        with urllib.request.urlopen(BASE + path) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def complete(to, expect=200):
    return ask("/admin/files/complete/", expect, id=to["id"])


def row(to):
    return one("SELECT * FROM incoming WHERE id = ?", to["id"])


# --- A picture, with where it was taken
def rationals(*all_):
    return b"".join(struct.pack("<II", n, 1) for n in all_)


gps = struct.pack("<HHHI4s", 1, 2, 5, 3, struct.pack("<I", 44)) + struct.pack("<I", 0)
tiff = b"II*\0" + struct.pack("<I", 8) + struct.pack("<HHHII", 1, 0x8825, 4, 1, 26) + struct.pack("<I", 0) + gps + rationals(40, 30, 15)
photo = b"\xff\xd8\xff\xe1" + struct.pack(">H", len(tiff) + 8) + b"Exif\0\0" + tiff + b"\xff\xd9"
to = start("IMG_1.JPG", len(photo))
check("it has an address of its own", f"/pending/{to['id']}?" in to["url"] and to["type"] == "image/jpeg", to)
check("another kind isn't taken", put(to, photo, "text/html") == 403)
check("nor another size", put(to, photo + b"x") == 403)
check("completing before it is there", "didn't arrive" in complete(to, 409)["error"])
check("the file itself is", put(to, photo) == 200)
check("nobody can get it yet", fetch(f"/media/pending/{to['id']}")[0] == 404 and fetch(f"/pending/{to['id']}")[0] == 404)
file = complete(to)
status, kept = fetch(file["url"])
check("it has an address now", status == 200 and len(kept) == len(photo), (status, len(kept)))
check("and doesn't say where it was taken", rationals(40, 30, 15) in photo and rationals(40, 30, 15) not in kept)
check("asking again says the same", complete(to) == file, row(to))
check("the site knows it", one("SELECT kind FROM files WHERE id = ?", file["file"])["kind"] == "image")

# --- What isn't what it says
page = b"<html><script>alert(1)</script></html>"
to = start("a.png", len(page))
put(to, page)
check("a page isn't a picture", "isn't an image" in complete(to, 422)["error"] and row(to)["state"] == "refused")
check("and has no row", not one("SELECT 1 FROM files WHERE id = ?", file["file"] + 1))
for name, size, purpose in [("a.html", 9, "file"), ("a.svg", 9, "file"), ("a.mov", 9, "photo"), ("a.png", 0, "file"), ("a.png", 41_000_000, "file"), ("a.png", 1_000_001, "picture"), ("a.png", 9, "else")]:
    start(name, size, purpose, 400)

# --- Others
words = b"Some words."
to = start("notes.txt", len(words))
put(to, words)
check("a document goes as it is", fetch(complete(to)["url"]) == (200, words))
track = b"<gpx></gpx>"
to = start("home.gpx", len(track), "track")
put(to, track)
check("a track waits for its post", complete(to) == {"incoming": to["id"]} and row(to)["state"] == "ready")
status = http_("/admin/files/send/", {"name": "a.png", "size": "9", "for": "file"}, SAME)[0]
check("only the owner sends", status in (302, 303, 401, 403), status)
other = {"Sec-Fetch-Site": "cross-site", "Cookie": owner["Cookie"]}
check("and only from the site", http_("/admin/files/send/", {"name": "a.png", "size": "9", "for": "file"}, other)[0] == 403)

# --- What is over
unsent, sent = start("never.png", 9), start("late.txt", len(words))
put(sent, words)
db.execute("UPDATE incoming SET expires_at = '2026-01-01T00:00:00.000+00:00' WHERE id IN (?, ?)", (unsent["id"], sent["id"]))
http_("/cdn-cgi/local/scheduled")
for _ in range(50):
    if not row(sent):
        break
    time.sleep(0.1)
check("the sweep takes what is too old", not row(unsent) and not row(sent))
check("and leaves the rest", row(to)["state"] == "ready")
complete(sent, 422)
done()
