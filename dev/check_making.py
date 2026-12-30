#!/usr/bin/env python3
"""Check the Projects part of the admin. check_goals.py has the goals.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_making.py [http://localhost:8787]
"""
import base64
import html
import json
import re

from checks import BASE, answers, check, db, done, got, http_, one, pages, png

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
    return one("SELECT * FROM projects WHERE slug = ?", slug)


def as_json(x, status=200, **headers):
    return (status, json.dumps(x).encode(), {"X-Kind": "json", **headers})


for path in (PROJECTS, PROJECTS + "new/", PROJECTS + "ichor/"):
    check(f"{path} needs the owner", http_(path)[0] == 302)
check("so does deleting", http_(PROJECTS + "ichor/delete/", {}, SAME)[0] == 302 and project("ichor"))
body = get(PROJECTS)
check("private ones are listed for the owner", "private</span>" in body and "Kettle" in body)
new = {"name": "vTodo", "status": "active"}
said = send(PROJECTS + "new/", 200, {**new, "stack_text": "Django, Postgres, ", "related_projects": ["3", "999"], "description": "It *does* things"})
check("a new project is private", said["text"] == "Saved vTodo. It is private." and project("vtodo")["is_public"] == 0 and json.loads(project("vtodo")["stack"]) == ["Django", "Postgres"], said)
pk = project("vtodo")["id"]
check("related goes both ways", rows("SELECT project_id, other_id FROM related_projects WHERE project_id = ? OR other_id = ?", pk, pk) == [(3, pk), (pk, 3)])
page = get(PROJECTS + "vtodo/")
check("the form has it", 'value="Django, Postgres"' in page and re.search(r'value="3" checked', page) and "It does things" in page)
for bad in ({"name": ""}, {"repo": "not a repo"}, {"slug": "new"}, {"slug": "kettle"}, {"slug": "a b"}, {"color": "red"}, {"status": "x"}, {"family": "x"}, {"live_url": "javascript:x"}, {"started_on": "2026-02-30"}, {"stack_text": "x" * 41}, {"repo": "github.com/AVERY/Kettle"}):
    check(f"{bad} is refused", "Nothing was saved." in send(PROJECTS + "vtodo/", 200, {**new, "slug": "vtodo", "name": "vTodo 2", **bad}, accept="text/html"), bad)
check("and nothing was saved", project("vtodo")["name"] == "vTodo")
db.execute("UPDATE projects SET repo_id = '9', forge = 'github', repo_name = 'me/old', repo_url = 'https://github.com/me/old' WHERE id = ?", (pk,))
keep = {**new, "slug": "vtodo", "repo": "https://github.com/me/old"}
send(PROJECTS + "vtodo/", 200, keep)
check("a repo that isn't touched keeps its id", project("vtodo")["repo_id"] == "9")
send(PROJECTS + "vtodo/", 200, {**keep, "name": "vTodo 2", "repo": "git@git.example.com:me/vtodo.git"})
row = project("vtodo")
check("another one is another", (row["name"], row["forge"], row["repo_name"], row["repo_url"], row["repo_id"]) == ("vTodo 2", "forgejo", "me/vtodo", "https://git.example.com/me/vtodo", ""), row)
keep["repo"] = row["repo_url"]

for name, data in (("x.svg", b"<html><svg></svg></html>"), ("x.png", b"nope"), ("x.png", png() + b"x" * 1048577)):
    check(f"{name} is refused as a logo", "Nothing was saved." in send(PROJECTS + "vtodo/", 200, keep, [("logo_upload", name, data)], accept="text/html"))
send(PROJECTS + "vtodo/", 200, keep, [("logo_upload", "logo.svg", SVG)])
logo = one("SELECT f.* FROM projects p JOIN files f ON f.id = p.logo_id WHERE p.id = ?", pk)
s, text, h = http_("/media/" + logo["key"])
check("an SVG can be a logo", s == 200 and text == SVG.decode() and logo["alt_text"] == "vTodo logo", logo)
check("but nothing in it runs", "sandbox" in h["Content-Security-Policy"] and h["X-Content-Type-Options"] == "nosniff", h)
send(PROJECTS + "vtodo/", 200, keep)
check("a form without one keeps it", project("vtodo")["logo_id"] == logo["id"])
send(PROJECTS + "vtodo/", 200, {**keep, "remove_logo": "on"})
check("it can go", project("vtodo")["logo_id"] is None)

send(PROJECTS + "vtodo/visibility/", 200, {"public": "1"})
check("public is a choice of its own", project("vtodo")["is_public"] == 1)
send(PROJECTS + "vtodo/", 200, keep)
check("that saving doesn't undo", project("vtodo")["is_public"] == 1)
send(PROJECTS + "vtodo/visibility/", 200, {"public": "0"})
check("and can be taken back", project("vtodo")["is_public"] == 0)
send(PROJECTS + "vtodo/feature/", 200, {"featured": "on"})
check("on the homepage", project("vtodo")["featured"] == 1)
send(PROJECTS + "vtodo/feature/", 200, {})
check("and off", project("vtodo")["featured"] == 0)
send(PROJECTS + "order/", 200, {"order": f"{pk},3"})
order = [r[0] for r in rows("SELECT id FROM projects ORDER BY sort_order, name")]
check("the order is kept, with others first", order[-2:] == [pk, 3], order)

about = {"id": 7, "name": "soup", "full_name": "me/soup", "html_url": "https://git.example.com/me/soup", "default_branch": "dev", "private": False, "description": "Makes soup", "website": "https://soup.example/", "language": "Go", "created_at": "2025-03-04T05:06:07Z"}
pages[FORGE + "me/soup"] = as_json(about)
pages[FORGE + "me/soup/git/trees/dev"] = as_json({"tree": [{"type": "blob", "path": "a/b/logo.svg", "sha": "s1", "size": 9}, {"type": "blob", "path": "web/Logo.svg", "sha": "s2", "size": 9}, {"type": "blob", "path": "logo.png", "sha": "s3", "size": 9}, {"type": "blob", "path": "x/logo.svg", "sha": "s4", "size": 99999999}, {"type": "tree", "path": "logo.svg", "sha": "s5"}]})
packed = base64.b64encode(SVG).decode()
pages[FORGE + "me/soup/git/blobs/s2"] = as_json({"content": packed[:60] + "\n" + packed[60:]})
send(PROJECTS + "from-repo/", 200, {"repo": "https://git.example.com/me/soup"})
row = project("soup")
check("a project starts from its repo", (row["description"], json.loads(row["stack"]), row["default_branch"], row["is_public"], row["started_on"], row["live_url"]) == ("Makes soup", ["Go"], "dev", 0, "2025-03-04", "https://soup.example/"), row)
check("with its logo", one("SELECT key FROM files WHERE id = ?", row["logo_id"])["key"].endswith(".svg"))
pages["/api.github.com/repos/me/limited"] = as_json({}, 403, **{"X-RateLimit-Remaining": "0"})
for repo, why in (("https://git.example.com/me/soup", "soup already uses"), ("https://gitlab.com/me/x", "Add it by hand"), ("me/none", "GitHub has no such repository"), ("me/limited", "rate limit is used up"), ("what", "doesn't look like a repo")):
    check(f"{repo}: {why}", why in send(PROJECTS + "from-repo/", 200, {"repo": repo}, accept="text/html"))
send(PROJECTS + "soup/", 200, {"name": "soup", "slug": "soup", "status": "active", "repo": row["repo_url"], "default_branch": "dev", "remove_logo": "on"})
check("the logo can be fetched again", send(PROJECTS + "soup/logo/", 200, {})["text"] == "Got the logo from the repo." and project("soup")["logo_id"])
send(PROJECTS + "vtodo/logo/", 400, {})
send(PROJECTS + "attic/logo/", 404, {})
db.execute("UPDATE posts SET project_id = ? WHERE slug = 'a-draft'", (pk,))
check("a draft about it is there", "wb-mono\">draft" in get(PROJECTS + "vtodo/"))
send(PROJECTS + "vtodo/delete/", 200, {})
check("deleting keeps the posts", not project("vtodo") and one("SELECT project_id FROM posts WHERE slug = 'a-draft'")["project_id"] is None)
get(PROJECTS + "vtodo/", 404)


done()
