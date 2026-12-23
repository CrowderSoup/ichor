#!/usr/bin/env python3
"""Write a webstead site to a folder that tools/load.mjs puts into Ichor.

Run it where webstead runs, with webstead's environment (database and storage):

    python export_webstead.py --webstead /path/to/webstead --out export [--media-url https://old.example/bucket/]

It only reads: on PostgreSQL the whole export is one read-only transaction. The folder has the
site's drafts and private projects in it, and users' email addresses, but no passwords or tokens.

data.json has the rows, table by table, and visits.jsonl the visits, one on each line. files/ has uploads and theme files, and files.json says
under which key each belongs in Ichor's bucket.
"""
import argparse
import hashlib
import json
import mimetypes
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote
from zoneinfo import ZoneInfo

# Django's models, once main() or the caller has set Django up.
M = {}


def moment(value):
    """A time as Ichor writes it: UTC, with milliseconds."""
    return value and value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{value.microsecond // 1000:03d}+00:00"


def day(value):
    return value and value.isoformat()


def dump(value):
    return json.dumps(value, ensure_ascii=False)


def clock_changes(name):
    """When a time zone's clocks change until 2100: [[seconds since 1970, minutes east of UTC from then on], ..]."""
    zone = ZoneInfo(name)

    def offset(hour):
        return int(datetime.fromtimestamp(hour * 3600, zone).utcoffset().total_seconds() // 60)

    changes = [[-(1 << 40), offset(0)]]
    for start in range(0, 130 * 366 * 24, 24 * 7):
        low, high = start, start + 24 * 7
        while offset(high) != changes[-1][1]:
            a, b = low, high  # clocks change on a UTC hour; find it between them
            while b - a > 1:
                middle = (a + b) // 2
                a, b = (middle, b) if offset(middle) == changes[-1][1] else (a, middle)
            changes.append([b * 3600, offset(b)])
            low = b
    return [] if changes == [[-(1 << 40), 0]] else changes


class Export:
    def __init__(self, out, media_urls=(), links=False):
        from django.conf import settings
        from django.core.files.storage import default_storage

        self.out = Path(out)
        (self.out / "files").mkdir(parents=True)
        self.storage = default_storage
        self.links = links
        self.tables = []
        self.files = {}
        self.media = {}  # the storage's key -> the content type
        self.missing = []
        starts = {settings.MEDIA_URL, default_storage.url("x")[:-1], *media_urls}
        starts |= {re.sub("^https?://", f"{scheme}://", s) for s in starts for scheme in ("http", "https")}
        # Longest first, in case one starts with another.
        self.media_urls = sorted((s for s in starts if "://" in s), key=len, reverse=True)

    # What goes in ------------------------------------------------------------

    def text(self, value):
        """Text with links to uploads as Ichor has them, remembering which uploads it uses."""
        value = value or ""
        for start in self.media_urls:
            value = value.replace(start, "/media/")
        for found in re.findall(r"""(?<![\w./-])/media/([^\s"'<>()\[\]\\?#]+)""", value):
            key = unquote(found)
            if not key.startswith("theme-revisions/") and ".." not in key.split("/"):
                self.media.setdefault(key, mimetypes.guess_type(key)[0] or "application/octet-stream")
        return value

    def table(self, name, rows):
        rows = list(rows)
        self.tables.append({"name": name, "columns": list(rows[0]) if rows else [], "rows": [list(row.values()) for row in rows]})

    def put(self, key, body, content_type):
        name = hashlib.sha256(key.encode()).hexdigest()
        (self.out / "files" / name).write_bytes(body)
        self.files[key] = {"file": name, "content_type": content_type}

    # The site ------------------------------------------------------------------

    def rows(self):
        from django.conf import settings
        from django.contrib.contenttypes.models import ContentType

        text = self.text

        def every(model, *related):
            return M[model]._base_manager.select_related(*related).order_by("pk")

        self.table("users", (
            {"id": u.pk, "username": u.username, "first_name": u.first_name, "last_name": u.last_name, "email": u.email, "is_staff": int(u.is_staff)}
            for u in every("User")))
        files = list(every("File"))
        self.table("files", (
            {"id": f.pk, "kind": f.kind, "key": f.file.name, "alt_text": f.alt_text, "caption": f.caption, "created_at": moment(f.created_at)} for f in files))
        for f in files:
            self.media[f.file.name] = mimetypes.guess_type(f.file.name)[0] or "application/octet-stream"
        self.table("menus", ({"id": m.pk, "title": m.title} for m in every("Menu")))
        self.table("menu_items", ({"id": i.pk, "menu_id": i.menu_id, "text": i.text, "url": i.url, "weight": i.weight} for i in every("MenuItem")))
        self.table("pages", (
            {"id": p.pk, "title": p.title, "slug": p.slug, "author_id": p.author_id, "content": text(p.content), "published_on": moment(p.published_on),
             "updated_at": moment(p.updated_at), "is_gallery": int(p.is_gallery)} for p in every("Page")))
        self.table("redirects", (
            {"id": r.pk, "from_path": r.from_path, "to_path": r.to_path, "permanent": int(r.redirect_type == r.PERMANENTLY)} for r in every("Redirect")))
        self.themes()
        self.table("hcards", (
            {name: getattr(h, name) for name in ("id", "user_id", "name", "nickname", "given_name", "family_name", "uid", "org_name", "job_title", "role",
                                                 "locality", "region", "country_name")} | {"note": text(h.note), "bday": day(h.bday), "anniversary": day(h.anniversary)} for h in every("HCard")))
        self.table("hcard_emails", ({"id": e.pk, "hcard_id": e.hcard_id, "value": e.value} for e in every("HCardEmail")))
        self.table("hcard_urls", ({"id": u.pk, "hcard_id": u.hcard_id, "value": u.value, "kind": u.kind} for u in every("HCardUrl")))
        self.table("hcard_photos", (
            {"id": p.pk, "hcard_id": p.hcard_id, "file_id": p.asset_id, "value": text(p.value), "sort_order": p.sort_order} for p in every("HCardPhoto")))
        self.table("projects", (
            {"id": p.pk, "name": p.name, "slug": p.slug, "family": p.family, "status": p.status, "is_public": int(p.is_public),
             "description": text(p.description), "stack": dump(p.stack), "color": p.color, "logo_id": p.logo_id, "featured": int(p.featured),
             "sort_order": p.sort_order, "started_on": day(p.started_on), "runs_on": p.runs_on, "live_url": p.live_url, "repo_url": p.repo_url,
             "default_branch": p.default_branch, "forge": p.forge, "repo_name": p.repo_name, "repo_id": p.repo_id} for p in every("Project")))
        self.table("related_projects", (
            {"project_id": r.from_project_id, "other_id": r.to_project_id} for r in M["Project"].related_projects.through.objects.all()))
        self.table("posts", (
            {"id": p.pk, "title": p.title, "slug": p.slug, "kind": p.kind, "author_id": p.author_id, "content": text(p.content),
             "mf2": text(dump(p.mf2 or {})), "deleted": int(p.deleted), "published_on": moment(p.published_on), "like_of": p.like_of, "repost_of": p.repost_of,
             "in_reply_to": p.in_reply_to, "bookmark_of": p.bookmark_of, "project_id": p.project_id, "source": p.source, "source_id": p.source_id,
             "source_url": p.source_url, "went_live_at": moment(p.went_live_at)} for p in every("Post")))
        self.table("tags", ({"id": t.pk, "tag": t.tag} for t in every("Tag")))
        self.table("post_tags", ({"post_id": r.post_id, "tag_id": r.tag_id} for r in M["Post"].tags.through.objects.all()))
        owners = {ContentType.objects.get_for_model(M[name]).pk: name.lower() for name in ("Post", "Page")}
        self.table("attachments", (
            {"id": a.pk, "owner_type": owners[a.content_type_id], "owner_id": a.object_id, "file_id": a.asset_id, "role": a.role, "sort_order": a.sort_order}
            for a in every("Attachment") if a.content_type_id in owners))
        self.table("post_revisions", (
            {"id": r.pk, "post_id": r.post_id, "created_at": moment(r.created_at), "action": r.action, "summary": r.change_summary,
             "snapshot": r.snapshot and text(dump(r.snapshot)), "source": r.actor_source, "client_id": r.client_id} for r in every("PostRevision")))
        self.table("commits", (
            {"id": k.pk, "project_id": k.project_id, "sha": k.sha, "subject": k.subject, "authored_at": moment(k.authored_at), "url": k.url}
            for k in every("ForgeCommit")))
        self.table("releases", (
            {"id": r.pk, "project_id": r.project_id, "tag": r.tag, "prerelease": int(r.prerelease), "url": r.url, "released_at": moment(r.released_at),
             "sha": r.sha, "tagged_at": moment(r.tagged_at), "release_id": r.release_id, "source_id": r.source_id, "post_id": r.post_id}
            for r in every("ForgeRelease")))
        self.table("collected_posts", (
            {"id": c.pk, "source": c.source, "source_id": c.source_id, "post_id": c.post_id, "fingerprint": c.fingerprint, "withdrawn": int(c.withdrawn),
             "data": dump(c.data or {})} for c in every("CollectedPost")))
        self.table("activities", (
            {"id": a.pk, "post_id": a.post_id, "strava_id": a.strava_activity_id, "activity_type": a.activity_type, "started_at": moment(a.started_at),
             "distance_m": a.distance_m, "moving_time_s": a.moving_time_s, "elevation_m": a.elevation_m, "metrics_synced_at": moment(a.metrics_synced_at),
             "synced_photo_ids": dump(a.synced_photo_ids or []), "imported_at": moment(a.imported_at)} for a in every("StravaActivity")))
        self.table("goals", (
            {"id": g.pk, "title": g.title, "slug": g.slug, "note": g.note, "mode": g.mode, "target": float(g.target), "unit": g.unit, "year": g.year,
             "starts_on": day(g.starts_on), "ends_on": day(g.ends_on), "tag_id": g.tag_id, "kinds": dump(g.kinds), "metric": g.metric,
             "activity_types": dump(g.activity_types), "sort_order": g.order, "is_active": int(g.is_active)} for g in every("Goal")))
        self.table("goal_items", (
            {"id": i.pk, "goal_id": i.goal_id, "title": i.title, "creator": i.creator, "date": day(i.date), "url": i.url} for i in every("GoalItem")))
        self.table("goal_posts", (
            {"goal_id": r.goal_id, "post_id": r.post_id, "declined": declined}
            for declined, field in enumerate((M["Goal"].posts, M["Goal"].declined)) for r in field.through.objects.all()))
        self.table("webmentions", (
            {"id": w.pk, "source": w.source, "target": w.target, "kind": w.mention_type, "status": w.status, "incoming": int(w.is_incoming),
             "post_id": w.target_post_id, "error": w.error, "created_at": moment(w.created_at), "updated_at": moment(w.updated_at)} for w in every("Webmention")))
        self.table("comments", (
            {"id": k.pk, "post_id": k.post_id, "author_name": k.author_name, "author_email": k.author_email or "", "author_url": k.author_url,
             "content": k.content, "created_at": moment(k.created_at), "ip_address": k.ip_address or "", "user_agent": k.user_agent,
             "referrer": k.referrer, "status": k.status, "akismet_classification": k.akismet_classification,
             "akismet_submit_hash": k.akismet_submit_hash} for k in every("Comment")))
        self.table("social_posts", (
            {"id": p.pk, "network": p.network, "remote_id": p.remote_id, "url": p.url, "role": p.role, "post_id": p.post_id, "copy_of_id": p.copy_of_id,
             "published_on": moment(p.published_on), "title": p.title, "content": p.content, "text": p.text, "tags": dump(p.tags), "images": dump(p.images),
             "images_pending": int(p.images_pending), "gone_at": moment(p.gone_at), "counts": p.counts, "synced_at": moment(p.synced_at),
             "next_sync_at": moment(p.next_sync_at), "created_at": moment(p.created_at)} for p in every("SocialPost").order_by("copy_of_id", "pk")))
        authors = list(every("SocialAuthor"))
        for a in authors:
            if a.avatar:
                self.media[a.avatar.name] = mimetypes.guess_type(a.avatar.name)[0] or "application/octet-stream"
        self.table("social_authors", (
            {"id": a.pk, "network": a.network, "remote_id": a.remote_id, "name": a.name, "handle": a.handle, "url": a.url, "avatar_url": a.avatar_url,
             "avatar_key": a.avatar.name or "", "avatar_source": a.avatar_source, "avatar_tried_at": moment(a.avatar_tried_at)} for a in authors))
        self.table("social_responses", (
            {"id": r.pk, "post_id": r.post_id, "social_post_id": r.social_post_id, "network": r.network, "remote_id": r.remote_id, "kind": r.kind,
             "author_id": r.author_id, "is_owner": int(r.is_owner), "content": r.content, "url": r.url, "published_on": moment(r.published_on),
             "parent_id": r.parent_id, "status": r.status, "akismet_classification": r.akismet_classification, "created_at": moment(r.created_at)}
            for r in every("SocialResponse")))
        s = M["SiteConfiguration"]._base_manager.first()
        if s is None:
            sys.exit("This webstead has no site configuration.")
        rule = every("UserAgentBotRule").first()
        self.table("site", [{
            "id": 1, "title": s.title, "tagline": s.tagline, "site_url": s.site_url, "home_page_id": s.home_page_id, "home_feed_mode": s.home_feed_mode,
            "home_feed_redirect": int(s.home_feed_redirect), "favicon_id": s.favicon_id, "site_author_id": s.site_author_id, "active_theme": s.active_theme,
            "robots_txt": s.robots_txt, "main_menu_id": s.main_menu_id, "footer_menu_id": s.footer_menu_id, "comments_enabled": int(s.comments_enabled),
            "feed_placement": dump(s.feed_placement or {}), "activity_units": s.activity_units, "time_zone": settings.TIME_ZONE,
            "trusted_domains": dump([d.strip().lower() for d in settings.WEBMENTION_TRUSTED_DOMAINS if d.strip()]),
            "clock_changes": dump(clock_changes(settings.TIME_ZONE)), "admin_sections": dump(s.admin_sections or {}),
            "show_social_replies": int(s.show_social_replies), "analytics_retention_days": s.analytics_retention_days,
            "bot_rule": rule.pattern if rule else "", "filters_bots": int(rule.enabled) if rule else 0}])
        self.visits()
        self.table("collector_states", (
            {"name": c.name, "cursor": dump(c.cursor or {}), "last_success_at": moment(c.last_success_at), "last_error_at": moment(c.last_error_at),
             "last_error": c.last_error} for c in every("CollectorState")))
        self.table("hidden_repos", ({"project_id": h.project_id, "noticed_at": moment(h.noticed_at)} for h in every("HiddenRepo")))
        self.table("skipped_write_ups", ({"project_id": k.project_id, "through": day(k.through)} for k in every("SkippedWriteUp")))

    def visits(self):
        """Who came by. There can be very many, so they are read and written one at a time. An address only becomes
        a number that says which visits were the same person's: the key it is made with is thrown away."""
        key = os.urandom(32)
        standing = {}
        for model, word in (("UserAgentFalsePositive", "trusted"), ("UserAgentIgnore", "ignored")):
            for name, at in M[model]._base_manager.values_list("user_agent", "created_at"):
                standing[name[:512]] = (word, moment(at))
        ids = {name: number for number, name in enumerate(standing, 1)}
        fields = ("path", "referrer", "user_agent", "ip_address", "country", "response_status_code", "is_suspected_bot", "started_at")
        with (self.out / "visits.jsonl").open("w") as f:
            for path, referrer, agent, address, country, status, bot, at in M["Visit"]._base_manager.order_by("pk").values_list(*fields).iterator(2000):
                agent = agent[:512]
                if standing.get(agent, ("",))[0] == "ignored":
                    continue
                visitor = hashlib.blake2b(address.encode(), key=key, digest_size=8).hexdigest() if address else ""
                f.write(json.dumps([path, referrer[:1000], ids.setdefault(agent, len(ids) + 1), visitor, country, status, int(bot), moment(at)]) + "\n")
        self.table("agents", ({"id": i, "name": n, "standing": standing.get(n, ("", None))[0], "decided_at": standing.get(n, ("", None))[1]} for n, i in ids.items()))

    def themes(self):
        """Every revision. A template's text goes in the revision's bundle, other files by checksum."""
        from core import theme_storage

        themes, revisions = [], []
        for theme in M["Theme"]._base_manager.order_by("pk"):
            for revision in theme.revisions.order_by("pk"):
                current = revision.pk in (theme.published_revision_id, theme.draft_revision_id)
                if not current and not revision.number:
                    continue  # a write that never finished
                try:
                    found = theme_storage.read_files(theme_storage.revision_prefix(theme.pk, revision.pk), revision.files)
                except Exception as error:  # each storage has its own
                    if current:
                        raise
                    self.missing.append(f"theme {theme.slug}, revision {revision.number}: {error}")
                    continue
                listing, bundle = {}, {}
                for path in sorted(found):
                    body = found[path]
                    sha = hashlib.sha256(body).hexdigest()
                    listing[path] = {"sha256": sha, "size": len(body)}
                    if path == "theme.json" or path.startswith("templates/"):
                        bundle[path] = body.decode()
                    else:
                        self.put(f"themes/files/{sha}", body, theme_storage.content_type(path))
                packed = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode()
                name = hashlib.sha256(packed).hexdigest()
                self.put(f"themes/bundles/{name}.json", packed, "application/json")
                revisions.append({
                    "id": revision.pk, "theme_id": theme.pk, "number": revision.number, "files": dump(listing), "metadata": bundle.get("theme.json", "{}"),
                    "bundle": name, "note": revision.note, "created_at": moment(revision.created_at), "published_at": moment(revision.published_at)})
            themes.append({
                "id": theme.pk, "slug": theme.slug, "label": theme.label, "published_revision_id": theme.published_revision_id,
                "draft_revision_id": theme.draft_revision_id, "created_at": moment(theme.created_at), "updated_at": moment(theme.updated_at)})
        self.table("themes", themes)
        self.table("theme_revisions", revisions)

    def uploads(self):
        if self.links:
            found = {key: {"url": self.storage.url(key), "content_type": kind} for key, kind in sorted(self.media.items())}
            (self.out / "uploads.json").write_text(json.dumps(found, indent=1))
            print(f"{len(found):7} uploads to fetch")
            return
        for key, content_type in sorted(self.media.items()):
            try:
                with self.storage.open(key, "rb") as f:
                    body = f.read()
            except Exception as error:  # each storage has its own
                self.missing.append(f"upload {key}: {error}")
                continue
            self.put(f"media/{key}", body, content_type)

    def left_behind(self):
        """What webstead has that Ichor has no place for yet."""
        ours = set("""User File Menu MenuItem Page Redirect Theme ThemeRevision HCard HCardUrl HCardEmail HCardPhoto Project Post PostRevision Tag Attachment ForgeCommit ForgeRelease
            CollectedPost StravaActivity Goal GoalItem Webmention Comment SocialPost SocialAuthor SocialResponse CollectorState HiddenRepo SkippedWriteUp Visit UserAgentIgnore UserAgentFalsePositive UserAgentBotRule SiteConfiguration ThemeInstall Group Permission ContentType Session LogEntry Site""".split())
        out = []
        for name, model in sorted(M.items()):
            if name not in ours and model._meta.managed and not model._meta.auto_created:
                count = model._base_manager.count()
                if count:
                    out.append(f"{name}: {count}")
        return out

    def write(self):
        self.rows()
        left = self.left_behind()
        self.uploads()
        (self.out / "data.json").write_text(json.dumps(self.tables, ensure_ascii=False))
        (self.out / "files.json").write_text(json.dumps(self.files, indent=1))
        for t in self.tables:
            print(f"{len(t['rows']):7} {t['name']}")
        print(f"{len(self.files):7} files")
        if self.missing:
            print("\nNot found, so not in the export:\n  " + "\n  ".join(self.missing))
        if left:
            print("\nNot exported, since Ichor has no place for them yet:\n  " + "\n  ".join(left))


def export(out, media_urls=(), links=False):
    """Exports from the webstead that Django is set up for."""
    from django.apps import apps
    from django.db import connection, transaction

    M.update({m.__name__: m for m in apps.get_models()})
    with transaction.atomic():
        if connection.vendor == "postgresql":
            with connection.cursor() as cursor:
                cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        Export(out, media_urls, links).write()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--webstead", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path, help="a folder that doesn't exist yet")
    parser.add_argument("--media-url", action="append", default=[], help="another address that uploads had, ending in /; can be repeated")
    parser.add_argument("--links", action="store_true", help="list the uploads' public addresses for fetch_uploads.py instead of copying them")
    options = parser.parse_args()
    if options.out.exists():
        sys.exit(f"{options.out} already exists.")
    os.umask(0o077)  # drafts and email addresses are nobody else's business
    sys.path.insert(0, str(options.webstead.resolve()))
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    import django

    django.setup()
    export(options.out, options.media_url, options.links)


if __name__ == "__main__":
    main()
