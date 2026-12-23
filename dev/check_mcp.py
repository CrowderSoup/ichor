#!/usr/bin/env python3
"""Drive a running `npm run dev` over MCP and HTTP, the way a theme author's agent does.

    python3 dev/check_mcp.py [http://localhost:8787] [a theme folder to load as well]

It needs dev/seed. It makes themes named check-*, and leaves the built-in theme active.
"""
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8787"
TOKEN = "local-dev-token"
RUN = str(int(time.time()))
passed = 0


def http(path, method="GET", body=None, headers=None):
    url = path if path.startswith("http") else BASE + path
    request = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=60) as r:
            return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers


def rpc(method, params=None, token=TOKEN, **headers):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}).encode()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    status, raw, _ = http("/mcp", "POST", body, {"Content-Type": "application/json", **headers})
    return status, json.loads(raw)


def call(name, **arguments):
    status, reply = rpc("tools/call", {"name": name, "arguments": arguments})
    assert status == 200 and "result" in reply, (name, status, reply)
    result = reply["result"]
    if result["isError"]:
        return result["content"][0]["text"]
    assert json.loads(result["content"][0]["text"]) == result["structuredContent"]
    return result["structuredContent"]


def confirm(name, **arguments):
    plan = call(name, **arguments)
    assert isinstance(plan, dict) and plan["confirm_token"], plan
    return plan, call(name, **arguments, confirm_token=plan["confirm_token"])


def check(what, ok, detail=""):
    global passed
    if not ok:
        sys.exit(f"FAILED: {what}\n{str(detail)[:3000]}")
    passed += 1
    print("ok", what)


def page(path):
    status, body, headers = http(path)
    return status, body.decode(errors="replace"), headers


# the protocol
check("no token is refused", rpc("ping", token=None)[0] == 401)
check("a wrong token is refused", rpc("ping", token="nope")[0] == 401)
check("another site's page is refused", rpc("ping", Origin="https://evil.example")[0] == 403)
check("GET is refused", http("/mcp")[0] == 405)
check("initialize", rpc("initialize", {"protocolVersion": "2025-06-18"})[1]["result"]["protocolVersion"] == "2025-06-18")
tools = rpc("tools/list")[1]["result"]["tools"]
check("tools/list", {"create_theme", "publish_theme", "get_site"} <= {t["name"] for t in tools} and all("scopes" not in t for t in tools), tools)
check("bad arguments", "slug is required" in call("get_theme"), call("get_theme"))
check("the contract", "templates" in call("get_theme_contract"))

# create, preview, edit
confirm("activate_theme", slug="webstead-default-2026") if call("list_themes")["active_theme"] != "webstead-default-2026" else None
slug = f"check-{RUN}"
made = call("create_theme", slug=slug, label="Check Theme", copy_from="webstead-default-2026")
check("create_theme", isinstance(made, dict) and made["valid"], made)
status, html, headers = page(made["preview_url"])
check("preview renders", status == 200 and slug in html and headers["X-Robots-Tag"], (status, html))
css = re.search(r'href="(/theme-files/[^"]+\.css)"', html)
check("its stylesheet loads", css and http(css[1])[0] == 200 and http(css[1])[2]["Content-Type"].startswith("text/css"), html)
check("templates aren't public", http(re.sub("static/.*", "templates/base.html", css[1]))[0] == 404)
check("the live site doesn't change", slug not in page("/")[1])
check("a changed preview link shows the live site", slug not in page(made["preview_url"][:-1] + "!")[1])

_, first = confirm("activate_theme", slug=slug)
check("activate_theme", first["active"] is True, first)
check("it is live", re.search(r"/theme-files/\d+/", page("/")[1]))

base = call("read_theme_file", slug=slug, path="templates/base.html")
check("read_theme_file", "<body" in base["content"], base)
save = call("save_theme_draft", slug=slug, edits=[{"path": "templates/base.html", "find": "</body>", "replace": f"<p>Édité {RUN} — “ok”</p>\n</body>"}])
check("an edit makes a draft", save["valid"] and len(save["files"]) == 1, save)
check("the draft isn't live", f"Édité {RUN}" not in page("/")[1])
check("the draft's preview has it", f"Édité {RUN} — “ok”" in page(save["preview_url"])[1])
bad = call("save_theme_draft", slug=slug, edits=[{"path": "templates/base.html", "find": "</body>", "replace": "{% if x %}</body>"}])
check("a broken template is refused, with its line", bad["valid"] is False and bad["issues"][0]["line"], bad)
bad = call("save_theme_draft", slug=slug, files=[{"path": "templates/x.html", "text": "{% load os %}\n{% include 'nope.html' %}"}, {"path": "../x", "text": ""}])
check("an unsafe path is refused", bad["issues"][0]["code"] == "unsafe_path", bad)
bad = call("save_theme_draft", slug=slug, files=[{"path": "templates/x.html", "text": "{% load os %}"}])
check("a blocked library is refused", bad["issues"][0]["code"] == "blocked_library", bad)
bad = call("save_theme_draft", slug=slug, files=[{"path": "templates/x.html", "text": "{% include 'nope.html' %}"}])
check("a missing include is refused", bad["issues"][0]["code"] == "missing_template", bad)
text = call("save_theme_draft", slug=slug, edits=[{"path": "templates/base.html", "find": "not in there", "replace": ""}])
check("an edit must match", "doesn't contain" in text, text)
text = call("save_theme_draft", slug=slug, expected_base=1, delete=["templates/base.html"])
check("a stale save is refused", "The theme changed since" in text, text)

plan, done = confirm("publish_theme", slug=slug, note="a line at the end")
check("publish_theme", done["live"] and done["published"]["revision"] == 2 and plan["plan"]["files"]["changed"] == ["templates/base.html"], done)
check("the live site has it", f"Édité {RUN}" in page("/")[1])
text = call("publish_theme", slug=slug, confirm_token=plan["confirm_token"])
check("a used token is refused", isinstance(text, str), text)
_, done = confirm("revert_theme", slug=slug, revision=1)
check("revert_theme", done["published"]["revision"] == 3 and f"Édité {RUN}" not in page("/")[1], done)
info = call("get_theme", slug=slug)
check("get_theme", [r["revision"] for r in info["revisions"]] == [3, 2, 1] and info["draft"] is None, info)

# uploads
png = bytes.fromhex("89504e470d0a1a0a") + bytes(range(256)) * 40
up = call("create_theme_upload")
status, raw, _ = http(up["url"], "PUT", png)
check("an upload arrives", status == 200 and json.loads(raw)["bytes"] == len(png), raw)
save = call("save_theme_draft", slug=slug, files=[{"path": "static/img/x.png", "upload_id": up["upload_id"]}])
check("an upload is saved", save["files"][0]["bytes"] == len(png), save)
status, raw, headers = http(call("get_theme", slug=slug)["static_url"] + "img/x.png")
check("and served as it was", raw == png and headers["Content-Type"] == "image/png", (status, headers))
text = call("save_theme_draft", slug=slug, files=[{"path": "static/img/y.png", "upload_id": up["upload_id"]}])
check("an upload is for one use", "already used" in text, text)
check("a wrong upload URL is refused", http(up["url"] + "x", "PUT", b"x")[0] == 403)
check("discard_theme_draft", call("discard_theme_draft", slug=slug)["discarded"])

for i, folder in enumerate(sys.argv[2:]):
    root = Path(folder)
    files = []
    for f in sorted(p for p in root.rglob("*") if p.is_file()):
        path = f.relative_to(root).as_posix()
        if path != "theme.json" and not path.startswith(("templates/", "static/")):
            continue
        up = call("create_theme_upload")
        http(up["url"], "PUT", f.read_bytes())
        files.append({"path": path, "upload_id": up["upload_id"]})
    own = json.loads((root / "theme.json").read_text())["slug"]
    if own not in [t["slug"] for t in call("list_themes")["themes"]]:
        made = call("create_theme", slug=own, label=own.title(), files=files)
    else:
        made = call("save_theme_draft", slug=own, files=files, mode="replace")
    check(f"{own} is valid", isinstance(made, dict) and made["valid"], json.dumps(made, indent=1))
    token = made["preview_url"].split("?")[1]
    for path in ["/", "/blog/", "/blog/?tag=blood", "/blog/?kind=like,reply,activity", "/writing/", "/writing/?q=blood", "/now/", "/about/", "/page/colophon/",
                 "/blog/post/hello-from-blood/", "/blog/post/morning-run/", "/blog/post/a-reply/", "/blog/post/a-like/", "/blog/post/a-note/", "/blog/post/ichor-v0-1/",
                 "/stream/", "/stream/?all=1&page=2", "/projects/", "/projects/ichor/", "/projects/kettle/", "/blog/post/activity-0/"]:
        status, html, _ = page(path + ("&" if "?" in path else "?") + token)
        check(f"{own} {path}", status == 200 and own in html, (status, html))
    check(f"{own} 404", page("/nope?" + token)[0] == 404)

confirm("activate_theme", slug="webstead-default-2026")
print(f"{passed} checks passed")
