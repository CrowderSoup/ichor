#!/usr/bin/env python3
"""Check the reader: finding feeds, what an edition has in it, saying something back, and that nothing of theirs can run here.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_reader.py [http://localhost:8787]
"""
import html
import json
import re
import struct
import urllib.parse
from datetime import datetime, timedelta, timezone

from checks import check, cron, db, done, http_, one, pages, png, sites, until

SAME = {"Sec-Fetch-Site": "same-origin"}
READER = "/admin/reader/"
FOLLOWING = READER + "following/"
db.execute("PRAGMA foreign_keys = ON")
for table in ("jobs", "feeds"):
    db.execute(f"DELETE FROM {table}")
db.execute("UPDATE reader SET days = 'daily', minute = 360, read_at = NULL")
db.execute("UPDATE site SET site_url = 'https://blog.example', sends_webmentions = 0")
db.execute("DELETE FROM posts WHERE kind IN ('like', 'reply', 'repost', 'bookmark')")
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}
NOW = datetime.now(timezone.utc)


def get(path, expect=200):
    s, body, headers = http_(path, headers=owner)
    check(f"{path} answers {expect}", s == expect, (s, body[-1500:]))
    return body


def act(path, expect=200, /, **fields):
    s, body, _ = http_(READER + path, fields, {**owner, "Accept": "application/json"})
    check(f"{path} {fields} answers {expect}", s == expect, (s, body[:800]))
    return json.loads(body)


def text(page):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", page.split("<main", 1)[1].split("</main>")[0])))


def rfc(at):
    return at.strftime("%a, %d %b %Y %H:%M:%S +0000")


def entry(uid):
    return one("SELECT * FROM entries WHERE uid = ?", uid)


# The edition that is out now covers a day. Everything pretend is written inside it.
db.execute("UPDATE site SET clock_changes = '[[0, 0]]'")
OUT = NOW.replace(hour=6, minute=0, second=0, microsecond=0)
if OUT > NOW:
    OUT -= timedelta(days=1)
IN = OUT - timedelta(hours=5)
WORDS = " ".join(["word"] * 240)


def rss(*items, title="A Site"):
    return f'<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>{title}</title><link>https://ann.example/</link>{"".join(items)}</channel></rss>'


def item(uid, title, body, at=IN, more=""):
    return f"<item><guid>{uid}</guid><link>https://ann.example/{uid}</link><title>{title}</title><pubDate>{rfc(at)}</pubDate><content:encoded><![CDATA[{body}]]></content:encoded>{more}</item>"


# --- Who gets in, and the first time
for path in (READER, FOLLOWING, READER + "kept/", READER + "following.opml"):
    check(f"{path} needs the owner", "/admin/login/" in http_(path)[2].get("Location", ""))
check("nor can other sites send its forms", http_(READER + "follow/", {"address": "x.example"}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
check("with nobody known it says what it is", "It ends." in text(get(READER)))
for kind, field, url in [("like", "like_of", "https://www.ann.example/1")] * 3 + [("reply", "in_reply_to", "https://bob.example/2"), ("like", "like_of", "https://social.example/@eve/3")] + [("like", "like_of", "https://bsky.app/profile/x")] * 5:
    db.execute(f"INSERT INTO posts (slug, title, kind, content, {field}, published_on, went_live_at, source) VALUES (lower(hex(randomblob(6))), '', ?, '', ?, '2026-01-01T00:00:00.000+00:00', '2026-01-01T00:00:00.000+00:00', 'manual')", (kind, url))
db.execute("INSERT OR REPLACE INTO link_targets (url, data) VALUES ('https://www.ann.example/1', '{\"author_name\":\"Ann Other\"}')")
page = get(READER)
check("it offers the sites that were answered", re.findall(r'name="site" value="([^"]*)"( checked)?', page) == [("ann.example", " checked"), ("bob.example", "")], page[-3000:])
check("by name, and with what was said", "Ann Other ann.example · 3 likes" in text(page), text(page))

# --- Finding feeds
PICTURE = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 1200, 700) + b"\0" * 40
pages["/ann.example/wide.png"] = PICTURE
pages["/ann.example/"] = '<title>Ann | Home</title><link rel="alternate" type="application/rss+xml" title="Everything" href="/feed"><link rel="alternate" type="application/rss+xml" title="Comments" href="/c"><link rel="alternate" type="application/atom+xml" title="Notes" href="/notes"><a class="h-card" href="/"><img class="u-photo" src="/me.png" alt="Ann Other"></a>'
BAD = """<p onclick="x()">Hi <a href="javascript:alert(1)">a</a><a href="/rel">b</a></p><script>alert(2)</script><img src=x onerror=alert(3)><style>body{}</style><iframe src="https://video.example/1"></iframe>
<form action="/admin/"><input name=a></form><svg onload=alert(4)></svg><p style="position:fixed">c&lt;script&gt;d</p><a href="data:text/html,x">e</a><img src="https://t.example/p.gif" width=1 height=1></div></article>"""
pages["/ann.example/feed"] = rss(
    item("long", "A long one", f'<p><img src="/wide.png" alt="w"></p><p>{WORDS}</p>'),
    item("bad", "Bad &lt;b&gt;title&lt;/b&gt;", BAD),
    item("same", "Only a note, whose title…", "<p>Only a note, whose title is its text.</p>"),
    item("played", "", '<p>🎮 Played <em>Hades</em>.</p>'),
    item("old", "Old", "<p>From before.</p>", OUT - timedelta(days=3)),
    item("older", "Older", "<p>From long before.</p>", OUT - timedelta(days=200)),
    item("early", "Early", "<p>Today, after it came out.</p>", NOW + timedelta(minutes=5)),
)
said = act("follow/", address="ann.example")["text"]
check("following says who it is, and that there are more feeds", said == "Following Ann Other. The site has 2 feeds. This is Everything, and you can pick another below.", said)
check("nobody is followed twice", "already follow" in act("follow/", 400, address="https://ann.example/feed")["text"])
check("nonsense isn't followed", "isn't the address" in act("follow/", 400, address="not a site")["text"])
check("nor what has no feed", "no feed" in act("follow/", 400, address=(pages.update({"/none.example/": "<p>Hello"}) or "none.example"))["text"])
check("nor what isn't there", "404" in act("follow/", 400, address="gone.example")["text"])
until("its posts are read", "SELECT COUNT(*) AS n FROM entries", want={"n": 6})
until("and the feed is noted as well", "SELECT last_error, tries FROM feeds", want={"last_error": "", "tries": 0})
until("a picture is measured", "SELECT width, height FROM entries WHERE uid = 'long'", want={"width": 1200, "height": 700})
check("shapes", {r["uid"]: r["shape"] for r in db.execute("SELECT uid, shape FROM entries")} == {"long": "long", "bad": "note", "same": "note", "played": "passing", "old": "note", "early": "note"}, [dict(r) for r in db.execute("SELECT uid, shape FROM entries")])

# --- What is theirs stays harmless
bad = entry("bad")["html"]
check("only known tags are left", set(re.findall(r"<(\w+)", bad)) <= {"p", "a", "img", "br"}, bad)
for what in ("onclick", "onerror", "onload", "javascript:", "data:", "style", "alert(2)", "alert(4)", "action"):
    check(f"no {what}", what not in bad, bad)
check("words that look like a tag are words", "c&lt;script&gt;d" in bad, bad)
check("links lead there", 'href="https://ann.example/rel"' in bad and "https://video.example/1" in bad, bad)
check("pictures don't say where they are looked at, and dots that count are gone", all('referrerpolicy="no-referrer"' in x for x in re.findall("<img[^>]*>", bad)) and "p.gif" not in bad, bad)
check("a title is only words", entry("bad")["title"] == "Bad title", entry("bad")["title"])

# --- An edition
page = get(READER)
seen = text(page)
check("the long read leads, big", 'rd-first rd-wide' in page and "A long one" in seen)
check("a title that repeats the text is gone", seen.count("Only a note") == 1, seen)
check("what someone did is one line", "Ann played Hades." in seen, seen)
check("what came later waits, and isn't hinted at", "Today, after it came out" not in page and "Early" not in seen)
check("and older posts are in older editions", "From before" not in page and "From before." in get(f"{READER}{(OUT - timedelta(days=3)).date() + timedelta(days=(OUT - timedelta(days=3)) .hour > 6)}/"))
check("it counts posts and people", "4 posts from 1 person" in seen, seen[:600])
check("and it ends", re.search(r"That's \w+day\. \w+day's edition is out at 6:00 AM\.", seen), seen[-900:])
check("no edition from the future", http_(f"{READER}{(OUT + timedelta(days=1)).date()}/", headers=owner)[0] == 404)
check("Today has it", f"{OUT.strftime('%A')}'s edition" in text(get("/admin/")) and "A long one" in text(get("/admin/")))
check("on a phone it has a place in the bar", re.findall(r"(Inbox|Reader|Content|More)", page.split('class="wb-tabbar"')[1].split("</nav>")[0]) == ["Inbox", "Reader", "More"])

for n, why in ((1, "doesn't say when it posts"), (0, "nothing new in 90 days")):
    db.execute("INSERT INTO feeds (id, address, name, added_at, fetched_at) VALUES (?, ?, 'Undated', '2026-01-01', '2026-01-01')", (900 + n, f"https://undated{n}.example/"))
    if n:
        db.execute("INSERT INTO entries (feed_id, uid, url, shape, out_at) VALUES (901, 'x', 'https://undated1.example/x', 'note', '2099-01-01')")
    check("a feed without dates isn't a quiet one", f"undated{n}.example · {why}" in text(get(FOLLOWING)) or why in text(get(FOLLOWING)), text(get(FOLLOWING)))
db.execute("DELETE FROM feeds WHERE id >= 900")

# --- A feed that changes
db.execute("UPDATE feeds SET next_try_at = '2020-01-01'")
pages["/ann.example/feed"] = rss(
    item("bad", "Bad", "<p>Changed after it was out.</p>"), item("early", "Early", "<p>Changed before it is out.</p>", NOW + timedelta(minutes=5)), item("late", "Late", "<p>Written during the last edition, seen now.</p>"), item("renamed", "Renamed", "<p>Ancient.</p>", OUT - timedelta(days=20))
)
cron()
until("what is new is taken in", "SELECT COUNT(*) AS n FROM entries", want={"n": 8})
check("an edition that is out doesn't change", "Changed" not in entry("bad")["html"])
check("one that isn't does", "Changed" in entry("early")["html"])
check("what is seen late goes in the next one", entry("late")["out_at"] > OUT.isoformat())
check("but what is old isn't news", entry("renamed")["out_at"] < OUT.isoformat())
asked = []


def quiet(method, path, query, form, headers):
    asked.append(headers.get("If-None-Match"))
    return 304 if headers.get("If-None-Match") else 200, {"version": "https://jsonfeed.org/version/1.1", "title": "Q", "authors": [{"name": "Quinn"}], "items": [{"id": 7, "url": "https://quiet.example/7", "content_text": "One\n\nTwo <3", "date_published": IN.isoformat()}]}, {"ETag": '"v1"'}


sites["quiet.example"] = quiet
check("a feed's own address will do", act("follow/", address="https://quiet.example/feed.json")["text"].startswith("Following Quinn."))
until("JSON feeds are read", "SELECT html FROM entries WHERE uid = '7'", want={"html": "<p>One</p><p>Two &lt;3</p>"})
db.execute("UPDATE feeds SET next_try_at = '2020-01-01' WHERE name = 'Quinn'")
asked.clear()
cron()
until("one that didn't change is only asked", "SELECT tries, last_error FROM feeds WHERE name = 'Quinn'", want={"tries": 0, "last_error": ""})
check("with what it said last time", asked == ['"v1"'], asked)

# --- Sites without a feed, and feeds with half a text
pages["/rob.example/"] = f'<title>Rob</title><div class="h-feed"><div class="h-entry"><a class="u-url" href="/1"><time class="dt-published" datetime="{IN.isoformat()}">x</time></a><div class="e-content"><p>Marked up.</p></div></div><div class="h-entry"><a class="u-url p-name" href="/2">With a page</a><time class="dt-published" datetime="{IN.isoformat()}">x</time></div></div>'
pages["/rob.example/2"] = f'<article class="h-entry"><h1 class="p-name">With a page</h1><div class="e-content"><h1>With a page</h1><p>{WORDS}</p></div></article>'
check("a page that marks up its posts is read", "its page is read instead" in act("follow/", address="https://rob.example")["text"])
row = until("the rest of a text comes from its page", "SELECT words, shape, html FROM entries WHERE url = 'https://rob.example/2'", want={"words": 240, "shape": "long"})
check("without its title again", "With a page" not in row["html"], row["html"][:200])

# --- Failing
db.execute("UPDATE feeds SET next_try_at = '2020-01-01', tries = 2, digest = '' WHERE name = 'Ann Other'")
pages["/ann.example/feed"] = "<html><p>Moved!</p>"
cron()
until("a feed that breaks says so", "SELECT last_error, tries FROM feeds WHERE name = 'Ann Other'", want={"last_error": "what it sent is no feed", "tries": 3})
check("and waits longer each time", one("SELECT next_try_at > strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '+3 hours') AS later FROM feeds WHERE name = 'Ann Other'")["later"] == 1)
check("Following shows it", "Not answering: what it sent is no feed" in text(get(FOLLOWING)))

# --- Saying something back
LONG = entry("long")["id"]
answer = act(f"posts/{LONG}/like/", on="1")
like = one("SELECT slug, like_of, content, deleted, published_on FROM posts WHERE like_of = 'https://ann.example/long'")
check("a like is a post", like and like["published_on"] and like["content"] == "Liked A long one", like)
check("and only one", act(f"posts/{LONG}/like/", on="1") and one("SELECT COUNT(*) AS n FROM posts WHERE like_of = 'https://ann.example/long'")["n"] == 1)
check("the page knows", 'data-do="like" aria-pressed="true"' in get(READER))
check("it can be taken back", http_(answer["undo"]["url"], answer["undo"]["fields"], {**owner, "Accept": "application/json"})[0] == 200 and one("SELECT deleted FROM posts WHERE slug = ?", like["slug"])["deleted"] == 1)
act(f"posts/{LONG}/like/", on="1")
check("and given again, as the same post", one("SELECT COUNT(*) AS n, SUM(deleted) AS gone FROM posts WHERE like_of = 'https://ann.example/long'") == {"n": 1, "gone": 0})
for kind, field in (("repost", "repost_of"), ("bookmark", "bookmark_of")):
    act(f"posts/{LONG}/{kind}/", on="1")
    check(f"a {kind} is a post", one(f"SELECT COUNT(*) AS n FROM posts WHERE kind = '{kind}' AND {field} = 'https://ann.example/long' AND deleted = 0")["n"] == 1)
act(f"posts/{LONG}/reply/", 400, content="  ")
answer = act(f"posts/{LONG}/reply/", content="> a word\r\n\r\nYes!")
reply = one("SELECT slug, content FROM posts WHERE in_reply_to = 'https://ann.example/long'")
check("a reply is a post", reply["content"] == "> a word\n\nYes!", reply)
check("the same words twice are one reply", act(f"posts/{LONG}/reply/", content="> a word\r\n\r\nYes!")["undo"]["fields"]["slug"] == reply["slug"])
check("and shows under theirs", "You replied > a word Yes!" in text(get(READER)))
other = one("SELECT slug FROM posts WHERE kind = 'reply' AND in_reply_to = 'https://bob.example/2'")["slug"]
act(f"posts/{LONG}/reply/", on="0", slug=other)
check("undoing a reply can't take another post", one("SELECT deleted FROM posts WHERE slug = ?", other)["deleted"] == 0)
act(f"posts/{LONG}/reply/", **answer["undo"]["fields"])
check("only its own", one("SELECT deleted FROM posts WHERE slug = ?", reply["slug"])["deleted"] == 1)
page = get("/admin/posts/new/?" + urllib.parse.urlencode({"kind": "reply", "about": "https://ann.example/long", "text": "Half a <thought"}))
check("the full editor takes over what was typed", "Half a &lt;thought" in page and 'value="https://ann.example/long"' in page)

# --- Keeping
act(f"posts/{LONG}/keep/", on="1")
check("a kept post is on its own page", "A long one" in text(get(READER + "kept/")))
check("and nowhere else", one("SELECT COUNT(*) AS n FROM posts WHERE bookmark_of LIKE '%kept%'")["n"] == 0)
ann = one("SELECT id FROM feeds WHERE name = 'Ann Other'")["id"]

# --- Places, names and lists
act(f"sites/{ann}/", level="front")
check("someone up front comes first", text(get(READER)).index("A long one") < text(get(READER)).index("With a page"))
answer = act(f"sites/{ann}/", less="1")
check("see less moves one step down", one("SELECT level FROM feeds WHERE id = ?", ann)["level"] == "edition" and answer["undo"]["fields"] == {"level": "front"}, answer)
act(f"sites/{ann}/", less="1")
check("and then to one line each", get(READER).count('class="rd-item rd-long') == 1 and "Ann A long one" in text(get(READER)), text(get(READER))[-900:])
act(f"sites/{ann}/", 400, level="nowhere")
act(f"sites/{ann}/", 400, feed="https://evil.example/feed")
act(f"sites/{ann}/", name="Annie")
check("a name can be chosen", one("SELECT name, is_named FROM feeds WHERE id = ?", ann) == {"name": "Annie", "is_named": 1})
pages["/ann.example/notes"] = rss(item("n1", "", "<p>From the other feed.</p>"))
act(f"sites/{ann}/", feed="https://ann.example/notes")
until("another feed can be picked", "SELECT COUNT(*) AS n FROM entries WHERE uid = 'n1'", want={"n": 1})
act(f"sites/{ann}/", level="paused")
check("paused is left out", "A long one" not in text(get(READER)))
opml = get(READER + "following.opml")
check("the list goes out as OPML", 'text="Paused"' in opml and 'xmlUrl="https://ann.example/notes"' in opml and opml.count("<outline type") == 3, opml)
answer = act(f"sites/{ann}/", level="gone")
check("what was kept stays", "Annie" not in text(get(FOLLOWING)) and "A long one" in text(get(READER + "kept/")))
db.execute("DELETE FROM feeds WHERE id <> ?", (ann,))
mark = "XX"
body = f'--{mark}\r\nContent-Disposition: form-data; name="list"; filename="a.opml"\r\nContent-Type: text/xml\r\n\r\n{opml}\r\n--{mark}--\r\n'.encode()
s, answer, _ = http_(READER + "import/", body, {**owner, "Accept": "application/json", "Content-Type": f"multipart/form-data; boundary={mark}"})
check("and comes back in", s == 200 and "3 more sites" in answer, answer)
check("with their places", {r["name"]: r["level"] for r in db.execute("SELECT name, level FROM feeds")} == {"Annie": "paused", "Quinn": "edition", "Rob": "edition"}, [dict(r) for r in db.execute("SELECT name, level FROM feeds")])
until("and their posts", "SELECT COUNT(*) AS n FROM entries e JOIN feeds f ON f.id = e.feed_id WHERE f.name <> 'Annie'", want={"n": 3})

# --- When it comes out
answer = act("timetable/", days="sundays", minute="1140")
check("the timetable can change", answer["text"] == "The next edition is out on Sunday at 7:00 PM.", answer)
check("then a day without one has none", http_(f"{READER}{(OUT - timedelta(days=(OUT.weekday() + 1) % 7 or 7) + timedelta(days=-1)).date()}/", headers=owner)[0] == 404)
check("and the page says when the next is", "Next Sunday at 7:00 PM" in text(get(READER)))
act("timetable/", 400, days="never", minute="1")
act("timetable/", days="daily", minute="360")

# --- Away for a while
db.execute("UPDATE reader SET read_at = strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-9 days')")
page = get(READER)
check("after some days there is a summary", "Welcome back" in page and "You don't have to read them." in text(page), text(page)[:500])
rob = one("SELECT id FROM feeds WHERE name = 'Rob'")["id"]
since = re.search(rf"/admin/reader/from/{rob}/\?since=[\d-]+", page)
check("with a page for each person", since and "Marked up." in text(get(since[0])), text(page))
ahead = http_(READER, headers={**owner, "X-Ichor-Ahead": "1"})[1]
check("the app saves the edition itself, and nobody has read it", "Welcome back" not in ahead and "data-day-url" in ahead)
check("it stays until an edition is opened", "Welcome back" in get(READER))
get(re.search(r'href="(/admin/reader/\d{4}-\d\d-\d\d/)">Start', page)[1])
check("and then it's gone", "Welcome back" not in get(READER))

# --- Forgetting
db.execute("UPDATE entries SET out_at = '2026-01-01T00:00:00.000+00:00', published_at = iif(uid = '7', NULL, published_at), kept_at = iif(uid = 'long', kept_at, NULL)")
db.execute("UPDATE feeds SET next_try_at = NULL")
for _ in range(3):
    cron()
until("old posts go", "SELECT COUNT(*) AS n FROM entries", want={"n": 2})
check("but not what was kept, nor the name of one without a date", [r["uid"] for r in db.execute("SELECT uid FROM entries ORDER BY uid")] == ["7", "long"] and entry("7")["html"] == "")
db.execute("DELETE FROM feeds")
done()
