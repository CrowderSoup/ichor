#!/usr/bin/env python3
"""Check what is brought here from the owner's other sites, by their feeds: that they are the owner's, that articles
arrive whole, and that the original stays the original.

    npm run dev:pretend     (in another terminal, after npm run dev:db)
    python3 dev/check_elsewhere.py [http://localhost:8787]
"""
import html
import json
import re
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime

from checks import BASE, check, db, done, http_, one, sites

SAME = {"Sec-Fetch-Site": "same-origin"}
PAGE = "/admin/connections/rss/"
db.execute("PRAGMA foreign_keys = ON")
for table in ("social_responses", "social_posts", "social_waiting", "collected_posts", "collector_states", "jobs", "posts", "accounts"):
    db.execute(f"DELETE FROM {table}")
db.execute("INSERT INTO collector_states (name, last_success_at) VALUES ('projects-digests', '2999-01-01T00:00:00.000+00:00')")
db.execute("UPDATE site SET site_url = 'https://blog.example', sends_webmentions = 1")
owner = {**SAME, "Accept": "application/json", "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}


def when(minutes_ago=0):
    return datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)


def same(what, found, wanted):
    check(what, found == wanted, f"{found!r}\nis not\n{wanted!r}")


class Site:
    """Another site, with a feed. Newest first."""

    def __init__(self, host, me='<a href="https://blog.example/" rel="me">me</a>'):
        self.host, self.me, self.items, self.requests, self.fail, self.whole = host, me, {}, [], {}, True
        sites[host] = self

    def add(self, slug, title, text, minutes_ago=-0.1, more="", date=True):
        self.items[slug] = (title, text, when(minutes_ago) if date else None, more)

    def feed(self):
        out = ""
        for slug, (title, text, at, more) in sorted(self.items.items(), key=lambda x: -(x[1][2] or when()).timestamp()):
            tag = "content:encoded" if self.whole else "description"
            out += f"<item><title>{html.escape(title)}</title><link>https://{self.host}/post/{slug}/</link><{tag}>{html.escape(text)}</{tag}>{f'<pubDate>{format_datetime(at)}</pubDate>' if at else ''}{more}</item>"
        return f'<?xml version="1.0"?><rss version="2.0" xmlns:content="x"><channel><title>{self.host} posts</title><link>https://{self.host}/</link>{out}</channel></rss>'

    def __call__(self, method, path, query, form, headers):
        self.requests.append(path)
        if path in self.fail:
            return self.fail[path], b"secret"
        if path == "/":
            return 200, f'<html><head><title>{self.host}</title><link rel="alternate" type="application/rss+xml" href="/feed/"></head><body>{self.me}</body></html>'.encode()
        if path == "/feed/":
            return 200, self.feed().encode()
        slug = path.removeprefix("/post/").strip("/")
        return (200, b"<p>A page</p>") if slug in self.items else (404, b"")


def connect(address):
    s, body, _ = http_(PAGE + "connect/", {"account": address}, owner)
    return s, json.loads(body)


def run():
    """A whole run of every site, as the clock does it."""
    db.execute("DELETE FROM jobs")
    for a in db.execute("SELECT id FROM accounts WHERE network = 'rss'").fetchall():
        db.execute("INSERT INTO jobs (kind, key, next_try_at) VALUES ('social', ?, '2020-01-01T00:00:00.000+00:00')", (f"rss:{a['id']}",))
    for _ in range(40):
        http_("/cdn-cgi/local/scheduled")
        if not one("SELECT 1 FROM jobs WHERE kind LIKE 'social%'"):
            return
        db.execute("UPDATE jobs SET next_try_at = '2020-01-01T00:00:00.000+00:00'")
    check("the run ends", False, one("SELECT * FROM jobs"))


def posts(rest="1"):
    return [dict(r) for r in db.execute(f"SELECT * FROM posts WHERE {rest} ORDER BY published_on, id")]


def problem(n):
    return (one("SELECT last_error FROM collector_states WHERE name = ?", f"rss:{n}") or {}).get("last_error", "")


# --- Whose it is
second = Site("second.example", me="")
second.add("old", "Before", "<p>From before</p>", 5000)
check("the page needs the owner", "/admin/login/" in http_(PAGE)[2].get("Location", ""))
check("another site can't connect one", http_(PAGE + "connect/", {"account": "second.example"}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
page = html.unescape(http_(PAGE, headers={**owner, "Accept": "text/html"})[1])
check("the page says what link it takes", '<a href="https://blog.example" rel="me">' in page or '<a href="https://blog.example/" rel="me">' in page, page[-2500:])
check("and leads back to the others", '<a class="wb-link" href="/admin/connections/">← Connections</a>' in page and '"/admin/connections/bluesky/"' in page, page[:4000])
for me in ("", '<a href="https://blog.example/">me</a>', '<a href="https://blog.example/about/" rel="me">me</a>', '<a href="https://blog.example.evil.example/" rel="me">me</a>', '<a href="https://evil.example/?https://blog.example/" rel="me">me</a>'):
    second.me = me
    s, said = connect("second.example")
    check(f"{me!r} doesn't make it the owner's", s == 400 and 'rel="me"' in json.dumps(said).replace('\\"', '"') and not one("SELECT 1 FROM accounts"), (s, said))
s, said = connect("https://blog.example/")
check("a site can't be its own other one", s == 400 and "this site" in json.dumps(said), said)
for bad in ("", "nonsense", "javascript:alert(1)"):
    check(f"{bad!r} is no address", connect(bad)[0] == 400)
second.me = '<link rel="ME nofollow" href="https://www.blog.example">'
second.whole = False
s, said = connect("second.example")
check("a feed with only beginnings isn't taken", s == 400 and "start of each post" in json.dumps(said), said)
second.whole = True
s, said = connect(" https://Second.example ")
a = one("SELECT * FROM accounts") or {}
same("it is connected", (s, a.get("network"), a.get("account_id"), a.get("server"), a.get("username")), (200, "rss", "https://second.example/", "https://second.example/feed/", "second.example"))
A = a["id"]
connect("second.example")
same("connecting again changes nothing", [r["id"] for r in db.execute("SELECT id FROM accounts")], [A])

# --- An article
run()
same("nothing from before comes", posts(), [])
ARTICLE = '<div><h2>Why?</h2><p>Some <em>words</em> and <a href="/page/x/">a link</a>.</p><ul><li>One</li><li>Two</li></ul><pre><code>let x = 1 &lt; 2\n\nlet y = "a_b*c"</code></pre><p><img src="cat.png" alt="A cat"></p><script>alert(1)</script></div>'
second.add("hello", "Hello & welcome", ARTICLE)
second.add("undated", "No date", "<p>x</p>", date=False)
second.add("copy", "From elsewhere", "<p>x</p>", more='<source url="https://blog.example/">blog.example</source>')
run()
same("it went well", problem(A), "")
found = posts()
same("one post, without what is a copy itself or has no date", [p["title"] for p in found], ["Hello & welcome"])
p = found[0]
same("it is an article", (p["kind"], p["slug"], p["source"], p["source_url"]), ("article", "hello-welcome", "rss", "https://second.example/post/hello/"))
for part in ("Why?\n----", "*words*", "[a link](https://second.example/page/x/)", "One", "let x = 1 < 2\n\nlet y = \"a_b*c\""):
    check(f"it has {part!r}", part in p["content"], p["content"])
check("and no code that runs", "alert" not in p["content"] and "Appeared" not in p["content"], p["content"])
HERE = f"/blog/post/{p['slug']}/"
s, body, h = http_(HERE)
check("it says where it appeared first", 'Appeared first on <a href="https://second.example/post/hello/">second.example</a>' in body, body[-3000:])
same("search engines are told too", h.get("Link"), '<https://second.example/post/hello/>; rel="canonical"')
check("it isn't in the sitemap", HERE not in http_("/sitemap.xml")[1])
feed = http_("/blog/feed/")[1]
check("this site's own feed says so as well", '<source url="https://second.example/post/hello/">second.example</source>' in feed, feed[:3000])
check("nobody is told of its links", not one("SELECT 1 FROM webmentions WHERE incoming = 0 AND source LIKE '%hello-welcome%'"))

# --- What happens to it later
run()
same("it comes once", len(posts()), 1)
second.add("hello", "Hello again", ARTICLE.replace("Some", "More"))
run()
p = posts()[0]
check("an edit there is followed", p["title"] == "Hello again" and "More *words*" in p["content"] and p["kind"] == "article" and p["slug"] == "hello-welcome", p)
db.execute("UPDATE posts SET content = 'Mine now' WHERE id = ?", (p["id"],))
second.add("hello", "Hello a third time", ARTICLE)
run()
same("unless it was edited here", (posts()[0]["title"], posts()[0]["content"]), ("Hello again", "Mine now"))
second.add("next", "The next one", "<p>Short</p>")
second.add("last", "The last one", "<p>Short</p>")
run()
same("more follow", len(posts()), 3)
title, text, at, more = second.items.pop("last")
second.fail["/post/last/"] = 500
run()
same("one that can't be told to be gone stays", len(posts("deleted = 0")), 3)
second.fail["/post/last/"] = 200
run()
same("so does one that is only missing from the feed", len(posts("deleted = 0")), 3)
del second.fail["/post/last/"]
run()
same("one whose page is gone goes", [p["title"] for p in posts("deleted = 1")], ["The last one"])

# --- Whether it still is the owner's
second.me = ""
second.add("evil", "Buy now", "<p>x</p>")
run()
check("it is looked at once a day", "Buy now" in [p["title"] for p in posts()])
db.execute("UPDATE accounts SET checked_at = '2026-01-01T00:00:00.000+00:00'")
second.add("evil2", "Buy more", "<p>x</p>")
run()
check("when the link is gone nothing more comes", "Buy more" not in [p["title"] for p in posts()] and 'rel="me"' in problem(A), problem(A))
overview = html.unescape(http_("/admin/connections/", headers={**owner, "Accept": "text/html"})[1])
check("and the admin says so", "isn't working" in overview and "second.example doesn't link to" in overview, overview[-3000:])
second.me = '<a href="https://blog.example/" rel="me">me</a>'
run()
check("until it is back", "Buy more" in [p["title"] for p in posts()] and problem(A) == "", problem(A))
second.fail["/feed/"] = 500
run()
check("what went wrong is said", "second.example answered with status 500" in problem(A) and "secret" not in problem(A), problem(A))
second.fail.clear()

# --- More than one
third = Site("third.example")
third.add("t1", "Third old", "<p>x</p>", 9000)
same("another can be connected", connect("third.example")[0], 200)
B = one("SELECT id FROM accounts WHERE username = 'third.example'")["id"]
run()
n = len(posts())
third.add("t2", "Third new", "<p>Text</p>")
second.requests.clear()
run()
same("each has its own posts", (len(posts()), len(posts("deleted = 1")), problem(A), problem(B)), (n + 1, 1, "", ""))
same("which know whose they are", {r["account"] for r in db.execute("SELECT DISTINCT account FROM social_posts")}, {"https://second.example/", "https://third.example/"})
OLDER = "/admin/connections/older/"
page = http_(OLDER, headers={**owner, "Accept": "text/html"})[1]
check("older posts can be asked for", "second.example" in page and "third.example" in page, page[-3000:])
for what in ("look", "take"):
    s, body, _ = http_(OLDER + what + "/", {"network": f"rss:{B}"}, owner)
    check(f"{what} is taken", s == 200, (s, body))
    for _ in range(15):
        db.execute("UPDATE jobs SET next_try_at = '2020-01-01T00:00:00.000+00:00'")
        http_("/cdn-cgi/local/scheduled")
        if not one("SELECT 1 FROM jobs WHERE kind LIKE 'social%'"):
            break
run()
check("and come, of that site only", "Third old" in [p["title"] for p in posts()] and "Before" not in [p["title"] for p in posts()], [p["title"] for p in posts()])
s, body, _ = http_(PAGE + "disconnect/", {"id": B}, owner)
same("one can be disconnected", (s, [r["id"] for r in db.execute("SELECT id FROM accounts")]), (200, [A]))
check("what was copied stays", "Third new" in [p["title"] for p in posts("deleted = 0")])
check("and nothing of it is left to do", not one("SELECT 1 FROM collector_states WHERE name LIKE ?", f"rss:{B}%"))

# --- This site's own feed
db.execute("DELETE FROM posts")
db.execute("INSERT INTO posts (kind, title, slug, content, source, published_on) VALUES ('article', 'Mine', 'mine', '[here](/page/x/) and ![](/media/a.png)', 'manual', ?)", (when(5).isoformat(timespec="milliseconds"),))
feed = http_("/blog/feed/")[1]
text = html.unescape(re.search(r"<content:encoded>(.*?)</content:encoded>", feed, re.S)[1])
check("links say which site they are on", f'href="{BASE}/page/x/"' in text and f'src="{BASE}/media/a.png"' in text, text)
check("the text is all there is", "View on site" not in feed and "<source" not in feed, feed)
done()
