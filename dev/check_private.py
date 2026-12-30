#!/usr/bin/env python3
"""Check that a private project can't be found: not by its name, its address, its commits or the posts that name it.

    python3 dev/check_private.py [http://localhost:8787]

It goes over every page that the public can reach, with a theme that shows all there is about projects.
"""
import hashlib
import html
import json
import re

from checks import BASE, add_project, check, db, done, http_, one, plugins_again, plugins_ready

SAME = {"Sec-Fetch-Site": "same-origin"}
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]["Set-Cookie"].split(";")[0]}
# Words that are nowhere else. The last is in an article that is public, about the project without saying so.
NAME, COMMIT, TAG, WEEK, OPEN = "Zephyrine", "Quillwort", "v7.7.7", "Umbrellabird", "Marzipan"
ID = 77


def tool(name, /, **args):
    raw = "private-check"
    db.execute("INSERT OR IGNORE INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', 'read draft create update delete media site themes', '2026-01-01')", (hashlib.sha256(raw.encode()).hexdigest(),))
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}).encode()
    answer = json.loads(http_("/mcp", body, {"Authorization": f"Bearer {raw}", "Content-Type": "application/json"})[1])["result"]
    given = answer.get("structuredContent") or answer["content"][0]["text"]
    if isinstance(given, dict) and "confirm_token" in given:
        return tool(name, **args, confirm_token=given["confirm_token"])
    return given


CARD = "{{ card.project.name }} {{ card.url }} {{ card.version.tag }} {{ card.commit_count }}"
POST = "{{ post.title }} {{ post.get_absolute_url }} [{{ post.public_project.name }}] {{ post.via.url }} {{ post.summary }}"
CARDS = "{% for card in project_cards %}" + CARD + "{% endfor %}"
LIVE = "{{ live_commit.project.name }} {{ live_commit.subject }}"
files = {
    "core/index.html": CARDS + "{% for post in recent_posts %}" + POST + "{% endfor %}{% for post in release_radar %}" + POST + "{% endfor %}{% for post in posts %}" + POST + "{% endfor %}",
    "core/about.html": CARDS, "core/now.html": "{% for g in goals %}{{ g.goal.title }}{% endfor %}",
    "projects/index.html": CARDS + "{% for f in families %}{{ f.label }}{% endfor %}",
    "projects/detail.html": "{{ project.name }} {{ last_commit.subject }} {% for r in related_projects %}{{ r.name }} {% endfor %}{% for e in timeline %}{% with post=e.post %}" + POST + "{% endwith %}{% for k in e.commits %}{{ k.subject }}{% endfor %}{% endfor %}{% for v in changelog %}{{ v.release.tag }}{% endfor %}{% for post in write_ups %}" + POST + "{% endfor %}",
    "blog/archive.html": "{% for y in years %}{% for post in y.articles %}{{ post.title }} [{{ post.public_project.name }}]{% endfor %}{% endfor %}{% for p in projects %}<a href='/writing/?project={{ p.project.slug }}'>{{ p.project.name }}</a>{% endfor %}",
    "blog/post.html": "{{ post.title }} [{{ project.name }}] {{ release.tag }} {{ post.html }}{% for post in project_write_ups %}{{ post.title }}{% endfor %}",
    "blog/stream.html": "{% for e in posts %}" + POST.replace("post.", "e.") + "{% endfor %}{% for day in days %}{% for e in day.entries %}" + POST.replace("post.", "e.") + "{% endfor %}{% endfor %}",
}
made = tool("create_theme", slug="tell-all", label="Tell all", copy_from="ichor-default", files=[{"path": f"templates/{k}", "text": v + LIVE} for k, v in files.items()])
check("a theme that tells all", isinstance(made, dict) and made["valid"], made)
tool("publish_theme", slug="tell-all")
tool("activate_theme", slug="tell-all")

now = "strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-1 hour')"
plugins_ready()
add_project(NAME, id=ID, family=one("SELECT id FROM plugin_projects_families WHERE slug = 'indieweb'")["id"], description=f"About {NAME}", featured=1, place=-5)
db.execute("INSERT INTO plugin_projects_related (project, other) VALUES (1, ?), (?, 1)", (ID, ID))
db.execute(f"INSERT INTO plugin_projects_commits (project, sha, subject, at) VALUES (?, ?, ?, {now})", (ID, "7" * 40, COMMIT))
for slug, kind, title, content, project in (("zephyrine-v7", "release", f"{NAME} {TAG}", f"New in {NAME}", ID), ("zephyrine-week", "digest", f"{NAME}: week", f"- {COMMIT} {WEEK}", ID), ("open-article", "article", OPEN, "Soup.", ID), ("open-note", "note", f"{OPEN} note", "Tea.", ID)):
    db.execute(f"INSERT INTO posts (title, slug, kind, content, published_on, subject_id, source, source_id, source_url) VALUES (?, ?, ?, ?, {now}, ?, ?, ?, ?)", (title, slug, kind, content, project, "forgejo" if kind == "release" else "manual", "zz" if kind == "release" else "", f"https://git.example.com/{NAME}/x" if kind == "release" else ""))
db.execute(f"INSERT INTO plugin_projects_releases (project, tag, at, post) SELECT ?, ?, {now}, id FROM posts WHERE slug = 'zephyrine-v7'", (ID, TAG))
db.execute("INSERT INTO tags (tag) VALUES ('umbrellabird')")
db.execute("INSERT INTO post_tags (post_id, tag_id) SELECT p.id, t.id FROM posts p, tags t WHERE p.slug = 'zephyrine-v7' AND t.tag = 'umbrellabird'")
db.execute("""INSERT INTO collected_posts (source, source_id, post_id, data) SELECT 'forgejo', 'zz', id, '{"facts": {"tag": "v7.7.7"}}' FROM posts WHERE slug = 'zephyrine-v7'""")
plugins_again()

START = ["/", "/blog/", "/blog/feed/", "/sitemap.xml", "/robots.txt", "/writing/", "/writing/?q=zeph", "/stream/", "/stream/?all=1", "/now/", "/about/", "/projects/", "/projects/ichor/", "/projects/ichor/?show=releases", "/projects/ichor/?show=digests",
         "/blog/?kind=release", "/blog/?kind=digest", "/blog/?tag=umbrellabird", "/blog/tag/umbrellabird/", "/blog/tags/suggest/?q=umb", "/blog/post/open-article/", "/blog/post/open-note/"]
# Whether they exist isn't told either: these are answered as something that never was.
HIDDEN = {"/projects/zephyrine/": "/projects/nothing-here/", "/writing/?project=zephyrine": "/writing/?project=nothing-here", "/blog/post/zephyrine-v7/": "/blog/post/nothing-here/", "/blog/post/zephyrine-week/": "/blog/post/nothing-here/"}
WORDS = [NAME, COMMIT, TAG, WEEK]


def crawl():
    """Every page that can be reached from these, as text."""
    seen, todo = {}, [*START, "/blog/post/hello-from-blood/"]
    while todo and len(seen) < 250:
        path = todo.pop()
        if path in seen:
            continue
        status, body, headers = http_(path, headers={})
        seen[path] = html.unescape(body) + str(headers) if status == 200 else ""
        for link in re.findall(rf"""(?:href=["']|<loc>|<link>)(?:{re.escape(BASE)}|https?://[^/"'<]*example[^/"'<]*)?(/[^"'<#]*)""", seen[path]):
            link = html.unescape(link)
            if link not in seen and not re.match(r"/(static|media|admin|indieauth|theme)", link):
                todo.append(link)
    return seen


def found(pages):
    return {(path, word) for path, body in pages.items() for word in WORDS if word.lower() in body.lower() and not path.startswith("/writing/?q=")}


def visibility(public):
    status, body, _ = http_("/admin/projects/do/", {"_act": "visibility", "_id": ID, "public": public}, {**owner, "Accept": "application/json"})
    check(f"public={public}", status == 200, body)


def is_hidden(when):
    pages = crawl()
    check(f"{when}: many pages", sum(1 for x in pages.values() if x) > 30, len(pages))
    check(f"{when}: no page names it", not found(pages), sorted(found(pages))[:10])
    check(f"{when}: what is about it and public is there", OPEN in pages["/blog/post/open-article/"] and OPEN in pages["/writing/"])
    for path, like in HIDDEN.items():
        (s1, b1, _), (s2, b2, _) = http_(path, headers={}), http_(like, headers={})
        words = lambda b, p: b.replace(p, "").replace(p.split("=")[-1].strip("/").split("/")[-1], "")
        check(f"{when}: {path} is like one that isn't there", s1 == s2 == 404 and words(b1, path) == words(b2, like), (s1, s2, b1[:600]))


is_hidden("private")
visibility("yes")
pages = crawl()
paths = {p for p, _ in found(pages)}
# Or the check above would prove nothing.
check("public: it is everywhere", {"/", "/blog/feed/", "/sitemap.xml", "/writing/", "/stream/?all=1", "/about/", "/projects/", "/projects/ichor/", "/blog/post/open-article/"} <= paths and {w for _, w in found(pages)} == set(WORDS), (sorted(paths), {w for _, w in found(pages)}))
for path in HIDDEN:
    check(f"public: {path} is there", http_(path, headers={})[0] == 200)
shown = lambda: one("SELECT COUNT(*) AS n, COALESCE(group_concat(value), '') AS s FROM plugin_shown")
visibility("")
is_hidden("private again")
# A plugin only gets what the public can see, so it has nothing to say of the rest, and neither can a goal count it.
check("plugins show nothing of it", shown()["n"] > 5 and not any(w.lower() in shown()["s"].lower() for w in WORDS), shown()["n"])
check("nor does Ichor keep it", COMMIT not in (one("SELECT group_concat(details) AS s FROM subjects WHERE is_public = 1")["s"]))
# Even when the plugin doesn't get to say it again.
visibility("yes")
db.execute("UPDATE plugin_projects_projects SET public = 0 WHERE id = ?", (ID,))
db.execute("UPDATE subjects SET is_public = 0 WHERE id = ?", (ID,))
check("what it showed is gone at once", not one("SELECT 1 FROM plugin_shown WHERE plugin = 'projects'"))
plugins_ready()
is_hidden("private in the database")

# Off is off. Posts stay, and don't say what they are about.
visibility("yes")
db.execute("UPDATE plugins SET is_on = 0 WHERE name = 'projects'")
pages = crawl()
off = {path for path, word in found(pages) if word == NAME}
check("off: its pages are gone, and nothing links to them", http_("/projects/")[0] == http_("/projects/ichor/")[0] == 404 and not any("/projects/" in body for body in pages.values()), [p for p, body in pages.items() if "/projects/" in body])
check("off: its posts are there", http_("/blog/post/zephyrine-v7/")[0] == 200 and f"[{NAME}]" not in "".join(pages.values()), sorted(off))
db.execute("UPDATE plugins SET is_on = 1 WHERE name = 'projects'")
visibility("")
is_hidden("private after that")

# The owner sees it, and so do agents, who are told that it is private.
check("the owner still has it", NAME in http_("/admin/posts/?q=zeph", headers=owner)[1] and NAME in http_("/admin/posts/new/", headers=owner)[1])
told = tool("search_posts", query="Tea.")
check("an agent is told", isinstance(told, dict) and [p["project"] for p in told["posts"]] == [{"slug": "zephyrine", "name": NAME, "visibility": "private"}], told)
done()
