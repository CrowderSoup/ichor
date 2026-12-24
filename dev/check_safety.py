#!/usr/bin/env python3
"""Try what someone with bad intentions would, as a stranger and with a token that may do little.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_safety.py [http://localhost:8787]
"""
import hashlib
import json
import time

from checks import BASE, THERE, check, cron, db, done, http_, one, pages

SAME = {"Sec-Fetch-Site": "same-origin"}
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}
SCRIPT = "<img src=x onerror=alert(1)>"


def token(scopes):
    raw = "safe-" + scopes.replace(" ", "-")
    db.execute("INSERT OR IGNORE INTO tokens (hash, name, scopes, created_at) VALUES (?, 'check', ?, '2026-01-01')", (hashlib.sha256(raw.encode()).hexdigest(), scopes))
    return {"Authorization": f"Bearer {raw}"}


def call(scopes, name, **arguments):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}).encode()
    status, reply, _ = http_("/mcp", body, {**token(scopes), "Content-Type": "application/json"})
    result = json.loads(reply)["result"]
    return result["content"][0]["text"] if result["isError"] else result["structuredContent"]


def micropub(scopes, data):
    return http_("/micropub", json.dumps(data).encode(), {**token(scopes), "Content-Type": "application/json"})


def quick(what, seconds, ask):
    start = time.time()
    reply = ask()
    took = time.time() - start
    check(f"{what} is quick", took < seconds, f"{took:.1f} s")
    return reply


# --- Tokens and scripts
for bad in (SCRIPT, "<script>x</script>", "[x](javascript:alert(1))", '<p>x</p></1 a="><img src=x onerror=alert(1)>">'):
    said = call("read draft", "create_post", kind="note", content=bad)
    check(f"a token can't draft {bad}", isinstance(said, str) and "could run a script" in said, said)
    status, said, _ = micropub("create", {"type": ["h-entry"], "properties": {"content": [bad]}})
    check("nor send it with Micropub", status == 400 and "could run a script" in said, (status, said))
    said = call("read site", "upsert_page", slug="bad", title="Bad", content=bad)
    check("nor have it as a page", isinstance(said, str) and "could run a script" in said, said)
status, said, _ = micropub("create", {"type": ["h-entry"], "properties": {"content": [{"html": SCRIPT}]}})
check("nor as Micropub's HTML", status == 400 or SCRIPT not in http_(_["Location"])[1], (status, said))
for value in ({"$safe": SCRIPT}, "javascript:alert(1)"):
    status, said, headers = micropub("create", {"type": ["h-entry"], "properties": {"content": ["fine"], "bookmark-of": [value], "x-thing": [value]}})
    page = http_(headers["Location"])[1] if status == 201 else ""
    check(f"nor hidden in a property: {value}", SCRIPT not in page and 'href="javascript:' not in page, page[-3000:])

draft = call("read draft", "create_post", kind="note", content="A draft for safety")
_, page, headers = http_(draft["preview_url"])
rule = headers["Content-Security-Policy"] or ""
check("a preview is in a sandbox", "A draft for safety" in page and rule.startswith("sandbox") and "allow-same-origin" not in rule and headers["Cache-Control"] == "private, no-store", dict(headers))

# --- Tokens and what is public
public = call("read draft create", "create_post", kind="note", content="Was public once", status="published")
gone = call("read draft create update", "update_post", id=public["id"], replace={"post-status": ["draft"]})
last = one("SELECT id FROM post_revisions WHERE post_id = ? ORDER BY id DESC LIMIT 1", public["id"])["id"]
check("it is a draft again", isinstance(gone, dict) and gone["status"] == "draft", gone)
said = call("read update", "revert_post", id=public["id"], revision_id=last)
check("going back can't publish", isinstance(said, str) and "create" in said and "status" in said, said)
slug = one("SELECT slug FROM posts WHERE deleted = 0 AND published_on IS NOT NULL AND published_on < '2026-12-01' ORDER BY id LIMIT 1")["slug"]
status, said, _ = micropub("update", {"action": "update", "url": f"/blog/post/{slug}/", "replace": {"post-status": ["draft"]}})
check("nor Micropub take a post away", status in (401, 403) and http_(f"/blog/post/{slug}/")[0] == 200, (status, said))

# --- Files
edge = "----edge7"
svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
body = f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="x.svg"\r\nContent-Type: image/svg+xml\r\n\r\n'.encode() + svg + f"\r\n--{edge}--\r\n".encode()
status, said, headers = http_("/micropub/media", body, {**token("create media"), "Content-Type": f"multipart/form-data; boundary={edge}"})
if status == 201:
    path = "/media/" + headers["Location"].split("/media/")[1]
    for p in (path, path[:-1] + "%67", path[:-3] + "%73vg"):
        _, _, headers = http_(p)
        check(f"{p} can't run scripts", "sandbox" in (headers["Content-Security-Policy"] or ""), dict(headers))
else:
    check("an SVG isn't taken", status == 400, (status, said))

# --- Strangers
secret = "a-tag-only-drafts-have"
call("read draft", "create_post", kind="note", content="x", tags=[secret])
check("tags of drafts aren't told", secret not in http_("/blog/tags/suggest/?q=a-tag-only")[1] and http_(f"/blog/tag/{secret}")[0] == 404)
check("a large body from a stranger is refused", http_("/nothing", b"x" * 3_000_000)[0] == 413)
quick("a refusal with a thousand names", 3, lambda: http_("/indieauth/token?" + "a&" * 8000))
pages["/heavy"] = "<b>" * 40000 + "</x>" * 40000
pages["/wide"] = "<a " + " ".join(f"a{n}" for n in range(40000)) + ">x</a>"
quick("someone else's sign-in", 1, lambda: http_(f"/indieauth/authorize?response_type=code&client_id={THERE}/heavy&redirect_uri={THERE}/x&state=1"))
check("and nothing is kept of it", not one("SELECT 1 FROM auth_clients WHERE client_id LIKE '%/heavy'"))
check("a link can't have this site ask around", http_(f"/indieauth/login?me={THERE}/heavy", headers={"Sec-Fetch-Site": "cross-site"})[0] == 403)
target = f"/blog/post/{slug}/"
for path in ("/heavy", "/wide"):
    http_("/webmention", {"source": THERE + path, "target": BASE + target})
quick("checking mentions from pages made to be slow", 10, cron)
codes = [http_("/webmention", {"source": f"{THERE}/many?{n}", "target": BASE + target})[0] for n in range(30)]
check("mentions from one place are limited", one("SELECT COUNT(*) AS n FROM webmentions WHERE source LIKE '%/many?%' AND status = 'pending'")["n"] <= 21, codes)
db.execute("DELETE FROM failed_requests")
for n in range(299):
    db.execute("INSERT INTO failed_requests (created_at, source, method, path, status_code) VALUES (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'), 'micropub', 'GET', '/micropub', 401)")
for n in range(4):
    http_("/micropub", b"{}", {"Content-Type": "application/json"})
check("so many refusals are written down in an hour", one("SELECT COUNT(*) AS n FROM failed_requests")["n"] == 300, one("SELECT COUNT(*) AS n FROM failed_requests"))
db.execute("UPDATE failed_requests SET created_at = '2026-12-01T00:00:00.000+00:00'")
http_("/micropub", b"{}", {"Content-Type": "application/json"})
check("and more in the next", one("SELECT COUNT(*) AS n FROM failed_requests WHERE created_at > '2026-12-02'")["n"] == 1)


def visit_as(name):
    http_("/now/", headers={"User-Agent": name})
    for _ in range(30):
        time.sleep(0.1)
        row = one("SELECT a.name FROM visits v JOIN agents a ON a.id = v.agent_id ORDER BY v.id DESC LIMIT 1")
        if row and row["name"] != "":
            seen = row["name"]
            if seen == name or seen.startswith("(one of"):
                return seen
    return None


time.sleep(61 - time.time() % 60)  # One address is only counted so often in a minute.
check("a new browser is written down", visit_as("Fresh/1") == "Fresh/1")
top = one("SELECT MAX(id) AS n FROM agents")["n"]
db.execute("INSERT INTO agents (id, name, first_seen) VALUES (?, 'Made up', date('now'))", (top + 2000,))
check("the names of too many in a day aren't", (visit_as("Fresh/2") or "").startswith("(one of"))
check("one that is known still counts as itself", visit_as("Fresh/1") == "Fresh/1")
db.execute("UPDATE agents SET first_seen = '2026-12-01'")
check("and tomorrow there is room again", visit_as("Fresh/3") == "Fresh/3")
check("the site is fine", http_("/")[0] == 200 and http_("/healthz")[0] == 200)
done()
