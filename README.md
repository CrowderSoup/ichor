<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
  <img alt="ichor" src="assets/logo.svg" height="72">
</picture>

**Go make things. Your website will keep up.**

Ichor is an AI-native CMS for the IndieWeb. It collects your life online as it happens: posts from Mastodon and Bluesky,
activities from Strava, releases from GitHub. All of it lands on a site you own. Write there too, follow other people's
sites and answer them, and let an agent help if you want one.

It is written in [Blood](https://blood-lang.org), and runs on your own Cloudflare account with
[blood-web](https://github.com/anomalyco/blood-web).

    curl -fsSL https://raw.githubusercontent.com/CrowderSoup/ichor/main/install.sh | sh

That installs what it needs, after asking, and sets up a site on your computer or online. On a Mac with Apple silicon, Linux, or
Windows with WSL. [The docs](https://ichorproject.com/page/docs/) have the rest, and the same steps by hand.

It has run [crowdersoup.com](https://crowdersoup.com) since December 23, 2026.

**This is not finished.** Blood, blood-web and the crypto they come with are pre-alpha and unaudited.

## What works

- Themes: `packages/dtl` is Django's template language. A theme has a draft and a published
  revision; drafts have preview links, publishing is one pointer change, and any revision can come
  back. The built-in theme takes over when a stored one can't be read.
- MCP at `/mcp`: 37 tools and those of plugins, for posts, pages, menus, settings, projects, goals, messages, uploads, numbers
  and themes, with its three prompts and guides. What everyone sees at once takes two calls: a plan with a token, then
  the change. A token can use sixty tools a minute (`MCP_RATE_LIMIT`), and what agents did is kept for 90 days without its secrets.
- Pages: home, posts and their listing, pages, `/stream/`, `/projects/`, `/writing/`, `/now/`,
  `/about/`, tags, redirects, RSS, sitemap, robots, favicon and uploads. Commits, versions,
  activities and goals are shown when they are in the database, and so are webmentions, comments and
  reactions. What a like or a reply is about is asked for once, in the background, and kept.
- Signing in at `/admin/login/` with the owner's key. IndieAuth gives apps and MCP clients their
  tokens, and visitors can sign in with their own site.
- Plugins, in JavaScript: tables, pages in the admin, tools for agents, and something for themes to show, without ever running
  while a visitor waits (`docs/design/plugins.md`). Goals and projects are two, and so is what reads Bluesky, Mastodon and your other sites.
- Micropub, with uploads. Every change to a post keeps what was there before.
- Webmentions, both ways. **Sending is off** until it is turned on under Connections.
- Commits, releases, version tags and weekly digests from GitHub and Forgejo. Set a secret under
  Connections, and add a webhook there with the same one. Turning projects off turns all of it off.
- Posts from Mastodon and Bluesky, with their pictures, likes and replies, every ten minutes. Threads become one
  post, and so does a post that is on both. Edits and deletions there are followed. Nothing is ever posted there.
  Posts from before that are counted first, and brought in if you say so.
  Connect them in the admin.
- The admin is an app you can install. The newest editions, what you kept and an empty page to write on open without a
  connection; likes, replies and drafts go out later (`sw.js`, `js/outbox.js`). `node dev/check_offline.mjs` tries it in Chrome.
- Pictures and films lose the place they were taken before they are stored (`packages/photo`). Everything else in
  the file stays.
- Activities from Strava, with their track, photos and numbers, from its webhook or once an hour. Make an app at
  strava.com/settings/api, set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`, and connect it in the admin. Tracks lose
  500 meters at both ends, and where an activity began and ended isn't kept or shown.
- Numbers: what people read and how they found it, without the bots. Visits are noted once a page is out. There
  is no cookie and no script, and an address is only kept as a number made from it with the site's secret. Countries
  come from Cloudflare. No other site is asked anything about a visitor.
- Tokens for Mastodon and Strava are encrypted with `CONNECTION_KEY`, a secret of 32 characters or more.
- The admin at `/admin/`: Today, the inbox, lists of posts, pages and media, site settings, menus,
  redirects, themes (with zips in and out), projects, connections, and the writer,
  which shows text, pictures and tables as they will be, and saves drafts while you type. Every change to a post can be undone from its history. GPX tracks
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

- `{% load i18n %}`, `l10n`, `tz` and `cache` work, but their tags don't. The time zone is set with a command, not in the admin.
- Theme files that no revision uses any more are never deleted from storage.

## Getting started

**[The docs](docs/README.md)** go from nothing to a site of your own:

- [Quickstart](docs/quickstart.md): Ichor on your own computer.
- [Put it online](docs/deploy.md): on Cloudflare, with your own domain if you have one.
- [Your first hour](docs/first-hour.md), [writing](docs/writing.md), [reader and inbox](docs/reader-and-inbox.md),
  [connections](docs/connections.md), [agents](docs/agents.md) and [themes](docs/themes.md).
- [Configuration](docs/configuration.md) and [maintenance](docs/maintenance.md).

## Working on Ichor

It needs Node 24, Clang 16 or newer with `wasm-ld`, and [Blood](https://blood-lang.org) 0.0.28, which `workspace.blood` pins. After changing that, run `sh tools/pin-blood.sh`, so that `install.sh` knows its checksums.

    npm install
    npm run dev:db      # makes a local database with a small site in it
    npm run dev         # http://localhost:8787

In the local database, `local-dev-token` is an MCP token with `read` and `themes`, which allow 20 of the 41 tools, and `local-owner-key` the owner's key. A real key is long and random
because a Worker has no time to hash a password slowly.

Ichor never waits inside the module: it answers a request with a step, such as a question for D1, and is called again with
the answer. `host/blood-worker.js` does what the steps say. It is [blood-web](https://github.com/anomalyco/blood-web)'s own file,
never edited here. `packages/cf` has requests, answers, D1 and R2 as steps, and began as a part of [Artery](https://github.com/matthewp/artery).
All requests share one instance of the module, and `host/app.js` looks after that. What isn't written in steps yet runs over
`packages/cf/bridge.blood`; docs/design/steps.md has the plan.

`worker.js` wraps that Worker. It runs background work after a response and once a minute, and
every request to another site goes through it: public addresses only, ten seconds, 2 MB. `cf dev`
doesn't run the minutely part by itself; `curl localhost:8787/cdn-cgi/local/scheduled` does.

Markdown is CommonMark, which differs a little from Python-Markdown: lists nest at two spaces, a list can follow a line
of text directly, and `#tag` is not a heading.

## Checking it

    npm test                 # the parts that need no database
    npm run check            # everything else in dev/check_*.py, each with its own site and database
    npm run check -- reader  # only that one
    npm run check -- editor  # the editor and `offline` need Chrome, and run when they are named

`npm run check` builds the app once, starts what it needs and cleans up after itself, so `npm run dev` can stay open. To
look around in a site that a check talks to, run `npm run dev:pretend`, which sends every request for another site to
the check, and then for example `python3 dev/check_sign_in.py`. That needs a fresh local database, and
`check_social.py` also needs `BLUESKY_HANDLE=@Alice.example`.

## Where things are

- `app/`: the site. `app.blood` sends each request to its screen. The folders are only for finding things: all of it is
  one namespace, so a file can move without changing any other.
  - `site/`: what visitors see. `site.blood` is what every page gets, `pages.blood` and `stream.blood` the pages.
  - `admin/`: the owner's screens, one file for each: `today.blood`, `writer.blood`, `reader.blood`, ...
  - `agents/`: the MCP server (`mcp.blood`) and its tools, by what they work on.
  - `apps/`: signing in with other apps, and what those may do: IndieAuth and Micropub.
  - `collect/`: what comes from other sites: forges, Strava, social networks and feeds.
  - `themes/`: rendering a theme, and keeping its revisions.
  - `background/`: work that waits its turn, and webmentions.
  - `base/`: dates, forms, database rows, GPX and other things that know nothing about pages.
  - `app_tests.blood`: the tests that need no database.
- `packages/`: the template language, HTML parsing and photos, which know nothing about Ichor.
- `builtin/`: the built-in theme, the site's own templates, and what MCP says about itself.
  `npm run embed` writes them into `app/builtin.blood`, which is part of the program.
- `editor/`: what posts and pages are written in, on top of [CodeMirror](https://codemirror.net). `npm run editor` makes
  `builtin/static/site_admin/js/text.js` from it, and then `npm run embed` takes that along.
- `migrations/`: the D1 database. `dev/seed/` is only for local use.

## License

MIT. See [LICENSE](LICENSE).
