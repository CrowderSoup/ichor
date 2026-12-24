<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
  <img alt="ichor" src="assets/logo.svg" height="72">
</picture>

An IndieWeb site in [Blood](https://blood-lang.org), on Cloudflare Workers with
[Artery](https://github.com/matthewp/artery). It is a rebuild of
[webstead](https://github.com/CrowderSoup/webstead), and it runs webstead's themes as they are:
Django templates, edited over MCP while the site is up.

It has run [crowdersoup.com](https://crowdersoup.com) since December 23, 2026.

**This is not finished.** Blood, Artery and the crypto they come with are pre-alpha and unaudited.

## What works

- Themes: `packages/dtl` is Django's template language. A theme has a draft and a published
  revision; drafts have preview links, publishing is one pointer change, and any revision can come
  back. The built-in theme takes over when a stored one can't be read.
- MCP at `/mcp`: webstead's 41 tools, for posts, pages, menus, settings, projects, goals, messages, uploads, numbers
  and themes, with its three prompts and guides. What everyone sees at once takes two calls: a plan with a token, then
  the change. A token can use sixty tools a minute (`MCP_RATE_LIMIT`), and what agents did is kept for 90 days without its secrets.
- Pages: home, posts and their listing, pages, `/stream/`, `/projects/`, `/writing/`, `/now/`,
  `/about/`, tags, redirects, RSS, sitemap, robots, favicon and uploads. Commits, versions,
  activities and goals are shown when they are in the database, and so are webmentions, comments and
  reactions. What a like or a reply is about is asked for once, in the background, and kept.
- Signing in at `/admin/login/` with the owner's key. IndieAuth gives apps and MCP clients their
  tokens, and visitors can sign in with their own site.
- Micropub, with uploads. Every change to a post keeps what was there before.
- Webmentions, both ways. **Sending is off** until it is turned on under Connections.
- Commits, releases, version tags and weekly digests from GitHub and Forgejo. Set `GITHUB_WEBHOOK_SECRET`, or
  `FORGEJO_WEBHOOK_SECRET` and `FORGEJO_URL`, and add a webhook for `/collect/forge` with the same secret.
- Posts from Mastodon and Bluesky, with their pictures, likes and replies, every ten minutes. Threads become one
  post, and so does a post that is on both. Edits and deletions there are followed. Nothing is ever posted there.
  Posts from before that are counted first, and brought in if you say so.
  Connect Mastodon in the admin; for Bluesky, set `BLUESKY_HANDLE`.
- The admin is an app you can install. The newest editions, what you kept and an empty page to write on open without a
  connection; likes, replies and drafts go out later (`sw.js`, `js/outbox.js`). `node dev/check_offline.mjs` tries it in Chrome.
- Pictures and films lose the place they were taken before they are stored (`packages/photo`). Everything else in
  the file stays.
- Activities from Strava, with their track, photos and numbers, from its webhook or once an hour. Make an app at
  strava.com/settings/api, set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`, and connect it in the admin. Tracks lose
  500 meters at both ends, and where an activity began and ended isn't kept or shown, which webstead does.
- Numbers: what people read, how they found it, and which visitors are bots. Visits are noted once a page is out. There
  is no cookie and no script, and an address is only kept as a number made from it with the site's secret. Countries
  come from Cloudflare. No other site is asked anything about a visitor, which webstead does.
- Tokens for Mastodon and Strava are encrypted with `CONNECTION_KEY`, a secret of 32 characters or more.
- The admin at `/admin/`: Today, the inbox, lists of posts, pages and media, site settings, menus,
  redirects, themes (with zips in and out), projects, goals, connections, and the writer,
  which saves drafts while you type. Every change to a post can be undone from its history. GPX tracks
  lose their ends before they are saved. Uploads that could run a script, such as SVG and HTML, are refused;
  a project's logo can be an SVG, and is served so that nothing in it runs.
- The reader, in the admin: follow blogs by their address (RSS, Atom, JSON Feed, or a page with h-entry markup) and get one
  edition a day of what they wrote, long reads first. It ends, and nothing counts what you didn't read. A like, reply,
  repost or bookmark there is a post on your site. Sites are asked about once an hour, posts are kept for 90 days, and
  those you keep stay. Lists come in and go out as OPML. What others wrote is rebuilt from a short list of tags before it is
  shown, but its pictures are loaded from where they are.
- Starting a project from its repo on GitHub, or on a Forgejo when `FORGEJO_URL` is set.
- The comment form, when `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` and `AKISMET_API_KEY` are set.

## What doesn't yet

- `{% load i18n %}`, `l10n`, `tz` and `cache` work, but their tags don't. The time zone is only set by the importer.
- Theme files that no revision uses any more are never deleted from storage.

## Running it

    npm install
    npm run dev:db      # makes a local database with a small site in it
    npm run dev         # http://localhost:8787

In the local database, `local-dev-token` is an MCP token and `local-owner-key` the owner's key.
`npm run owner-key` makes a real key. It is long and random because a Worker has no time to hash a
password slowly.

`worker.js` wraps Artery's Worker. It runs background work after a response and once a minute, and
every request to another site goes through it: public addresses only, ten seconds, 2 MB. `cf dev`
doesn't run the minutely part by itself; `curl localhost:8787/cdn-cgi/local/scheduled` does.

## Bringing a webstead over

    python tools/export_webstead.py --webstead ../webstead --out export   # where webstead's environment is
    node tools/load.mjs export                                            # with `npm run dev` stopped

When webstead's uploads are public, `--links` lists their addresses instead of copying them, and
`python3 tools/fetch_uploads.py export` downloads them afterwards.

The site keeps webstead's time zone, with its clock changes until 2100. Markdown is CommonMark, which
differs a little from webstead's Python-Markdown: lists nest at two spaces, a list can follow a line
of text directly, and `#tag` is not a heading.

The export only reads. It takes posts with their history, pages, projects, themes with their revisions, uploads, goals
settings, comments, webmentions and reactions, and lists what it leaves behind. It has drafts,
private projects and email addresses in it, so keep it to yourself; git ignores `export*/`. Loading
replaces the content of the local Ichor.

## Putting it online

[DEPLOY.md](DEPLOY.md) has the steps, from an empty Cloudflare account to moving the domain.

## Checking it

    npm test                        # the parts that need no database
    python3 dev/check_mcp.py        # a theme's whole life over MCP, against `npm run dev`

    python3 dev/check_agent.py      # the other tools (needs dev:pretend)

    npm run dev:pretend             # sends every request for another site to the checks instead
    python3 dev/check_sign_in.py    # and the other checks in dev/, each on a fresh database
                                    # (check_social.py needs BLUESKY_HANDLE=@Alice.example)

    python tools/compare_pages.py --webstead ../webstead     # whole pages, against webstead's
    python tools/compare_django.py --webstead ../webstead    # templates, against Django's
    python tools/compare_pages_elsewhere.py --webstead ../webstead   # microformats, against mf2py
    python tools/compare_markdown.py                         # HTML to Markdown, against markdownify

Those that compare need a Python with webstead's dependencies. `compare_pages.py --export` and `--live`
check the importer the same way.

## Where things are

- `app/`: the site. `site.blood` is what every page gets, `pages.blood`, `stream.blood` and
  `projects.blood` the pages, `store.blood` and `bundle.blood` themes, `mcp.blood` and `tools.blood` the MCP server,
  with its other tools in `agent_*.blood`.
- `builtin/`: the built-in theme, the site's own templates, and what MCP says about itself.
  `npm run embed` writes them into `app/builtin.blood`, which is part of the program.
- `migrations/`: the D1 database. `dev/seed/` is only for local use.

## License

MIT. See [LICENSE](LICENSE).
