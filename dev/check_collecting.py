#!/usr/bin/env python3
"""Check what GitHub and Forgejo bring in by themselves: webhooks, histories, releases and digests.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_collecting.py [http://localhost:8787]
"""
import hashlib
import hmac
import json
import time

from checks import add_project, check, cron, db, done, http_, one, pages, plugins_ready, until

SAME = {"Sec-Fetch-Site": "same-origin"}
owner = {**SAME, "Cookie": http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]["Set-Cookie"].split(";")[0]}
HOOK = "/collect/forge"
ZERO = "0" * 40
GH = "/api.github.com/repos/me/app"
FJ = "/git.example.com/api/v1/repos/me/tool"


def sha(n):
    return f"{n:040x}"


def rows(sql, *args):
    return [tuple(r) for r in db.execute(sql, args)]


def as_json(x, status=200, **headers):
    return (status, json.dumps(x).encode(), {"X-Kind": "json", **headers})


def deliver(payload, event="push", forge="github", secret=None, kind="application/json"):
    body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    mac = hmac.new((secret or ("gh-secret" if forge == "github" else "fj-secret")).encode(), body, hashlib.sha256).hexdigest()
    headers = {"X-GitHub-Event": event, "X-Hub-Signature-256": f"sha256={mac}"}
    if forge == "forgejo":
        headers |= {"X-Forgejo-Event": event, "X-Forgejo-Signature": mac}
    return http_(HOOK, body, {**headers, "Content-Type": kind})[:2]


db.execute("CREATE TABLE zz (at TEXT, name TEXT, why TEXT)")
for w in ("INSERT", "UPDATE"): db.execute(f"CREATE TRIGGER zz_{w} AFTER {w} ON collector_states WHEN NEW.last_error <> '' BEGIN INSERT INTO zz VALUES (strftime('%H:%M:%f','now'), NEW.name, NEW.last_error); END")
_check = check
def check(what, ok, *more):
    if not ok:
        print("STATE", one("SELECT strftime('%H:%M:%f','now') AS n")["n"], rows("SELECT key,tries,next_try_at FROM jobs"), rows("SELECT * FROM zz")[-6:], flush=True)
    _check(what, ok, *more)


def settle():
    """Wait until every job that is due is done."""
    for _ in range(80):
        # In one question, because a job can go from being worked on to being due in between.
        now, soon = "strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'", "tries > 0 AND next_try_at"
        if not one(f"SELECT 1 FROM jobs WHERE next_try_at <= {now}) OR ({soon} < {now}, '+6 minutes') AND next_try_at > {now}, '+4 minutes', '+30 seconds'))"):
            return
        time.sleep(0.15)
    check("the jobs get done", False, rows("SELECT kind, key, progress, tries, next_try_at FROM jobs"))


def sent(payload, event="push", **more):
    status, body = deliver(payload, event, **more)
    check(f"a signed {event} is taken in", (status, body) == (202, '{"ok": true}'), (status, body))
    settle()


def repo(**changes):
    return {"id": 7, "full_name": "me/app", "html_url": "https://github.com/me/app", "default_branch": "main", "private": False, **changes}


def commit(n, message="Work", date="2026-12-15T10:00:00-07:00"):
    return {"id": sha(n), "message": message, "timestamp": date, "url": f"https://github.com/me/app/commit/{sha(n)}", "author": {"name": "Me", "email": "me@example.com"}}


def api(n, message="Work", date="2026-12-15T10:00:00Z"):
    return {"sha": sha(n), "html_url": f"https://github.com/me/app/commit/{sha(n)}", "commit": {"message": message, "author": {"date": date}}}


def push(*commits, **changes):
    return {"ref": "refs/heads/main", "before": sha(1), "after": commits[-1]["id"] if commits else sha(2), "forced": False, "commits": list(commits), "head_commit": commits[-1] if commits else None, "repository": repo(), **changes}


def add(name, forge, repo_name, public=1):
    return add_project(name, forge=forge, repo=repo_name, repo_url=f"https://x.example/{repo_name}", public=public)


def shas(project):
    return {r[0] for r in rows("SELECT sha FROM plugin_projects_commits WHERE project = ?", project)}


def state(name):
    return one("SELECT * FROM collector_states WHERE name = ?", name) or {}


db.execute("PRAGMA foreign_keys = ON")
plugins_ready()
db.execute("DELETE FROM jobs")
db.execute("DELETE FROM collector_states")
# Digests have their turn at the end.
db.execute("INSERT INTO collector_states (name, last_success_at) VALUES ('projects-digests', '2100-01-01T00:00:00.000+00:00')")
app = add("App", "github", "Me/App")

# --- Who may deliver, and what
wrong = deliver(push(), secret="wrong")
check("a wrong signature is refused", wrong[0] == 403)
check("before the body is looked at", deliver(b"not json", secret="wrong") == wrong)
check("no signature is refused the same way", http_(HOOK, b"{}", {"Content-Type": "application/json"})[:2] == wrong)
check("each forge has its own secret", deliver(push(), forge="forgejo", secret="gh-secret") == wrong and deliver(push(), secret="fj-secret") == wrong)
check("nothing came of those", not rows("SELECT 1 FROM jobs") and not state("projects-github"))
check("a form is explained", deliver(b"payload=%7B%7D", kind="application/x-www-form-urlencoded")[0] == 415)
for bad in (b"[]", b"{", b"\xff", b"[" * 200_000):
    check(f"{bad[:5]} is no payload", deliver(bad)[0] == 400)
check("nor is one that is too large", deliver(b"x" * (5 * 1024 * 1024 + 1))[0] == 413)
check("only POST", http_(HOOK)[0] == 405)
sent({"zen": "Hi", "repository": repo()}, "ping")
check("a ping shows that it works", state("projects-github")["last_success_at"])
row = one("SELECT * FROM plugin_projects_projects WHERE id = ?", app)
check("the repo's id and name are learned", (row["repo_id"], row["repo"]) == ("7", "me/app"), row)

# --- Pushes
sent(push(commit(2, "Add a thing\n\nDetails"), commit(3), commit(3)))
row = one("SELECT * FROM plugin_projects_commits WHERE project = ? AND sha = ?", app, sha(2))
check("a push is kept", shas(app) == {sha(2), sha(3)} and (row["subject"], row["at"], row["url"]) == ("Add a thing", "2026-12-15T17:00:00.000+00:00", f"https://github.com/me/app/commit/{sha(2)}"), row)
sent(push(commit(2), commit(3)))
check("twice adds nothing", len(shas(app)) == 2)
cron()
shown = json.loads(one("SELECT value FROM plugin_shown WHERE at = '/projects/app/'")["value"])
check("and the site shows it", shown["has"]["heatmap"]["total"] == 2, shown["has"]["heatmap"]["total"])
sent(push(commit(4), ref="refs/heads/feature"))
check("only the default branch counts", len(shas(app)) == 2)
sent(push(commit(5), ref="refs/heads/dev", repository=repo(default_branch="dev")))
check("which is learned", sha(5) in shas(app) and one("SELECT branch AS b FROM plugin_projects_projects WHERE id = ?", app)["b"] == "dev")
sent(push(after=ZERO, deleted=True))
sent(push(commit(6), before=ZERO, repository=repo()))
for odd in ({"commits": None}, {"commits": ["x", {"id": 5}, {"id": sha(9), "timestamp": "yesterday"}, commit(9, date="0001-01-01T00:00:00+05:00")]}, {"ref": 5, "before": {}, "after": []}, {"repository": []}, {"repository": {}}, {"commits": "x"}, {"head_commit": 5}):
    sent(push(**odd))
check("odd payloads are harmless", shas(app) == {sha(n) for n in (2, 3, 5, 6)}, shas(app))
check("and no trouble", state("projects-github")["last_error"] == "", state("projects-github"))

secret = add("Hush", "github", "me/hush", 0)
for name in ("me/hush", "me/unheard-of"):
    sent(push(commit(5020), repository=repo(full_name=name, id=99 if name == "me/hush" else 98)))
check("private and unknown repos get the same answer, and nothing", not shas(secret) and not one("SELECT 1 FROM plugin_projects_commits WHERE sha = ?", sha(5020)))
sent(push(commit(21), repository=repo(id=12345)))
check("another repo that took over the name isn't it", sha(21) not in shas(app))
sent(push(commit(22), repository=repo(full_name="me/app2")))
check("a new name is followed", sha(22) in shas(app) and one("SELECT repo AS n FROM plugin_projects_projects WHERE id = ?", app)["n"] == "me/app2")
sent(push(repository=repo()))

pages[f"{GH}/compare/main...{sha(3)}"] = as_json({"commits": [api(3)]})
sent(push(commit(7), before=sha(3), forced=True))
check("a forced push removes what it dropped", sha(3) not in shas(app) and {sha(2), sha(7)} <= shas(app))

tool = add("Tool", "forgejo", "me/tool")
fj = {"id": 8, "full_name": "me/tool", "html_url": "https://git.example.com/me/tool"}


def fj_push(*commits, **changes):
    payload = push(*commits, **{"repository": repo(**fj), "total_commits": len(commits), **changes})
    del payload["forced"]
    sent(payload, forge="forgejo")


pages[f"{FJ}/compare/{sha(1)}...{sha(4)}"] = as_json({"commits": [api(2), api(3), api(4)]})
pages[f"{FJ}/compare/main...{sha(1)}"] = as_json({"commits": []})
fj_push(commit(4), total_commits=3)
check("commits that an event left out are asked for", shas(tool) == {sha(2), sha(3), sha(4)}, (shas(tool), state("projects-forgejo")))
pages[f"{FJ}/compare/{sha(4)}...{sha(31)}"] = (401, b"{}", {"X-Kind": "json"})
fj_push(commit(31), total_commits=3, before=sha(4))
check("when that fails the rest is kept, and it shows", sha(31) in shas(tool) and state("projects-forgejo")["last_error"] == "Forgejo answered with status 401.", state("projects-forgejo"))
check("and isn't tried for ever", not rows("SELECT 1 FROM jobs"))
check("on Today too", "Forgejo answered with status 401." in http_("/admin/", headers=owner)[1])
pages[f"{FJ}/compare/{sha(4)}...{sha(32)}"] = (502, b"{}", {"X-Kind": "json"})
fj_push(commit(32), total_commits=3, before=sha(4))
check("a forge that is down is asked again", rows("SELECT kind, tries FROM jobs") == [("plugin", 1)])
pages[f"{FJ}/compare/{sha(4)}...{sha(32)}"] = as_json({"commits": [api(32), api(33)]})
pages[f"{FJ}/compare/main...{sha(4)}"] = as_json({"commits": []})
db.execute("UPDATE jobs SET next_try_at = '2026-01-01T00:00:00.000+00:00'")
cron()
settle()
check("and then it works", sha(33) in shas(tool) and state("projects-forgejo")["last_error"] == "" and not rows("SELECT 1 FROM jobs"))

# --- A repo that turns private
for hidden in ({"private": True}, {"visibility": "internal"}, {"internal": True}, {"private": None}):
    sent(push(commit(40), repository=repo(**hidden)))
    check(f"{hidden} stops collecting", one("SELECT 1 AS n FROM plugin_projects_projects WHERE hidden = 1 AND id = ?", app) and sha(40) not in shas(app))
check("the project stays public", one("SELECT public AS p FROM plugin_projects_projects WHERE id = ?", app)["p"] == 1)
sent(push(commit(41)))
check("until it is public again", not one("SELECT 1 FROM plugin_projects_projects WHERE hidden = 1 AND id = ?", app) and sha(41) in shas(app))


# --- Releases
def release(tag="v1.0.0", **changes):
    return {"id": 50, "tag_name": tag, "name": tag, "body": "## Notes\n<script>x</script>", "html_url": f"https://github.com/me/app/releases/tag/{tag}", "draft": False, "prerelease": False, "created_at": "2026-11-01T00:00:00Z", "published_at": "2026-11-02T00:00:00Z", **changes}


def released(action="published", tag="v1.0.0", **changes):
    sent({"action": action, "release": release(tag, **changes), "repository": repo()}, "release")


def its_post(source_id="7:v1.0.0"):
    return one("SELECT p.*, c.withdrawn FROM collected_posts c LEFT JOIN posts p ON p.id = c.post_id WHERE c.source = 'github' AND c.source_id = ?", source_id)


def push_tag(tag, n=2, date="2026-10-31T00:00:00Z", **changes):
    sent(push(**{"ref": f"refs/tags/{tag}", "before": ZERO, "after": sha(n), "head_commit": commit(n, date=date), **changes}))


pages[f"{GH}/releases/50"] = (500, b"", {})
released(prerelease=True)
post = its_post()
check("a release becomes a post", (post["kind"], post["title"], post["slug"], post["published_on"], post["subject_id"], post["source"], post["source_id"], post["source_url"]) == ("release", "App v1.0.0", "app-v1-0-0", "2026-11-02T00:00:00.000+00:00", app, "github", "7:v1.0.0", "https://github.com/me/app/releases/tag/v1.0.0"), post)
page = http_("/blog/post/app-v1-0-0/")
check("which everyone can read", page[0] == 200 and "Notes" in page[1] and "<script>x" not in page[1])
history = rows("SELECT action, source, summary FROM post_revisions WHERE post_id = ?", post["id"])
check("its history says who", history == [("create", "collector", "create release as published")], history)
for action in ("created", "published", "released"):
    released(action, prerelease=True)
check("repeats change nothing", len(rows("SELECT 1 FROM post_revisions WHERE post_id = ?", post["id"])) == 1)
released("edited", body="Better")
check("an edit there is followed", its_post()["content"] == "Better" and one("SELECT COUNT(*) AS n FROM posts WHERE subject_id = ?", app)["n"] == 1)
released("edited", name="App v1.0.0", body="")
check("a name like the tag adds nothing", its_post()["content"] == "Released v1.0.0.")
released("edited", name="The *big* one", body="")
check("one that says more is kept", its_post()["content"] == "**The \\*big\\* one**")
released("created", tag="v9", id=99, draft=True, published_at=None)
check("drafts are nothing", not one("SELECT 1 FROM plugin_projects_releases WHERE tag = 'v9'"))
pages[f"{GH}/releases/50"] = as_json(release(body="Newest"))
released(body="Old")
released("deleted")
check("the forge knows best", (its_post()["content"], its_post()["deleted"]) == ("Newest", 0))
del pages[f"{GH}/releases/50"]
released("deleted")
row = one("SELECT * FROM plugin_projects_releases WHERE project = ?", app)
check("a deleted release takes its post along, and the version stays", its_post()["deleted"] == 1 and its_post()["withdrawn"] == 1 and (row["tag"], row["release_id"]) == ("v1.0.0", ""))
released("published")
check("an old event doesn't bring it back", its_post()["deleted"] == 1)
pages[f"{GH}/releases/51"] = as_json(release(id=51))
released(id=51)
check("making it again does", its_post()["deleted"] == 0 and its_post()["withdrawn"] == 0)
db.execute("UPDATE posts SET content = 'Mine' WHERE id = ?", (post["id"],))
pages[f"{GH}/releases/51"] = as_json(release(id=51, body="Theirs"))
released("edited", id=51)
del pages[f"{GH}/releases/51"]
released("deleted", id=51)
check("what was edited here stays", (its_post()["content"], its_post()["deleted"]) == ("Mine", 0))
db.execute("DELETE FROM posts WHERE id = ?", (post["id"],))
released(id=52)
check("what was deleted here stays away", its_post()["id"] is None and not one("SELECT 1 FROM posts WHERE source_id = '7:v1.0.0'"))

push_tag("v2.0.0")
row = one("SELECT * FROM plugin_projects_releases WHERE tag = 'v2.0.0' AND project = ?", app)
check("a version tag has no post", (row["post"], row["at"], row["url"]) == (None, "2026-10-31T00:00:00.000+00:00", "https://github.com/me/app/releases/tag/v2.0.0"), row)
released(tag="v2.0.0", id=60)
push_tag("v2.0.0")
row = one("SELECT * FROM plugin_projects_releases WHERE tag = 'v2.0.0' AND project = ?", app)
check("until it gets a release", (row["sha"], row["release_id"], row["at"]) == (sha(2), "60", "2026-11-02T00:00:00.000+00:00") and row["post"] == its_post("7:v2.0.0")["id"], row)
push_tag("v2.0.1", 3)
released("edited", tag="v2.0.1", id=60)
row = one("SELECT * FROM plugin_projects_releases WHERE tag = 'v2.0.1' AND project = ?", app)
check("one that moves to another tag keeps its post", its_post("7:v2.0.0")["title"] == "App v2.0.1" and row["sha"] == sha(3) and not one("SELECT 1 FROM plugin_projects_releases WHERE tag = 'v2.0.0' AND project = ?", app), row)
released(tag="v2.0.0", id=61)
check("and its old tag can be used again", {r[0] for r in rows("SELECT title FROM posts WHERE subject_id = ? AND kind = 'release'", app)} == {"App v2.0.1", "App v2.0.0"})
push_tag("latest")
push_tag("v3.0.0-rc.1")
check("other tags are nothing", not one("SELECT 1 FROM plugin_projects_releases WHERE tag = 'latest'") and one("SELECT prerelease AS p FROM plugin_projects_releases WHERE tag = 'v3.0.0-rc.1'")["p"] == 1)
push_tag("v3.0.0-rc.1", before=sha(2), after=ZERO, head_commit=None)
check("a deleted tag is forgotten", not one("SELECT 1 FROM plugin_projects_releases WHERE tag = 'v3.0.0-rc.1'"), (rows("SELECT * FROM jobs"), rows("SELECT * FROM collector_states")))

# --- Histories
ID = add("Past", "github", "me/past", 0)
PAST = "/api.github.com/repos/me/past"
about = repo(id=70, full_name="me/past", html_url="https://github.com/me/past", default_branch="trunk")
pages[PAST] = as_json(about)
pages[f"{PAST}/commits"] = as_json([api(1000 + n, f"Step {n}") for n in range(100)])
pages[f"{PAST}/commits?page=2"] = as_json([api(1100, date="2020-01-01T00:00:00Z")])
pages[f"{PAST}/releases"] = as_json([release(id=80, html_url="https://github.com/me/past/releases/tag/v1.0.0", published_at="2020-05-01T00:00:00Z"), release("v2", id=81, draft=True)])
pages[f"{PAST}/tags"] = as_json([{"name": "v1.0.0", "commit": {"sha": sha(1100)}}, {"name": "v0.1.0", "commit": {"sha": sha(9)}}, {"name": "nightly", "commit": {"sha": sha(1000)}}, *({"name": f"v0.0.{n}", "commit": {"sha": sha(1000 + n)}} for n in range(20))])
pages[f"{PAST}/commits/{sha(9)}"] = as_json(api(9, date="2019-12-01T00:00:00Z"))
db.execute("INSERT INTO plugin_projects_commits (project, sha, subject, at) VALUES (?, ?, 'Old', '2026-01-01T00:00:00.000+00:00'), (?, ?, 'Gone', '2026-01-01T00:00:00.000+00:00')", (ID, sha(1000), ID, sha(777)))


def visible(on, slug="past"):
    its = one("SELECT id FROM plugin_projects_projects WHERE slug = ?", slug)["id"]
    status, body, headers = http_("/admin/projects/do/", {"_act": "visibility", "_id": its, "_page": f"{slug}/", "public": "yes" if on else ""}, {**owner, "Accept": "application/json"})
    check(f"{slug} turns {'public' if on else 'private'}", status == 200, body)
    settle()
    return json.loads(body)["text"]


check("making a project public has its past read", visible(True) == "Past is public now. Its commits and releases will show up in a few minutes.")
until("all of it", "SELECT last_error, last_success_at IS NOT NULL AS ok FROM collector_states WHERE name = 'projects-history'", want={"last_error": "", "ok": 1})
for _ in range(20):
    if not rows("SELECT 1 FROM jobs"):
        break
    cron()
    settle()
check("the commits, with their own dates", len(shas(ID)) == 101 and one("SELECT subject AS s, at AS a FROM plugin_projects_commits WHERE project = ? AND sha = ?", ID, sha(1000)) == {"s": "Step 0", "a": "2026-12-15T10:00:00.000+00:00"}, len(shas(ID)))
check("without those that left the branch", sha(777) not in shas(ID))
check("the release, on its day", one("SELECT title, published_on FROM posts WHERE source_id = '70:v1.0.0'") == {"title": "Past v1.0.0", "published_on": "2020-05-01T00:00:00.000+00:00"})
tags = dict(rows("SELECT tag, tagged FROM plugin_projects_releases WHERE project = ?", ID))
check("and the versions", len(tags) == 22 and tags["v1.0.0"] == "2020-01-01T00:00:00.000+00:00" and tags["v0.1.0"] == "2019-12-01T00:00:00.000+00:00", tags)
check("the branch is learned", one("SELECT branch AS b FROM plugin_projects_projects WHERE id = ?", ID)["b"] == "trunk")
check("a project without a repo has none", visible(True, "attic") == "Attic is public now.")
visible(False)
del pages[f"{PAST}/commits?page=2"]
pages[f"{PAST}/commits"] = (403, b"{}", {"X-Kind": "json", "X-RateLimit-Remaining": "0"})
visible(True)
check("a used up limit waits", state("projects-history")["last_error"].startswith("GitHub's rate limit is used up") and rows("SELECT json_extract(progress, '$.stage'), tries FROM jobs") == [("commits", 1)], (state("projects-history"), rows("SELECT progress, tries FROM jobs")))
pages[f"{PAST}/commits"] = as_json([api(1000), api(1001)])
db.execute("UPDATE jobs SET next_try_at = '2026-01-01T00:00:00.000+00:00'")
cron()
settle()
check("and goes on where it was", shas(ID) == {sha(1000), sha(1001)} and one("SELECT COUNT(*) AS n FROM posts WHERE subject_id = ?", ID)["n"] == 1, shas(ID))
pages[PAST] = as_json({**about, "private": True})
visible(True)
check("a private repo's isn't read", "is private, so nothing was collected" in state("projects-history")["last_error"] and one("SELECT 1 AS n FROM plugin_projects_projects WHERE hidden = 1 AND id = ?", ID))
pages[PAST] = as_json({**about, "id": 71})
visible(True)
check("nor another's", "belongs to a different repo" in state("projects-history")["last_error"])
pages[PAST] = as_json(about)
db.execute("INSERT INTO jobs (kind, key, next_try_at, tries) VALUES ('projects-history', '999', '2026-01-01T00:00:00.000+00:00', 6)")
cron()
settle()
check("a job that never ends is given up", not rows("SELECT 1 FROM jobs") and "given up" in state("projects-history")["last_error"])

# --- Digests, of the week that ended last
db.execute("DELETE FROM plugin_projects_commits")
db.execute("DELETE FROM collected_posts WHERE source = 'digest'")
db.execute("DELETE FROM posts WHERE kind = 'digest'")
db.execute("UPDATE plugin_projects_projects SET hidden = 0")
suite = db.execute("INSERT INTO plugin_projects_families (name, slug, place) VALUES ('vSuite', 'vsuite', 1)").lastrowid
db.execute("UPDATE plugin_projects_projects SET family = ?, place = 0 WHERE id IN (?, ?)", (suite, app, tool))
clock = json.loads(one("SELECT clock_changes AS c FROM site")["c"])
now = time.time()
offset = [m for at, m in clock if at <= now][-1] * 60 if clock else 0
here = time.gmtime(now + offset)
today = int((now + offset) // 86400)
monday = today - (today + 3) % 7
due = monday * 86400 + 7 * 3600 - offset
week = monday - 7 if due <= now else monday - 14
day = lambda n: time.strftime("%Y-%m-%d", time.gmtime(n * 86400))
if here.tm_hour < 7:
    print("(it is before seven, so digests aren't due and weren't checked)")
    done()
    raise SystemExit


# --- A Forgejo that is mirrored at GitHub: visitors see the mirror, and what is stored stays as the Forgejo said it.
its = "https://git.example.com/me/tool/releases/tag/v3.0.0"
pages[f"{FJ}/releases/90"] = (500, b"", {})
sent({"action": "published", "release": release("v3.0.0", id=90, html_url=its, body=f"See [the tag]({its})"), "repository": repo(**fj)}, "release", forge="forgejo")
post = one("SELECT slug, source_url, content FROM posts WHERE title = 'Tool v3.0.0'")
check("a Forgejo's release is stored with its own address", post["source_url"] == its and its in post["content"], post)
shown = http_(f"/blog/post/{post['slug']}/")[1]
check("its page sends visitors to the mirror", its.replace("git.example.com", "github.com") in shown and "git.example.com" not in shown and "Forgejo" not in shown, shown[-3000:])
feed = http_("/blog/feed/?kind=release")
check("and so does the feed", feed[0] == 200 and "https://github.com/me/tool/releases/tag/v3.0.0" in feed[1] and "git.example.com" not in feed[1], feed[1][-3000:])


def write(project, n, subject="Work", at=3):
    db.execute("INSERT INTO plugin_projects_commits (project, sha, subject, at, url) VALUES (?, ?, ?, ?, ?)", (project, sha(n), subject, f"{day(week + at)}T12:00:00.000+00:00", f"https://git.example.com/c/{n}"))


def digests():
    db.execute("DELETE FROM collector_states WHERE name = 'projects-digests'")
    cron()
    until("the digests run", "SELECT last_error, last_success_at IS NOT NULL AS ok FROM collector_states WHERE name = 'projects-digests'", want={"last_error": "", "ok": 1})
    settle()


def digest(key):
    return one("SELECT p.*, c.data FROM collected_posts c JOIN posts p ON p.id = c.post_id WHERE c.source = 'digest' AND c.source_id = ?", f"{day(week)}:{key}")


write(app, 1, "Add *boards*")
write(app, 5, "Merge branch 'x'")
write(tool, 2)
for n in range(13):
    write(ID, 100 + n, f"Change {n}")
write(secret, 3)
write(app, 4, "Too new", at=8)
digests()
family = digest("vsuite")
title = f"vSuite: week of {time.strftime('%B', time.gmtime(week * 86400))} {time.gmtime(week * 86400).tm_mday}, {time.gmtime(week * 86400).tm_year}"
check("a family has one digest", (family["title"], family["slug"], family["subject_id"], family["kind"]) == (title, f"vsuite-week-of-{day(week)}", None, "digest"), family)
check("with each project's commits", family["content"] == f"### App\n\n1 commit\n\n- Add \\*boards\\* ([0000000](https://git.example.com/c/1))\n\n### Tool\n\n1 commit\n\n- Work ([0000000](https://git.example.com/c/2))", family["content"])
check("dated seven on Monday", family["published_on"] == time.strftime("%Y-%m-%dT%H:%M:%S.000+00:00", time.gmtime((week + 7) * 86400 + 7 * 3600 - offset)), family["published_on"])
solo = digest(f"project-{ID}")
check("a project without one has its own", solo["subject_id"] == ID and "13 commits" in solo["content"] and "Change 9 " in solo["content"] and "Change 10 " not in solo["content"] and solo["content"].endswith("- and 3 more"), solo["content"])
check("private ones aren't named", len(rows("SELECT 1 FROM posts WHERE kind = 'digest'")) == 2)
n = one("SELECT COUNT(*) AS n FROM post_revisions")["n"]
cron()
settle()
check("once a day is enough", not rows("SELECT 1 FROM jobs"))
digests()
check("and nothing changes without news", one("SELECT COUNT(*) AS n FROM post_revisions")["n"] == n)
write(app, 6, "Late")
db.execute("UPDATE plugin_projects_projects SET family = ? WHERE id = ?", (suite, ID))
digests()
check("late commits are added", "- Late" in digest("vsuite")["content"])
check("a project that joins a family isn't told twice", "Past" not in digest("vsuite")["content"])
db.execute("UPDATE plugin_projects_projects SET family = NULL WHERE id = ?", (ID,))
visible(False, "tool")
check("one that turns private leaves at once", "Tool" not in digest("vsuite")["content"] and "App" in digest("vsuite")["content"] and digest("vsuite")["subject_id"] == app, digest("vsuite"))
pages[FJ] = as_json(repo(**fj))
pages[f"{FJ}/commits"] = as_json([])
pages[f"{FJ}/releases"] = as_json([])
pages[f"{FJ}/tags"] = as_json([])
visible(True, "tool")
digests()
check("and comes back", "Tool" in digest("vsuite")["content"])
db.execute("UPDATE posts SET content = content || 'Mine' WHERE slug = ?", (family["slug"],))
visible(False, "tool")
row = digest("vsuite")
check("an edited one becomes a draft", row["published_on"] is None and row["content"].endswith("Mine") and json.loads(row["data"])["projects"] == [app], row)
db.execute("DELETE FROM posts WHERE slug = ?", (family["slug"],))
digests()
check("one that was deleted stays away", not one("SELECT 1 FROM posts WHERE slug = ?", family["slug"]))
done()
