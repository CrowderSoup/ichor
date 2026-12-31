#!/usr/bin/env python3
"""Check activities from Strava: connecting, the webhook, what is brought in, and what changes there.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_strava.py [http://localhost:8787]
"""
import html
import json
import math
import re
import time
import urllib.parse
from datetime import datetime, timedelta, timezone

from checks import BASE, check, db, done, http_, one, png, sites

SAME = {"Sec-Fetch-Site": "same-origin"}
SETTINGS = "/admin/connections/strava/"
IMPORT = "/admin/strava/"
db.execute("PRAGMA foreign_keys = ON")
for table in ("jobs", "photo_downloads", "collected_posts", "collector_states", "accounts", "posts", "files"):
    db.execute(f"DELETE FROM {table}")
db.execute("INSERT INTO collector_states (name, last_success_at) VALUES ('projects-digests', '2999-01-01T00:00:00.000+00:00')")
db.execute("UPDATE site SET site_url = 'https://blog.example', activity_units = 'imperial', sends_webmentions = 1")
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}


def when(minutes_ago=0):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat(timespec="milliseconds")


def same(what, found, wanted):
    check(what, found == wanted, f"{found!r}\nis not\n{wanted!r}")


class Strava:
    def __init__(self):
        self.activities, self.streams, self.photos, self.log, self.fail = {}, {}, {}, [], {}
        self.token, self.refresh, self.life, self.hook, self.told = "token-1", "refresh-1", 21600, None, None

    def add(self, id, **fields):
        self.activities[str(id)] = {
            "id": id, "athlete": {"id": 42}, "name": "Morning Run", "description": "Felt good.", "type": "Run", "sport_type": "Run", "start_date": "2026-01-15T08:00:00Z",
            "start_date_local": "2026-01-15T01:00:00Z", "private": False, **fields,
        }
        return self.activities[str(id)]

    def __call__(self, method, path, query, form, headers):
        self.log.append(f"{method} {path}")
        for part, status in self.fail.items():
            if part in path:
                return status, {"message": "secret words"}
        if path == "/oauth/token":
            if form["client_secret"] != "strava-secret" or form.get("code", "abc") != "abc" or form.get("refresh_token", self.refresh) != self.refresh:
                return 400, {"message": "secret words"}
            if form["grant_type"] == "refresh_token":
                n = int(self.token.split("-")[1]) + 1
                self.token, self.refresh, self.life = f"token-{n}", f"refresh-{n}", 21600
            return 200, {"access_token": self.token, "refresh_token": self.refresh, "expires_at": int(time.time()) + self.life, "athlete": {"id": 42, "username": "alice", "firstname": "Alice", "lastname": "Athlete", "profile": "https://files.example/alice.png"}}
        if path == "/oauth/deauthorize":
            return 200 if form["access_token"] == self.token else 401, {}
        if path == "/api/v3/push_subscriptions":
            # It calls back before it answers.
            ask = {"hub.mode": "subscribe", "hub.challenge": "15f7", "hub.verify_token": form["verify_token"]}
            self.told = form["callback_url"]
            s, body, _ = http_(self.told.removeprefix(BASE) + "?" + urllib.parse.urlencode(ask))
            self.hook = 7 if s == 200 and json.loads(body) == {"hub.challenge": "15f7"} else None
            return (201, {"id": 7}) if self.hook else (400, {})
        if method == "DELETE":
            self.hook = None
            return 204, b""
        if headers.get("Authorization") != f"Bearer {self.token}":
            return 401, {}
        path = path.removeprefix("/api/v3")
        if path == "/athlete/activities":
            after, before = int(query.get("after", [0])[0]), int(query.get("before", [1 << 40])[0])
            at = {k: datetime.fromisoformat(a["start_date"]).timestamp() for k, a in self.activities.items()}
            found = sorted((a for k, a in self.activities.items() if after < at[k] < before and a["athlete"]["id"] == 42), key=lambda a: a["start_date"], reverse=True)
            n, page = int(query["per_page"][0]), int(query.get("page", [1])[0])
            return 200, found[(page - 1) * n:page * n]
        _, _, id, *more = path.split("/")
        if id not in self.activities:
            return 404, {}
        if more == ["streams"]:
            return (200, self.streams[id]) if id in self.streams else (404, {})
        return 200, self.photos.get(id, []) if more else self.activities[id]


strava = sites["www.strava.com"] = Strava()
pictures = []


def files(method, path, query, form, headers):
    pictures.append(path)
    return (404, {}) if "missing" in path else (200, png())


sites["files.example"] = files


def work(until=60):
    """Until nothing is left to do. What a response set off gets time to end first."""
    time.sleep(0.7)
    for _ in range(until):
        http_("/cdn-cgi/local/scheduled")
        if not one("SELECT 1 FROM jobs UNION ALL SELECT 1 FROM photo_downloads WHERE tries <= 4"):
            return
        for table in ("jobs", "photo_downloads"):
            db.execute(f"UPDATE {table} SET next_try_at = ?", (when(),))
    check("the work ends", False, [dict(r) for r in db.execute("SELECT * FROM jobs")])


def queue(id, by_hand=False):
    add_job(id, by_hand)
    work()


def add_job(id, by_hand=False):
    db.execute("INSERT OR REPLACE INTO jobs (kind, key, data, next_try_at) VALUES ('plugin', ?, ?, ?)", (f"strava/activity/{id}", json.dumps({"name": "activity", "key": id, "id": str(id), "picked" if by_hand else "is_new": True}), when()))


def looked(minutes_ago):
    """When it last looked for new ones."""
    db.execute("INSERT OR REPLACE INTO collector_states (name, last_success_at) VALUES ('strava-new', ?)", (when(minutes_ago),))


def post_of(id):
    row = one("SELECT p.*, c.data FROM collected_posts c JOIN posts p ON p.id = c.post_id WHERE c.source = 'strava' AND c.source_id = ?", str(id))
    check(f"activity {id} has a post", row, [dict(r) for r in db.execute("SELECT title, source, source_id FROM posts")])
    return {**row, "facts": {k: v for layer in json.loads(row["layers"]).values() for k, v in layer.items()}, "layers": json.loads(row["layers"]), "pictures": json.loads(row["data"]).get("pictures", [])}


def posts():
    return one("SELECT COUNT(*) AS n FROM posts")["n"]


def attached(post, role):
    return [r["key"] for r in db.execute("SELECT f.key FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.owner_type = 'post' AND a.owner_id = ? AND a.role = ? ORDER BY a.sort_order", (post["id"], role))]


def problem():
    return (one("SELECT last_error FROM collector_states WHERE name = 'strava-activity'") or {"last_error": ""})["last_error"]


def act(path, expect=200, /, **fields):
    s, body, _ = http_(path, [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])] or b"", {**owner, "Accept": "application/json"})
    check(f"{path} {fields} answers {expect}", s == expect, (s, body[:800]))
    return json.loads(body)["text"]


def hook(**fields):
    event = {"object_type": "activity", "aspect_type": "create", "object_id": 1, "owner_id": 42, "subscription_id": 7, **fields}
    s, body, _ = http_(strava.told.removeprefix(BASE), json.dumps(event).encode(), {"Content-Type": "application/json"})
    check("the webhook always answers", (s, body) == (200, "{}"), (s, body))
    work()


# --- Connecting
db.execute("DELETE FROM plugins WHERE name = 'strava'")
db.execute("DELETE FROM plugin_settings WHERE plugin = 'strava'")
for path in ("/strava/auth/start/", "/strava/auth/callback/", SETTINGS, IMPORT):
    check(f"{path} needs the owner", "/admin/login/" in http_(path)[2].get("Location", ""))
check("another site can't start it", http_("/strava/auth/start/", {}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
check("there is no webhook yet", http_("/strava/webhook/", b"{}")[0] == 403)
check("nothing to bring in yet", http_(IMPORT, headers=owner)[0] == 404)
check("the page offers to connect", "Connect Strava" in http_(SETTINGS, headers=owner)[1])
to = urllib.parse.urlsplit(http_("/strava/auth/start/", b"", owner)[2]["Location"])
sent = {k: v[0] for k, v in urllib.parse.parse_qs(to.query).items()}
same("it goes to Strava", (to.netloc + to.path, sent["client_id"], sent["scope"], sent["redirect_uri"]), ("www.strava.com/oauth/authorize", "strava-id", "activity:read_all", f"{BASE}/strava/auth/callback/"))
CALLBACK = "/strava/auth/callback/?"
for query in ({"code": "abc"}, {"code": "abc", "state": "x" + sent["state"]}, {"state": sent["state"]}, {"error": "access_denied", "state": sent["state"]}, {"code": "wrong", "state": sent["state"]}):
    s, _, h = http_(CALLBACK + urllib.parse.urlencode(query), headers=owner)
    check(f"{query} doesn't connect", s == 302 and "error" in h["Set-Cookie"] and "secret" not in h["Set-Cookie"] and not one("SELECT 1 FROM accounts"), dict(h))
http_(CALLBACK + urllib.parse.urlencode({"code": "abc", "state": sent["state"]}), headers=owner)
account = one("SELECT * FROM accounts") or {}
same("it is connected", (account.get("account_id"), account.get("name"), account.get("username"), one("SELECT version <> '' AS n FROM plugins WHERE name = 'strava' AND is_on = 1")), ("42", "Alice Athlete", "alice", {"n": 1}))
check("its tokens are encrypted", "token-1" not in json.dumps(account) and "refresh-1" not in json.dumps(account), account)
page = http_(SETTINGS, headers=owner)[1]
check("the page shows it", "Alice Athlete" in page and "Post new activities by themselves" in page and "once an hour" in page and account["token"] not in page, page[-3000:])
page = http_("/admin/connections/", headers=owner)[1]
check("so does the overview", "Alice Athlete" in page and "Check now" in page, page[-3000:])

# --- An activity
strava.add(1, distance=8368.6, moving_time=2531, elapsed_time=2600, total_elevation_gain=95.1, average_speed=3.3, max_speed=4.1, has_heartrate=True, average_heartrate=152.3, max_heartrate=178, start_latlng=[45.0, -122.0], end_latlng=[45.01, -122.01], kudos_count=7)
path = [[45.0 + i * 0.0005, -122.0] for i in range(60)]
strava.streams["1"] = {"latlng": {"data": path}, "altitude": {"data": [10.5] * 60}, "time": {"data": [i * 15 for i in range(60)]}}
strava.photos["1"] = [{"unique_id": "photo-b", "urls": {"600": "https://files.example/small.png", "2000": "https://files.example/b.png"}}, {"unique_id": "photo-a", "urls": {"2000": "https://files.example/missing.png"}}, {"unique_id": "", "urls": {}}, {"unique_id": "photo-c", "urls": {"5": "https://files.example/c.png"}}]
same("they are brought in", act(IMPORT + "do/", _act="import", **{"picked[]": ["1", "x", "../2"]}), "Bringing in 1 activity.")
work()
p = post_of(1)
same("an activity becomes a post", (p["kind"], p["title"], p["content"], p["source"], p["source_id"], p["source_url"], p["deleted"]), ("activity", "Morning Run", "Felt good.", "strava", "1", "https://www.strava.com/activities/1", 0))
same("it keeps its time", (datetime.fromisoformat(p["published_on"]), datetime.fromisoformat(p["facts"]["began"])), (datetime(2026, 1, 15, 8, tzinfo=timezone.utc),) * 2)
track = attached(p, "gpx")
same("its facts", p["layers"], {
    "activity": {"name": "Morning Run", "sport": "Run", "began": "2026-01-15T08:00:00.000+00:00", "distance": 8368.6, "moving": 2531, "elapsed": 2600, "climb": 95.1},
    "strava": {"average_speed": 3.3, "max_speed": 4.1, "average_heartrate": 152.3, "max_heartrate": 178, "kudos": 7},
})
gpx = http_(f"/media/{track[0]}")[1]
points = [(float(a), float(b)) for a, b in re.findall(r'lat="([-\d.]+)" lon="([-\d.]+)"', gpx)]
check("its track has heights and times", len(points) > 10 and "<ele>10.5</ele>" in gpx and "<time>2026-01-15T08:0" in gpx and "<name>Morning Run</name>" in gpx, gpx[:800])
ends = [min(math.radians(abs(q[0] - e[0])) * 6371000 for q in points) for e in (path[0], path[-1])]
check("and loses 500 meters at both ends", all(450 < e < 620 for e in ends), ends)
same("photos are copied, and one that can't be had is left out", (len(attached(p, "photo")), sorted(p["pictures"]), "/small.png" in pictures), (2, ["photo-a", "photo-b", "photo-c"], False))
check("without a link to it", "missing" not in post_of(1)["content"])
page = http_(f"/blog/post/{p['slug']}/")[1]
check("its page shows it but not where it began", "Morning Run" in page and "45.0,-122" not in page and "latlng" not in page, page[-3000:])
before = len(strava.log)
act(IMPORT + "do/", _act="import", **{"picked[]": "1"})
work()
same("bringing it in again does nothing", (posts(), len(strava.log)), (1, before))
same("nobody is told of links in it", one("SELECT COUNT(*) AS n FROM webmentions WHERE incoming = 0 AND source LIKE '%/' || ? || '/%'", p["slug"])["n"], 0)

for id, fields, wanted in (
    (2, {"description": "", "distance": 8368.6, "moving_time": 2531, "total_elevation_gain": 95.1}, "Ran 5.2 mi in 42:11 (8:07/mi pace), 312 ft elevation gain."),
    (3, {"description": None, "sport_type": "Velomobile", "distance": 0}, "Did a Velomobile."),
    (4, {"name": "", "description": "By **hand**", "start_date": None, "private": True}, "By **hand**"),
):
    strava.add(id, **fields)
    queue(id, by_hand=True)
    same(f"the words of {id}", post_of(id)["content"], wanted)
p = post_of(4)
check("what is unknown stays that way", p["layers"] == {"activity": {"sport": "Run"}, "strava": {}} and p["title"].startswith("Activity: ") and attached(p, "gpx") == [], p)
db.execute("UPDATE site SET activity_units = 'metric'")
strava.add(5, description="", sport_type="Ride", distance=20000, moving_time=3600, total_elevation_gain=150)
queue(5)
same("in the site's units", post_of(5)["content"], "Rode 20.0 km in 1:00:00 (3:00/km pace), 150 m elevation gain.")
strava.add(6, name="A <b> & \"c\"")
strava.streams["6"] = strava.streams["1"]
queue(6)
check("a name can't break a track", "<name>A &lt;b&gt; &amp;" in http_(f"/media/{attached(post_of(6), 'gpx')[0]}")[1])

# --- The page to pick from
strava.add(7, name="<i>Older</i>", start_date="2025-06-01T08:00:00Z", start_date_local="2025-06-01T01:00:00Z", distance=5000)
strava.activities["4"]["start_date"] = "2026-01-14T08:00:00Z"
page = http_(IMPORT, headers=owner)[1]
check("it lists activities", "&lt;i&gt;Older&lt;/i&gt;" in page and "5.0 km" in page and "2025-06-01" in page and page.count("here already") == 6, (page.count("here already"), page[-4000:]))
check("between two days", ";Older&lt;" not in http_(IMPORT + "?after=2026-01-01", headers=owner)[1] and ";Older&lt;" in http_(IMPORT + "?before=2026-01-01&page=0", headers=owner)[1])
check("nonsense is no day", http_(IMPORT + "?after=2026-99-99&before=x&page=x", headers=owner)[0] == 200)
strava.fail = {"/athlete/": 500}
page = html.unescape(http_(IMPORT, headers=owner)[1])
check("trouble is explained", "Couldn't read from Strava" in page and "status 500" in page and "secret words" not in page, page[-2500:])
strava.fail = {}

# --- The webhook, and posting by itself
check("a webhook that nobody asked for is refused", http_("/strava/webhook/", b"{}")[0] == 403)
work()
same("nothing posts itself yet", posts(), 6)
same("it can", act(SETTINGS, _switch="posts_itself", posts_itself="yes"), "Saved.")
check("only Strava can check the webhook", http_("/strava/webhook/?hub.mode=subscribe&hub.challenge=x&hub.verify_token=")[0] == 403)
same("Strava is asked to tell", act(SETTINGS + "listen/"), "Strava tells this site right away now.")
word = strava.told.removeprefix(f"{BASE}/hooks/strava/strava/")
check("it knows where, and nobody else does", strava.told.startswith(f"{BASE}/hooks/strava/strava/in-address-") and len(word) > 40, strava.told)
event = json.dumps({"object_type": "activity", "aspect_type": "create", "object_id": 8, "owner_id": 42, "subscription_id": 7}).encode()
for wrong in ("", "in-address-/", word[:-2] + "/", word + "x/", "x/"):
    for at in ("/strava/webhook/", "/hooks/strava/strava/"):
        check(f"{at}{wrong[:14]} is refused", http_(at + wrong, event, {"Content-Type": "application/json"})[0] in (403, 405))
same("the address from before the plugin works", http_("/strava/webhook/" + word, json.dumps({"object_type": "athlete"}).encode(), {"Content-Type": "application/json"})[0], 200)
check("the page says nothing of an old address", "Turn this off and on once" not in http_(SETTINGS, headers=owner)[1])
now_token = one("SELECT webhook_token AS t FROM accounts")["t"]
db.execute("UPDATE accounts SET webhook_token = 'from-before'")
same("a webhook from before still works", http_("/strava/webhook/", b"{}", {"Content-Type": "application/json"})[0], 200)
check("and the page says what to do", "Turn this off and on once" in http_(SETTINGS, headers=owner)[1])
db.execute("UPDATE accounts SET webhook_token = ?", (now_token,))
check("with the right token only", http_(strava.told.removeprefix(BASE) + "?hub.mode=subscribe&hub.challenge=x&hub.verify_token=wrong")[0] == 403)
check("the page says so", "right away" in http_(SETTINGS, headers=owner)[1])
work()
n = posts()
strava.add(8)
strava.add(9, private=True)
strava.add(10, athlete={"id": 99}, name="Not mine")
for event in ({"object_id": 8, "subscription_id": 8}, {"object_id": 8, "owner_id": 43}, {"object_id": 8, "object_type": "athlete"}, {"object_id": "8/../1"}, {"object_id": 9}, {"object_id": 10}, {"object_id": 404}):
    hook(**event)
    same(f"{event} brings in nothing", posts(), n)
for body in (b"x", b"[]"):
    check("nonsense is refused", http_(strava.told.removeprefix(BASE), body, {"Content-Type": "application/json"})[0] == 400)
hook(object_id=8)
same("a new activity posts itself", (post_of(8)["title"], posts()), ("Morning Run", n + 1))

# --- Changes there
strava.photos["8"] = [{"unique_id": "a", "urls": {"2000": "https://files.example/a.png"}}]
strava.activities["8"].update(name="Evening Run", description="Actually rough.", sport_type="TrailRun", distance=9000.0, moving_time=2600, total_elevation_gain=0)
hook(object_id=8, aspect_type="update")
p = post_of(8)
same("changes are followed", (p["title"], p["content"], p["facts"]["sport"], p["facts"]["distance"], p["facts"]["climb"], len(attached(p, "photo"))), ("Evening Run", "Actually rough.", "TrailRun", 9000, 0, 1))
strava.photos["8"].append({"unique_id": "b", "urls": {"2000": "https://files.example/b2.png"}})
seen = len(pictures)
hook(object_id=8, aspect_type="update")
same("only new photos are copied", (pictures[seen:], len(attached(post_of(8), "photo"))), (["/b2.png"], 2))
db.execute("UPDATE posts SET content = 'My own words' WHERE id = ?", (p["id"],))
strava.activities["8"].update(name="Third name", distance=9100.0)
hook(object_id=8, aspect_type="update")
p = post_of(8)
same("words changed here stay, and numbers follow", (p["title"], p["content"], p["facts"]["distance"]), ("Evening Run", "My own words", 9100))
hook(object_id=8, aspect_type="delete")
same("a deletion that Strava doesn't confirm does nothing", post_of(8)["deleted"], 0)
strava.activities["8"]["private"] = True
hook(object_id=8, aspect_type="update")
same("one made private goes", post_of(8)["deleted"], 1)
strava.activities["8"]["private"] = False
hook(object_id=8, aspect_type="update")
same("and comes back when it's public again", (post_of(8)["deleted"], len(attached(post_of(8), "photo"))), (0, 2))
kept = strava.activities.pop("8")
hook(object_id=8, aspect_type="delete")
same("a deleted one goes", post_of(8)["deleted"], 1)
db.execute("UPDATE posts SET deleted = 1 WHERE id = ?", (post_of(5)["id"],))
hook(object_id=5, aspect_type="update")
same("one that was deleted here stays deleted", post_of(5)["deleted"], 1)
db.execute("UPDATE collected_posts SET fingerprint = '', data = '{}' WHERE source_id = '1'")
strava.photos.pop("1")
strava.activities["1"]["name"] = "Renamed"
hook(object_id=1, aspect_type="update")
p = post_of(1)
same("one from webstead follows too, and keeps its track", (p["title"], attached(p, "gpx")), ("Renamed", track))

# --- Once an hour
now = datetime.now(timezone.utc)
strava.add(20, name="Missed", start_date=(now - timedelta(hours=5)).isoformat())
strava.add(21, name="Hidden", start_date=(now - timedelta(hours=5)).isoformat(), private=True)
strava.add(22, name="Long ago", start_date=(now - timedelta(days=9)).isoformat())
n = posts()
looked(30)
work(1)
same("not before it is time", posts(), n)
looked(61)
work()
same("what the webhook missed is found", (posts(), post_of(20)["title"]), (n + 1, "Missed"))
db.execute("DELETE FROM posts WHERE id = ?", (post_of(20)["id"],))
looked(61)
strava.fail, strava.log = {"/athlete/activities": 403}, []
work()
work()
same("what goes wrong isn't tried again every minute", len([x for x in strava.log if "/athlete/activities" in x]), 1)
strava.fail = {}
db.execute("DELETE FROM collector_states WHERE name = 'strava-new'")
work()
same("what was deleted here for good isn't", posts(), n)
queue(20, by_hand=True)
same("unless the owner picks it", posts(), n + 1)
strava.add(23, name="Asked for", start_date=now.isoformat())
check("it can be asked for", "Checking" in act("/admin/connections/check/"))
work()
same("which works", post_of(23)["title"], "Asked for")

# --- Tokens
db.execute("UPDATE accounts SET expires_at = ?", (when(1),))
old = one("SELECT token, refresh_token FROM accounts")
strava.add(30)
queue(30)
new = one("SELECT token, refresh_token, expires_at FROM accounts")
check("an old token is renewed, and both are kept", strava.token == "token-2" and new["token"] != old["token"] and new["refresh_token"] != old["refresh_token"] and new["expires_at"] > when(-300), new)
before = strava.log.count("POST /oauth/token")
strava.add(31)
queue(31)
same("only when it has to be", strava.log.count("POST /oauth/token"), before)
for fail, words in (({"/activities/32": 429}, "rate limit"), ({"/activities/32": 502}, "status 502")):
    strava.add(32)
    strava.fail = fail
    add_job(32)
    http_("/cdn-cgi/local/scheduled")
    check(f"{fail} is tried again later", words in problem() and "secret" not in problem() and one("SELECT 1 FROM jobs WHERE key = 'strava/activity/32'"), problem())
strava.fail = {}
work()
check("and works then", post_of(32) and problem() == "", problem())
db.execute("UPDATE accounts SET expires_at = ?", (when(1),))
strava.refresh = "someone-elses"
strava.add(33)
queue(33)
check("a connection that ended is explained", "Reconnect" in problem() and not one("SELECT 1 FROM collected_posts WHERE source_id = '33'"), problem())
check("on the overview too", "Reconnect" in http_("/admin/connections/", headers=owner)[1])
strava.refresh = "refresh-2"
work()

# --- A long day
strava.add(77, name="Six hours", distance=180000.0)
n = 21600
strava.streams["77"] = {"latlng": {"data": [[45 + i * 0.00001, -122 - i * 0.000012] for i in range(n)]}, "altitude": {"data": [100 + i % 50 / 10 for i in range(n)]}, "time": {"data": list(range(n))}}
queue(77)
long = post_of(77)
check("a ride of six hours with a point every second", long and len(attached(long, "gpx")) == 1 and "trkpt" in http_(f"/media/{attached(long, 'gpx')[0]}")[1], problem())

# --- The end of it
same("the webhook can go", (act(SETTINGS + "unlisten/"), strava.hook), ("This site looks at Strava by itself now.", None))
act(SETTINGS + "listen/")
strava.log.clear()
n = posts()
act(SETTINGS + "disconnect/")
same("disconnecting", (one("SELECT COUNT(*) AS n FROM accounts")["n"], strava.hook, "POST /oauth/deauthorize" in strava.log, posts()), (0, None, True, n))
strava.log.clear()
for _ in range(2):
    http_("/cdn-cgi/local/scheduled")
same("and never asked again", strava.log, [])
done()
