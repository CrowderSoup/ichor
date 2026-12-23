#!/usr/bin/env python3
"""Check visits: which are noted down, what the Numbers and Bots pages say, and pages that are missing.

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
BOTS = NUMBERS + "bots/"
PERSON = "Mozilla/5.0 (X11; Linux) Firefox/140"
db.execute("PRAGMA foreign_keys = ON")
for table in ("jobs", "visits", "redirects"):
    db.execute(f"DELETE FROM {table}")
db.execute("DELETE FROM agents WHERE name <> 'ichor-checks'")
db.execute("UPDATE site SET site_url = 'https://blog.example', bot_rule = '', filters_bots = 0")
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}
LIVE = [dict(r) for r in db.execute("SELECT slug, title FROM posts WHERE deleted = 0 AND published_on < '2026-12-23' AND title <> '' AND project_id IS NULL ORDER BY id LIMIT 2")]
SOUP, SOUP_TITLE = f"/blog/post/{LIVE[0]['slug']}/", LIVE[0]["title"]


def same(what, found, wanted):
    check(what, found == wanted, f"{found!r}\nis not\n{wanted!r}")


def agent(name):
    db.execute("INSERT OR IGNORE INTO agents (name) VALUES (?)", (name,))
    return one("SELECT id FROM agents WHERE name = ?", name)["id"]


def visit(path="/", *, days=0, times=1, who=PERSON, visitor="", status=200, bot=0, referrer="", country=""):
    at = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(timespec="milliseconds")
    for n in range(times):
        db.execute("INSERT INTO visits (path, referrer, agent_id, visitor, country, status, is_bot, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (path, referrer, agent(who), visitor or f"v{n}", country, status, bot, at))


def get(path, expect=200):
    s, body, headers = http_(path, headers=owner)
    check(f"{path} answers", s == expect, (s, body[-1500:]))
    return html.unescape(body)


def bars(page, title):
    part = page[page.index(f"<h2>{title}</h2>"):].split("</section>")[0]
    return [(a, int(b.replace(",", ""))) for a, b in re.findall(r"<span[^>]*>([^<]*)</span><span class=\"wb-mono\">([\d,]+)</span>", part)]


def total(page):
    return re.search(r"<h2>([\d,]+) page view(s?)</h2>", page).groups()


def act(expect=200, /, **fields):
    s, body, _ = http_(BOTS + "change/", [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])], {**owner, "Accept": "application/json"})
    check(f"{fields} answers {expect}", s == expect, (s, body[:800]))
    return json.loads(body)["text"]


def names(**query):
    return re.findall(r'name="user_agent" value="([^"]*)"', get(BOTS + "?" + urllib.parse.urlencode(query)))


# --- What is noted down
def go(path, who=PERSON, method=None, form=None, **headers):
    return http_(path, form, {"User-Agent": who, **headers}, method)


for path in (NUMBERS, BOTS, BOTS + "ignored.txt"):
    check(f"{path} needs the owner", "/admin/login/" in http_(path)[2].get("Location", ""))
check("nor can others change it", http_(BOTS + "change/", {"action": "ignore"}, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
check("nobody can note a visit from outside", http_("/_ichor/visit", b'{"path": "/x/"}')[0] == 404)
db.execute("INSERT INTO redirects (from_path, to_path, permanent) VALUES ('/moved/', '/', 1)")
for path in ("/healthz", "/static/css/print.css", "/admin/login/", "/mcp", "/moved/", "/media/none.png"):
    go(path)
go("/", who="ichor-checks")
s, _, h = go(SOUP, Referer="https://t.co/abc", **{"CF-Connecting-IP": "203.0.113.9"})
check("a page is there", s == 200 and not any(k.lower().startswith("x-ichor") for k in h), dict(h))
row = until("a visit is noted", "SELECT v.*, a.name FROM visits v JOIN agents a ON a.id = v.agent_id", want={"path": SOUP})
same("with what is known of it", (row["referrer"], row["name"], row["status"], row["is_bot"]), ("https://t.co/abc", PERSON, 200, 0))
check("and not where they came from", len(row["visitor"]) == 16 and "203.0.113.9" not in json.dumps(row), row)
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
check("and says how many were bots", "2 requests filtered out" in page)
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
db.execute("DELETE FROM visits")
check("there is a rule to begin with", "gptbot" in get(BOTS))


def rule(**fields):
    s, body, h = http_(BOTS, fields, owner)
    return s, html.unescape(body)


s, page = rule(enabled="on", pattern="(?i)crawler", action="try", **{"try": "BigCrawler/1"})
check("it can be tried", s == 200 and ">a bot<" in page and one("SELECT bot_rule AS r FROM site")["r"] == "", page[-2000:])
check("on others", ">not a bot<" in rule(pattern="(?i)crawler", action="try", **{"try": "Firefox"})[1])
for bad, why in (("(", "without its )"), ("(?=x)", "colon"), (r"(a)\1", "supported"), ("a" * 5000, "too long")):
    s, page = rule(enabled="on", pattern=bad)
    check(f"{bad[:20]} isn't one", s == 200 and why in page and one("SELECT bot_rule AS r FROM site")["r"] == "", page[-2500:])
check("nothing is no rule", "Say what to look for" in rule(enabled="on", pattern="")[1])
same("it is saved", (rule(enabled="on", pattern="(?i)crawler")[0], one("SELECT bot_rule, filters_bots FROM site")), (302, {"bot_rule": "(?i)crawler", "filters_bots": 1}))
go("/", who="BigCrawler/1")
until("it applies", "SELECT is_bot FROM visits ORDER BY id DESC", want={"is_bot": 1})
db.execute("DELETE FROM visits")
db.execute("UPDATE site SET bot_rule = 'Bot'")
for who, bot in (("GoodBot", 1), ("BadBot", 1), ("Firefox", 0)):
    visit(who=who, bot=bot)
same("what is filtered out", names(), ["BadBot", "GoodBot"])
same("what counts", names(show="counted"), ["Firefox"])
same("searched", names(q="good"), ["GoodBot"])
same("trusting one", act(action="trust", user_agent="GoodBot"), "1 user agent always counts as people now.")
same("it is listed, and counted", (names(show="trusted"), names(show="counted")), (["GoodBot"], ["Firefox", "GoodBot"]))
go("/", who="GoodBot")
until("from now on too", "SELECT is_bot, COUNT(*) AS n FROM visits v JOIN agents a ON a.id = v.agent_id WHERE a.name = 'GoodBot'", want={"n": 2, "is_bot": 0})
act(action="untrust", user_agent="GoodBot")
same("or not any more", (names(show="trusted"), names()), ([], ["GoodBot", "BadBot"]))
same("never recording some", act(action="ignore", user_agent=["BadBot", "Firefox"]), "2 user agents won't be recorded any more. Deleted 2 visits.")
same("their visits are gone", one("SELECT COUNT(*) AS n FROM visits")["n"], 2)
same("they are listed", set(names(show="ignored")), {"BadBot", "Firefox", "ichor-checks"})
same("and can be downloaded", get(BOTS + "ignored.txt"), "BadBot\nFirefox\nichor-checks")
go("/", who="BadBot")
time.sleep(1)
same("and stay away", one("SELECT COUNT(*) AS n FROM visits")["n"], 2)
act(action="unignore", user_agent=["BadBot", "Firefox"])
same("until they are welcome again", names(show="ignored"), ["ichor-checks"])
check("nothing ticked", "Tick" in http_(BOTS + "change/", {"action": "ignore"}, {**owner, "Accept": "application/json"})[1])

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
visit(days=91, times=3, who="Gone")
visit(days=89)
visit(days=91, who="Decided")
db.execute("UPDATE agents SET standing = 'trusted' WHERE name = 'Decided'")
db.execute("UPDATE site SET analytics_retention_days = 0")
http_("/cdn-cgi/local/scheduled")
same("unless they should", one("SELECT COUNT(*) AS n FROM visits")["n"], 5)
db.execute("UPDATE site SET analytics_retention_days = 90")
http_("/cdn-cgi/local/scheduled")
until("old ones are deleted", "SELECT COUNT(*) AS n FROM visits", want={"n": 1})
same("and names nobody has", (one("SELECT 1 AS x FROM agents WHERE name = 'Gone'"), one("SELECT 1 AS x FROM agents WHERE name = 'Decided'")), (None, {"x": 1}))
done()
