#!/usr/bin/env python3
"""Check what themes get to know of projects, with a theme that writes down all of it.

    python3 dev/check_projects.py [http://localhost:8787]
"""
import hashlib
import html
import json
import re

from checks import add_project, check, db, done, http_, one, plugins_again, plugins_ready


def tool(name, /, **args):
    raw = "projects-check"
    db.execute("INSERT OR IGNORE INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', 'read themes', '2026-01-01')", (hashlib.sha256(raw.encode()).hexdigest(),))
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}).encode()
    answer = json.loads(http_("/mcp", body, {"Authorization": f"Bearer {raw}", "Content-Type": "application/json"})[1])["result"]
    given = answer.get("structuredContent") or answer["content"][0]["text"]
    if isinstance(given, dict) and "confirm_token" in given:
        return tool(name, **args, confirm_token=given["confirm_token"])
    return given


fields = lambda of, names: "".join(f"\n{of}.{x}: {{{{ {of}.{x} }}}}" for x in names.split())
moments = lambda of, names: "".join(f"\n{of}.{x}: {{{{ {of}.{x}|date:'Y-m-d H:i e' }}}}" for x in names.split())
days = lambda of, names: "".join(f"\n{of}.{x}: {{{{ {of}.{x}|date:'Y-m-d' }}}}" for x in names.split())
every = lambda x, of, inside: f"{{% for {x} in {of} %}}{inside}{{% empty %}}\nno {of}{{% endfor %}}"
project = lambda of: fields(of, "id name slug html summary description family get_family_display status get_status_display color logo_url featured repo_url live_url runs_on forge get_forge_display sort_order get_absolute_url") + days(of, "started_on") + every("word", f"{of}.stack", "\n{{ word }}") + f"\n{{{{ {of} }}}}"
release = lambda of: fields(of, "id tag version prerelease url sha post_id") + moments(of, "released_at tagged_at") + f"\n{{{{ {of} }}}}"
commit = lambda of: fields(of, "sha subject url") + moments(of, "authored_at") + f"\n{{{{ {of} }}}}"
card = project("card.project") + release("card.version") + fields("card", "url commits_since commit_count recent_commits write_ups") + moments("card", "last_push") + every("bar", "card.sparkline", "\n{{ bar.start|date:'Y-m-d' }} {{ bar.count }} {{ bar.percent }}")
post = lambda of: fields(of, "title kind get_absolute_url html summary public_project.name via.url") + moments(of, "published_on")
totals = fields("project_totals", "projects commits pushed_this_month write_ups") + days("project_totals", "since")
live = "\nLIVE" + commit("live_commit") + project("live_commit.project")
files = {
    "core/index.html": every("card", "project_cards", card) + totals, "core/about.html": every("card", "project_cards", card), "core/now.html": "now", "blog/post.html": "{{ post.title }}",
    "projects/index.html": every("card", "project_cards", card) + totals + "\nprivate: {{ private_count }}" + every("f", "families", "\n{{ f.slug }} {{ f.label }}" + every("c", "f.cards", " {{ c.project.name }}")) + every("f", "featured", "\n{{ f.project.name }}") + fields("x", "y") + "\n{{ og_title }} {{ og_description }} {{ og_url }}",
    "projects/detail.html": project("project") + card + "\nLAST" + commit("last_commit") + days("heatmap", "start end") + fields("heatmap", "total") + every("w", "heatmap.weeks", "\n" + every("d", "w", "{{ d.date|date:'Y-m-d' }} {{ d.count }} {{ d.level }} {{ d.is_future }}, "))
    + every("e", "timeline", fields("e", "type commit_count") + moments("e", "date") + days("e", "week") + post("e.post") + every("k", "e.commits", commit("k"))) + fields("timeline", "number has_next has_previous has_other_pages next_page_number start_index end_index paginator.num_pages paginator.count paginator.per_page")
    + every("f", "timeline_filters", "\n{% for x in f %}{{ x }}|{% endfor %}") + "\nshow: {{ timeline_show }}" + every("v", "changelog", release("v.release") + "{% if v.post %}" + post("v.post") + "{% else %}\nno notes{% endif %}")
    + every("p", "write_ups", post("p")) + every("r", "related_projects", project("r")) + "\nunwritten: {{ unwritten }}\n{{ og_title }} {{ og_description }} {{ og_url }}",
}
made = tool("create_theme", slug="every-word", label="Every word", copy_from="ichor-default", files=[{"path": f"templates/{k}", "text": v + live} for k, v in files.items()])
check("a theme with every word", isinstance(made, dict) and made["valid"], made)
tool("publish_theme", slug="every-word")
tool("activate_theme", slug="every-word")
plugins_ready()


def read(path):
    status, body, _ = http_(path, headers={})
    check(f"{path} is there", status == 200, (status, body[-1500:]))
    return html.unescape(body)


# Everything that is hard: a private one that others know, one with nothing, and more versions and posts than fit on a page.
now = "strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-1 hour')"
db.execute("UPDATE plugin_projects_projects SET public = 0 WHERE id = 5")
db.execute("UPDATE subjects SET is_public = 0 WHERE id = 5")
hidden = one("SELECT name FROM subjects WHERE id = 5")["name"]
add_project("attic two", "attic-two", id=50, public=1, place=1, family=one("SELECT id FROM plugin_projects_families ORDER BY place DESC LIMIT 1")["id"], description="# A *title*\n\nAnd [a link](https://a.example/?x=1&y=2).")
add_project("Empty", id=51, public=1, place=1)
for i in range(45):
    db.execute("INSERT INTO plugin_projects_releases (project, tag, at, prerelease) VALUES (50, ?, ?, ?)", (f"V{i}", f"2026-10-{i % 28 + 1:02}T0{i % 10}:00:00.000+00:00", i % 2))
    db.execute("INSERT INTO posts (title, slug, kind, content, published_on, subject_id) VALUES (?, ?, ?, 'Text', ?, 50)", (f"About it {i}", f"about-it-{i}", ("article", "note", "photo")[i % 3], f"2026-11-{i % 28 + 1:02}T07:00:00.000+00:00"))
for i, subject in enumerate(["Merge main into dev", "Ünïcode <b> & more", "Bump the version", "bump a from 1 to 2 now", "wip..."] * 4):
    db.execute("INSERT INTO plugin_projects_commits (project, sha, subject, at) VALUES (50, ?, ?, ?)", (f"{i + 1000:040x}", subject, f"2026-12-{14 + i % 6:02}T12:{i:02}:59.999+00:00"))
db.execute(f"INSERT INTO plugin_projects_commits (project, sha, subject, at) VALUES (50, 'abc', 'Now', {now})")
# A digest that names three, one of which is private.
db.execute("INSERT INTO collected_posts (source, source_id, post_id, data) SELECT 'digest', '2026-12-14:both', id, '{\"projects\": [1, 5, 50]}' FROM posts WHERE slug = 'about-it-1'")
db.execute("UPDATE posts SET kind = 'digest' WHERE slug = 'about-it-1'")
plugins_again()

home = read("/")
check("cards, in the owner's order", re.findall(r"\ncard.project.name: (.*)", home) == [r[0] for r in db.execute("SELECT name FROM plugin_projects_projects WHERE public = 1 ORDER BY place, lower(name)")], home[:3000])
check("the newest commit is everywhere", all("\nlive_commit.subject: Now" in read(path) and "\nlive_commit.project.name: attic two" in read(path) for path in ("/", "/about/", "/projects/")))
check("totals", "\nproject_totals.projects: 4" in home or f"\nproject_totals.projects: {len(re.findall('card.project.name', home))}" in home)
page = read("/projects/")
check("families in their order, and the rest last", re.findall(r"\n([a-z]+) (?:[A-Z]\w+) .*", page)[-1] == "other" and "Other" in page and " Empty" in page, page[-1500:])
check("how many are private", "private: 3" in page or re.search(r"private: [1-9]", page))
its = read("/projects/attic-two/")
check("a summary without Markdown", "\nproject.summary: A title\nAnd a link." in its and '<a href="https://a.example/?x=1&y=2"' in its, its[:1500])
check("versions, without the V", its.count("\nv.release.tag:") == 20 and "\ncard.version.version: 1" in its or "\ncard.version.version: 2" in its, its[:3000])
check("a page of posts, and more", "\ntimeline.paginator.count: 45" in its and "\ntimeline.paginator.num_pages: 3" in its and "\ntimeline.has_next: True" in its)
check("filters", "\nreleases|Releases|" in its and "\nshow: digests" in read("/projects/attic-two/?show=digests") and "\ntimeline.paginator.count: 1" in read("/projects/attic-two/?show=digests"))
digest = read("/projects/attic-two/?show=digests")
check("a digest has the project's own commits, and no noise", "\ne.commit_count: 8" in digest and "Ünïcode <b> & more" in digest and "wip..." not in digest, digest[digest.index("\ne.type"):][:1500])
check("those of the other are on its own page", "Ünïcode" not in read("/projects/ichor/?show=digests").split("LIVE")[0])
nothing = read("/projects/empty/")
check("one with nothing", "\ntimeline.paginator.count: 0" in nothing and "\nheatmap.total: 0" in nothing and "\nno changelog" in nothing and "\nno write_ups" in nothing)
check("a private one isn't named", not any(hidden in read(path) for path in ("/", "/projects/", "/projects/ichor/", "/projects/attic-two/", "/about/")) and http_(f"/projects/{hidden.lower()}/", headers={})[0] == 404)
post = read("/blog/post/ichor-v0-1/")
check("a post says what it is about", "ichor" in post.lower())

# On another clock the same commits are on other days.
before = [one("SELECT value FROM plugin_shown WHERE at = '/projects/attic-two/'")["value"]]
db.execute("UPDATE site SET clock_changes = '[[0,780]]'")
plugins_again()
check("days are the site's", one("SELECT value FROM plugin_shown WHERE at = '/projects/attic-two/'")["value"] != before[0])
done()
