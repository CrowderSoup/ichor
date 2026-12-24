# Ichor's docs

Ichor is a website of your own: posts, pages, photos, a feed reader and an inbox, run by you on Cloudflare. It speaks the
IndieWeb's protocols, so your site can follow, answer and be answered by other sites. AI agents can work on it with your permission.

## Start here

1. [Quickstart](quickstart.md): run Ichor on your own computer. No account needed.
2. [Put it online](deploy.md): a site on Cloudflare, with your own domain if you have one.
3. [Your first hour](first-hour.md): your name, a menu, a page, a first post.

## Use it

- [Writing](writing.md): posts, pages, drafts, photos, projects and goals.
- [Reader and inbox](reader-and-inbox.md): follow other sites, answer people, see who visits.
- [Connections](connections.md): Mastodon, Bluesky, Strava, GitHub, Forgejo, webmentions and comments.
- [Agents and apps](agents.md): let Claude or another agent work on your site.
- [Themes](themes.md): change how it looks.

## Run it

- [Configuration](configuration.md): every setting and secret.
- [Maintenance](maintenance.md): updates, backups, lost keys, costs.
- [Moving from webstead](moving-from-webstead.md).

## If you are an agent

Read [quickstart.md](quickstart.md) and [deploy.md](deploy.md) from top to bottom before you run anything. Each step says what you
should see; stop and tell the person when you see something else. Steps marked **You, not your agent** are for the person: accounts,
payments, sign-ins, and the owner's key, which should not end up in a chat. To work on a site that is already running, read
[agents.md](agents.md) and the [agent guide](../builtin/docs/agent-guide.md).

## What to know first

Ichor is young. The language it is written in (Blood), the framework (Artery) and the crypto they come with are pre-alpha, and nobody
has audited them. Keep [backups](maintenance.md), and don't store anything in it that would hurt you if it leaked.
