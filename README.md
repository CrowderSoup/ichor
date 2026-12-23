<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
  <img alt="ichor" src="assets/logo.svg" height="72">
</picture>

An IndieWeb site in [Blood](https://blood-lang.org), on Cloudflare Workers with
[Artery](https://github.com/matthewp/artery). It is a rebuild of
[webstead](https://github.com/CrowderSoup/webstead), and it runs webstead's themes as they are:
Django templates, edited over MCP while the site is up.

**This is not finished.** Blood, Artery and the crypto they come with are pre-alpha and unaudited.

## What works

- Themes: `packages/dtl` is Django's template language. A theme has a draft and a published
  revision; drafts have preview links, publishing is one pointer change, and any revision can come
  back. The built-in theme takes over when a stored one can't be read.
- MCP at `/mcp`: webstead's eleven theme tools, with the same schemas and messages.
- Pages: home, posts and their listing, pages, `/stream/`, `/projects/`, `/writing/`, `/now/`,
  `/about/`, tags, redirects, RSS, sitemap, robots, favicon and uploads. Commits, versions,
  activities and goals are shown when they are in the database.

## What doesn't yet

- Signing in, the admin, IndieAuth, Micropub, webmentions, comments. Nothing but themes can be
  edited except in the database. MCP takes tokens from the `tokens` table, by their sha256.
- Collecting from Mastodon, Strava, GitHub and Forgejo, analytics and the other MCP tools.
- MCP rate limits and the request log.
- `{% load i18n %}`, `l10n`, `tz` and `cache` work, but their tags don't. The time zone is only set by the importer.
- Theme files that no revision uses any more are never deleted from storage.

## Running it

    npm install
    npm run dev:db      # makes a local database with a small site in it
    npm run dev         # http://localhost:8787

`local-dev-token` is the MCP token of the local database.

## Bringing a webstead over

    python tools/export_webstead.py --webstead ../webstead --out export   # where webstead's environment is
    node tools/load.mjs export                                            # with `npm run dev` stopped

When webstead's uploads are public, `--links` lists their addresses instead of copying them, and
`python3 tools/fetch_uploads.py export` downloads them afterwards.

The site keeps webstead's time zone, with its clock changes until 2100. Markdown is CommonMark, which
differs a little from webstead's Python-Markdown: lists nest at two spaces, a list can follow a line
of text directly, and `#tag` is not a heading.

The export only reads. It takes posts, pages, projects, themes with their revisions, uploads, goals
and settings, and lists what it leaves behind, such as comments and webmentions. It has drafts,
private projects and email addresses in it, so keep it to yourself; git ignores `export*/`. Loading
replaces the content of the local Ichor. There is no loader for a deployed one yet.

## Checking it

    npm test                        # the parts that need no database
    python3 dev/check_mcp.py        # a theme's whole life over MCP, against `npm run dev`
    python tools/compare_pages.py --webstead ../webstead     # whole pages, against webstead's
    python tools/compare_django.py --webstead ../webstead    # templates, against Django's

The last two need a Python with webstead's dependencies. `compare_pages.py --export` and `--live`
check the importer the same way.

## Where things are

- `app/`: the site. `site.blood` is what every page gets, `pages.blood`, `stream.blood` and
  `projects.blood` the pages, `store.blood` and `bundle.blood` themes, `mcp.blood` and `tools.blood` the MCP server.
- `builtin/`: the built-in theme, the site's own templates, and what MCP says about itself.
  `npm run embed` writes them into `app/builtin.blood`, which is part of the program.
- `migrations/`: the D1 database. `dev/seed/` is only for local use.
