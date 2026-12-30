#!/usr/bin/env python3
"""Check the Projects part of the admin. check_goals.py has the goals.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_making.py [http://localhost:8787]
"""
import base64
import html
import json
import re

from checks import BASE, answers, check, db, done, got, http_, one, pages, plugins_ready, png

SAME = {"Sec-Fetch-Site": "same-origin"}
PROJECTS = "/admin/projects/"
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


# --- Projects
FORGE = "/git.example.com/api/v1/repos/"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


def project(slug):
    return one("SELECT * FROM plugin_projects_projects WHERE slug = ?", slug)


def as_json(x, status=200, **headers):
    return (status, json.dumps(x).encode(), {"X-Kind": "json", **headers})


def act(what, id="", fields=None, files=(), status=200, page="", accept="application/json"):
    return send(PROJECTS + "do/", status, {"_act": what, "_id": id, "_page": page, **(fields or {})}, files, accept)


plugins_ready()
for path in (PROJECTS, PROJECTS + "new/", PROJECTS + "ichor/"):
    check(f"{path} needs the owner", http_(path)[0] == 302)
check("so does deleting", http_(PROJECTS + "do/", {"_act": "delete", "_id": "1"}, SAME)[0] == 302 and project("ichor"))
body = get(PROJECTS)
check("private ones are listed for the owner", re.search(r'class="wb-pill[^"]*">private<', body) and "Kettle" in body)
new = {"name": "vTodo", "status": "active"}
said = act("save", "", {**new, "stack": "Django, Postgres, ", "related[]": ["3", "999"], "description": "It *does* things"}, page="new/")
check("a new project is private", said["text"] == "Saved vTodo. It is private." and project("vtodo")["public"] == 0 and json.loads(project("vtodo")["stack"]) == ["Django", "Postgres"], said)
pk = project("vtodo")["id"]
its = "vtodo/"
check("related goes both ways", rows("SELECT project, other FROM plugin_projects_related WHERE project = ? OR other = ? ORDER BY project", pk, pk) == [(3, pk), (pk, 3)])
page = get(PROJECTS + its)
check("the form has it", 'value="Django, Postgres"' in page and re.search(r'value="3" checked', page) and "It does things" in page)
for bad in ({"name": ""}, {"repo": "not a repo"}, {"slug": "new"}, {"slug": "kettle"}, {"slug": "a b"}, {"color": "red"}, {"status": "x"}, {"family": "x"}, {"live_url": "javascript:x"}, {"started": "2026-02-30"}, {"stack": "x" * 41}, {"repo": "github.com/AVERY/Kettle"}):
    said = act("save", pk, {**new, "slug": "vtodo", "name": "vTodo 2", **bad}, page=its, accept="text/html")
    check(f"{bad} is refused", "Nothing was saved yet." in said, re.sub(r"<[^>]+>|\s+", " ", said)[-2500:])
check("and nothing was saved", project("vtodo")["name"] == "vTodo")
db.execute("UPDATE plugin_projects_projects SET repo_id = '9', forge = 'github', repo = 'me/old', repo_url = 'https://github.com/me/old' WHERE id = ?", (pk,))
keep = {**new, "slug": "vtodo", "repo": "https://github.com/me/old"}
act("save", pk, keep)
check("a repo that isn't touched keeps its id", project("vtodo")["repo_id"] == "9")
act("save", pk, {**keep, "name": "vTodo 2", "repo": "git@git.example.com:me/vtodo.git"})
row = project("vtodo")
check("another one is another", (row["name"], row["forge"], row["repo"], row["repo_url"], row["repo_id"]) == ("vTodo 2", "forgejo", "me/vtodo", "https://git.example.com/me/vtodo", ""), row)
keep["repo"] = row["repo_url"]

for name, data in (("x.svg", b"<html><svg></svg></html>"), ("x.png", b"nope"), ("x.png", png() + b"x" * 1048577)):
    check(f"{name} is refused as a logo", "Nothing was saved yet." in act("save", pk, keep, [("logo", name, data)], page=its, accept="text/html"))
said = act("save", pk, keep, [("logo", "logo.svg", SVG)])
logo = one("SELECT f.* FROM plugin_projects_projects p JOIN files f ON f.id = p.logo WHERE p.id = ?", pk)
s, text, h = http_("/media/" + logo["key"])
check("an SVG can be a logo", s == 200 and text == SVG.decode(), logo)
check("but nothing in it runs", "sandbox" in h["Content-Security-Policy"] and h["X-Content-Type-Options"] == "nosniff", h)
act("save", pk, keep)
check("a form without one keeps it", project("vtodo")["logo"] == logo["id"])
body = get(f"/admin/files/{logo['id']}/")
check("the file says where it is used", "vTodo" in body and "/admin/projects/vtodo/" in body, body[-3000:])
act("save", pk, {**keep, "logo.remove": "yes"})
check("it can go", project("vtodo")["logo"] is None)

shows = lambda: one("SELECT 1 FROM plugin_shown WHERE at = '/projects/vtodo/'")
act("visibility", pk, {"public": "yes"})
check("public is a choice of its own", project("vtodo")["public"] == 1 and shows())
act("save", pk, keep)
check("that saving doesn't undo", project("vtodo")["public"] == 1)
said = act("visibility", pk, {"public": ""})
check("and can be taken back", project("vtodo")["public"] == 0 and not shows())
send(said["undo"]["url"], 200, said["undo"]["fields"])
check("which can be undone too", project("vtodo")["public"] == 1 and shows())
act("visibility", pk, {"public": ""})
act("feature", pk, {"featured": "yes"})
check("on the homepage", project("vtodo")["featured"] == 1)
act("feature", pk, {})
check("and off", project("vtodo")["featured"] == 0)
act("order", "", {"order": f"{pk},3"})
order = [r[0] for r in rows("SELECT id FROM plugin_projects_projects ORDER BY place, name")]
check("the order is kept, with others first", order[-2:] == [pk, 3], order)

# Families are a list of one's own.
games = one("SELECT id, name FROM plugin_projects_families ORDER BY place LIMIT 1")
said = act("families", "", {"families[0].id": games["id"], "families[0].name": "Fun", "families[0].place": "2", "families[1].name": "Fün things", "families[1].place": ""}, page="families/")
check("families change", rows("SELECT name, slug, place FROM plugin_projects_families WHERE name LIKE 'F%' ORDER BY place, id")[-1][:2] == ("Fün things", "fun-things") and one("SELECT name FROM plugin_projects_families WHERE id = ?", games["id"])["name"] == "Fun", rows("SELECT * FROM plugin_projects_families"))
fun = one("SELECT id FROM plugin_projects_families WHERE slug = 'fun-things'")["id"]
act("save", pk, {**keep, "family": fun})
act("families", "", {"families[0].id": fun, "families[0].name": "Fün things", "families[0].remove": "yes"})
check("one that goes takes no project along", project("vtodo")["family"] is None and not one("SELECT 1 FROM plugin_projects_families WHERE id = ?", fun))
check("a name is needed", "Give it a name." in act("families", "", {"families[0].id": games["id"], "families[0].name": "", "families[0].place": "1"}, page="families/", accept="text/html"))

about = {"id": 7, "name": "soup", "full_name": "me/soup", "html_url": "https://git.example.com/me/soup", "default_branch": "dev", "private": False, "description": "Makes soup", "website": "https://soup.example/", "language": "Go", "created_at": "2025-03-04T05:06:07Z"}
pages[FORGE + "me/soup"] = as_json(about)
pages[FORGE + "me/soup/git/trees/dev"] = as_json({"tree": [{"type": "blob", "path": "a/b/logo.svg", "sha": "s1", "size": 9}, {"type": "blob", "path": "web/Logo.svg", "sha": "s2", "size": 9}, {"type": "blob", "path": "logo.png", "sha": "s3", "size": 9}, {"type": "blob", "path": "x/logo.svg", "sha": "s4", "size": 99999999}, {"type": "tree", "path": "logo.svg", "sha": "s5"}]})
packed = base64.b64encode(SVG).decode()
pages[FORGE + "me/soup/git/blobs/s2"] = as_json({"content": packed[:60] + "\n" + packed[60:]})
act("from_repo", "", {"repo": "https://git.example.com/me/soup"})
row = project("soup")
check("a project starts from its repo", (row["description"], json.loads(row["stack"]), row["branch"], row["public"], row["started"], row["live_url"]) == ("Makes soup", ["Go"], "dev", 0, "2025-03-04", "https://soup.example/"), row)
check("with its logo", one("SELECT key FROM files WHERE id = ?", row["logo"])["key"].endswith(".svg"))
pages["/api.github.com/repos/me/limited"] = as_json({}, 403, **{"X-RateLimit-Remaining": "0"})
for repo, why in (("https://git.example.com/me/soup", "soup already uses"), ("https://gitlab.com/me/x", "Add it by hand"), ("me/none", "GitHub has no such thing"), ("me/limited", "rate limit is used up"), ("what", "doesn't look like a repo")):
    check(f"{repo}: {why}", why in act("from_repo", "", {"repo": repo}, page="from-repo/", accept="text/html"))
act("save", row["id"], {"name": "soup", "slug": "soup", "status": "active", "repo": row["repo_url"], "branch": "dev", "logo.remove": "yes"})
check("the logo can be fetched again", act("find_logo", row["id"])["text"] == "Got the logo from the repo." and project("soup")["logo"])
act("find_logo", pk, status=400)
act("find_logo", project("attic")["id"], status=404)
db.execute("UPDATE posts SET subject_id = ? WHERE slug = 'a-draft'", (pk,))
check("a draft about it is there", "wb-mono\">draft" in get(PROJECTS + "vtodo/"))
act("save", pk, {**keep, "related[]": ["3"]})
said = act("delete", pk)
check("deleting keeps the posts", not project("vtodo") and one("SELECT subject_id FROM posts WHERE slug = 'a-draft'")["subject_id"] is None)
get(PROJECTS + "vtodo/", 404)
send(said["undo"]["url"], 200, said["undo"]["fields"])
check("and all of it comes back", project("vtodo")["id"] == pk and one("SELECT subject_id FROM posts WHERE slug = 'a-draft'")["subject_id"] == pk and rows("SELECT project, other FROM plugin_projects_related WHERE project = ? OR other = ? ORDER BY project", pk, pk) == [(3, pk), (pk, 3)], (dict(project("vtodo") or {}), one("SELECT subject_id FROM posts WHERE slug = 'a-draft'"), rows("SELECT id, row_id, slug FROM subjects"), rows("SELECT project, other FROM plugin_projects_related")))


done()
