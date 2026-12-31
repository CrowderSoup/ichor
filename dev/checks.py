"""What the checks share: a pretend other site, the local database, and a way to say what failed."""
import http.server
import json
import os
import sqlite3
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8787"
PORT = int(os.environ.get("ICHOR_CHECKS_PORT", 8799))
# By number, because a site isn't told about its own host.
THERE = f"http://127.0.0.1:{PORT}"
passed = 0
pages = {}
got = []
# What a POST to a path is answered with, as JSON.
answers = {}
# Whole other sites, by host: a function of (method, path, query, form, headers) that returns a status,
# something to send as JSON (or bytes, a picture), and maybe headers.
sites = {}


def png():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"\0\xff\0\0")) + chunk(b"IEND", b"")


def taken_somewhere():
    """A JPEG from a phone: turned on its side, at 40 degrees north."""
    entry = lambda tag, kind, count, value: struct.pack("<HHI", tag, kind, count) + value
    tiff = b"II*\0" + struct.pack("<IH", 8, 2) + entry(0x0112, 3, 1, struct.pack("<HH", 6, 0)) + entry(0x8825, 4, 1, struct.pack("<I", 38)) + bytes(4)
    tiff += struct.pack("<H", 1) + entry(2, 5, 3, struct.pack("<I", 56)) + bytes(4) + struct.pack("<6I", 40, 1, 30, 1, 15, 1)
    app1 = b"Exif\0\0" + tiff
    return b"\xff\xd8\xff\xe1" + struct.pack(">H", len(app1) + 2) + app1 + b"\xff\xd9"


class Other(http.server.BaseHTTPRequestHandler):
    def reply(self, status, body=b"", kind="text/html; charset=utf-8", **headers):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def site(self, method, form):
        host, _, path = self.path[1:].partition("/")
        if host not in sites:
            return False
        query = urllib.parse.parse_qs(self.headers.get("X-Query", "").lstrip("?"), keep_blank_values=True)
        status, body, *headers = sites[host](method, "/" + urllib.parse.unquote(path), query, form, self.headers)
        if isinstance(body, bytes):
            self.reply(status, body, "image/png")
        else:
            self.reply(status, json.dumps(body).encode(), "application/json", **(headers[0] if headers else {}))
        return True

    def do_GET(self):
        if self.site("GET", {}):
            return
        # The Worker sends the query apart. A list that has no such page is at its end.
        n = urllib.parse.parse_qs(self.headers.get("X-Query", "").lstrip("?")).get("page", ["1"])[0]
        page = pages.get(self.path)
        if n != "1" and page is not None:
            page = pages.get(f"{self.path}?page={n}", (200, b"[]", {"X-Kind": "json"}))
        if page is None:
            return self.reply(404)
        if isinstance(page, tuple):
            status, body, headers = page
            kind = "application/json" if headers.get("X-Kind") == "json" else "text/html; charset=utf-8"
            return self.reply(status, body, kind, **headers)
        if isinstance(page, bytes):
            return self.reply(200, page, "image/png")
        self.reply(200, page.encode())

    def do_DELETE(self):
        if not self.site("DELETE", {}):
            self.reply(404)

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        got.append((self.path, dict(urllib.parse.parse_qsl(body))))
        if self.site("POST", got[-1][1]):
            return
        if self.path in answers:
            answer = answers[self.path]
            body, headers = answer if isinstance(answer, tuple) else (answer, {})
            return self.reply(200, body, "application/json", **headers)
        self.reply(202 if "slow" in self.path else 201)

    def log_message(self, *a):
        pass


# When something last had the Worker for jobs look. It works on while a check goes on.
woken = None


class Database(sqlite3.Connection):
    """The site's own database. A check only writes to it once nothing else does: two at once is an error in there, and a job
    that is taken from under its worker runs twice."""

    def execute(self, sql, *args):
        if not sql.lstrip().upper().startswith(("SELECT", "WITH", "PRAGMA")):
            self.quiet()
        return super().execute(sql, *args)

    def quiet(self):
        global woken
        if not woken:
            return
        time.sleep(max(0, woken + 0.4 - time.time()))
        # Whoever takes something has it for five minutes.
        busy = " UNION ALL ".join(f"SELECT 1 FROM {t} WHERE tries > 0 AND next_try_at BETWEEN strftime('%Y-%m-%dT%H:%M:%f', 'now', '+290 seconds') AND strftime('%Y-%m-%dT%H:%M:%f', 'now', '+301 seconds')" for t in ("jobs", "webmentions", "photo_downloads"))
        for _ in range(60):
            if not super().execute(busy).fetchone():
                break
            time.sleep(0.05)
        woken = None


def database():
    found = [p for p in Path(".cloudflare/state").rglob("*.sqlite") if "metadata" not in p.name]
    for p in found:
        db = sqlite3.connect(p, timeout=20, isolation_level=None, factory=Database)
        if db.execute("SELECT 1 FROM sqlite_master WHERE name = 'webmentions'").fetchone():
            db.row_factory = sqlite3.Row
            return db
    sys.exit("no local database; run npm run dev:db")


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


opener = urllib.request.build_opener(Stay)
AGENT = "ichor-checks"
opener.addheaders = [("User-Agent", AGENT)]


def http_(path, form=None, headers=None, method=None):
    """Sends a form (or bytes as they are) and doesn't follow redirects."""
    url = path if path.startswith("http") else BASE + path
    data = urllib.parse.urlencode(form).encode() if isinstance(form, (dict, list)) else form
    global woken
    asks_work = data is not None or method or "scheduled" in path
    try:
        with opener.open(urllib.request.Request(url, data=data, headers=headers or {}, method=method), timeout=60) as r:
            if asks_work:
                woken = time.time()
            return r.status, r.read().decode(errors="replace"), r.headers
    except urllib.error.HTTPError as e:
        if e.code < 400 and asks_work:
            woken = time.time()
        return e.code, e.read().decode(), e.headers


def put(to, body, kind=None):
    """Sends a file to the address that the site gave for it."""
    try:
        with urllib.request.urlopen(urllib.request.Request(to["url"], body, {"Content-Type": kind or to["type"]}, method="PUT")) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def upload(who, name, body, purpose="photo", status=200):
    """A file on its whole way, as <file-upload> sends it. Returns what the site says of it, or why it doesn't want it."""
    who = {**who, "Accept": "application/json"}
    code, text, _ = http_("/admin/files/send/", {"for": purpose, "name": name, "size": len(body)}, who)
    if code == 200:
        to = json.loads(text)
        check(f"{name} arrives", put(to, body) == 200)
        code, text, _ = http_("/admin/files/complete/", {"id": to["id"]}, who)
    check(f"{name} answers {status}", code == status, (code, text[:800]))
    return json.loads(text)


def check(what, ok, detail=""):
    global passed
    if not ok:
        sys.exit(f"FAILED: {what}\n{str(detail)[:3000]}")
    passed += 1


def done():
    print(f"{passed} checks passed")


def one(sql, *args):
    row = db.execute(sql, args).fetchone()
    return dict(row) if row else None


def until(what, sql, *args, want):
    """Wait for background work to leave a row the way it should be."""
    for _ in range(60):
        row = one(sql, *args)
        if row and all(row[k] == v for k, v in want.items()):
            check(what, True)
            return row
        time.sleep(0.25)
    check(what, False, f"{row} is not {want}")


def cron():
    http_("/cdn-cgi/local/scheduled")


def plugins_ready():
    """Has the site decide which plugins are on, make their tables, and ask them what to show. It does that every minute."""
    for _ in range(80):
        cron()
        if not one("SELECT 1 FROM plugins WHERE is_on = 1 AND (shown_day = '' OR seen <> changes) UNION ALL SELECT 1 WHERE (SELECT COUNT(*) FROM plugins) < 2"):
            return
        time.sleep(0.25)
    sys.exit(f"The plugins weren't made ready: {[tuple(r) for r in db.execute('SELECT name, version, is_on, changes, seen, shown_day FROM plugins')]} {[tuple(r) for r in db.execute('SELECT name, last_error FROM collector_states')]}")


def plugins_again():
    """The same, after something was written into their tables from outside, which they can't know of."""
    db.execute("UPDATE plugins SET seen = -1")
    plugins_ready()


def add_project(name, slug="", id=None, **more):
    """A project, with the row that Ichor keeps of what posts can be about. Once the plugins are ready."""
    row = {"id": id, "name": name, "slug": slug or name.lower(), "status": "active", "stack": "[]", "branch": "main", "public": 0, "place": 0, **more}
    id = db.execute(f"INSERT INTO plugin_projects_projects ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})", tuple(row.values())).lastrowid
    db.execute("INSERT INTO subjects (id, plugin, row_id, name, slug, path, is_public, place) VALUES (?, 'projects', ?, ?, ?, ?, ?, ?)", (id, id, name, row["slug"], f"/projects/{row['slug']}/", row["public"], row["place"]))
    return id


threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Other).serve_forever, daemon=True).start()
db = database()
db.execute("UPDATE posts SET went_live_at = published_on WHERE went_live_at IS NULL")
db.execute("INSERT OR IGNORE INTO link_targets (url) SELECT value FROM posts, json_each(json_array(like_of, repost_of, in_reply_to, bookmark_of)) WHERE value LIKE 'http%'")
db.execute("UPDATE link_targets SET next_try_at = NULL")
