#!/usr/bin/env python3
"""Check the Site part of the admin: settings, the card, menus, redirects and themes.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_site.py [http://localhost:8787]
"""
import html
import io
import json
import re
import urllib.request
import zipfile

from checks import BASE, check, db, done, http_, one, png

SAME = {"Sec-Fetch-Site": "same-origin"}
SITE, REDIRECTS, THEMES = "/admin/site/", "/admin/site/redirects/", "/admin/site/themes/"
headers = http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]
owner = {**SAME, "Cookie": headers["Set-Cookie"].split(";")[0]}


def get(path, status=200, who=None):
    s, body, _ = http_(path, headers=owner if who is None else who)
    check(f"{path} is {status}", s == status, (s, body[-1500:]))
    return html.unescape(body)


def send(path, status, fields, files=(), accept="application/json"):
    edge = "----edge7"
    pairs = [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])]
    body = b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in pairs)
    body += b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"; filename="{n}"\r\n\r\n'.encode() + b + b"\r\n" for k, n, b in files)
    s, text, _ = http_(path, body + f"--{edge}--\r\n".encode(), {**owner, "Accept": accept, "Content-Type": f"multipart/form-data; boundary={edge}"})
    check(f"{path} {fields} answers {status}", s == status, (s, text[-1500:]))
    return json.loads(text) if text.startswith("{") else html.unescape(text)


def rows(sql, *args):
    return [tuple(r) for r in db.execute(sql, args)]


def fields_of(body, form="site-form"):
    """What a browser would send for the form, as it is on the page."""
    out = {}
    # The ones inside it don't say which they are in.
    body = re.sub(rf'(<form id="{form}".*?</form>)', lambda m: m[1].replace("<input ", f'<input form="{form}" '), body, flags=re.S)
    for tag in re.findall(r"<input [^>]*>", body):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
        if a.get("form") != form or "name" not in a or a.get("type") == "file":
            continue
        if a.get("type") in ("checkbox", "radio"):
            if re.search(r"\schecked", tag):
                out[a["name"]] = a.get("value", "on")
        else:
            out[a["name"]] = a.get("value", "")
    for attrs, inner in re.findall(r"<select ([^>]*)>(.*?)</select>", body, re.S):
        if f'form="{form}"' in attrs:
            chosen = re.search(r'<option value="([^"]*)" selected', inner)
            out[re.search(r'name="([^"]*)"', attrs)[1]] = chosen[1] if chosen else ""
    for attrs, inner in re.findall(r"<textarea ([^>]*)>(.*?)</textarea>", body, re.S):
        if f'form="{form}"' in attrs:
            out[re.search(r'name="([^"]*)"', attrs)[1]] = inner.removeprefix("\n")
    return out


# --- Settings
for path in (SITE, REDIRECTS, THEMES, "/admin/site/sections/"):
    check(f"{path} needs the owner", http_(path)[0] == 302)
check("so does saving", http_(SITE, {"title": "x"}, SAME)[0] == 302 and one("SELECT title FROM site")["title"] == "Ichor")
page = get(SITE)
form = fields_of(page)
check("the form has everything", {"title", "robots_txt", "home_page", "bday", "note", "urls-TOTAL_FORMS", "placement_photo", "urls-0-kind", "emails-0-value"} <= set(form), sorted(form))
check("it starts with what is stored", (form["title"], form["name"], form["urls-0-value"], form["placement_photo"]) == ("Ichor", "Avery Example", "https://example.com/@avery", "main_feed"), form)
before = [rows("SELECT * FROM site"), rows("SELECT id, name, note, locality FROM hcards"), rows("SELECT * FROM hcard_urls"), rows("SELECT * FROM menu_items")]
send(SITE, 200, form)
after = [rows("SELECT * FROM site"), rows("SELECT id, name, note, locality FROM hcards"), rows("SELECT * FROM hcard_urls"), rows("SELECT * FROM menu_items")]
check("saving the page as it is changes nothing", before == after, (before, after))
check("the card's address is this site when it has none", one("SELECT uid FROM hcards")["uid"] == BASE + "/")

typed = {**form, "title": "Typed <b>", "site_url": "nope"}
body = send(SITE, 200, typed, accept="text/html")
check("a mistake saves nothing and keeps what was typed", "Nothing was saved yet." in body and 'value="Typed <b>"' in body and one("SELECT title FROM site")["title"] == "Ichor")
for bad in ({"home_page": "999"}, {"activity_units": "cubits"}, {"analytics_retention_days": "-1"}, {"placement_photo": "x"}, {"bday": "2026-02-30"}, {"uid": "javascript:x"}, {"emails-0-value": "nobody"}, {"title": "x" * 256}):
    check(f"{bad} is refused", "Nothing was saved yet." in send(SITE, 200, {**form, **bad}, accept="text/html"), bad)
check("and nothing was saved", before[0] == rows("SELECT * FROM site"))

changed = {**form, "title": "Soup", "placement_photo": "hidden", "robots_txt": "User-agent: *\r\nDisallow: /x", "bday": "1990-02-03", "job_title": "Cook",
           "urls-0-DELETE": "on", "urls-2-value": "https://new.example/", "urls-2-kind": "github", "urls-TOTAL_FORMS": "3", "emails-0-value": "me@example.com"}
changed.pop("show_social_replies")
send(SITE, 200, changed)
site = one("SELECT * FROM site")
check("the site is saved", (site["title"], site["show_social_replies"], json.loads(site["feed_placement"])) == ("Soup", 0, {"photo": "hidden"}), site)
check("robots.txt is served", http_("/robots.txt")[1] == "User-agent: *\nDisallow: /x")
card = one("SELECT * FROM hcards")
check("so is the card", (card["job_title"], card["bday"]) == ("Cook", "1990-02-03"), card)
check("links come and go", rows("SELECT value, kind FROM hcard_urls ORDER BY id") == [("avery@example.com", "email"), ("https://new.example/", "github")], rows("SELECT * FROM hcard_urls"))
check("and addresses", rows("SELECT value FROM hcard_emails") == [("me@example.com",)])
check("the title shows", "Soup" in get("/", who={}))

form = fields_of(get(SITE))
check("the site's image isn't HTML", "Nothing was saved yet." in send(SITE, 200, form, [("photos", "c.html", b"<script>")], accept="text/html"))
send(SITE, 200, form, [("photos", "a.png", png()), ("photos", "b.png", png() + b" ")])
a, b = [r[0] for r in rows("SELECT id FROM hcard_photos ORDER BY sort_order")]
send(SITE, 200, {**form, "photo_main": b})
check("a photo can be the main one", [r[0] for r in rows("SELECT id FROM hcard_photos ORDER BY sort_order")] == [b, a])
files = one("SELECT COUNT(*) AS n FROM files")["n"]
send(SITE, 200, {**form, "photo_main": b, "photo_remove": b})
check("or be taken off, and stay in Media", [r[0] for r in rows("SELECT id FROM hcard_photos")] == [a] and one("SELECT COUNT(*) AS n FROM files")["n"] == files)


# --- Menus
def names(menu=1):
    return [r[0] for r in rows("SELECT text FROM menu_items WHERE menu_id = ? ORDER BY weight, id", menu)]


add = SITE + "menus/main_menu/add/"
send(add, 200, {"text": "About", "url": "/about/"})
check("a link goes last", names() == ["Blog", "Colophon", "About"], names())
for url in ("/about/", "javascript:alert(1)", "", " data:x"):
    send(add, 400, {"text": "Again", "url": url})
send(SITE + "menus/nonsense/add/", 400, {"text": "x", "url": "/x/"})
ids = {r[0]: r[1] for r in rows("SELECT text, id FROM menu_items")}
send(SITE + "menus/1/order/", 200, {"order": f"{ids['About']},{ids['Blog']}"})
check("the order is kept, with others last", names() == ["About", "Blog", "Colophon"], names())
send(f"{SITE}menus/items/{ids['About']}/", 200, {"text": "Me", "url": "/about/"})
undo = send(f"{SITE}menus/items/{ids['Blog']}/remove/", 200, {})["undo"]
check("a link can go", names() == ["Me", "Colophon"])
send(undo["url"], 200, undo["fields"])
check("and come back where it was", names() == ["Me", "Blog", "Colophon"], names())
get(f"{SITE}menus/items/{ids['Blog']}/remove/", 404)
send(SITE + "menus/items/999/remove/", 404, {})
db.execute("INSERT INTO menus (id, title) VALUES (8, 'Spare'), (9, 'Shown')")
check("a menu that isn't shown is offered", "Spare" in get(SITE))
send(SITE + "menus/9/use/", 200, {"action": "footer_menu"})
send(SITE + "menus/9/use/", 400, {"action": "delete"})
send(SITE + "menus/8/use/", 200, {"action": "delete"})
check("only one that isn't used can go", rows("SELECT id FROM menus ORDER BY id") == [(1,), (2,), (9,)])

# --- Redirects
good = {"from_path": "/gone/", "to_path": "/", "redirect_type": "permanently"}
send(REDIRECTS, 200, good)
for bad in ({}, {"from_path": "/admin/x"}, {"from_path": "/x/", "to_path": "/x/"}, {"from_path": "/y/", "to_path": "javascript:x"}, {"from_path": "/y/", "to_path": "//evil.example"}, {"from_path": "/a?b"}, {"from_path": "/_ichor/work"}, {"from_path": "/z/", "redirect_type": "x"}):
    send(REDIRECTS, 400, {**good, **bad})
check("it leads there", (lambda r: (r[0], r[2]["Location"]))(http_("/gone/")) == (301, "/"), http_("/gone/")[2])
pk = one("SELECT id FROM redirects WHERE from_path = '/gone/'")["id"]
check("one opens in the form", 'value="/gone/"' in get(f"{REDIRECTS}{pk}/"))
send(f"{REDIRECTS}{pk}/", 200, {**good, "to_path": "/new/", "redirect_type": "temporary"})
check("and can change", http_("/gone/")[0] == 307 and http_("/gone/")[2]["Location"] == "/new/")
undo = send(f"{REDIRECTS}{pk}/remove/", 200, {})["undo"]
send(REDIRECTS, 200, {**good, "from_path": "/café/"})
check("one from letters that aren't ASCII", http_("/caf%C3%A9/")[0] == 301)
check("or go", http_("/gone/")[0] == 404)
send(undo["url"], 200, undo["fields"])
check("and come back as it was", http_("/gone/")[0] == 307)
check("the form starts with an address asked for", 'value="/what/"' in get(REDIRECTS + "?from=/what/"))
check("they can be searched", "/gone/" in get(REDIRECTS + "?q=gone") and '/remove/' not in get(REDIRECTS + "?q=nothing-like-it"))
get(REDIRECTS + "999/", 404)


# --- Themes
def pack(files, top=""):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            z.writestr(top + name, text)
    return out.getvalue()


def download(path):
    with urllib.request.urlopen(urllib.request.Request(BASE + path, headers=owner)) as r:
        check(f"{path} is a zip", r.headers["Content-Type"] == "application/zip", r.headers)
        z = zipfile.ZipFile(io.BytesIO(r.read()))
        check("a sound one", z.testzip() is None)
        return {n: z.read(n) for n in z.namelist()}


def upload(archive, accept="application/json", status=200):
    return send(THEMES, status, {"action": "upload"}, [("archive", "t.zip", archive)] if archive is not None else [], accept)


def theme(slug="broth"):
    return one("SELECT draft_revision_id AS draft_id, published_revision_id AS published_id FROM themes WHERE slug = ?", slug)


def act(status, action, **fields):
    return send(THEMES, status, {"action": action, "slug": "broth", "active": re.search(r'name="active" value="([^"]*)"', get(THEMES))[1], **fields})


get(THEMES)
live = one("SELECT active_theme AS a FROM site")["a"]
META = json.dumps({"slug": "broth", "label": "Broth", "version": "1"})
HOME = "<!doctype html><title>x</title><p>Broth says {{ settings.title }}</p>"
FILES = {"theme.json": META, "templates/base.html": HOME, "templates/core/index.html": HOME, "static/a.css": "p{}", "static/img/favicon.svg": "<svg>broth</svg>", "README.md": "no", "templates/.hidden": "no"}
upload(pack(FILES, "broth-main/"))
check("a zip becomes a draft", theme() and theme()["draft_id"] and not theme()["published_id"] and one("SELECT active_theme AS a FROM site")["a"] == live, theme())
body = get(THEMES)
preview = re.search(r'"(/\?theme_preview=[^"]*)"', body[body.index("Broth"):])[1]
check("a preview shows it", "Broth says Soup" in http_(preview)[1], http_(preview)[1][:500])
check("and nobody else sees it", "Broth says" not in http_("/")[1])
act(400, "publish", revision=999)
act(200, "publish", revision=theme()["draft_id"])
check("publishing isn't activating", theme()["published_id"] and not theme()["draft_id"] and "Broth says" not in http_("/")[1], theme())
send(THEMES, 400, {"action": "activate", "slug": "broth", "active": "something-else", "revision": theme()["published_id"]})
act(200, "activate", revision=theme()["published_id"])
check("apps that only ask for /favicon.ico get the theme's icon", "<svg>broth</svg>" in http_(http_("/favicon.ico")[2]["Location"])[1], http_("/favicon.ico")[2])
check("activating is", "Broth says Soup" in http_("/")[1])
first = theme()["published_id"]
got = download(f"{THEMES}broth/{first}.zip")
check("a download has the theme's files and no others", got == {"broth/" + n: t.encode() for n, t in FILES.items() if n.startswith(("theme.json", "templates/core", "templates/base", "static"))}, sorted(got))
upload(pack({n: t.decode().replace("says", "sings") for n, t in got.items()}))
check("which can be uploaded again", theme()["draft_id"] and "changed" in get(THEMES).lower())
act(200, "publish", revision=theme()["draft_id"])
check("a new version of the live theme is live", "Broth sings Soup" in http_("/")[1])
act(400, "revert", published=first, number=1)
act(200, "revert", published=theme()["published_id"], number=1)
check("and the old one can come back", "Broth says Soup" in http_("/")[1])
upload(pack({**FILES, "static/a.css": "p{color:red}"}))
act(200, "discard", revision=theme()["draft_id"])
check("a draft can go", not theme()["draft_id"])
state = rows("SELECT * FROM themes")
big = {**FILES, "static/big.css": "a" * 20_000_000}
for bad in (b"nonsense", b"", None, pack({"templates/base.html": HOME}), pack({**FILES, "templates/base.html": "{% if %}"}), pack(big), pack({**FILES, "theme.json": "{"}), pack({**FILES, "templates/../../x.html": "x"}), pack(FILES)[:-40]):
    body = upload(bad, "text/html")
    check("a bad zip is explained", 'class="errorlist' in body or "wb-problem" in body or "wb-error" in body, (bad and bad[:80], body[-3000:]))
check("and changes nothing", state == rows("SELECT * FROM themes"))
get(f"{THEMES}broth/99999.zip", 404)
get(f"{THEMES}nope/1.zip", 404)
own = download(THEMES + "ichor-default.zip")
check("the built-in one downloads too", "ichor-default/theme.json" in own)
check("with a name of its own, to change and send back", json.loads(own["ichor-default/theme.json"])["slug"] == "my-theme")
card = get("/admin/site/")
card = card[card.index('id="theme"'):card.index('id="comments"')]
check("the Site page says which one is live", "Broth" in card and "on your site" in card, card)
act(200, "activate", slug="ichor-default")
check("and can be live again", "Broth" not in http_("/")[1] and "Soup" in http_("/")[1])
done()
