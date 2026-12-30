#!/usr/bin/env python3
"""Check what is copied from Mastodon and Bluesky: posts, threads, edits, deletions, and what people made of them.

    BLUESKY_HANDLE=@Alice.example npm run dev:pretend     (in another terminal, after npm run dev:db)
    python3 dev/check_social.py [http://localhost:8787]
"""
import hashlib
import html
import json
import time
import urllib.parse
from datetime import datetime, timedelta, timezone

from checks import BASE, check, db, done, got, http_, one, png, sites

HOST = "social.example"
DID = "did:plc:alice"
SAME = {"Sec-Fetch-Site": "same-origin"}
SETTINGS = "/admin/connections/mastodon/"
db.execute("PRAGMA foreign_keys = ON")
# Another check may have written posts already. Here they'd only be in the way.
for table in ("social_responses", "social_posts", "social_authors", "collected_posts", "collector_states", "jobs", "posts", "accounts", "mastodon_apps"):
    db.execute(f"DELETE FROM {table}")
db.execute("INSERT OR IGNORE INTO collector_states (name, last_success_at) VALUES ('forge-digests', '2999-01-01T00:00:00.000+00:00')")
db.execute("UPDATE site SET site_url = 'https://blog.example', show_social_replies = 1, sends_webmentions = 1")
db.execute("INSERT OR IGNORE INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', 'create update delete undelete', '2026-01-01T00:00:00.000+00:00')", (hashlib.sha256(b"social-check").hexdigest(),))
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}


def when(minutes_ago=0):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat(timespec="milliseconds")


def same(what, found, wanted):
    check(what, found == wanted, f"{found!r}\nis not\n{wanted!r}")


# --- Stand-ins ----------------------------------------------------------------------------------------


class Mastodon:
    """Lists are newest first."""

    def __init__(self):
        self.statuses, self.people, self.notes, self.requests = {}, {}, [], []
        self.page_size, self.fail, self.hide = 40, {}, set()

    def add(self, id, text="<p>Hello</p>", minutes_ago=0, **fields):
        self.statuses[str(id)] = {
            "id": str(id), "uri": f"https://{HOST}/users/alice/statuses/{id}", "url": f"https://{HOST}/@alice/{id}", "created_at": when(minutes_ago), "content": text, "visibility": "public",
            "account": {"id": "10", "acct": "alice", "username": "alice", "url": f"https://{HOST}/@alice"}, "in_reply_to_id": None, "in_reply_to_account_id": None, "reblog": None,
            "favourites_count": 0, "reblogs_count": 0, "replies_count": 0, **fields,
        }
        return self.statuses[str(id)]

    def reply(self, id, parent, **fields):
        return self.add(id, in_reply_to_id=str(parent), in_reply_to_account_id="10", **fields)

    def person(self, name):
        return {"id": name, "acct": f"{name}@far.example", "display_name": name.title(), "url": f"https://far.example/@{name}", "avatar_static": f"https://far.example/{name}.png"}

    def respond(self, id, parent, name="bob", text="<p>Nice</p>", **fields):
        self.statuses[str(parent)]["replies_count"] += 1
        return self.add(id, text, account=self.person(name), in_reply_to_id=str(parent), uri=f"https://far.example/{id}", url=f"https://far.example/@{name}/{id}", **fields)

    def like(self, id, name, kind="favourites"):
        self.people.setdefault((kind, str(id)), []).append(self.person(name))
        self.statuses[str(id)][f"{kind}_count"] = len(self.people[kind, str(id)])

    def notify(self, id, type, status):
        self.notes.insert(0, {"id": str(id), "type": type, "status": self.statuses[str(status)]})

    def page(self, items, query, path, limit):
        """Pages by place, with a Link header like Mastodon's."""
        at = int(query.get("max_id", ["0"])[0])
        size = min(int(query["limit"][0]), limit)
        more = {"Link": f'<https://{HOST}{path}?limit={size}&max_id={at + size}>; rel="next", <https://{HOST}{path}?min_id=1>; rel="prev"'} if at + size < len(items) else {}
        return 200, items[at:at + size], more

    def __call__(self, method, path, query, form, headers):
        if method == "POST":
            self.requests.append(path)
            if path == "/api/v1/apps":
                return 200, {"client_id": "new-id", "client_secret": "new-secret"}
            if path == "/oauth/token":
                return (200, {"access_token": "the-token"}) if form.get("code") == "abc" and form["client_secret"] == "new-secret" else (400, {"error": "secret stuff"})
            return 200, {}
        if headers.get("Authorization") != "Bearer the-token":
            return 401, {"error": "no secret-token"}
        parts = path.strip("/").split("/")[2:]
        name = {"accounts": "statuses", "notifications": "notifications"}.get(parts[0]) or (parts[2] if len(parts) > 2 else "status")
        self.requests.append(name)
        if name in self.fail:
            return self.fail[name], {"error": "this has a secret-token in it"}
        if parts[-1] == "verify_credentials":
            return 200, {"id": 10, "username": "alice", "display_name": "Alice", "avatar": f"https://{HOST}/alice.jpg"}
        if name == "statuses":
            mine = [s for s in self.statuses.values() if s["account"]["id"] == "10" and s["id"] not in self.hide]
            return self.page(sorted(mine, key=lambda s: s["created_at"], reverse=True), query, path, self.page_size)
        if name == "notifications":
            if "min_id" not in query:
                return 200, self.notes[:1]
            newer = [n for n in self.notes if int(n["id"]) > int(query["min_id"][0])]
            return 200, newer[-min(40, self.page_size):]
        id = parts[1]
        if id not in self.statuses:
            return 404, {"error": "Record not found"}
        if name == "status":
            return 200, self.statuses[id]
        if name == "context":
            above, parent = [], self.statuses[id]["in_reply_to_id"]
            while parent in self.statuses:
                above.append(self.statuses[parent])
                parent = self.statuses[parent]["in_reply_to_id"]
            below, found = [], [id]
            for parent in found:
                for s in self.statuses.values():
                    if s["in_reply_to_id"] == parent:
                        below.append(s)
                        found.append(s["id"])
            return 200, {"ancestors": above, "descendants": below}
        return self.page(self.people.get(({"favourited_by": "favourites", "reblogged_by": "reblogs"}[name], id), []), query, path, self.page_size)


def at_uri(key, did=DID):
    return f"at://{did}/app.bsky.feed.post/{key}"


class Bluesky:
    def __init__(self):
        self.posts, self.reposts, self.likes, self.gate, self.requests, self.fail = {}, [], {}, {}, [], None

    def add(self, key, words="Hello", minutes_ago=0, did=DID, view=None, reply_to=None, root=None, **record):
        at = when(minutes_ago)
        record = {"text": words, "createdAt": at, **record}
        if reply_to:
            record["reply"] = {"parent": {"uri": reply_to}, "root": {"uri": root or reply_to}}
        post = {"uri": at_uri(key, did), "author": {"did": did, "handle": "alice.example"}, "record": record, "indexedAt": at, "likeCount": 0, "repostCount": 0, "replyCount": 0}
        if view:
            post["embed"] = view
        self.posts[post["uri"]] = post
        return post

    def respond(self, key, parent, name="bob", words="Nice", **fields):
        post = self.add(key, words, did=f"did:plc:{name}", reply_to=parent, **fields)
        post["author"].update(handle=f"{name}.example", displayName=name.title(), labels=[])
        self.posts[parent]["replyCount"] += 1
        return post

    def like(self, key, name, **fields):
        uri = at_uri(key)
        self.likes.setdefault(uri, []).append({"did": f"did:plc:{name}", "handle": f"{name}.example", **fields})
        self.posts[uri]["likeCount"] = len(self.likes[uri])

    def __call__(self, method, path, query, form, headers):
        name = path.rpartition(".")[2]
        self.requests.append(name)
        if self.fail:
            return self.fail, {"error": "secret"}
        q = {k: v[0] for k, v in query.items()}
        if name == "getProfile":
            return (200, {"did": DID, "handle": "alice.example", "displayName": "Alice", "avatar": "https://cdn.example/img/avatar/plain/a"}) if q["actor"] == "alice.example" else (400, {"error": "InvalidRequest"})
        if name == "getAuthorFeed":
            mine = [{"post": p} for p in self.posts.values() if p["author"]["did"] == q["actor"]]
            return 200, {"feed": sorted(self.reposts + mine, key=lambda i: (i.get("reason") or i["post"])["indexedAt"], reverse=True)}
        if name == "getPosts":
            return 200, {"posts": [self.posts[u] for u in query["uris"] if u in self.posts]}
        if name == "getLikes":
            return 200, {"likes": [{"actor": a, "createdAt": "2026-01-02T03:04:05Z"} for a in self.likes.get(q["uri"], [])]}
        if name == "getRepostedBy":
            return 200, {"repostedBy": []}
        if q["uri"] not in self.posts:
            return 400, {"error": "NotFound"}

        def node(post):
            return {"post": post, "replies": [node(p) for p in list(self.posts.values()) if p["record"].get("reply", {}).get("parent", {}).get("uri") == post["uri"]]}

        return 200, {"thread": node(self.posts[q["uri"]]), **self.gate}


pictures = []


def files(method, path, query, form, headers):
    pictures.append(path)
    return (200, png()) if path.endswith(".png") or path.startswith("/img") else (200, b"<svg onload='alert(1)'/>")


for host in ("files.example", "far.example", "cdn.example"):
    sites[host] = files
verdicts = []


def akismet(method, path, query, form, headers):
    verdicts.append(form)
    text = form["comment_content"]
    if "down" in text:
        return 500, {}
    # Its answers are bare words, which JSON's true and false are too.
    return 200, "invalid" if "invalid" in text else "pills" in text


sites["akismet-key.rest.akismet.com"] = akismet


def fresh(mastodon=True, bluesky=False, started=True):
    """Both networks and this site as if nothing ever happened, and the collectors as if they first ran two days ago."""
    global toots, skeets
    toots, skeets = Mastodon(), Bluesky()
    sites[HOST], sites["public.api.bsky.app"] = toots, skeets
    for table in ("jobs", "social_waiting", "social_responses", "social_posts", "social_authors", "collected_posts", "posts", "files"):
        db.execute(f"DELETE FROM {table}")
    db.execute("DELETE FROM collector_states WHERE name <> 'forge-digests'")
    if started:
        for name, account in (("mastodon", f"{HOST}/10"), ("bluesky", DID)):
            db.execute("INSERT INTO collector_states (name, cursor) VALUES (?, ?)", (name, json.dumps({"account": account, "since": when(2880)})))
    if not mastodon:
        db.execute("UPDATE accounts SET network = 'strava' WHERE network = 'mastodon'")
    pictures.clear()
    verdicts.clear()


def run(*names):
    """A whole run, as the clock does it."""
    db.execute("UPDATE social_authors SET avatar_tried_at = NULL")
    for name in names or ("mastodon",):
        # The other one isn't due for as long as this takes.
        db.execute("DELETE FROM jobs")
        for other in ("mastodon", "bluesky"):
            db.execute("INSERT INTO collector_states (name, last_error_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET last_error_at = excluded.last_error_at", (other, when()))
        db.execute("INSERT INTO jobs (kind, key, next_try_at) VALUES ('social', ?, ?)", (name, when()))
        for _ in range(30):
            http_("/cdn-cgi/local/scheduled")
            if not one("SELECT 1 FROM jobs WHERE kind = 'social'"):
                break
            db.execute("UPDATE jobs SET next_try_at = ?", (when(),))
        else:
            check(f"the run of {name} ends", False, one("SELECT * FROM jobs"))


def problem(name="mastodon"):
    return (one("SELECT last_error FROM collector_states WHERE name = ?", name) or {}).get("last_error", "")


def fine(name="mastodon"):
    same(f"{name} went well", problem(name), "")


def posts(rest="1 ORDER BY published_on, id"):
    return [dict(r) for r in db.execute(f"SELECT * FROM posts WHERE {rest}")]


def only():
    found = posts()
    check("there is one post", len(found) == 1, [(p["source_id"], p["content"], p["deleted"]) for p in found])
    return found[0]


def contents():
    return sorted(p["content"] for p in posts())


def tags(post):
    return sorted(r[0] for r in db.execute("SELECT t.tag FROM post_tags x JOIN tags t ON t.id = x.tag_id WHERE x.post_id = ?", (post["id"],)))


def photos(post):
    return [dict(r) for r in db.execute("SELECT f.* FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.owner_type = 'post' AND a.owner_id = ? ORDER BY a.sort_order", (post["id"],))]


def responses(rest="1"):
    return [dict(r) for r in db.execute(f"SELECT r.*, a.name, a.handle, a.avatar_url, a.avatar_key, p.name AS above FROM social_responses r LEFT JOIN social_authors a ON a.id = r.author_id LEFT JOIN social_responses x ON x.id = r.parent_id LEFT JOIN social_authors p ON p.id = x.author_id WHERE {rest} ORDER BY r.id")]


def later():
    db.execute("UPDATE social_posts SET next_sync_at = ?", (when(1),))


def edit(post, **fields):
    s, body, _ = http_("/micropub", json.dumps({"action": "update", "url": f"{BASE}/blog/post/{post['slug']}/", "replace": fields}).encode(), {"Content-Type": "application/json", "Authorization": "Bearer social-check"})
    check("the post can be edited here", s in (200, 201, 204), (s, body))


def bin_it(post, action="delete"):
    s, body, _ = http_("/micropub", {"action": action, "url": f"{BASE}/blog/post/{post['slug']}/"}, {"Authorization": "Bearer social-check"})
    check(f"the post can be {action}d here", s in (200, 204), (s, body))


def link(remote_id):
    return one("SELECT * FROM social_posts WHERE remote_id = ?", remote_id)


# --- Connecting -----------------------------------------------------------------------------------------
fresh(started=False)
for path in ("/mastodon/auth/start/", "/mastodon/auth/callback/", SETTINGS):
    check(f"{path} needs the owner", "/admin/login/" in http_(path)[2].get("Location", ""))
check("another site can't start it", http_("/mastodon/auth/start/", {"instance_url": HOST}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
for bad in ("", "localhost", "a b.example", "x@social.example", "javascript:alert(1)"):
    s, _, h = http_("/mastodon/auth/start/", {"instance_url": bad}, owner)
    check(f"{bad} isn't a server", s == 302 and h["Location"].endswith(SETTINGS) and "Enter" in h["Set-Cookie"], (s, dict(h)))
s, _, h = http_("/mastodon/auth/start/", {"instance_url": f"http://{HOST.title()}/@alice"}, owner)
to = urllib.parse.urlsplit(h["Location"])
sent = {k: v[0] for k, v in urllib.parse.parse_qs(to.query).items()}
same("it goes to the server", f"{to.scheme}://{to.netloc}{to.path}", f"https://{HOST}/oauth/authorize")
same("it only asks to read", (sent["scope"], sent["client_id"]), ("read:accounts read:statuses read:notifications", "new-id"))
CALLBACK = "/mastodon/auth/callback/?"
for query in ({"code": "abc"}, {"code": "abc", "state": "x" + sent["state"]}, {"state": sent["state"]}, {"error": "access_denied", "state": sent["state"]}, {"code": "wrong", "state": sent["state"]}):
    s, _, h = http_(CALLBACK + urllib.parse.urlencode(query), headers=owner)
    check(f"{query} doesn't connect", s == 302 and "error" in h["Set-Cookie"] and "secret" not in h["Set-Cookie"] and not one("SELECT 1 FROM accounts"), dict(h))
http_("/mastodon/auth/start/", {"instance_url": HOST}, owner)
s, _, h = http_(CALLBACK + urllib.parse.urlencode({"code": "abc", "state": sent["state"]}), headers=owner)
account = one("SELECT * FROM accounts") or {}
same("it is connected", (account.get("account_id"), account.get("name"), account.get("username"), account.get("server")), ("10", "Alice", f"alice@{HOST}", f"https://{HOST}"))
secrets = json.dumps(account) + json.dumps(one("SELECT * FROM mastodon_apps"))
check("its tokens are encrypted", "the-token" not in secrets and "new-secret" not in secrets, secrets)
for path in (SETTINGS, "/admin/connections/"):
    page = html.unescape(http_(path, headers=owner)[1])
    check(f"{path} shows the account", f"@alice@{HOST}" in page and account["token"] not in page, page[-3000:])
check("it can be checked now", "Check now" in page)
time.sleep(3)
before = toots.requests.count("/api/v1/apps")
http_("/mastodon/auth/start/", {"instance_url": HOST}, owner)
same("the app is used again", toots.requests.count("/api/v1/apps"), before)

# --- Posts from Mastodon
fresh()
status = toots.add(1, "<p>Hello #Cats</p>", 90, tags=[{"name": "Cats"}])
run()
fine()
p = only()
same("a toot becomes a note", (p["kind"], p["title"], p["content"], p["source"], p["source_id"], p["source_url"], tags(p)), ("note", "Hello #Cats", "Hello #Cats", "mastodon", f"{HOST}/1", f"https://{HOST}/@alice/1", ["cats"]))
same("it keeps its time", (datetime.fromisoformat(p["published_on"]), p["slug"]), (datetime.fromisoformat(status["created_at"]).replace(microsecond=0), f"note-{int(datetime.fromisoformat(status['created_at']).timestamp())}"))
check("it is out", http_(f"/blog/post/{p['slug']}/")[0] == 200)
run()
only()
toots.requests.clear()
run()
same("a quiet run asks twice", toots.requests, ["statuses", "notifications"])

fresh()
toots.add(1, '<p><a href="https://other.example/post">other.example</a></p>')
run()
edit(only(), content=["https://b.example"])
for _ in range(3):
    http_("/cdn-cgi/local/scheduled")
same("nobody is told of a link in it", one("SELECT COUNT(*) AS n FROM webmentions WHERE incoming = 0 AND (target LIKE '%other.example%' OR target LIKE '%b.example%')")["n"], 0)

fresh(started=False)
toots.add(1, minutes_ago=5)
run()
same("the first run takes in nothing old", posts(), [])
toots.add(2)
run()
same("the next one does", only()["source_id"], f"{HOST}/2")

fresh()
toots.add(1, reblog={"id": "99"})
toots.add(2, in_reply_to_id="98", in_reply_to_account_id="77")
toots.add(3, visibility="private")
toots.add(4, visibility="direct")
toots.reply(5, 2)
toots.add(6, "<p>Quiet</p>", visibility="unlisted")
run()
same("boosts, replies and private toots stay out", only()["content"], "Quiet")

fresh()
for n in range(95):
    toots.add(n, f"<p>Number {n}</p>", minutes_ago=100 - n)
run()
same("every page is read", len(posts()), 95)
fine()

fresh()
toots.add(1, minutes_ago=2)
toots.add(2, minutes_ago=1)
run()
soft, hard = posts()
bin_it(soft)
db.execute("DELETE FROM posts WHERE id = ?", (hard["id"],))
for n in "12":
    toots.statuses[n]["content"] = "<p>Edited</p>"
toots.reply(3, 2)
run()
same("what was deleted here never comes back", (only()["deleted"], only()["content"]), (1, "Hello"))

# --- Threads
fresh()
toots.add(1, "<p>One</p>", 30, tags=[{"name": "a"}])
toots.reply(2, 1, text="<p>Two</p>", minutes_ago=20, tags=[{"name": "b"}])
run()
same("a thread is one post", only()["content"], "One\n\nTwo")
toots.reply(3, 2, text="<p>Three</p>")
run()
same("it grows", (only()["title"], only()["content"], tags(only())), ("One", "One\n\nTwo\n\nThree", ["a", "b"]))
del toots.statuses["3"]
toots.add(9, "<p>Older</p>", 60)
run()
same("a part that is deleted goes", contents(), ["Older", "One\n\nTwo"])
fresh()
toots.add(1, "<p>One</p>", 26 * 60)
toots.reply(2, 1, text="<p>Two</p>")
run()
same("a late addition is its own post", contents(), ["One", "Two"])
fresh()
toots.add(1, "<p>One</p>", 10)
run()
edit(only(), content=["Mine now"])
toots.reply(2, 1, text="<p>Two</p>")
run()
same("so is one to a post edited here", contents(), ["Mine now", "Two"])

# --- Edits and deletions there
fresh()
toots.add(1, tags=[{"name": "a"}, {"name": "b"}])
run()
edit(only(), category=["a", "mine"])
toots.statuses["1"].update(content="<p>Hello again</p>", tags=[{"name": "a"}, {"name": "b"}, {"name": "c"}])
run()
p = only()
same("an edit is followed, and tags are the owner's", (p["title"], p["content"], tags(p)), ("Hello again", "Hello again", ["a", "c", "mine"]))
check("it can be undone", "Hello" in [json.loads(r[0] or "{}").get("content") for r in db.execute("SELECT snapshot FROM post_revisions WHERE post_id = ?", (p["id"],))])
db.execute("UPDATE posts SET content = replace('Hello again', x'0A', x'0D0A') || x'0D0A'")
toots.statuses["1"]["content"] = "<p>c</p>"
run()
same("line endings aren't an edit here", only()["content"], "c")
for change in ({"content": ["Mine"]}, {"name": ["Mine"]}):
    fresh()
    toots.add(1)
    toots.add(2, "<p>Other</p>", 60)
    run()
    p = posts(f"source_id = '{HOST}/1'")[0]
    edit(p, **change)
    before = one("SELECT title, content, deleted FROM posts WHERE id = ?", p["id"])
    toots.statuses["1"]["content"] = "<p>Theirs</p>"
    run()
    del toots.statuses["1"]
    run()
    same(f"an edit here wins: {change}", one("SELECT title, content, deleted FROM posts WHERE id = ?", p["id"]), before)

fresh()
toots.add(1)
toots.add(2, minutes_ago=60)
run()
toots.hide = {"1"}
run()
same("one that is only missing from the list stays", [p["deleted"] for p in posts()], [0, 0])
toots.hide = set()
del toots.statuses["1"]
run()
p = posts(f"source_id = '{HOST}/1'")[0]
same("a recent deletion is followed", (p["deleted"], posts(f"source_id = '{HOST}/2'")[0]["deleted"]), (1, 0))
bin_it(p, "undelete")
run()
same("which can be undone", posts(f"id = {p['id']}")[0]["deleted"], 0)
fresh()
toots.add(1)
toots.add(2, minutes_ago=60 * 24 * 30)
run()
db.execute("UPDATE social_posts SET published_on = ?", (when(60 * 24 * 20),))
del toots.statuses["1"]
run()
check("an old one isn't", only()["deleted"] == 0 and link(f"{HOST}/1")["gone_at"])
fresh()
toots.add(100, minutes_ago=60)
for n in range(6):
    toots.add(n)
run()
for n in range(6):
    del toots.statuses[str(n)]
run()
check("many at once change nothing", "nothing was deleted" in problem() and not posts("deleted = 1"), problem())

# --- More than one account
fresh()
toots.add(1, minutes_ago=60)
toots.add(2, minutes_ago=50)
toots.add(3, minutes_ago=90)
run()
same("a post knows whose it is there", sorted({r[0] for r in db.execute("SELECT account FROM social_posts")}), [f"{HOST}/10"])
# As it was before posts knew that, and one that belongs to someone else on the same server.
db.execute("UPDATE social_posts SET account = ''")
db.execute("UPDATE social_posts SET account = ? WHERE remote_id = ?", (f"{HOST}/11", f"{HOST}/1"))
del toots.statuses["1"], toots.statuses["2"]
run()
same("one from before is still followed", (link(f"{HOST}/2")["account"], posts(f"source_id = '{HOST}/2'")[0]["deleted"]), (f"{HOST}/10", 1))
same("another account's is left alone", (link(f"{HOST}/1")["account"], posts(f"source_id = '{HOST}/1'")[0]["deleted"]), (f"{HOST}/11", 0))

# --- What is in a toot
fresh()
long_alt = "word " * 100
cat = {"id": "7", "type": "image", "url": "https://files.example/7.png", "description": "A cat"}
toots.add(1, "", media_attachments=[cat, {"id": "8", "type": "image", "url": "https://files.example/8.png", "description": long_alt}])
run()
run()
p = only()
check("pictures make a photo post", (p["kind"], p["content"]) == ("photo", "") and p["title"].startswith("Photo from "), p)
first, wordy = photos(p)
same("they keep their descriptions", (first["alt_text"], first["caption"], len(wordy["alt_text"]), wordy["caption"].strip(), len(pictures)), ("A cat", "", 255, long_alt.strip(), 2))
toots.statuses["1"].update(content="<p>Hi</p>", media_attachments=[{**cat, "description": "New"}, {"id": "9", "type": "image", "url": "https://files.example/9.png", "description": ""}])
run()
same("edited pictures are followed", [f["alt_text"] for f in photos(only())], ["New", ""])
toots.statuses["1"]["media_attachments"] = []
run()
same("and dropped ones", (only()["kind"], photos(only())), ("note", []))
fresh()
toots.add(1, media_attachments=[{"id": "7", "type": "image", "url": "https://files.example/7.svg", "description": ""}])
for _ in range(7):
    run()
same("a picture that isn't one is tried five times", (len(pictures), only()["content"], photos(only())), (5, "Hello", []))
fresh()
toots.add(1, "<p>Look :blobcat:</p>", spoiler_text="Spiders *big*", poll={"options": [{"title": "# Yes"}, {"title": "No"}]}, media_attachments=[
    {"id": "1", "type": "video", "url": "https://files.example/v.mp4", "preview_url": "https://files.example/v.png", "description": "A video"},
    {"id": "2", "type": "audio", "url": "https://files.example/a.mp3", "preview_url": "https://files.example/a.png"},
], quote={"state": "accepted", "quoted_status": {"url": "https://q.example/@bob/5", "account": {"acct": "bob@q.example"}}})
run()
here = f"https://{HOST}/@alice/1"
same("everything else in it", (only()["title"], only()["content"].split("\n\n"), pictures), ("Spiders *big*", [
    "**Content warning:** Spiders \\*big\\*", "Look :blobcat:", "- \\# Yes\n- No", f"[See the poll on Mastodon]({here})", f"[Watch the video on Mastodon]({here})", f"[Listen to the audio on Mastodon]({here})",
    "Quoting [@bob@q.example](https://q.example/@bob/5)",
], ["/v.png"]))


def write(title, content="", minutes_ago=0, kind="note", **more):
    slug = title.lower().replace(" ", "-")
    n = 2
    while one("SELECT 1 FROM posts WHERE slug = ?", slug):
        slug, n = f"{slug}-{n}", n + 1
    fields = {"kind": kind, "title": title, "slug": slug, "content": content, "published_on": when(minutes_ago), "source": "manual", "went_live_at": when(minutes_ago), **more}
    required = [r for r in db.execute("PRAGMA table_info(posts)") if r["notnull"] and r["dflt_value"] is None and not r["pk"] and r["name"] not in fields]
    for r in required:
        fields[r["name"]] = when(minutes_ago) if r["name"].endswith(("_at", "_on")) else ""
    return db.execute(f"INSERT INTO posts ({', '.join(fields)}) VALUES ({', '.join('?' * len(fields))})", list(fields.values())).lastrowid


fresh()
post = write("Here", "x", 3000)
toot = '<p>Title</p><p><a href="https://blog.example/blog/post/{}/">blog.example</a></p>'
toots.add(1, toot.format("here"))
toots.add(2, toot.format("long-gone"))
toots.add(3, toot.format("here").replace("</p>", "</p><p>is why I like cats</p>"))
toots.reply(4, 1)
run()
same("a toot of a post here is a copy of it", (link(f"{HOST}/1")["role"], link(f"{HOST}/1")["post_id"], [p["source_id"] for p in posts(f"id <> {post}")]), ("syndicated", post, [f"{HOST}/3"]))

# --- When things go wrong
fresh()
toots.add(1)
for status, words in ((500, "status 500"), (429, "rate limit"), (401, "status 401")):
    toots.fail = {"statuses": status}
    run()
    check(f"{status} is explained without what it said", words in problem() and "secret" not in problem(), problem())
toots.fail = {}
run()
fine()
only()
db.execute("INSERT INTO social_waiting (network, remote_id, published_on, data, tries) VALUES ('mastodon', 'x', '2026-01-01', '{}', 3)")
toots.add(2, "<p>Good</p>")
run()
check("one that breaks it every time doesn't hold up the rest", contents() == ["Good", "Hello"] and "could not be collected" in problem(), problem())

# --- Bluesky
fresh(started=False)
skeets.add("1", "Old")
run("bluesky")
skeets.add("2", "Hello\nthere")
run("bluesky")
run("bluesky")
p = only()
fine("bluesky")
same("a post on Bluesky becomes a note", (p["title"], p["content"], p["source"], p["source_id"], p["source_url"]), ("Hello", "Hello  \nthere", "bluesky", at_uri("2"), f"https://bsky.app/profile/{DID}/post/2"))
same("its account is looked up once", skeets.requests.count("getProfile"), 1)
# BLUESKY_HANDLE is how it was connected before. It becomes an account by itself, once.
alice = one("SELECT account_id, name, username, photo_url FROM accounts WHERE network = 'bluesky'")
same("the handle that was set became an account", tuple((alice or {}).values()), (DID, "Alice", "alice.example", "https://cdn.example/img/avatar_thumbnail/plain/a"))
BSKY = "/admin/connections/bluesky/"
json_owner = {**owner, "Accept": "application/json"}
page = html.unescape(http_(BSKY, headers=owner)[1])
check("its page shows it", "@alice.example" in page and "Disconnect" in page, page[-2000:])
check("its page needs the owner", "/admin/login/" in http_(BSKY)[2].get("Location", ""))
check("another site can't disconnect it", http_(BSKY + "disconnect/", b"", {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
s, body, _ = http_(BSKY + "disconnect/", b"", json_owner)
same("it can be disconnected", (s, one("SELECT COUNT(*) AS n FROM accounts WHERE network = 'bluesky'")["n"], len(posts())), (200, 0, 1))
run("bluesky")
same("and stays that way", one("SELECT COUNT(*) AS n FROM accounts WHERE network = 'bluesky'")["n"], 0)
for typed, why in (("", "Your handle"), ("nobody.example", "doesn't know @nobody.example")):
    s, body, _ = http_(BSKY + "connect/", {"account": typed}, json_owner)
    check(f"{typed!r} doesn't connect", s == 400 and why in json.loads(body).get("error", body) and not one("SELECT 1 FROM accounts WHERE network = 'bluesky'"), (s, body))
check("another site can't connect one", http_(BSKY + "connect/", {"account": "alice.example"}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
check("the page offers to connect", 'name="account"' in http_(BSKY, headers=owner)[1])
s, body, _ = http_(BSKY + "connect/", {"account": " @Alice.example "}, json_owner)
same("it is connected again", (s, one("SELECT account_id FROM accounts WHERE network = 'bluesky'")["account_id"]), (200, DID))
skeets.add("3", "Back", minutes_ago=-0.05)
run("bluesky")
same("nothing comes twice", sorted(contents()), ["Back", "Hello  \nthere"])
skeets.fail = 500
run("bluesky")
check("what went wrong is said", "status 500" in problem("bluesky") and "secret" not in problem("bluesky"), problem("bluesky"))
skeets.fail = None
fresh()
post = skeets.add("1", createdAt="2099-01-01T00:00:00Z")
skeets.add("2", createdAt="nonsense")
run("bluesky")
same("a date is never after Bluesky saw it", [datetime.fromisoformat(posts(f"source_id = '{at_uri('1')}'")[0]["published_on"]), len(posts())], [datetime.fromisoformat(post["indexedAt"]).replace(microsecond=0), 2])
fresh()
other = skeets.add("9", did="did:plc:bob")
skeets.reposts.append({"post": other, "reason": {"indexedAt": other["indexedAt"]}})
skeets.add("1", "In reply", reply_to=other["uri"])
skeets.add("2", "Mine again", reply_to=at_uri("1"), root=other["uri"])
skeets.add("3", "One", 3)
skeets.add("4", "Two", 2, reply_to=at_uri("3"))
run("bluesky")
same("reposts and replies stay out and threads join", only()["content"], "One\n\nTwo")
fresh()
skeets.add("1")
skeets.add("2", minutes_ago=5)
run("bluesky")
del skeets.posts[at_uri("1")]
run("bluesky")
same("deletions are followed", [p["deleted"] for p in posts()], [0, 1])

card = {"$type": "app.bsky.embed.external#view", "external": {"uri": "https://a.example/x", "title": "A [title]"}}
gif = {"$type": "app.bsky.embed.external#view", "external": {"uri": "https://media.tenor.com/x/yes.gif?hh=1&ww=2", "title": "a man nods"}}
images = {"$type": "app.bsky.embed.images#view", "images": [{"fullsize": "https://cdn.example/img/a", "alt": "A cat"}]}
quote = {"uri": at_uri("5", "did:plc:bob"), "author": {"handle": "bob.example"}, "value": {"text": "Secret"}}
feed = {"uri": "at://did:plc:bob/app.bsky.feed.generator/cats", "creator": {"did": "did:plc:bob"}, "displayName": "Cats"}
video = {"$type": "app.bsky.embed.video#view", "cid": "v", "thumbnail": "https://cdn.example/img/t.jpg", "alt": "Me"}
in_text = [{"index": {"byteStart": 5, "byteEnd": 14}, "features": [{"$type": "app.bsky.richtext.facet#link", "uri": "https://a.example/x"}]}]
for what, view, words, record, wanted, kind in (
    ("pictures", images, "Look", {"embed": {"images": [{"image": {"ref": {"$link": "bafy1"}}}]}}, "Look", "photo"),
    ("a card", card, "Look", {}, "Look\n\n[A \\[title\\]](https://a.example/x)", "note"),
    ("a moving picture", gif, "Look", {}, "Look\n\n[GIF: a man nods](https://media.tenor.com/x/yes.gif?hh=1&ww=2)", "note"),
    ("a card that is in the text", card, "Look a.example", {"facets": in_text}, "Look [a.example](https://a.example/x)", "note"),
    ("a quote", {"$type": "app.bsky.embed.record#view", "record": quote}, "Look", {}, "Look\n\nQuoting [@bob.example](https://bsky.app/profile/did:plc:bob/post/5)", "note"),
    ("a quote that is gone", {"$type": "app.bsky.embed.record#view", "record": {"$type": "app.bsky.embed.record#viewNotFound", "uri": quote["uri"], "notFound": True}}, "Look", {}, "Look", "note"),
    ("a feed and a picture", {"$type": "app.bsky.embed.recordWithMedia#view", "record": {"record": feed}, "media": images}, "Look", {}, "Look\n\n[Cats](https://bsky.app/profile/did:plc:bob/feed/cats)", "photo"),
    ("a video", video, "Look", {"labels": {"values": [{"val": "nudity"}]}, "tags": ["Big Cats"]}, f"**Content warning:** nudity\n\nLook\n\n[Watch the video on Bluesky](https://bsky.app/profile/{DID}/post/1)", "photo"),
):
    fresh()
    skeets.add("1", words, view=view, **record)
    run("bluesky")
    p = only()
    same(what, (p["content"], p["kind"], len(photos(p))), (wanted, kind, 1 if kind == "photo" else 0))
    if what == "pictures":
        same("a picture is known by its own id", (json.loads(link(at_uri("1"))["images"])[0]["key"], photos(p)[0]["alt_text"]), ("bafy1", "A cat"))
    if what == "a video":
        same("it has its tags", tags(p), ["big-cats"])

# --- The same post in both places
LONG = "Spent the whole afternoon fixing the fence and now everything hurts"
both = ("mastodon", "bluesky")
fresh()
toots.add(1, f"<p>{LONG}</p>", 20)
skeets.add("1", LONG, 10)
run(*both, *both)
p = only()
copy = link(at_uri("1"))
same("two copies are one post", (p["source"], copy["role"], copy["copy_of_id"], copy["post_id"]), ("mastodon", "crosspost", link(f"{HOST}/1")["id"], p["id"]))
page = http_(f"/blog/post/{p['slug']}/")[1]
check("its page is there", LONG in page)
del toots.statuses["1"]
toots.add(2, minutes_ago=600)
skeets.add("2", "Something else entirely", 600)
run(*both)
same("deleting one keeps it", posts(f"id = {p['id']}")[0]["deleted"], 0)
del skeets.posts[at_uri("1")]
run(*both)
same("deleting both doesn't", posts(f"id = {p['id']}")[0]["deleted"], 1)
fresh()
skeets.add("1", LONG)
run(*both)
toots.add(1, f"<p>{LONG}</p>")
run(*both)
same("either can be first", only()["source"], "bluesky")
fresh()
toots.add(1, f"<p>{LONG}</p>", 100)
skeets.add("1", LONG)
toots.add(2, "<p>Testing</p>", 5)
toots.add(3, "<p>Testing</p>", 4)
skeets.add("2", "Testing")
run(*both)
same("doubt keeps them apart", len(posts()), 5)
for n, how in enumerate(("bin", "delete")):
    fresh()
    toots.add(n, f"<p>{LONG}</p>")
    run()
    bin_it(only()) if how == "bin" else db.execute("DELETE FROM posts")
    skeets.add(str(n), LONG)
    run(*both)
    same(f"a copy doesn't bring back a post after {how}", posts("deleted = 0"), [])
fresh()
toots.add(1, f"<p>{LONG}</p>", 9)
toots.reply(2, 1, text="<p>And then the gate fell off</p>", minutes_ago=8)
skeets.add("1", LONG, 8)
skeets.add("2", "And then the gate fell off", 7, reply_to=at_uri("1"))
run(*both)
same("threads merge part by part", (only()["content"], one("SELECT COUNT(*) AS n FROM social_posts WHERE role = 'crosspost'")["n"]), (f"{LONG}\n\nAnd then the gate fell off", 2))

fresh()
bookmark = write("Garth", "See this", kind="bookmark", bookmark_of="https://garth.example/")
note = write("Note 1", "Just *made* [banana bread](https://a.example) & more #food")
skeets.add("1", "Garth (https://garth.example/)")
skeets.add("2", "Just made banana bread & more #food")
run("bluesky")
same("copies without a link back are recognized", (len(posts()), link(at_uri("1"))["post_id"], link(at_uri("2"))["post_id"]), (2, bookmark, note))
fresh()
write("Hello", minutes_ago=120)
write("Same", "one")
write("Same", "two")
skeets.add("1", "Hello")
skeets.add("2", "Same")
run("bluesky")
same("doubtful ones are their own posts", len(posts("source <> 'manual'")), 2)
fresh()
write("Garth", kind="bookmark", deleted=1)
skeets.add("1", "Garth")
run("bluesky")
same("a copy of a post in the bin stays away", posts("deleted = 0"), [])

# --- What people made of it
fresh()
toots.add(1, minutes_ago=60)
toots.like(1, "ann")
toots.like(1, "ben", "reblogs")
toots.respond(2, 1, text='<p>See <a href="https://a.example/x">this</a><script>x</script></p>')
run()
fine("mastodon-reactions")
fine("mastodon-notifications")
like, repost, reply = responses("r.kind = 'like'") + responses("r.kind = 'repost'") + responses("r.kind = 'reply'")
same("likes, boosts and replies", ({r["post_id"] for r in (like, repost, reply)}, like["name"], like["handle"], reply["content"], reply["url"], {r["status"] for r in (like, repost, reply)}), ({only()["id"]}, "Ann", "@ann@far.example", "See this (https://a.example/x)", "https://far.example/@bob/2", {"approved"}))
check("their pictures are copied", like["avatar_key"].startswith("uploads/avatars/") and http_(f"/media/{like['avatar_key']}")[0] == 200, like)
same("Akismet knows where it is", (verdicts[0]["blog"], verdicts[0]["comment_type"]), ("https://blog.example/", "reply"))
page = http_(f"/blog/post/{only()['slug']}/")[1]
check("a page shows them", "See this" in page and "Ann" in page, page[-3000:])
before, seen = responses(), (len(pictures), len(verdicts))
later()
run()
same("reading again changes nothing", (responses(), (len(pictures), len(verdicts))), (before, seen))
toots.statuses["2"]["content"] = "<p>Buy pills</p>"
later()
run()
same("an edited reply is judged again", (responses("r.kind = 'reply'")[0]["content"], responses("r.kind = 'reply'")[0]["status"]), ("Buy pills", "spam"))
db.execute("UPDATE social_responses SET status = 'approved'")
toots.people.clear()
del toots.statuses["2"]
toots.statuses["1"].update(favourites_count=0, reblogs_count=0, replies_count=0)
run()
same("what is undone goes, and its people", (responses(), one("SELECT COUNT(*) AS n FROM social_authors")["n"]), ([], 0))
check("with their pictures", http_(f"/media/{like['avatar_key']}")[0] == 404)

fresh()
toots.add(1, minutes_ago=60)
for n, (words, status) in enumerate((("fine", "approved"), ("pills", "spam"), ("invalid", "pending"), ("down", "pending")), 2):
    toots.respond(n, 1, text=f"<p>{words}</p>")
run()
same("only a clean one shows, and doubt waits", {r["content"]: r["status"] for r in responses()}, {"fine": "approved", "pills": "spam", "invalid": "pending", "down": "pending"})
db.execute("UPDATE site SET show_social_replies = 0")
toots.respond(9, 1, text="<p>good</p>")
run()
same("all of them wait if the owner wants that", responses("r.content = 'good'")[0]["status"], "pending")
db.execute("UPDATE site SET show_social_replies = 1")

fresh()
toots.add(1, minutes_ago=60)
for n in range(2, 27):
    toots.respond(n, 1, f"p{n}")
run()
same("many replies are judged in a few steps", (len(responses()), len(verdicts)), (25, 25))

fresh()
toots.add(1, minutes_ago=60)
toots.respond(2, 1, text="<p>Secret</p>", visibility="private")
toots.respond(3, 1, text="<p>Secret</p>", visibility="direct")
toots.respond(4, 2, "cat", text="<p>Public below it</p>")
toots.respond(5, 1, "dan", text="<p>Quiet</p>", visibility="unlisted")
run()
same("private replies are never kept", {(r["content"], r["above"]) for r in responses()}, {("Public below it", None), ("Quiet", None)})
check("nor sent to Akismet", not any("Secret" in v["comment_content"] for v in verdicts))

fresh()
toots.add(1, minutes_ago=60)
toots.respond(2, 1)
toots.reply(3, 2, text="<p>Thanks</p>")["in_reply_to_account_id"] = "bob"
toots.respond(4, 3, "cat")
run()
same("threads hold together", {(r["name"], r["above"], r["is_owner"], r["status"]) for r in responses()}, {("Bob", None, 0, "approved"), (f"alice@{HOST}", "Bob", 1, "approved"), ("Cat", f"alice@{HOST}", 0, "approved")})
same("the owner's own aren't judged", len(verdicts), 2)
fresh()
toots.add(1, minutes_ago=60)
toots.reply(2, 1, text="<p>More</p>", minutes_ago=30)
toots.respond(3, 2)
toots.statuses["1"]["replies_count"] = 1
run()
same("the owner's thread isn't also a reply", [(r["name"], r["social_post_id"]) for r in responses()], [("Bob", link(f"{HOST}/2")["id"])])

fresh()
toots.add(1, minutes_ago=60)
toots.like(1, "ann")
toots.respond(2, 1)
run()
db.execute("UPDATE social_responses SET status = 'deleted'")
toots.statuses["2"]["content"] = "<p>Edited</p>"
later()
run()
same("removed ones stay removed", {r["status"] for r in responses()}, {"deleted"})
people, reply = dict(toots.people), toots.statuses.pop("2")
toots.people.clear()
later()
run()
same("nothing personal is kept of those", {(r["content"], r["author_id"], r["url"]) for r in responses()}, {("", None, "")})
toots.people, toots.statuses["2"] = people, reply
later()
run()
same("even if they come back", {r["status"] for r in responses()}, {"deleted"})

fresh()
toots.add(1, minutes_ago=60)
toots.page_size = 2
for name in ("ann", "ben", "cat", "dan", "eve"):
    toots.like(1, name)
run()
same("likes are read past the first page", len(responses()), 5)
toots.fail = {"favourited_by": 500}
toots.people.clear()
later()
run()
check("a failed read removes nothing", len(responses()) == 5 and "500" in problem("mastodon-reactions"), problem("mastodon-reactions"))
toots.fail = {"notifications": 403}
run()
check("a missing permission is explained", "Reconnect Mastodon" in problem("mastodon-notifications"), problem("mastodon-notifications"))

fresh()
toots.add(5, minutes_ago=60 * 24 * 300)
toots.add(6, minutes_ago=60 * 24 * 300)
post = write("Old", "x", 60 * 24 * 300)
for n in (5, 6):
    db.execute("INSERT INTO social_posts (network, remote_id, role, post_id, published_on, created_at, next_sync_at, synced_at, counts) VALUES ('mastodon', ?, 'syndicated', ?, ?, ?, ?, ?, '0/0/0')", (f"{HOST}/{n}", post, when(60 * 24 * 300), when(), when(-9999), when(5)))
run()
toots.like(5, "ann")
toots.notify(1, "favourite", 5)
toots.respond(7, 6)
toots.respond(8, 7, "cat")
toots.notify(2, "mention", 8)
toots.requests.clear()
run()
same("notifications find old posts, also from deep in a thread", ({r["name"] for r in responses()}, len(posts())), ({"Ann", "Bob", "Cat"}, 1))
cursor = json.loads(one("SELECT cursor FROM collector_states WHERE name = 'mastodon-notifications'")["cursor"])
same("the last one read is remembered", cursor["notification"], "2")
for n in range(100, 190):
    toots.add(n, minutes_ago=60 * 24 * 40)
    db.execute("INSERT INTO social_posts (network, remote_id, role, post_id, published_on, created_at, next_sync_at, synced_at, counts) VALUES ('mastodon', ?, 'syndicated', ?, ?, ?, ?, ?, '0/0/0')", (f"{HOST}/{n}", post, when(60 * 24 * 40), when(), when(-9999), when(5)))
    toots.notify(n, "favourite", n)
db.execute("UPDATE social_posts SET synced_at = NULL")
run()
same("every notification is read, and twenty posts a run", (one("SELECT COUNT(*) AS n FROM social_posts WHERE synced_at IS NOT NULL")["n"], one("SELECT COUNT(*) AS n FROM social_posts WHERE next_sync_at <= ?", when())["n"]), (20, 70))

fresh()
toots.add(1)
run()
for days, minutes in ((1, 360), (10, 1440), (100, 43200)):
    db.execute("UPDATE social_posts SET published_on = ?, next_sync_at = ?", (when(days * 1440), when(1)))
    run()
    wait = datetime.fromisoformat(link(f"{HOST}/1")["next_sync_at"]) - datetime.now(timezone.utc)
    check(f"after {days} days it is read every {minutes} minutes", abs(wait - timedelta(minutes=minutes)) < timedelta(minutes=2), wait)

fresh()
skeets.add("1", minutes_ago=60)
skeets.like("1", "ann", displayName="Ann", avatar="https://cdn.example/img/avatar/plain/x")
hidden = [{"val": "!no-unauthenticated"}]
skeets.like("1", "ben", labels=hidden)
reply = skeets.respond("2", at_uri("1"))
skeets.add("3", "Thanks", reply_to=reply["uri"], root=at_uri("1"))
skeets.respond("4", at_uri("1"), "cat")["author"]["labels"] = hidden
gated = skeets.respond("5", at_uri("1"), "dan")
skeets.gate = {"threadgate": {"record": {"hiddenReplies": [gated["uri"]]}}}
run("bluesky")
found = responses()
same("reactions on Bluesky, without who asks not to be shown", {(r["kind"], r["handle"], r["above"], r["is_owner"]) for r in found}, {("like", "@ann.example", None, 0), ("reply", "@bob.example", None, 0), ("reply", "@alice.example", "Bob", 1)})
same("small pictures are used", [r["avatar_url"] for r in found if r["name"] == "Ann"], ["https://cdn.example/img/avatar_thumbnail/plain/x"])
skeets.requests.clear()
run("bluesky")
same("a quiet run asks once", skeets.requests, ["getAuthorFeed"])
del skeets.posts[reply["uri"]]
skeets.posts[at_uri("1")]["replyCount"] = 0
run("bluesky")
same("a deleted reply goes with what is below it", {r["kind"] for r in responses()}, {"like"})

# --- What was posted before connecting
OLDER = "/admin/connections/older/"


def ask(what, **fields):
    s, body, _ = http_(OLDER + what + "/", {"network": "mastodon", **fields}, {**owner, "Accept": "application/json"})
    for _ in range(12):
        db.execute("UPDATE jobs SET next_try_at = ?", (when(),))
        http_("/cdn-cgi/local/scheduled")
        if not one("SELECT 1 FROM jobs WHERE kind LIKE 'social%'"):
            break
    return s, body


def older():
    return html.unescape(http_(OLDER, headers=owner)[1])


fresh()
db.execute("INSERT INTO collector_states (name, last_success_at) VALUES ('bluesky', ?) ON CONFLICT DO UPDATE SET last_success_at = excluded.last_success_at", (when(-999),))
toots.page_size = 3
for i in range(1, 11):
    toots.add(i, f"<p>Old {i}</p>", 1440 * 3 * (140 - i))
toots.reply(11, 10, text="<p>And more</p>", minutes_ago=1440 * 390 - 5)
toots.add(12, "<p>Not mine to keep</p>", 1440 * 200, visibility="private")
toots.like(4, "ann")
toots.add(20, "<p>New</p>", 10)
run()
same("only the new one comes by itself", contents(), ["New"])
check("the page offers to look", "Look for older posts" in older() and "Look for them" in ask("take")[1])
s, body = ask("look")
page = older()
check("they are counted", s == 200 and "11 posts" in page and "Bring them in" in page and len(posts()) == 1, page[-3000:])
ask("forget")
check("and can be left", "Look for older posts" in older() and len(posts()) == 1)
check("a date is a date", ask("look", since="then")[0] == 400)
ask("look", since=when(1440 * (3 * 133 + 1))[:10])
check("since a day", "5 posts" in older(), older()[-3000:])
toots.fail["statuses"] = 403
ask("look")
check("what went wrong is said", "403" in older() and "secret" not in older(), older()[-3000:])
toots.fail.clear()
ask("look")
ask("take")
fine()
found = posts()
same("all of them, a thread as one", [p["content"] for p in found], [f"Old {i}" for i in range(1, 10)] + ["Old 10\n\nAnd more", "New"])
check("dated as they were", found[0]["published_on"][:10] == when(1440 * 3 * 139)[:10], found[0]["published_on"])
same("with their likes", [r["handle"] for r in responses()], ["@ann@far.example"])
toots.add(21, "<p>Newer</p>")
run()
check("then it goes on as before", len(posts()) == 12 and "Look for older posts" in older())
ask("look")
check("nothing is left", "Everything is here already" in older(), older()[-2000:])
check("another site can't ask", http_(OLDER + "look/", {"network": "mastodon"}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)

# --- By the clock, on request, and the end of it
fresh()
toots.add(1)
db.execute("DELETE FROM collector_states WHERE name = 'bluesky'")
for _ in range(3):
    http_("/cdn-cgi/local/scheduled")
fine()
only()
toots.add(2)
db.execute("DELETE FROM jobs")
http_("/cdn-cgi/local/scheduled")
only()
s, body, _ = http_("/admin/connections/check/", b"", {**owner, "Accept": "application/json"})
check("it can be asked to look now", s == 200 and "Checking" in body, (s, body))
for _ in range(3):
    http_("/cdn-cgi/local/scheduled")
same("which finds the new one", len(posts()), 2)
check("another site can't ask", http_("/admin/connections/check/", b"", {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
got.clear()
s, body, _ = http_(SETTINGS + "disconnect/", b"", {**owner, "Accept": "application/json"})
same("disconnecting", (s, one("SELECT COUNT(*) AS n FROM accounts WHERE network = 'mastodon'")["n"], len(posts())), (200, 0, 2))
same("the server is told", [(p, f["token"]) for p, f in got if p.endswith("/oauth/revoke")], [(f"/{HOST}/oauth/revoke", "the-token")])
toots.requests.clear()
db.execute("UPDATE collector_states SET last_success_at = NULL, last_error_at = NULL WHERE name = 'mastodon'")
for _ in range(2):
    http_("/cdn-cgi/local/scheduled")
same("and never asked again", toots.requests, [])
page = http_(SETTINGS, headers=owner)[1]
check("the page offers to connect", 'name="instance_url"' in page, page[-2000:])
done()
