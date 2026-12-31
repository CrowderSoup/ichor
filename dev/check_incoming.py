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

# --- Films. A job takes the places out, piece by piece
def box(name, *inside):
    inside = b"".join(inside)
    return struct.pack(">I", len(inside) + 8) + name + inside


def longs(*all_):
    return struct.pack(f">{len(all_)}I", *all_)


def track_of(kind, places, size):
    tables = box(b"stsc", longs(0, 1, 1, 1, 1)), box(b"stsz", longs(0, size, len(places))), box(b"stco", longs(0, len(places), *places))
    return box(b"trak", box(b"mdia", box(b"hdlr", longs(0, 0), kind, longs(0, 0, 0)), box(b"minf", box(b"stbl", *tables))))


def cleaned(to):
    for _ in range(300):
        said = complete(to)
        if "cleaning" not in said:
            return said
        time.sleep(0.1)
    return row(to)


head = box(b"ftyp", b"isomisom")
data = bytearray(bytes(range(256)) * 156_250)
notes = [1_000, 16_777_216 - 16 - 8 - 4, 39_000_000]
for at in notes:
    data[at : at + 8] = b"GPSPLACE"
index = box(b"moov", track_of(b"vide", [24], 900), track_of(b"meta", [at + 24 for at in notes], 8), box(b"udta", box(b"\xa9xyz", b"+37.1234-122.1234/")))
film = head + box(b"mdat", bytes(data)) + index
to = start("GX01.MP4", len(film))
put(to, film)
check("a film isn't ready at once", complete(to) == {"cleaning": to["id"]})
file = cleaned(to)
status, kept = fetch(file.get("url", "/nothing"))
right = bytearray(film)
for at in notes:
    right[at + 24 : at + 32] = bytes(8)
check("the film is whole", status == 200 and len(kept) == len(film) and kept[: len(head) + 8 + len(data)] == right[: len(head) + 8 + len(data)], (file, status, len(kept), len(film)))
check("and says nowhere where it was made", b"GPSPLACE" not in kept and b"37.1234" not in kept and b"vide" in kept)
check("it is a video", dict(one("SELECT kind, key FROM files WHERE id = ?", file["file"])) == {"kind": "video", "key": file["url"][7:]})
check("nothing is left to do", not one("SELECT 1 FROM jobs WHERE kind = 'film'") and not one("SELECT 1 FROM collector_states WHERE name = ?", to["id"]))
web = b"\x1a\x45\xdf\xa3" + bytes(16_777_200) + b"+37.1234-122.1234/ and more"
to = start("a.webm", len(web))
put(to, web)
complete(to)
check("one without boxes too, between two pieces", fetch(cleaned(to)["url"])[1] == web.replace(b"+37.1234-122.1234/", b"+00.0000-000.0000/"))
to = start("a.mp4", len(page))
put(to, page)
complete(to)
for _ in range(100):
    if row(to)["state"] != "cleaning":
        break
    time.sleep(0.1)
check("a page isn't a film", "isn't a film" in complete(to, 422)["error"], dict(row(to)))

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
check("and leaves the rest", row(to)["state"] == "refused")
complete(sent, 422)
done()
