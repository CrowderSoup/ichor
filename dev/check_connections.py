#!/usr/bin/env python3
"""Check the Connections part of the admin, and the logs of agents and failed requests.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_connections.py [http://localhost:8787]
"""
import hashlib
import html
import json
import re

from checks import BASE, THERE, check, db, done, got, http_, one, pages, plugins_ready, until

SAME = {"Sec-Fetch-Site": "same-origin"}
HOME = "/admin/connections/"
NOW = "strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'"
APP = "https://app.example/"
PAT = "urn:ichor:pat"
db.execute("PRAGMA foreign_keys = ON")
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]["Set-Cookie"].split(";")[0]}


def get(path, status=200):
    s, body, _ = http_(path, headers=owner)
    check(f"{path} is {status}", s == status, (s, body[-1500:]))
    return html.unescape(body)


def act(path, expect=200, /, **fields):
    s, body, _ = http_(path, [(k, x) for k, v in fields.items() for x in (v if isinstance(v, list) else [v])] or b"", {**owner, "Accept": "application/json"})
    check(f"{path} {fields} answers {expect}", s == expect, (s, body[:800]))
    return json.loads(body) if body.startswith("{") else body


def has(where, body, *texts):
    for text in texts:
        check(f"{where} says {text}", text in body, re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", body))[-2500:])


def hasnt(where, body, *texts):
    for text in texts:
        check(f"{where} doesn't say {text}", text not in body, body[-2500:])


def tool(name, token="local-dev-token", **arguments):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}).encode()
    return json.loads(http_("/mcp", body, {"Content-Type": "application/json", "Authorization": f"Bearer {token}"})[1])


# --- Who gets in, and a quiet site
plugins_ready()
for path in ("", "webmentions/", "apps/", "apps/new/", "agents/", "requests/"):
    check(f"{path} needs the owner", http_(HOME + path)[0] == 302)
for path in ("nope/", "apps/0/", "apps/999/", "apps/x/", "webmentions/retry/", "agents/1/", "sending/"):
    get(HOME + path, 404)
body = get(HOME)
has("the overview", body, "GitHub", "Forgejo", "Webmentions", "Nothing is broken.", "For Projects")
hasnt("the overview", body, "gh-secret", "fj-secret", "Check now")

# --- Problems
db.execute(f"INSERT INTO collector_states (name, last_error, last_error_at) VALUES ('projects-github', '<b>Down</b>', {NOW}))")
for name in ("mastodon", "bluesky-reactions", "rss:4", "strava-activity", "plugin-projects", "projects-digests"):
    db.execute(f"INSERT OR REPLACE INTO collector_states (name, last_error, last_error_at) VALUES (?, 'Down too', {NOW}))", (name,))
body = get(HOME)
has("the overview", body, "Mastodon isn't working", "Weekly digests isn't working", "Strava isn't working")
get("/admin/")
db.execute("DELETE FROM collector_states WHERE last_error = 'Down too'")
raw = http_(HOME, headers=owner)[1]
has("the overview", raw, "&lt;b&gt;Down&lt;/b&gt;")
body = get(HOME)
has("the overview", body, "GitHub's webhook isn't working")
hasnt("the overview", body, "Nothing is broken.")
db.execute("DELETE FROM collector_states WHERE name = 'projects-github'")

# --- What a plugin asks for
PLUGIN = HOME + "projects/"
check("its settings need the owner", http_(PLUGIN)[0] == 302)
get(HOME + "goals/", 404)
body = get(PLUGIN)
has("the settings", body, f"{BASE}/hooks/projects/github", "Set on the Worker as GITHUB_WEBHOOK_SECRET.", "Where your Forgejo is mirrored")
hasnt("the settings", body, "gh-secret", "fj-secret")
kept = lambda: {r["name"]: r["value"] for r in db.execute("SELECT name, value FROM plugin_settings WHERE plugin = 'projects'")}
act(PLUGIN, github_token="very secret", github_hook="mine", mirror="https://a.example")
check("a secret is kept encrypted, and the Worker's own stay", set(kept()) == {"github_token"} and "secret" not in kept()["github_token"], kept())
settings = one("SELECT settings FROM plugins WHERE name = 'projects'")["settings"]
check("the plugin gets what isn't secret", "https://github.com" in settings and "secret" not in settings, settings)
body = get(PLUGIN)
has("the settings", body, "Kept. Type another to replace it.")
hasnt("the settings", body, "very secret", kept()["github_token"])
act(PLUGIN, github_token="")
check("an empty field keeps it", set(kept()) == {"github_token"}, kept())
act(PLUGIN, **{"github_token.forget": "yes"})
check("it can go", not kept(), kept())

# --- Webmentions
pages["/linked"] = f'<link rel="webmention" href="/hook"><p>x</p>'
pages["/slow"] = f'<link rel="webmention" href="/slow-hook"><p>x</p>'
send = {"source": f"{BASE}/blog/post/x/", "target": THERE + "/linked", "mention_type": "mention"}
db.execute("UPDATE site SET sends_webmentions = 0, site_url = ''")
check("nothing goes while sending is off", "Sending is off" in act(HOME + "webmentions/", 400, **send)["text"] and not got, got)
check("sending needs an address", "address" in act(HOME + "sending/", 400, on="1")["text"])
db.execute("UPDATE site SET site_url = ?", (BASE,))
act(HOME + "sending/", on="1")
check("sending is on", one("SELECT sends_webmentions AS s FROM site")["s"] == 1 and re.search(r"<input[^>]*data-switch[^>]* checked", get(HOME)))
for _ in range(2):
    check("sending one by hand", act(HOME + "webmentions/", **send)["text"] == "They got it.")
check("it is kept once", one("SELECT COUNT(*) AS n, MIN(status) AS s FROM webmentions WHERE target = ?", THERE + "/linked") == {"n": 1, "s": "accepted"})
check("and went twice", len(got) == 2 and got[0][1]["source"] == send["source"], got)
check("a bad address", http_(HOME + "webmentions/", {**send, "target": "file:///x"}, owner)[0] == 200 and "Enter a valid URL." in http_(HOME + "webmentions/", {**send, "target": "file:///x"}, owner)[1])
act(HOME + "webmentions/", 400, **{**send, "mention_type": "love"})


def mention(n, incoming, status, target=None):
    return db.execute(f"INSERT INTO webmentions (source, target, kind, status, incoming, created_at, updated_at) VALUES (?, ?, 'mention', ?, ?, {NOW}), {NOW})) RETURNING id",
                      (f"https://www.a.test/{n}/", target or f"https://b.test/{n}", status, incoming)).fetchone()["id"]


shown, kept_off = mention("shown", 1, "accepted"), mention("off", 1, "rejected")
late, no = mention("late", 0, "timed_out", THERE + "/linked?2"), mention("no", 0, "rejected")
pages["/linked?2"] = pages["/linked"]
body = get(HOME + "webmentions/")
has("incoming", body, ">a.test/shown<", ">a.test/off<")
hasnt("incoming", body, "a.test/late")
body = get(HOME + "webmentions/?show=timed_out")
has("no answer", body, "a.test/late")
hasnt("no answer", body, "a.test/no<", "a.test/shown")
has("outgoing", get(HOME + "webmentions/?show=outgoing"), "a.test/late", "a.test/no")
hasnt("a search", get(HOME + "webmentions/?q=shown"), "a.test/off")
hasnt("a search for a sign", get(HOME + "webmentions/?q=%25"), "a.test/off")
act(f"{HOME}webmentions/{shown}/delete/", 400)
act(f"{HOME}webmentions/{kept_off}/delete/")
check("only what isn't shown goes", one("SELECT COUNT(*) AS n FROM webmentions WHERE id IN (?, ?)", shown, kept_off)["n"] == 1)
act(f"{HOME}webmentions/{no}/resend/", 400)
act(f"{HOME}webmentions/{shown}/resend/", 404)
check("trying again", act(HOME + "webmentions/retry/")["text"] == "Trying 1 again in the background.")
until("it got there", "SELECT status FROM webmentions WHERE id = ?", late, want={"status": "accepted"})
check("the refused one stays", one("SELECT status FROM webmentions WHERE id = ?", no)["status"] == "rejected")
act(HOME + "sending/")
check("sending is off again", one("SELECT sends_webmentions AS s FROM site")["s"] == 0)

# --- Apps
db.execute("DELETE FROM auth_consents")
db.execute("DELETE FROM auth_clients")
db.execute("DELETE FROM tokens WHERE hash <> ?", (hashlib.sha256(b"local-dev-token").hexdigest(),))


def token(client=APP, days=7, used=0, name=""):
    n = one("SELECT COUNT(*) AS n FROM tokens")["n"]
    return db.execute(f"INSERT INTO tokens (hash, name, scopes, created_at, expires_at, client_id, last_used_at) VALUES (?, ?, 'read create', {NOW}), {NOW}, ?), ?, {NOW}, ?)) RETURNING id",
                      (f"h{n}", name, f"{days} days", client, f"-{used} days")).fetchone()["id"]


def client(address, name=""):
    return db.execute(f"INSERT INTO auth_clients (client_id, name, fetched_at) VALUES (?, ?, {NOW})) RETURNING id", (address, name)).fetchone()["id"]


app = client(APP, "Example App")
mine = token()
token("https://gone.test/", days=-1)
refreshing = token("https://refreshing.test/", days=-1)
db.execute(f"INSERT INTO refresh_tokens (hash, token_id, created_at, expires_at) VALUES ('r', ?, {NOW}), {NOW}, '1 day'))", (refreshing,))
body = get(HOME)
has("apps", body, "Example App", "refreshing.test", "Can read and publish")
hasnt("apps", body, "gone.test")
has("one app", get(f"{HOME}apps/{app}/"), "Can read and publish", "Sign it out")
old, script, recent = token("https://old.test/", used=100), token(PAT, used=100, name="Script"), token(PAT, name="Bridge")
db.execute(f"INSERT INTO auth_consents (client_id, scope, resource, granted, created_at) VALUES ('https://remembered.test/', 'read', '', 'read', {NOW}, '-200 days'))")
has("apps nobody uses", get(HOME), "3 apps you haven't used in 90 days")
check("removing them", act(HOME + "apps/unused/")["text"].startswith("Removed 3 apps."))
revoked = {r["id"]: r["revoked"] for r in db.execute("SELECT id, revoked FROM tokens")}
check("only those", [revoked[x] for x in (mine, old, script, recent)] == [0, 1, 1, 0] and not one("SELECT 1 FROM auth_consents"), revoked)
act(f"{HOME}tokens/{recent}/revoke/")
check("a token ends", one("SELECT revoked FROM tokens WHERE id = ?", recent)["revoked"] == 1)
act(f"{HOME}tokens/9999/revoke/", 404)
db.execute(f"INSERT INTO auth_consents (client_id, scope, resource, granted, created_at) VALUES (?, 'read', '', 'read', {NOW}))", (APP,))
act(f"{HOME}apps/{app}/remove/")
check("removing one ends every way in", one("SELECT revoked FROM tokens WHERE id = ?", mine)["revoked"] == 1 and not one("SELECT 1 FROM auth_consents") and not one("SELECT 1 FROM auth_clients"))

s, _, headers = http_(HOME + "apps/new/", {"client_id": APP, "name": "By hand", "redirect_uris_text": f"{APP}back\r\n{APP}too"}, owner)
row = one("SELECT * FROM auth_clients")
check("an app by hand", s == 302 and headers["Location"] == f"{HOME}apps/{row['id']}/" and json.loads(row["redirect_uris"]) == [APP + "back", APP + "too"], (s, row))
has("its page", get(headers["Location"]), "By hand", f"{APP}back\n{APP}too")
has("a second one", html.unescape(http_(HOME + "apps/new/", {"client_id": APP}, owner)[1]), "That app is here already.")
has("a bad way back", html.unescape(http_(headers["Location"], {"client_id": APP, "redirect_uris_text": APP + "#x"}, owner)[1]), "can't have a #")
has("those before", get(HOME + "apps/"), "1 that signed in before")

# --- A token
s, body, headers = http_(HOME + "apps/", [("name", "My laptop"), ("scopes", "read"), ("scopes", "themes"), ("scopes", "root"), ("expires_in_days", "30")], owner)
new = re.search(r'data-copy-text="([^"]+)"', body)
check("a token is made", s == 200 and new and "no-store" in headers["Cache-Control"], (s, body[-2000:]))
new = new[1]
row = one("SELECT *, julianday(expires_at) - julianday('now') AS days FROM tokens WHERE name = 'My laptop'")
check("only its hash is kept", row["hash"] == hashlib.sha256(new.encode()).hexdigest() and row["scopes"].split() == ["read", "themes"] and 29.9 < row["days"] < 30.1, row)
hasnt("the page later", get(HOME + "apps/"), new)
s, body, _ = http_(HOME + "apps/", {"name": "", "expires_in_days": "7"}, owner)
has("a token without anything", html.unescape(body), "Say what will use it.", "Choose at least one.", "Choose one from the list.")

# --- What agents did
http_("/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "Soup <Bot>", "version": "1"}}}).encode(),
      {"Content-Type": "application/json", "Authorization": f"Bearer {new}"})
check("the new token works", "error" not in tool("list_themes", new))
tool("get_theme", new, slug="no-such-theme", confirm_token="very-secret", note="x" * 900)
rows = [dict(r) for r in db.execute("SELECT * FROM agent_log WHERE token_id = ? ORDER BY id", (row["id"],))]
check("both are written down", [(r["tool"], r["status"], r["client_name"]) for r in rows] == [("list_themes", "ok", "Soup <Bot>"), ("get_theme", "tool_error", "Soup <Bot>")], rows)
check("without secrets or long texts", "very-secret" not in rows[1]["arguments"] and len(rows[1]["arguments"]) < 700 and rows[1]["message"], rows[1])
body = get(HOME + "agents/?status=tool_error&tool=get_theme")
has("the log", body, "Soup <Bot>", '"slug": "no-such-theme"', "didn't work")
hasnt("the log", body, "list_themes ·")
db.execute("DELETE FROM agent_log")
for message in ("Updated Soup. It is public.", "Nothing changed yet. This would publish."):
    db.execute(f"INSERT INTO agent_log (created_at, tool, status, message) VALUES ({NOW}), 'publish_theme', 'ok', ?)", (message,))
db.execute(f"INSERT INTO agent_log (created_at, tool, status, message) VALUES ({NOW}), 'get_theme', 'ok', 'Read')")
post = one("SELECT id, slug FROM posts WHERE deleted = 0 ORDER BY id LIMIT 1")
db.execute(f"INSERT INTO post_revisions (post_id, created_at, action, source, snapshot) VALUES (?, {NOW}), 'update', 'mcp', '{{}}')", (post["id"],))
body = get(HOME)
has("what agents did", body, "<h3>Updated Soup</h3>", "<h3>Edited “", f"/{post['slug']}/")
hasnt("what agents did", body, "Nothing changed yet", "<h3>Read</h3>")
db.execute("DELETE FROM post_revisions WHERE snapshot = '{}'")

# --- Too much at once
until("a fresh minute", "SELECT CAST(strftime('%S', 'now') AS INTEGER) < 45 AS ok", want={"ok": 1}) if one("SELECT CAST(strftime('%S', 'now') AS INTEGER) AS s")["s"] < 45 else __import__("time").sleep(16)
for _ in range(60):
    db.execute(f"INSERT INTO agent_log (created_at, tool, status, token_id) VALUES ({NOW}), 'get_theme', 'ok', ?)", (row["id"],))
said = tool("list_themes", new)["result"]
check("a token has a limit", said["isError"] and said["content"][0]["text"].startswith("Rate limit: 60"), said)
check("others go on", not tool("list_themes")["result"]["isError"])

# --- Failed requests
db.execute("DELETE FROM failed_requests")
http_("/micropub?access_token=aaa-secret", {"h": "entry", "content": "soup", "access_token": "bbb-secret"}, {"User-Agent": "Pot/1"})
http_("/indieauth/token", {"grant_type": "authorization_code", "code": "ccc-secret", "client_id": APP})
http_("/micropub", b"{not json eee-secret", {"Content-Type": "application/json", "Authorization": "Bearer local-dev-token"})
http_("/no-such-page/")
rows = [dict(r) for r in db.execute("SELECT * FROM failed_requests ORDER BY id")]
check("three are written down", [r["source"] for r in rows] == ["micropub", "indieauth", "micropub"] and all(r["error"] for r in rows), rows)
check("without their secrets", not re.search(r"\w{3}-secret|local-dev-token", json.dumps(rows)), rows)
body = get(HOME + "requests/?source=micropub")
has("failed requests", body, '"soup"', "Pot/1")
hasnt("failed requests", body, "/indieauth/token")
hasnt("a search in them", get(HOME + "requests/?q=soup"), "/indieauth/token")
has("the overview", get(HOME), "3 requests to your site's own endpoints failed this week")
done()
