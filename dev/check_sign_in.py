#!/usr/bin/env python3
"""Check signing in, IndieAuth and visitors' logins, with a pretend app and a pretend visitor's site.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_sign_in.py [http://localhost:8787]
"""
import base64
import hashlib
import json
import re
import urllib.parse

from checks import BASE, THERE, answers, check, done, got, http_, one, pages, until

APP = f"{THERE}/app/client.json"
BACK = f"{THERE}/app/back"
VERIFIER = "v" * 50
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()
MCP = f"{BASE}/mcp"
SAME = {"Sec-Fetch-Site": "same-origin"}


def js(reply):
    return reply[0], json.loads(reply[1])


def params(url):
    return dict(urllib.parse.parse_qsl(urllib.parse.urlparse(url).query, keep_blank_values=True))


def cookie(headers, name):
    for v in headers.get_all("Set-Cookie") or []:
        if v.startswith(name + "="):
            return v.split(";")[0]
    return ""


# --- The owner
status, body, headers = http_("/admin/login/?next=/blog/")
check("the login page", status == 200 and 'name="next" value="/blog/"' in body and headers["X-Frame-Options"] == "DENY", body)
check("a wrong key is refused", http_("/admin/login/", {"key": "nope"}, SAME)[0] == 403)
check("a form from another site is refused", http_("/admin/login/", {"key": "local-owner-key"}, {"Sec-Fetch-Site": "cross-site"})[0] == 403)
check("and by its origin, in an old browser", http_("/admin/login/", {"key": "local-owner-key"}, {"Origin": "https://evil.example"})[0] == 403)
for bad in ("//evil.example/", "https://evil.example/", "/\\evil.example", "javascript:alert(1)"):
    check(f"next can't be {bad}", http_("/admin/login/", {"key": "local-owner-key", "next": bad}, SAME)[2]["Location"] == "/")
status, _, headers = http_("/admin/login/", {"key": "local-owner-key", "next": "/blog/"}, SAME)
check("the key signs in", status == 302 and headers["Location"] == "/blog/", (status, headers))
check("the cookie is kept from scripts", "HttpOnly; SameSite=Lax" in headers["Set-Cookie"])
owner = {"Cookie": cookie(headers, "ichor_session"), **SAME}
check("the cookie itself isn't stored", not one("SELECT 1 FROM sessions WHERE hash = ?", owner["Cookie"].split("=")[1]))
check("a draft is hidden", http_("/blog/post/a-draft/")[0] == 404)
status, body, headers = http_("/blog/post/a-draft/", headers=owner)
check("but not from the owner", status == 200 and "a draft" in body and headers["Cache-Control"] == "private, no-store", (status, body[:300]))

# --- Documents
status, about = js(http_("/.well-known/oauth-authorization-server"))
check("the server's metadata", about["issuer"] == BASE and about["token_endpoint"] == f"{BASE}/indieauth/token" and about == js(http_("/indieauth/metadata"))[1])
check("the MCP endpoint's", js(http_("/.well-known/oauth-protected-resource/mcp"))[1]["resource"] == MCP)
check("and the root's", js(http_("/.well-known/oauth-protected-resource"))[1]["resource"] == BASE)
status, _, headers = http_("/mcp", b"{}")
check("MCP says where to get a token", status == 401 and f'resource_metadata="{BASE}/.well-known/oauth-protected-resource/mcp"' in headers["WWW-Authenticate"], headers)

# --- An app
pages["/app/client.json"] = (200, json.dumps({"client_id": APP, "client_name": "Pretend <b>app</b>", "redirect_uris": [BACK, "http://127.0.0.1/cb"]}).encode(), {"X-Kind": "json"})


def asking(**more):
    q = {"response_type": "code", "client_id": APP, "redirect_uri": BACK, "state": "s 1&2", "code_challenge": CHALLENGE, "code_challenge_method": "S256", "scope": "create update", **more}
    return "/indieauth/authorize?" + urllib.parse.urlencode({k: v for k, v in q.items() if v is not None})


status, _, headers = http_(asking())
check("the owner has to sign in first", status == 302 and headers["Location"].startswith("/admin/login/?next=/indieauth/authorize%3F"), headers["Location"])
back = params(headers["Location"])["next"]
check("and comes back to the same request", back == asking(), back)
for what, more in {
    "another redirect": {"redirect_uri": "https://evil.example/"}, "a redirect with the app's as a user": {"redirect_uri": BACK.replace("//", "//x@")}, "no challenge": {"code_challenge": None},
    "a plain challenge": {"code_challenge_method": "plain"}, "someone else": {"me": "https://someone.example/"}, "a token right away": {"response_type": "token"}, "no app": {"client_id": None},
}.items():
    status, body, headers = http_(asking(**more), headers=owner)
    check(f"{what} is refused on the page itself", status == 400 and "IndieAuth error" in body and not headers["Location"], (status, body[:200]))
status, body, headers = http_(asking(me=BASE), headers=owner)
check("the consent page", status == 200 and "Pretend &lt;b&gt;app" in body and "update" in body and headers["X-Frame-Options"] == "DENY", body[:3000])
form = dict(re.findall(r'<input type="hidden" name="(\w+)" value="([^"]*)"', body))
form = {k: v.replace("&amp;", "&") for k, v in form.items()}


def decide(form, headers=owner, **more):
    return http_("/indieauth/authorize", {**form, "decision": "approve", **more}, headers)


check("another site can't approve", decide(form, {**owner, "Sec-Fetch-Site": "cross-site"})[0] == 403)
check("nor a stranger", decide(form, SAME)[2]["Location"].startswith("/admin/login/"))
status, _, headers = decide(form, decision="deny")
check("no is no", status == 302 and params(headers["Location"]) == {"error": "access_denied", "state": "s 1&2", "iss": BASE}, headers["Location"])
check("an approval needs its request", decide(form)[0] == 400)


def code(remember="", **more):
    status, body, headers = http_(asking(**more), headers=owner)
    if status == 302:
        return params(headers["Location"])["code"]
    form = {k: v.replace("&amp;", "&") for k, v in re.findall(r'<input type="hidden" name="(\w+)" value="([^"]*)"', body)}
    chosen = [("scope_choice", s) for s in re.findall(r'name="scope_choice" value="(\w+)" checked', body)]
    status, _, headers = http_("/indieauth/authorize", [*form.items(), *chosen, ("decision", "approve"), ("remember", remember)], owner)
    answer = params(headers["Location"])
    check("yes gives a code", status == 302 and headers["Location"].startswith(more.get("redirect_uri", BACK) + "?") and answer["state"] == "s 1&2" and answer["iss"] == BASE, headers["Location"])
    return answer["code"]


def trade(code, path="/indieauth/token", **more):
    return js(http_(path, {"grant_type": "authorization_code", "code": code, "client_id": APP, "redirect_uri": BACK, "code_verifier": VERIFIER, **more}))


c = code()
for what, more in {"the wrong verifier": {"code_verifier": "x" * 50}, "another app": {"client_id": f"{THERE}/other"}, "another redirect": {"redirect_uri": BACK + "/x"}, "an MCP token for a Micropub one": {"resource": MCP}}.items():
    check(f"{what} gets nothing", trade(c, **more)[0] == 400)
status, t = trade(c)
check("a code gives a token", status == 200 and t["token_type"] == "Bearer" and t["scope"] == "create update" and t["me"] == BASE + "/" and t["expires_in"] == 2592000 and "refresh_token" not in t, t)
check("once", trade(c) == (400, {"error": "invalid_grant"}))
check("a code can just say who this is", trade(code(), "/indieauth/authorize") == (200, {"me": BASE + "/"}))
bearer = {"Authorization": f"Bearer {t['access_token']}"}
status, seen = js(http_("/indieauth/introspect", {"token": t["access_token"]}))
check("introspection", seen["active"] and seen["client_id"] == APP and "aud" not in seen and seen["exp"] - seen["iat"] == 2592000, seen)
check("the old way to ask", js(http_("/indieauth/token", headers=bearer))[1] == seen)
check("who is it", js(http_("/indieauth/userinfo", headers=bearer))[1]["me"] == BASE + "/")
check("it isn't for MCP", http_("/mcp", b"{}", bearer)[0] == 401)
check("revoking", http_("/indieauth/revoke", {"token": t["access_token"]})[0] == 200 and js(http_("/indieauth/introspect", {"token": t["access_token"]}))[1] == {"active": False})
check("revoking nothing is fine", http_("/indieauth/revoke", {"token": "nothing"})[0] == 200)

# --- An MCP client: a port of its own, a resource, and refreshing
status, _, headers = http_(asking(resource="https://other.example/mcp"), headers=owner)
check("a resource somewhere else", params(headers["Location"])["error"] == "invalid_target")
port = "http://127.0.0.1:51234/cb"
mcp = {"resource": MCP, "redirect_uri": port, "scope": "read themes offline_access"}
body = http_(asking(**mcp), headers=owner)[1]
check("consent for MCP warns, and has boxes", "runs on your own computer" in body and body.count('name="scope_choice"') == 11 and body.count(" checked") == 2, body[:3000])
status, t = trade(code(**mcp), redirect_uri=port, resource=MCP)
check("a short token that refreshes", status == 200 and t["expires_in"] == 3600 and t["refresh_token"] and t["scope"] == "read themes", t)


def works(token):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).encode()
    return http_("/mcp", body, {"Authorization": f"Bearer {token}", "Content-Type": "application/json"})[0] == 200


def refresh(token, **more):
    return js(http_("/indieauth/token", {"grant_type": "refresh_token", "refresh_token": token, "client_id": APP, **more}))


check("it works for MCP", works(t["access_token"]))
check("another app can't refresh it", refresh(t["refresh_token"], client_id="https://x.example/")[1]["error"] == "invalid_grant")
check("nor can its scope grow", refresh(t["refresh_token"], scope="read delete")[1]["error"] == "invalid_scope")
status, u = refresh(t["refresh_token"])
check("refreshing swaps both", status == 200 and works(u["access_token"]) and not works(t["access_token"]) and u["refresh_token"] != t["refresh_token"], u)
check("a used one ends the connection", refresh(t["refresh_token"])[1]["error"] == "invalid_grant" and not works(u["access_token"]) and refresh(u["refresh_token"])[0] == 400)
status, t = trade(code(remember="1", **mcp), redirect_uri=port)
check("revoking by the refresh token", http_("/indieauth/revoke", {"token": t["refresh_token"]})[0] == 200 and not works(t["access_token"]))
check("an app on the owner's computer is asked about each time", http_(asking(**mcp), headers=owner)[0] == 200 and 'name="remember"' not in body)
web = {"resource": MCP, "scope": "read themes", "client_id": "https://app.example/client.json", "redirect_uri": "https://app.example/back"}
pages["/app.example/client.json"] = (200, json.dumps({"client_id": web["client_id"], "client_name": "On the web", "redirect_uris": [web["redirect_uri"]]}).encode(), {"X-Kind": "json"})
code(remember="1", **web)
check("a remembered app isn't asked about", http_(asking(**web), headers=owner)[0] == 302 and http_(asking(prompt="consent", **web), headers=owner)[0] == 200)
check("but one that asks for more is", http_(asking(**{**web, "scope": "read themes delete"}), headers=owner)[0] == 200)

# --- A visitor
me = THERE + "/"
pages["/"] = f'<link rel="authorization_endpoint" href="/auth?x=1"><link rel="token_endpoint" href="/their-token"><title>V</title>'
check("the visitor's form", 'name="me"' in http_("/indieauth/login?next=/blog/")[1])
status, _, headers = http_("/indieauth/login", {"me": me, "next": "/blog/post/hello-from-blood/"}, SAME)
to = params(headers["Location"])
check("a visitor is sent to their own site", headers["Location"].startswith(THERE + "/auth?x=1&") and to["me"] == me and to["client_id"] == BASE + "/", headers["Location"])
kept = {"Cookie": cookie(headers, "ichor_login")}
check("a wrong state is nothing", not cookie(http_("/indieauth/callback?code=c&state=wrong", headers=kept)[2], "ichor_visitor"))


def answer(says):
    answers["/their-token"] = json.dumps({"me": says}).encode()
    return http_(f"/indieauth/callback?code=c&state={to['state']}", headers=kept)


check("their site can't speak for another", not cookie(answer("https://someone.example/")[2], "ichor_visitor"))
status, _, headers = answer(me)
visitor = {"Cookie": cookie(headers, "ichor_visitor"), **SAME}
check("then they are signed in", headers["Location"] == "/blog/post/hello-from-blood/" and visitor["Cookie"], headers)
sent = [f for p, f in got if p == "/their-token"][-1]
check("with a verifier for the challenge", base64.urlsafe_b64encode(hashlib.sha256(sent["code_verifier"].encode()).digest()).rstrip(b"=").decode() == to["code_challenge"], sent)
body = http_("/blog/post/hello-from-blood/", headers=visitor)[1]
check("a post has the form for them", 'name="mention_type"' in body and 'name="mention_type"' not in http_("/blog/post/hello-from-blood/")[1])
target = f"{BASE}/blog/post/hello-from-blood/"
pages["/mine"] = f'<div class="h-entry">Hi <a href="{target}">x</a></div>'
http_("/webmention/submit", {"source": "https://not-theirs.example/", "target": target}, visitor)
http_("/webmention/submit", {"source": THERE + "/mine", "target": target}, SAME)
check("only for their own pages, when signed in", not one("SELECT 1 FROM webmentions WHERE source IN (?, 'https://not-theirs.example/')", THERE + "/mine"))
status, _, headers = http_("/webmention/submit", {"source": THERE + "/mine", "target": target, "mention_type": "reply", "next": "/blog/"}, visitor)
check("then it is taken in", headers["Location"] == "/blog/")
until("and checked", "SELECT * FROM webmentions WHERE source = ?", THERE + "/mine", want={"kind": "reply", "status": "pending", "next_try_at": None, "error": ""})

http_("/admin/logout/", {}, owner)
check("signing out", http_("/blog/post/a-draft/", headers=owner)[0] == 404)
done()
