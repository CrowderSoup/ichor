#!/usr/bin/env python3
"""Compare whole pages with webstead's: the same content, the same theme, the same addresses.

Run it with a Python that has webstead's dependencies, while `npm run dev` runs on a database that
has only dev/seed:

    python tools/compare_pages.py --webstead ../webstead [--theme path/to/theme] [--lines 20]

It loads the seed into a throwaway sqlite database. With --theme, that theme must also be in Ichor;
it is previewed there and made active in webstead.

To check the importer, --export DIR writes that webstead site to a folder instead of comparing.
Load it with tools/load.mjs, then compare with --live: whatever theme is active in Ichor.
"""
import argparse
import difflib
import json
import os
import re
import sqlite3
import sys
import tempfile
import urllib.error
import urllib.request
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--webstead", required=True, type=Path)
parser.add_argument("--ichor", default="http://localhost:8787")
parser.add_argument("--theme", type=Path)
parser.add_argument("--export", type=Path)
parser.add_argument("--live", action="store_true")
parser.add_argument("--lines", type=int, default=20)
options = parser.parse_args()
ROOT = Path(__file__).resolve().parent.parent
work = tempfile.mkdtemp(prefix="ichor-compare-")

from cryptography.fernet import Fernet  # noqa: E402

os.environ.update(
    SECRET_KEY="x", TIME_ZONE="America/Denver", FIELD_ENCRYPTION_KEY=Fernet.generate_key().decode(), DEBUG="1", DB_ENGINE="django.db.backends.sqlite3", DB_NAME=f"{work}/db.sqlite3",
    AWS_ACCESS_KEY_ID="x", AWS_SECRET_ACCESS_KEY="x", AWS_STORAGE_BUCKET_NAME="x", AWS_S3_ENDPOINT_URL="http://localhost", AWS_S3_REGION_NAME="x",
)
FILES = "django.core.files.storage.FileSystemStorage"
Path(work, "compare_settings.py").write_text(f"""from config.settings import *
DEBUG, ALLOWED_HOSTS, SECURE_SSL_REDIRECT = False, ["*"], False
STATIC_URL, MEDIA_URL, MEDIA_ROOT = "/static/", "/media/", {work + "/media"!r}
STORAGES = {{"default": {{"BACKEND": {FILES!r}}}, "themes": {{"BACKEND": {FILES!r}}},
            "staticfiles": {{"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}}}}
CACHES = {{"default": {{"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}}}
LOGGING = {{"version": 1, "disable_existing_loggers": True}}
""")
os.environ["DJANGO_SETTINGS_MODULE"] = "compare_settings"
sys.path[:0] = [str(options.webstead), work]

import django  # noqa: E402

django.setup()
from django.apps import apps  # noqa: E402
from django.contrib.auth import get_user_model  # noqa: E402
from django.core.management import call_command  # noqa: E402
from django.test import Client  # noqa: E402

call_command("migrate", verbosity=0)
seed = sqlite3.connect(":memory:")
seed.row_factory = sqlite3.Row
for name in sorted((ROOT / "migrations").glob("*.sql")) + sorted((ROOT / "dev/seed").glob("*.sql")):
    seed.executescript(name.read_text())
models = {m.__name__: m for m in apps.get_models()}


def rows(table):
    return [dict(r) for r in seed.execute(f"SELECT * FROM {table}")]


def moment(text):
    return text and datetime.fromisoformat(text)


def load(model, table, names=None, **convert):
    for row in rows(table):
        row = {(names or {}).get(k, k): v for k, v in row.items()}
        row = {k: convert[k](v) if k in convert else v for k, v in row.items()}
        fields = {f.attname for f in models[model]._meta.concrete_fields}
        # bulk_create, because saving a post would tell the world about it.
        models[model].objects.bulk_create([models[model](**{k: v for k, v in row.items() if k in fields})])


for r in rows("users"):
    get_user_model().objects.create(**{k: r[k] for k in ("id", "username", "first_name", "last_name")})
load("Menu", "menus")
load("MenuItem", "menu_items")
load("Page", "pages", published_on=datetime.fromisoformat)
for r in rows("pages"):  # loading it stamped today's date
    models["Page"].objects.filter(pk=r["id"]).update(updated_at=datetime.fromisoformat(r["updated_at"] or r["published_on"]))
load("HCard", "hcards")
load("HCardUrl", "hcard_urls")
load("File", "files", {"key": "file"}, created_at=moment)
load("Project", "projects", stack=json.loads)
for r in rows("related_projects"):
    models["Project"].related_projects.through.objects.create(from_project_id=r["project_id"], to_project_id=r["other_id"])


def without_places(text):
    """Ichor doesn't show where an activity began or ended, on purpose. Webstead does."""
    mf2 = json.loads(text)
    for item in mf2.get("activity") or [] if isinstance(mf2, dict) else []:
        for key in ("x-start-latlng", "x-end-latlng"):
            item.get("properties", {}).pop(key, None)
    return mf2


load("Post", "posts", {"subject_id": "project_id"}, published_on=moment, mf2=without_places)
load("Tag", "tags")
for r in rows("redirects"):
    models["Redirect"].objects.create(from_path=r["from_path"], to_path=r["to_path"], redirect_type="permanently" if r["permanent"] else "temporary")
for r in rows("post_tags"):
    models["Post"].tags.through.objects.create(post_id=r["post_id"], tag_id=r["tag_id"])
load("ForgeCommit", "commits", authored_at=moment)
load("ForgeRelease", "releases", released_at=moment, tagged_at=moment)
load("CollectedPost", "collected_posts", data=json.loads)
load("StravaActivity", "activities", {"strava_id": "strava_activity_id"}, started_at=moment, imported_at=moment, synced_photo_ids=json.loads)
day = lambda text: text and date.fromisoformat(text)  # noqa: E731
load("Goal", "goals", {"sort_order": "order"}, target=lambda x: Decimal(str(x)), starts_on=day, ends_on=day, kinds=json.loads, activity_types=json.loads)
load("GoalItem", "goal_items", date=day)
for r in rows("goal_posts"):
    getattr(models["Goal"], "declined" if r["declined"] else "posts").through.objects.create(goal_id=r["goal_id"], post_id=r["post_id"])
load("Webmention", "webmentions", {"kind": "mention_type", "incoming": "is_incoming", "post_id": "target_post_id"}, target=lambda x: x.replace("http://localhost:8787", "http://testserver"))
load("Comment", "comments")
load("SocialPost", "social_posts", published_on=moment, gone_at=moment, tags=json.loads, images=json.loads)
load("SocialAuthor", "social_authors", {"avatar_key": "avatar"})
load("SocialResponse", "social_responses", published_on=moment)
for model, table in (("Webmention", "webmentions"), ("Comment", "comments"), ("SocialResponse", "social_responses")):  # loading stamped today's date
    for r in rows(table):
        models[model].objects.filter(pk=r["id"]).update(created_at=moment(r["created_at"]))
# What other sites say, without asking them.
from blog import views as blog_views  # noqa: E402

known = {r["url"]: json.loads(r["data"]) if r["data"] else None for r in rows("link_targets")}
blog_views.fetch_target_from_url = known.get
owners = {name: models["ContentType"].objects.get_for_model(models[name.title()]) for name in ("post", "page")}
for r in rows("attachments"):
    models["Attachment"].objects.create(id=r["id"], content_type=owners[r["owner_type"]], object_id=r["owner_id"], asset_id=r["file_id"], role=r["role"], sort_order=r["sort_order"])
config = models["SiteConfiguration"].get_solo()
for key in ("title", "tagline", "site_author_id", "main_menu_id", "footer_menu_id", "robots_txt"):
    setattr(config, key, rows("site")[0][key])
config.save()

token = ""
if options.theme:
    from core import theme_store

    slug = json.loads((options.theme / "theme.json").read_text())["slug"]
    found = {p.relative_to(options.theme).as_posix(): p.read_bytes() for p in options.theme.rglob("*") if p.is_file()}
    theme_store.create_theme(slug, slug, {p: b for p, b in found.items() if p == "theme.json" or p.startswith(("templates/", "static/"))})
    theme_store.activate(slug)
    if options.export:
        theme_store.save_draft(models["Theme"].objects.get(slug=slug), {"static/draft.css": b"/* a draft */"})
if options.theme and not (options.live or options.export):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "get_theme", "arguments": {"slug": slug}}}).encode()
    ask = urllib.request.Request(options.ichor + "/mcp", body, {"Authorization": "Bearer local-dev-token"})
    token = json.load(urllib.request.urlopen(ask))["result"]["structuredContent"]["preview_url"].split("?")[1]

if options.export:
    from django.core.files.base import ContentFile
    from django.core.files.storage import default_storage

    sys.path.insert(0, str(ROOT / "tools"))
    from export_webstead import export

    old = "https://old.example/bucket/"
    default_storage.save("seed/logo.png", ContentFile(b"a logo"))
    default_storage.save("seed/only in text.jpg", ContentFile(b"a picture"))
    models["Post"].objects.filter(pk=9).update(content=f"![x]({old}seed/only%20in%20text.jpg) and {old}seed/gone.jpg")
    export(options.export, [old])
    sys.exit()

PATHS = """/ /blog/ /blog/?tag=blood /blog/?kind=like,reply /blog/?kind=activity,release /blog/?kind=article&tag=web&page=9 /writing/
/writing/?q=words+first /writing/?tag=blood /writing/?project=ichor /writing/?project=secret /now/ /about/ /page/now/ /page/colophon/
/blog/post/hello-from-blood/ /blog/post/an-older-one/ /blog/post/a-note/ /blog/post/a-like/ /blog/post/a-reply/ /blog/post/morning-run/
/blog/post/ichor-v0-1/ /blog/post/secret-v1/ /blog/post/from-the-future/ /blog/post/deleted-post/ /blog/feed/ /blog/feed/?all=1
/blog/feed/?kind=like,reply /sitemap.xml /robots.txt /nope /old /blog /writing /page/colophon /blog/tag/blood /blog/tag/none
/blog/tags/suggest/?q=b /favicon.ico /healthz /microsub
/stream/ /stream/?all=1 /stream/?all=1&page=2 /stream/?page=99 /stream/?kind=activity /stream/?kind=activity,article&page=1 /stream/?kind=release&all=1
/stream/?tag=blood /stream/?tag=blood,web&kind=article /stream/?kind=nope /stream/?tag=none /stream /stream?kind=note /blog/?tag=blood&kind=note&page=2
/projects/ /projects /projects/ichor/ /projects/ichor /projects/ichor/?show=releases /projects/ichor/?show=digests /projects/ichor/?show=posts&page=2
/projects/ichor/?show=nope /projects/kettle/ /projects/attic/ /projects/notebook/ /projects/secret/ /projects/none/ /page/projects/ /now?x=1
/blog/post/activity-0/ /blog/post/activity-3/ /blog/post/activity-by-hand/ /blog/post/a-party/ /blog/post/coming/ /blog/post/a-photo/ /blog/post/week-50/
/blog/post/notes-on-the-kettle/ /blog/post/ichor-diary-3/ /blog/post/like-elsewhere/ /blog/post/bookmark-elsewhere/""".split()


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


opener = urllib.request.build_opener(Stay)


def ichor(path):
    if token:
        path += ("&" if "?" in path else "?") + token
    try:
        r = opener.open(options.ichor + path)
    except urllib.error.HTTPError as e:
        r = e
    return r.status, r.read().decode(), r.headers.get("Location", "")


def plain(text):
    """What is the same on both apart from where each keeps things."""
    # Python-Markdown writes a picture's alt first.
    text = re.sub(r'(<|&lt;)img alt="([^"]*)" src="([^"]*)"', r'\1img src="\3" alt="\2"', text)
    text = text.replace("http://testserver", "HOST").replace(options.ichor, "HOST")
    text = re.sub(r"(/theme-files/\d+/static/|/media/theme-revisions/[^\"' ]*?/static/)", "THEME/", text)
    if token:
        text = re.sub(r"[?&](amp;)?theme_preview=[\w.:%-]*", "", text)
        text = re.sub(r"<div role=\"status\"[^>]*>\s*Theme preview: .*?</div>", "", text, flags=re.S)
    return [line.rstrip() for line in text.splitlines() if line.strip()]


client = Client(raise_request_exception=False)
same = 0
for path in PATHS:
    r = client.get(path)
    a, b = (r.status_code, r.content.decode(), r.headers.get("Location", "")), ichor(path)
    diff = list(difflib.unified_diff(plain(a[1]), plain(b[1]), "webstead", "ichor", lineterm="", n=1))
    if a[0] == b[0] and not diff and plain(a[2]) == plain(b[2]):
        same += 1
        continue
    print(f"===== {path}: {a[0]} {a[2]} and {b[0]} {b[2]}")
    print("\n".join(line[:300] for line in diff[: options.lines]))
print(f"{same} of {len(PATHS)} are the same")
