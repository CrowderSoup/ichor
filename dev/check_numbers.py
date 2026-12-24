#!/usr/bin/env python3
"""Check visits: which are noted down, what the Numbers page says, and pages that are missing.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_numbers.py [http://localhost:8787]
"""
import html
import json
import re
import time
import urllib.parse
from datetime import datetime, timedelta, timezone

from checks import BASE, check, db, done, http_, one, until

SAME = {"Sec-Fetch-Site": "same-origin"}
NUMBERS = "/admin/numbers/"
PERSON = {"Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "User-Agent": "Mozilla/5.0 (X11; Linux) Firefox/140"}
db.execute("PRAGMA foreign_keys = ON")
for table in ("jobs", "visits", "redirects"):
    db.execute(f"DELETE FROM {table}")
db.execute("UPDATE site SET site_url = 'https://blog.example'")
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}
LIVE = [dict(r) for r in db.execute("SELECT slug, title FROM posts WHERE deleted = 0 AND published_on < '2026-12-23' AND title <> '' AND project_id IS NULL ORDER BY id LIMIT 2")]
SOUP, SOUP_TITLE = f"/blog/post/{LIVE[0]['slug']}/", LIVE[0]["title"]


def same(what, found, wanted):
    check(what, found == wanted, f"{found!r}\nis not\n{wanted!r}")


def visit(path="/", *, days=0, times=1, visitor="", status=200, bot=0, referrer="", country=""):
    at = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(timespec="milliseconds")
    for n in range(times):
        db.execute("INSERT INTO visits (path, referrer, visitor, country, status, is_bot, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (path, referrer, visitor or f"v{n}", country, status, bot, at))


def get(path, expect=200):
    s, body, headers = http_(path, headers=owner)
    check(f"{path} answers", s == expect, (s, body[-1500:]))
    return html.unescape(body)


def bars(page, title):
    part = page[page.index(f"<h2>{title}</h2>"):].split("</section>")[0]
    return [(a, int(b.replace(",", ""))) for a, b in re.findall(r"<span[^>]*>([^<]*)</span><span class=\"wb-mono\">([\d,]+)</span>", part)]


def total(page):
    return re.search(r"<h2>([\d,]+) page view(s?)</h2>", page).groups()


# --- What is noted down
def go(path, who=PERSON, **headers):
    return http_(path, None, {**who, **headers})


check("they need the owner", "/admin/login/" in http_(NUMBERS)[2].get("Location", ""))
check("nobody can note a visit from outside", http_("/_ichor/visit", b'{"path": "/x/"}')[0] == 404)
db.execute("INSERT INTO redirects (from_path, to_path, permanent) VALUES ('/moved/', '/', 1)")
for path in ("/healthz", "/static/css/print.css", "/admin/login/", "/mcp", "/moved/", "/media/none.png"):
    go(path)
go("/", **{"Sec-Purpose": "prefetch;prerender"})
s, _, h = go(SOUP, Referer="https://t.co/abc", **{"CF-Connecting-IP": "203.0.113.9"})
check("a page is there", s == 200 and not any(k.lower().startswith("x-ichor") for k in h), dict(h))
row = until("a visit is noted", "SELECT * FROM visits", want={"path": SOUP})
same("with what is known of it", (row["referrer"], row["status"], row["is_bot"]), ("https://t.co/abc", 200, 0))
check("and not where they came from", len(row["visitor"]) == 16 and "203.0.113.9" not in json.dumps(row) and "Firefox" not in json.dumps(row), row)
time.sleep(1)
same("nothing else was", one("SELECT COUNT(*) AS n FROM visits")["n"], 1)
go("/caf%C3%A9/")
until("a page that isn't there is noted too, as it reads", "SELECT path, status FROM visits ORDER BY id DESC", want={"path": "/café/", "status": 404})
# A theme preview isn't a visit.
location = http_("/admin/site/themes/", headers=owner)[1]
link = html.unescape(re.search(r'href="([^"]*theme_preview=[^"]*)"', location).group(1))
s, body, h = go(link.replace(BASE, ""))
check("a preview is there", s == 200 and "noindex" in h.get("X-Robots-Tag", "") and "X-Ichor-Uncounted" not in h, dict(h))
time.sleep(1)
same("and isn't counted", one("SELECT COUNT(*) AS n FROM visits")["n"], 2)

# --- Numbers
db.execute("DELETE FROM visits")
page = get(NUMBERS)
check("nothing yet", total(page) == ("0", "s") and page.count("Nothing yet.") == 3, page[-3000:])
visit(SOUP, times=2, country="US")
visit(SOUP.rstrip("/"), referrer="https://t.co/abc", country="NL")
visit("/", referrer=f"{BASE}/blog/")
visit("/", referrer="https://www.blog.example/x", status=None)
visit("/page/gone/", status=404)
visit("/", bot=1, times=2)
for path in ("/blog/feed/", "/robots.txt", SOUP + "comment/", "/indieauth/login", "/admin/", "/collect/x", "/blog/tags/suggest/"):
    visit(path)
page = get(NUMBERS)
same("it counts pages that people read", total(page), ("5", "s"))
check("and says how many were bots", "2 visits left out" in page)
same("what they read", bars(page, "What they read"), [(SOUP_TITLE, 3), ("Home", 2)])
same("how they found it", bars(page, "How they found it"), [("Directly", 2), ("X", 1)])
same("where they are", bars(page, "Where they are"), [("US", 2), ("NL", 1)])
check("no comparison yet, and no day stands out", "wb-pill" not in page.split("wb-bars")[0].split("page views")[1] and "stands out" not in page)

db.execute("DELETE FROM visits")
for referrer in ("https://www.google.com/search?q=x", "www.google.com", "https://duckduckgo.com/", "http://[bad", "https://news.example.com/a", "https://NEWS.example.com?x"):
    visit(referrer=referrer)
same("sites have names", bars(get(NUMBERS), "How they found it"), [("Search", 3), ("news.example.com", 2)])

db.execute("DELETE FROM visits")
visit(times=3)
visit(days=10, times=2)
check("the days before have to be kept to compare", "up " not in get(NUMBERS + "?days=7").split("wb-bars")[0].split("page view")[1])
visit(days=20)
check("then it compares", "up 50%" in get(NUMBERS + "?days=7"))
db.execute("DELETE FROM visits WHERE started_at > ?", ((datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),))
visit()
check("downwards too", "down 50%" in get(NUMBERS + "?days=7") and total(get(NUMBERS + "?days=7")) == ("1", ""))


def choices(page):
    return re.findall(r'class="wb-chip" href="\?days=(\d+)"( aria-current="page")?>([^<]+)</a>', page)


same("the longest choice is what is kept", [c[2] for c in choices(get(NUMBERS))], ["7 days", "30 days", "90 days"])
same("a month to begin with", [c[0] for c in choices(get(NUMBERS + "?days=nonsense")) if c[1]], ["30"])
db.execute("UPDATE site SET analytics_retention_days = 0")
page = get(NUMBERS + "?days=365")
same("or a year", ([c[2] for c in choices(page)], len(re.findall(r'<i[^>]*style="height', page))), (["7 days", "30 days", "Year"], 53))
db.execute("UPDATE site SET analytics_retention_days = 5")
same("or less", [c[2] for c in choices(get(NUMBERS))], ["5 days"])
db.execute("UPDATE site SET analytics_retention_days = 90")
db.execute("DELETE FROM visits")
visit("/", days=3, times=25)
visit("/", times=1200)
page = get(NUMBERS)
check("a day that stands out", "stands out with 1,200, mostly “Home”" in page and total(page) == ("1,225", "s") and page.count("wb-top-bar") == 1, page[:4000])

# Days are the site's, not UTC's.
db.execute("DELETE FROM visits")
clock = json.loads(one("SELECT clock_changes FROM site")["clock_changes"])
offset = [m for at, m in clock if at < time.time()][-1] if clock else 0
local = datetime.now(timezone.utc) + timedelta(minutes=offset)
midnight = datetime(local.year, local.month, local.day, tzinfo=timezone.utc) - timedelta(minutes=offset)
visit("/")
db.execute("UPDATE visits SET started_at = ?", ((midnight - timedelta(days=6)).isoformat(timespec="milliseconds"),))
same("a week begins at midnight here", total(get(NUMBERS + "?days=7"))[0], "1")
db.execute("UPDATE visits SET started_at = ?", ((midnight - timedelta(days=6, seconds=1)).isoformat(timespec="milliseconds"),))
same("and not a second before", total(get(NUMBERS + "?days=7"))[0], "0")

# --- Today, posts and what is broken
db.execute("DELETE FROM visits")
check("no visitors, no word of them", "visitor" not in re.search(r"<header.*?</header>", get("/admin/"), re.S).group())
visit(times=3)
visit(visitor="v1", times=2)
visit(bot=1, visitor="b")
check("visitors are counted once", "3 visitors today" in get("/admin/"))
visit(SOUP, times=4)
check("posts show how often they were read", re.search(r'<td class="wb-mono wb-wide-only">4</td>', get("/admin/posts/?q=" + urllib.parse.quote(SOUP_TITLE))))
visit("/blog/feed/", status=500, times=2)
visit("/old/", days=3, status=500)
page = get("/admin/connections/")
check("a page that crashed is a problem", "/blog/feed/</a> crashed" in page and "/old/</a> crashed" not in page, page[-4000:])

# --- Bots
def seen(who, address="", path="/"):
    db.execute("DELETE FROM visits")
    go(path, who=who, **({"CF-Connecting-IP": address} if address else {}))
    for _ in range(40):
        time.sleep(0.1)
        if row := one("SELECT is_bot FROM visits"):
            return "bot" if row["is_bot"] else "person"


same("a page that a browser opened", seen(PERSON), "person")
same("one that only calls itself a browser", seen({"User-Agent": PERSON["User-Agent"]}), "bot")
same("one without a name", seen({"User-Agent": ""}), "bot")
same("a script on a page", seen({**PERSON, "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty"}), "bot")
same("a page inside another", seen({**PERSON, "Sec-Fetch-Dest": "iframe"}), "bot")
# Nobody reads this fast, and the first few pages weren't read either.
seen(PERSON, "203.0.113.50")
visitor = one("SELECT visitor FROM visits")["visitor"]
visit(visitor=visitor, times=28)
visit(visitor=visitor, days=1)
visit(visitor="another", times=40)
people = "SELECT COUNT(*) AS n, SUM(is_bot) AS bots FROM visits"
go("/", **{"CF-Connecting-IP": "203.0.113.50"})
until("thirty in a minute can be a person", people, want={"n": 71, "bots": 0})
go("/", **{"CF-Connecting-IP": "203.0.113.50"})
until("more can't, and only that minute of theirs is left out", people, want={"n": 72, "bots": 31})
go("/")
until("nobody else is", people, want={"n": 73, "bots": 31})
check("there is no page for it any more", http_(NUMBERS + "bots/", headers=owner)[0] == 404)

# --- Pages that aren't there
db.execute("DELETE FROM visits")
slug = LIVE[0]["slug"]
near = slug[:-1] + ("x" if slug[-1] != "x" else "y")
visit(f"/2019/05/{slug}.html", status=404, times=4)
visit(f"/posts/{near}/", status=404, times=3)
visit("/feed.xml", status=404, times=2)
visit("/blog/something-else-entirely/", status=404, times=2, days=1)
visit("/wp-login.php", status=404, times=9)
visit("/blog/one-person/", status=404, times=5, visitor="same")
visit(f"/articles/{slug}", status=404, times=9, bot=1)
page = get("/admin/site/")
part = page[page.index('id="redirects"'):page.index('id="advanced"')]
found = re.findall(r"<h3>([^<]*)</h3><p class=\"wb-mono\">(\d+) people", part)
same("what people didn't find", found, [(f"/2019/05/{slug}.html", "4"), (f"/posts/{near}/", "3"), ("/feed.xml", "2"), ("/blog/something-else-entirely/", "2")] if found[2][0] == "/feed.xml" else [(f"/2019/05/{slug}.html", "4"), (f"/posts/{near}/", "3"), ("/blog/something-else-entirely/", "2"), ("/feed.xml", "2")])
same("where it went", re.findall(r'name="to_path" value="([^"]*)"', part), [SOUP, SOUP, "/blog/feed/"])
db.execute("INSERT INTO redirects (from_path, to_path, permanent) VALUES ('/feed.xml', '/blog/feed/', 1)")
check("not once it leads somewhere", "/feed.xml</h3>" not in get("/admin/site/") and "something-else-entirely" in get("/admin/site/redirects/"))

# --- They don't stay forever
db.execute("DELETE FROM visits")
visit(days=91, times=4)
visit(days=89)
db.execute("UPDATE site SET analytics_retention_days = 0")
http_("/cdn-cgi/local/scheduled")
same("unless they should", one("SELECT COUNT(*) AS n FROM visits")["n"], 5)
db.execute("UPDATE site SET analytics_retention_days = 90")
http_("/cdn-cgi/local/scheduled")
until("old ones are deleted", "SELECT COUNT(*) AS n FROM visits", want={"n": 1})
done()
