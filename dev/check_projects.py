#!/usr/bin/env python3
"""Check that projects are the same as a plugin: every page that has something of them, with Ichor's own and with the plugin's.

    python3 dev/check_projects.py [http://localhost:8787 [http://localhost:8787 --theme-as-it-is]]

It uses a theme that writes down all that themes can know. With --theme-as-it-is it takes the site's own, for a copy of a real one.
"""
import difflib
import hashlib
import json
import re
import sys
import time

from checks import check, db, done, http_, one, plugins_ready, projects_plugin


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
days = lambda of, names: "".join(f"\n{of}.{x}: {{{{ {of}.{x}|date:'Y-m-d H:i e' }}}}" for x in names.split())
every = lambda x, of, inside: f"{{% for {x} in {of} %}}{inside}{{% empty %}}\nno {of}{{% endfor %}}"
project = lambda of: fields(of, "id name slug html summary description family get_family_display status get_status_display color logo_url featured repo_url live_url runs_on forge get_forge_display sort_order get_absolute_url") + days(of, "started_on") + every("word", f"{of}.stack", "\n{{ word }}") + f"\n{{{{ {of} }}}}"
release = lambda of: fields(of, "id tag version prerelease url sha post_id") + days(of, "released_at tagged_at") + f"\n{{{{ {of} }}}}"
commit = lambda of: fields(of, "sha subject url") + days(of, "authored_at") + f"\n{{{{ {of} }}}}"
card = project("card.project") + release("card.version") + fields("card", "url commits_since commit_count recent_commits write_ups") + days("card", "last_push") + every("bar", "card.sparkline", "\n{{ bar.start|date:'Y-m-d' }} {{ bar.count }} {{ bar.percent }}")
post = lambda of: fields(of, "title kind get_absolute_url html summary public_project.name via.url") + days(of, "published_on")
totals = fields("project_totals", "projects commits pushed_this_month write_ups") + days("project_totals", "since")
live = "\nLIVE" + commit("live_commit") + project("live_commit.project")
files = {
    "core/index.html": every("card", "project_cards", card) + totals, "core/about.html": every("card", "project_cards", card), "core/now.html": "now", "blog/post.html": "{{ post.title }}",
    "projects/index.html": every("card", "project_cards", card) + totals + "\nprivate: {{ private_count }}" + every("f", "families", "\n{{ f.slug }} {{ f.label }}" + every("c", "f.cards", " {{ c.project.name }}")) + every("f", "featured", "\n{{ f.project.name }}") + fields("x", "y") + "\n{{ og_title }} {{ og_description }} {{ og_url }}",
    "projects/detail.html": project("project") + card + "\nLAST" + commit("last_commit") + days("heatmap", "start end") + fields("heatmap", "total") + every("w", "heatmap.weeks", "\n" + every("d", "w", "{{ d.date|date:'Y-m-d' }} {{ d.count }} {{ d.level }} {{ d.is_future }}, "))
    + every("e", "timeline", fields("e", "type commit_count") + days("e", "date week") + post("e.post") + every("k", "e.commits", commit("k"))) + fields("timeline", "number has_next has_previous has_other_pages next_page_number start_index end_index paginator.num_pages paginator.count paginator.per_page")
    + every("f", "timeline_filters", "\n{% for x in f %}{{ x }}|{% endfor %}") + "\nshow: {{ timeline_show }}" + every("v", "changelog", release("v.release") + "{% if v.post %}" + post("v.post") + "{% else %}\nno notes{% endif %}")
    + every("p", "write_ups", post("p")) + every("r", "related_projects", project("r")) + "\nunwritten: {{ unwritten }}\n{{ og_title }} {{ og_description }} {{ og_url }}",
}
if "--theme-as-it-is" not in sys.argv:
    made = tool("create_theme", slug="every-word", label="Every word", copy_from="ichor-default", files=[{"path": f"templates/{k}", "text": v + live} for k, v in files.items()])
    check("a theme with every word", isinstance(made, dict) and made["valid"], made)
    tool("publish_theme", slug="every-word")
    tool("activate_theme", slug="every-word")
plugins_ready()


def all_pages():
    out = {}
    slugs = [r["slug"] for r in db.execute("SELECT slug FROM projects ORDER BY id")]
    a_post = one("SELECT slug FROM posts WHERE kind = 'article' AND deleted = 0 AND published_on < '2027' ORDER BY id LIMIT 1")["slug"]
    todo = ["/", "/about/", "/now/", "/projects/", "/projects/nothing/", "/blog/", f"/blog/post/{a_post}/"]
    todo += [f"/projects/{slug}/{q}" for slug in slugs for q in ("", "?show=releases", "?show=posts", "?show=digests", "?show=zz", "?page=2", "?page=99", "?show=releases&page=2", "?show=digests&page=2")]
    for path in todo:
        status, body, _ = http_(path, headers={})
        out[path] = f"{status}\n{body}"
    return out


def same(when):
    projects_plugin(False)
    before = all_pages()
    start = time.time()
    projects_plugin()
    took = time.time() - start
    after = all_pages()
    kept = one("SELECT COUNT(*) AS n, SUM(length(value)) AS size FROM plugin_shown WHERE plugin = 'projects'")
    wrong = [path for path in before if before[path] != after[path]]
    if wrong:
        some = "\n".join(list(difflib.unified_diff(before[wrong[0]].splitlines(), after[wrong[0]].splitlines(), "Ichor", "plugin", lineterm="", n=2))[:60])
        check(f"{when}: {len(wrong)} of {len(before)} pages are different, such as {wrong[:6]}", False, some)
    check(f"{when}: the plugin has pages", kept["n"] > 3, kept)
    print(f"{when}: {len(before)} pages are the same. Kept {kept['n']} rows, {kept['size']} bytes. Ready in {took:.1f} s.")


same("as it is")
if "--theme-as-it-is" not in sys.argv:
    # Everything that is hard: a private one that others know, one with nothing, and more versions and posts than fit on a page.
    now = "strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-1 hour')"
    db.execute("UPDATE projects SET is_public = 0 WHERE id = 5")
    db.execute("INSERT INTO projects (id, name, slug, is_public, family, description, sort_order) VALUES (50, 'attic two', 'attic-two', 1, 'games', '# A *title*' || char(10) || char(10) || 'And [a link](https://a.example/?x=1&y=2).', 1), (51, 'Empty', 'empty', 1, '', '', 1)")
    for i in range(45):
        db.execute("INSERT INTO releases (project_id, tag, released_at, prerelease) VALUES (50, ?, ?, ?)", (f"V{i}", f"2026-10-{i % 28 + 1:02}T0{i % 10}:00:00.000+00:00", i % 2))
        db.execute("INSERT INTO posts (title, slug, kind, content, published_on, subject_id) VALUES (?, ?, ?, 'Text', ?, 50)", (f"About it {i}", f"about-it-{i}", ("article", "note", "photo")[i % 3], f"2026-11-{i % 28 + 1:02}T07:00:00.000+00:00"))
    subjects = ["Merge main into dev", "merge x into y", "Merge branches", "Mergers", "merge branching", "WIP", "wip...", "Wip it", "fix(deps)!: x", "fix(api): bump a from 1 to 2", "Bump the version", "bump a from 1 to 2 now", "fixup! no", "", "Ünïcode <b> & more", "build(deps-dev): y", "mergé"]
    for i, subject in enumerate(subjects * 4):
        db.execute(f"INSERT INTO commits (project_id, sha, subject, authored_at) VALUES (?, ?, ?, ?)", (1 if i % 2 else 50, f"{i + 1000:040x}", subject, f"2026-12-{7 + i % 14:02}T06:{i % 60:02}:59.999+00:00"))
    db.execute(f"INSERT INTO commits (project_id, sha, subject, authored_at) VALUES (50, 'abc', 'Now', {now})")
    db.execute("INSERT INTO collected_posts (source, source_id, post_id, data) SELECT 'digest', '2026-12-14:both', id, '{\"projects\": [1, 5, 50]}' FROM posts WHERE slug = 'about-it-1'")
    db.execute("UPDATE posts SET kind = 'digest' WHERE slug = 'about-it-1'")
    db.execute("UPDATE posts SET deleted = 1 WHERE id = 7")
    same("with what is hard")
    db.execute("UPDATE site SET clock_changes = '[[0,345]]'")
    same("on another clock")
done()
