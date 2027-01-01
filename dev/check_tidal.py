#!/usr/bin/env python3
"""Check songs from TIDAL: connecting with a proof, what is posted, what goes again, and what themes get.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_tidal.py [http://localhost:8787]
"""
import base64
import hashlib
import html
import json
import time
import urllib.parse
from datetime import datetime, timedelta, timezone

from checks import BASE, check, db, done, http_, one, sites

SAME = {"Sec-Fetch-Site": "same-origin"}
SETTINGS = "/admin/connections/tidal/"
OLDER = "/admin/tidal/"
db.execute("PRAGMA foreign_keys = ON")
for table in ("jobs", "collected_posts", "collector_states", "accounts", "posts", "link_targets"):
    db.execute(f"DELETE FROM {table}")
db.execute("INSERT INTO collector_states (name, last_success_at) VALUES ('projects-digests', '2999-01-01T00:00:00.000+00:00')")
db.execute("UPDATE site SET site_url = 'https://blog.example', sends_webmentions = 1")
db.execute("DELETE FROM plugins WHERE name = 'tidal'")
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}
NOW = datetime.now(timezone.utc)


def when(**ago):
    return (datetime.now(timezone.utc) - timedelta(**ago)).isoformat(timespec="milliseconds")


def same(what, found, wanted):
    check(what, found == wanted, f"{found!r}\nis not\n{wanted!r}")


class Tidal:
    def __init__(self):
        # Newest first: (id, when it was liked).
        self.liked, self.log, self.challenge, self.fail, self.plain, self.token = [], [], "", {}, False, "token-1"

    def like(self, id, at):
        self.liked = sorted([x for x in self.liked if x[0] != id] + [(id, at)], key=lambda x: x[1], reverse=True)

    def unlike(self, id):
        self.liked = [x for x in self.liked if x[0] != id]

    def about(self, ids):
        tracks = [{"id": str(i), "type": "tracks", "attributes": {"title": f"Song {i}", **({"version": "Live"} if i == 2 else {}), "externalLinks": [{"href": f"https://tidal.com/browse/track/{i}", "meta": {"type": "TIDAL_SHARING"}}]},
                   "relationships": {"artists": {"data": [{"id": "7", "type": "artists"}, {"id": "8", "type": "artists"}]}, "albums": {"data": [{"id": "9", "type": "albums"}]}}} for i in ids if i != 404]
        return tracks, [{"id": "7", "type": "artists", "attributes": {"name": "Ann <b>"}}, {"id": "8", "type": "artists", "attributes": {"name": "Bo"}}, {"id": "9", "type": "albums", "attributes": {"title": "First"}}]

    def auth(self, method, path, query, form, headers):
        self.log.append(f"{method} {path}")
        if form["client_secret"] != "tidal-secret" or form["client_id"] != "tidal-id":
            return 401, {"error": "secret words"}
        if form["grant_type"] == "authorization_code":
            proof = base64.urlsafe_b64encode(hashlib.sha256(form.get("code_verifier", "").encode()).digest()).decode().rstrip("=")
            if form["code"] != "abc" or proof != self.challenge or not 43 <= len(form["code_verifier"]) <= 128:
                return 400, {"error": "secret words"}
        elif form["refresh_token"] != "refresh-1":
            return 400, {}
        else:
            self.token = "token-2"
        # Nothing new to renew with the second time.
        return 200, {"access_token": self.token, "expires_in": 86400, "token_type": "Bearer", **({"refresh_token": "refresh-1"} if self.token == "token-1" else {})}

    def api(self, method, path, query, form, headers):
        self.log.append(f"{method} {path}")
        for part, status in self.fail.items():
            if part in path:
                return status, {}
        if headers.get("Authorization") != f"Bearer {self.token}":
            return 401, {}
        if headers.get("Accept") != "application/vnd.api+json":
            return 406, {}
        if path == "/v2/users/me":
            return 200, {"data": {"id": "42", "type": "users", "attributes": {"username": "ann", "firstName": "Ann", "lastName": "Listener"}}}
        if path == "/v2/tracks":
            tracks, more = self.about([int(x) for x in query["filter[id]"][0].split(",")])
            return 200, {"data": tracks, "included": more}
        if path != "/v2/userCollectionTracks/me/relationships/items" or query["sort"] != ["-addedAt"]:
            return 404, {}
        start = int(query.get("page[cursor]", ["0"])[0])
        some = self.liked[start:start + 20]
        tracks, more = self.about([i for i, _ in some])
        if self.plain:
            for x in tracks:
                x["relationships"] = {}
            more = []
        links = {"self": path[3:]}
        if start + 20 < len(self.liked):
            links["next"] = f"/userCollectionTracks/me/relationships/items?sort=-addedAt&include=items&page%5Bcursor%5D={start + 20}"
        return 200, {"data": [{"id": str(i), "type": "tracks", "meta": {"addedAt": at}} for i, at in some], "included": tracks + more, "links": links}


tidal = Tidal()
sites["auth.tidal.com"], sites["openapi.tidal.com"] = tidal.auth, tidal.api


def work(until=60):
    time.sleep(0.7)
    for _ in range(until):
        http_("/cdn-cgi/local/scheduled")
        if not one("SELECT 1 FROM jobs"):
            break
        db.execute("UPDATE jobs SET next_try_at = ?", (when(),))
    else:
        check("the work ends", False, [dict(r) for r in db.execute("SELECT * FROM jobs")])
    # What it shows is asked for after the work.
    http_("/cdn-cgi/local/scheduled")


def look():
    db.execute("UPDATE collector_states SET last_success_at = ?, last_error_at = NULL WHERE name = 'tidal-new'", (when(minutes=61),))
    work()


def act(path, expect=200, /, **fields):
    s, body, _ = http_(path, fields or b"", {**owner, "Accept": "application/json"})
    check(f"{path} {fields} answers {expect}", s == expect, (s, body[:800]))
    return json.loads(body)["text"]


def post_of(id):
    row = one("SELECT p.* FROM collected_posts c JOIN posts p ON p.id = c.post_id WHERE c.source = 'tidal' AND c.source_id = ?", str(id))
    return {**row, "layers": json.loads(row["layers"])} if row else None


def live():
    return json.loads((one("SELECT value FROM plugin_shown WHERE plugin = 'tidal' AND at = 'live_song'") or {"value": "null"})["value"])


def songs():
    """Which are posts that everyone sees, newest first."""
    return [int(r["source_id"]) for r in db.execute("SELECT c.source_id FROM collected_posts c JOIN posts p ON p.id = c.post_id WHERE c.source = 'tidal' AND p.deleted = 0 ORDER BY p.published_on DESC")]


# --- Connecting
act(SETTINGS, client_id="tidal-id", client_secret="tidal-secret")
act(SETTINGS, _switch="posts_itself", posts_itself="on")
to = urllib.parse.urlsplit(http_("/tidal/auth/start/", b"", owner)[2]["Location"])
sent = {k: v[0] for k, v in urllib.parse.parse_qs(to.query).items()}
same("it goes to TIDAL", (to.netloc + to.path, sent["client_id"], sent["scope"], sent["redirect_uri"], sent["code_challenge_method"]), ("login.tidal.com/authorize", "tidal-id", "collection.read user.read", f"{BASE}/tidal/auth/callback/", "S256"))
CALLBACK = "/tidal/auth/callback/?" + urllib.parse.urlencode({"code": "abc", "state": sent["state"]})
tidal.challenge = "another"
http_(CALLBACK, headers=owner)
check("without the right proof nothing is connected", not one("SELECT 1 FROM accounts"))
tidal.challenge = sent["code_challenge"]
check("the proof isn't in the address", hashlib.sha256(sent["state"].encode()).hexdigest() not in to.query and "verifier" not in to.query)
for i, days in ((1, 0.1), (2, 0.2), (3, 8), (404, 9), (4, 200)):
    tidal.like(i, when(days=days))
http_(CALLBACK, headers=owner)
account = one("SELECT * FROM accounts") or {}
same("it is connected", (account.get("account_id"), account.get("name"), account.get("username")), ("42", "Ann Listener", "ann"))
check("its tokens are encrypted", "token-1" not in json.dumps(account) and "refresh-1" not in json.dumps(account), account)
check("the page shows it", "Ann Listener" in http_(SETTINGS, headers=owner)[1])

# --- The first look
work()
same("the last month is posted", songs(), [1, 2, 3])
p = post_of(2)
same("a song is a like", (p["kind"], p["title"], p["content"], p["like_of"], p["source_url"]), ("like", "Song 2 (Live) by Ann <b>, Bo", "", "https://tidal.com/browse/track/2", "https://tidal.com/browse/track/2"))
same("on the day that it was liked", datetime.fromisoformat(p["published_on"]), datetime.fromisoformat(dict(tidal.liked)[2]).replace(microsecond=0))
same("its facts", {k: v for k, v in p["layers"]["song"].items() if k != "liked"}, {"title": "Song 2 (Live)", "artist": "Ann <b>, Bo", "album": "First"})
same("nobody is told of it, or asked what it is", (one("SELECT COUNT(*) AS n FROM webmentions WHERE target LIKE '%tidal%'")["n"], one("SELECT COUNT(*) AS n FROM link_targets WHERE url LIKE '%tidal%'")["n"]), (0, 0))
same("themes get the newest", (live()["title"], live()["artist"], live()["get_absolute_url"]), ("Song 1", "Ann <b>, Bo", f"/blog/post/{post_of(1)['slug']}/"))
page = http_(f"/blog/post/{p['slug']}/")[1]
check("its page says what it is", "Song 2 (Live) by Ann &lt;b&gt;, Bo" in page and "Ann <b>" not in page and "https://tidal.com/browse/track/2" in page, page[-3000:])

# --- After that
tidal.like(5, when(minutes=3))
work(1)
same("not before it is time", songs(), [1, 2, 3])
look()
same("a new one comes in", (songs(), live()["title"]), ([5, 1, 2, 3], "Song 5"))
tidal.unlike(5)
tidal.unlike(2)
look()
same("one that isn't liked any more goes", (songs(), post_of(2)["deleted"], live()["title"]), ([1, 3], 1, "Song 1"))
tidal.like(2, when(minutes=2))
look()
same("and comes back", (songs(), live()["title"]), ([1, 2, 3], "Song 2 (Live)"))
db.execute("UPDATE posts SET deleted = 1 WHERE id = ?", (post_of(2)["id"],))
look()
same("one that the owner took off isn't shown", (songs(), live()["title"]), ([1, 3], "Song 1"))
kept, tidal.liked = tidal.liked, []
look()
same("an empty list takes nothing off", songs(), [1, 3])
tidal.liked = kept
tidal.plain = True
for i in range(100, 145):
    tidal.like(i, when(seconds=200 - i))
look()
same("more than a page at once", len(songs()), 47)
same("artists are asked for when they don't come along", (post_of(120)["title"], "GET /v2/tracks" in tidal.log), ("Song 120 by Ann <b>, Bo", True))
tidal.fail = {"/v2/tracks": 403}
tidal.like(150, when(seconds=30))
look()
same("a song is one without them too", post_of(150)["title"], "Song 150")
tidal.fail, tidal.plain = {}, False
tidal.unlike(110)
look()
check("an hourly look doesn't go back that far", 110 in songs())
db.execute("UPDATE collector_states SET last_success_at = ? WHERE name = 'tidal-all'", (when(minutes=1441),))
work()
same("but the daily one does", (110 in songs(), len(songs())), (False, 47))
for i in range(104, 145):
    tidal.unlike(i)
look()
check("an old one that moves up isn't news", 4 not in songs() and not post_of(4), songs())

# --- Older ones
check("there is a page for it", "Liked since" in http_(OLDER, headers=owner)[1])
act(OLDER + "do/", _act="bring", since=(NOW - timedelta(days=300)).strftime("%Y-%m-%d"))
before = songs()
work()
same("older ones come in, and nothing else", songs(), before + [4])
same("what was deleted stays so", post_of(2)["deleted"], 1)

# --- The switch, and a new token
db.execute("UPDATE collector_states SET last_success_at = ? WHERE name = 'tidal-all'", (when(),))
act(SETTINGS, _switch="posts_itself")
db.execute("UPDATE accounts SET expires_at = ?", (when(minutes=1),))
tidal.like(300, when(seconds=1))
look()
same("without posts the newest is still shown", (post_of(300), live()["title"], live()["get_absolute_url"]), (None, "Song 300", "https://tidal.com/browse/track/300"))
same("with a new token", tidal.token, "token-2")
db.execute("UPDATE accounts SET expires_at = ?", (when(minutes=1),))
look()
same("which can be renewed again", one("SELECT last_error FROM collector_states WHERE name = 'tidal-new'")["last_error"], "")

# --- What themes do with it
def tool(name, /, **args):
    raw = "tidal-check"
    db.execute("INSERT OR IGNORE INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', 'read themes', '2026-01-01')", (hashlib.sha256(raw.encode()).hexdigest(),))
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}).encode()
    answer = json.loads(http_("/mcp", body, {"Authorization": f"Bearer {raw}", "Content-Type": "application/json"})[1])["result"]
    given = answer.get("structuredContent") or answer["content"][0]["text"]
    return tool(name, **args, confirm_token=given["confirm_token"]) if isinstance(given, dict) and "confirm_token" in given else given


def theme(slug, stream):
    files = {"core/index.html": "LIVE {{ live_song.title }} | {{ live_song.artist }} | {% if live_song.liked_at|date:'Y' %}dated{% endif %} | {{ live_song }}", "blog/stream.html": stream}
    made = tool("create_theme", slug=slug, label=slug, copy_from="ichor-default", files=[{"path": f"templates/{k}", "text": v} for k, v in files.items()])
    check(f"{slug} is a theme", isinstance(made, dict) and made["valid"], made)
    tool("publish_theme", slug=slug)
    tool("activate_theme", slug=slug)


monday = NOW.replace(hour=12) - timedelta(days=NOW.weekday() + 21)
for i, day in ((901, 0), (902, 2), (903, 6), (904, 7)):
    at = (monday + timedelta(days=day)).isoformat(timespec="milliseconds")
    db.execute("INSERT INTO posts (title, slug, kind, content, published_on, went_live_at, like_of, source, source_id, layers) VALUES (?, ?, 'like', '', ?, ?, ?, 'tidal', ?, ?)", (f"T{i} by Cy", f"t{i}", at, at, f"https://tidal.com/browse/track/{i}", str(i), json.dumps({"song": {"title": f"T{i}", "artist": "Cy", "liked": at}})))
db.execute("INSERT INTO posts (title, slug, kind, content, published_on, went_live_at, like_of) VALUES ('', 'a-page', 'like', '', ?, ?, 'https://a.example/')", (monday.isoformat(timespec="milliseconds"),) * 2)
ONE = "[{{ entry.kind }} {{ entry.post.slug }} {{ entry.post.interaction.target.title }}]"
theme("weekly", "{% for entry in entries %}{% if entry.songs %}<{{ entry.songs.count }} {{ entry.songs.start|date:'Y-m-d' }} {{ entry.songs.end|date:'Y-m-d' }}:{% for t in entry.songs.tracks %} {{ t.title }}/{{ t.artist }}/{{ t.date|date:'D' }}/{{ t.post.slug }}/{{ t.url }}{% endfor %}>{% else %}" + ONE + "{% endif %}{% endfor %}")
page = html.unescape(http_("/stream/?all=1&kind=like")[1])
link = "https://tidal.com/browse/track/"
check("the songs of a week are one entry", f"<3 {monday:%Y-%m-%d} {monday + timedelta(days=6):%Y-%m-%d}: T903/Cy/Sun/t903/{link}903 T902/Cy/Wed/t902/{link}902 T901/Cy/Mon/t901/{link}901>" in page and f"<1 {monday + timedelta(days=7):%Y-%m-%d}" in page, page[:3000])
check("other likes aren't in it", "[like a-page ]" in page, page[:3000])
same("the newest song is on a page", html.unescape(http_("/")[1]).strip(), "LIVE Song 300 | Ann <b>, Bo | dated | Song 300 by Ann <b>, Bo")
theme("plain", "{% for entry in entries %}" + ONE + "{% endfor %}")
page = html.unescape(http_("/stream/?all=1&kind=like")[1] + http_("/stream/?all=1&kind=like&page=2")[1] + http_("/stream/?all=1&kind=like&page=3")[1])
check("a theme that knows no songs gets each as a post", "[like t902 T902 by Cy]" in page and "[like t903 T903 by Cy]" in page, page[:3000])

# --- The end of it
n = songs()
tidal.log.clear()
act(SETTINGS + "disconnect/")
http_("/cdn-cgi/local/scheduled")
same("disconnecting asks nobody, and the posts stay", (one("SELECT COUNT(*) AS n FROM accounts")["n"], tidal.log, songs()), (0, [], n))
done()
