# Maintenance

This page covers updating a live site, backing up and restoring its database and files, replacing the owner key, changing the time zone or secrets, reading logs, understanding the once-a-minute work and costs, and removing a site. At the end you will know which command to run and what to watch for.

## Before you start

- Run commands in the Ichor folder. Run `npm install` once if `node_modules` is missing.
- `npm run deploy` and `npm run online ...` read `deploy.env` themselves; do not load it into the shell.
- Sign in once with both tools: `npx cf auth login` and `npx wrangler login`. **You, not your agent:** approve both sign-ins. If your shell has `CLOUDFLARE_API_TOKEN` set, run `unset CLOUDFLARE_API_TOKEN` first, or the tools may use that token instead of your sign-in.
- Commands below use `ichor` and `ichor-files`. If you set `ICHOR_NAME`, use that name and `<name>-files` instead. `ICHOR_NAME` is in `deploy.env`.
- `<database-id>` is the `ICHOR_D1_ID` in `deploy.env`. If you have more than one site, check twice that it is the right one.

## Updating to a new version

1. Back up the database and bucket as described below, especially before a version with a new migration.
2. Get the new code into the Ichor folder (for example `git pull`) and run `npm install`.
3. Run:

   ```sh
   npm run deploy
   ```

   It reads `deploy.env`, applies any new migrations, builds the Worker and deploys it with `secrets.json` when that file exists. Migrations run before the new code, as they must. `npm run deploy -- --dry-run` shows the commands without running them.
4. Check `https://<your-domain>/healthz` prints `ok`, then open the site, admin, a post and an upload. Watch for errors with `npx wrangler tail <ICHOR_NAME>` (default `ichor`); press Ctrl+C to stop.

**From a version before 0.7.0,** two more things:

- Before you deploy, install Blood 0.0.29: [step 1 of the quickstart](quickstart.md#1-install-the-tools) has the two lines. An older Blood can't build it.
- Afterwards you can sign in with your face, your finger or your computer's PIN. Run `npm run online passkey` and scan the code it shows. Your owner key still works.

**From a version before 0.6.0,** make a key for your files: [step 4 of the setup](deploy.md#4-make-a-key-for-your-files). Add `STORAGE_KEY_ID STORAGE_SECRET` to `ICHOR_SECRETS` in `deploy.env`. Without it files can't be uploaded.

**From a version before 0.5.0,** three more things:

- If you have goals or projects, run commit `fe0d3c7` first, for at least a few minutes: `git checkout fe0d3c7`, `npm install`, `npm run deploy`. It copies them to where they are now, and 0.5.0 stops at its migration if that hasn't happened.
- 0.5.0 drops tables, such as those with visits. Going back means restoring the backup, not only the old Worker.
- Delete the Worker that was in front: `npx wrangler delete --name <ICHOR_NAME>-front`. It has your domain's routes, so your site keeps getting old pages until it is gone.

If the new code is wrong, put the previous Worker version back:

```sh
npx wrangler deployments list --name <ICHOR_NAME>
npx wrangler rollback <version-id> --name <ICHOR_NAME>
```

That does not undo migrations. Restore the database with Time Travel if needed.

## Backing up and restoring the D1 database

All content, settings, tokens and logs are in the D1 database `<ICHOR_NAME>`, bound as `DB`.

### D1 time travel

Time Travel is always on, costs nothing extra, and goes back 30 days to any minute on Workers Paid. It works on databases with `version: production`; check with:

```sh
npx cf d1 get <database-id> --fields version
```

Get a bookmark for now or a past minute, then restore to a timestamp or bookmark:

```sh
npx cf d1 time-travel get-bookmark <database-id>
npx cf d1 time-travel get-bookmark <database-id> --timestamp "2026-12-24T09:00:00+00:00"
npx cf d1 time-travel restore <database-id> --timestamp "2026-12-24T09:00:00+00:00"
npx cf d1 time-travel restore <database-id> --bookmark <bookmark>
```

**Restoring overwrites the database in place** and cancels queries in flight. It asks for confirmation unless you add `--force`, and prints a bookmark that can undo the restore. It does not touch R2. See Cloudflare's [Time Travel documentation](https://developers.cloudflare.com/d1/reference/time-travel/).

### A SQL export file

Keep a SQL copy before risky changes; it outlives the 30-day window. There is no `cf` export command in this version:

```sh
npx wrangler d1 export <ICHOR_NAME> --remote --output=./backup-2026-12-24.sql
```

The file has everything in it, private posts and settings too, so keep it somewhere safe. A running export blocks other database requests, so do it at a quiet time. See [Import and export data](https://developers.cloudflare.com/d1/best-practices/import-export-data/).

To restore an export, use a new empty database, check it, then point Ichor at it:

1. `npx cf d1 create --name ichor-restore --primary-location-hint <hint>`, using the original hint or jurisdiction, and copy the new ID.
2. `node tools/restorable.mjs backup-2026-12-24.sql`, which writes `backup-2026-12-24-restorable.sql`. An export can't be loaded as it is: it has rows and triggers before the tables and views they need, and stops with "no such table". This puts them in an order that works.
3. `npx wrangler d1 execute ichor-restore --remote --file=./backup-2026-12-24-restorable.sql`
4. Check a few rows: `npx cf d1 query <new-database-id> --sql "SELECT title, site_url FROM site; SELECT COUNT(*) AS posts FROM posts;"`
5. Put the new ID in `deploy.env` as `ICHOR_D1_ID` and run `npm run deploy`.

## Backing up and restoring the R2 bucket

Uploads are under `media/` and theme files under `themes/` in the R2 bucket `<ICHOR_NAME>-files`. R2 has no Time Travel like D1, so copy the bucket yourself.

Inspect and copy objects one at a time:

```sh
npx cf r2 objects list --bucket-name ichor-files --prefix media/
npx cf r2 objects list --bucket-name ichor-files --prefix themes/
npx wrangler r2 object get ichor-files/<key> --remote --file ./backup-r2/<key>
npx wrangler r2 object put ichor-files/<key> --remote --file ./backup-r2/<key> --content-type <mime-type>
```

`list` returns a page and a cursor for the next page. `get` and `put` take one `{bucket}/{key}`; create the destination folder first. `put` needs the right `--content-type` (for example `image/jpeg` or `text/css`).

For a whole-bucket copy, use rclone through R2's S3-compatible API. Follow [R2 CLI](https://developers.cloudflare.com/r2/get-started/cli/) and [Rclone](https://developers.cloudflare.com/r2/examples/rclone/) to make an API token and an `r2` remote; **you, not your agent:** create the token in the Cloudflare dashboard. Then:

```sh
rclone copy r2:ichor-files ./backup-r2
rclone copy ./backup-r2 r2:ichor-files
```

`copy` adds and replaces objects without deleting extras. Try them on a spare bucket first. After restoring, check an upload, a theme stylesheet and a project logo in a browser.

## Passkeys

**Site** > **Passkeys** lists them, with when each was last used. You can add, rename and remove them there. Removing one also signs out every browser that came in with it.

Without a device that has one, sign in with the owner key, or make a new passkey from the computer that you deploy from:

```sh
npm run online passkey
```

It shows a code to scan and the same as a link. It works once, for 15 minutes, and a new one replaces it. **You, not your agent:** whoever opens it first gets in, so don't show it to anyone.

A passkey only works at the address where it was made. After moving to another domain, run the same command; the deploy reminds you. If you lost a device, remove its passkey too.

For the local site, stop `npm run dev` with Ctrl+C, run `npm run passkey`, and start it again.

## Replacing a lost owner key

The owner key signs you in at `/admin/login/`, in the field **Owner key**. Only its hash is stored, so a lost key cannot be recovered; make a new one:

```sh
npm run online owner-key
```

It replaces the old key, signs every browser out and prints the new key once. Passkeys keep working. Save it in a password manager and sign in. Existing app tokens are not affected. If the login page says there is no owner key, it names both commands: `npm run online owner-key` for an online site, `npm run owner-key` for your computer.

For the local site, stop `npm run dev` with Ctrl+C and run `npm run owner-key`. The local site is created with `local-owner-key`; local and online keys are separate.

### Changing the time zone

Set the site's zone with a name from the "TZ identifier" column of the [tz database list](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), for example:

```sh
npm run online time-zone America/Denver
```

For the local site, stop `npm run dev` and run `npm run time-zone America/Denver`. Without a setting the site uses UTC.

## Rotating secrets

Edit `secrets.json` (and `deploy.env` if names or text settings change), keep `ICHOR_SECRETS` in step with `secrets.json` so the deploy check passes, then run `npm run deploy`. What breaks:

| Secret or setting | What breaks | How to put it right |
| --- | --- | --- |
| `CONNECTION_KEY` | Stored Mastodon, Strava and TIDAL tokens cannot be decrypted; those features say to reconnect. Existing posts stay. | Reconnect them under **Connections**. If Mastodon fails the first time, try again. Turn Strava's webhook on again if needed. |
| `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` | If they are not from the same widget, new comments fail with `Turnstile verification failed.` Existing comments stay. | Change both together from the same widget, then deploy. |
| `AKISMET_API_KEY` | New comments are refused or saved as pending with a spam-check error; social replies stop showing automatically; moderation decisions are not sent to Akismet. | Put the current key in `secrets.json`, deploy, and try a test comment. |
| `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` | Token refresh and imports fail with `Strava doesn't accept this connection any more. Reconnect it.` | Update both from the Strava app, deploy, reconnect Strava and turn its webhook on again. |
| `GITHUB_WEBHOOK_SECRET` or `FORGEJO_WEBHOOK_SECRET` | Deliveries return 403 `The signature doesn't match.` | Set the same new secret in the GitHub or Forgejo webhook. Forgejo also needs `FORGEJO_URL`. |
| `GITHUB_TOKEN` or `FORGEJO_TOKEN` | Private repositories and starting projects from them fail; public ones still work with lower limits. | Put the new token in `secrets.json` and deploy. |

Changing `FORGEJO_URL` sends Forgejo projects to the new server; update project repository addresses if you moved servers. Changing `MCP_RATE_LIMIT` applies to the next tool call; `0` blocks all calls. **You, not your agent:** creating new keys and revoking old ones at the providers is yours to do.

## Reading logs

- **Live Worker logs:** `npx wrangler tail <ICHOR_NAME>` in a terminal prints requests and errors while it runs, and with `-jobs` after the name those of the work in the background. Add `--status error` for failures only, or `--search "text"` for `console.log` messages containing text. Press Ctrl+C to stop. Logs are not stored, so copy what you need. The dashboard has the same under **Workers & Pages →** your Worker **→ Logs → Live**. The login page shows `Something broke` on a crash while the reason goes to these logs. See [Real-time logs](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/).
- **What agents did:** admin **Connections → What agents did** (`/admin/connections/agents/`) lists MCP tool calls with time, client, tool, outcome and arguments. Secret values are replaced by placeholders and long text is shortened. Kept for 90 days; filter with **everything**, **didn't work** or **Only <tool>**.
- **Failed requests:** admin **Connections → Failed requests** (`/admin/connections/requests/`) lists refused Micropub and IndieAuth requests with status, headers, body and answer, secret fields removed. Kept for 30 days, at most 300 an hour; filter by **posting**, **signing in** or the search box. Nearly all are bots.
- **Problems:** **Today** has **Needs you** for failing connections. **Connections** has **Problems** for failing connections, private repos.

## Background work each minute

A Cron Trigger runs once a minute and starts the second Worker, `<ICHOR_NAME>-jobs`, which works until nothing is due. Each piece of work is one of these, in order:

1. Marks one newly public post as live and queues outgoing webmentions if **Tell sites when you link to them** is on.
2. Sends one outgoing webmention, or checks one incoming one.
3. Copies one photo from a web address into R2; after four failures it stays a link.
4. Runs one job step. Due work is queued first: weekly digests daily from 7:00 in the site's time zone, Mastodon, Bluesky and your other sites every 10 minutes, and what plugins do every so often, such as Strava once an hour. Jobs cover webhook events, project history, social posts, activities and digests, retrying with longer waits up to six tries.
5. Asks one followed blog for new posts (about hourly), finishes reading one reader post, or looks up one linked page for a preview.
6. On this scheduled run only: queues one unknown link target, and deletes reader posts older than 90 days unless kept.

A response that leaves work behind, such as to a webhook or a save, puts a message on the queue, and the second Worker starts right away. If that message is lost, the next minute finds the work.

## Cost on Cloudflare

Ichor needs **Workers Paid**: a page can take more CPU than the Free plan's 10 ms. Prices below are from Cloudflare's official pages on 24 December 2026; check [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) and [R2 pricing](https://developers.cloudflare.com/r2/pricing/).

- **Workers Paid:** $5 USD minimum per month per account. Includes 10 million requests and 30 million CPU milliseconds; extra requests cost $0.30 per million and extra CPU $0.02 per million ms. No charge for duration or data transfer. The plan is account-wide.
- **D1:** included each month are 25 billion rows read, 50 million rows written, 5 GB storage and 100,000 databases. Extra: $0.001 per million rows read, $1.00 per million rows written, $0.75 per GB-month, $0.10 per extra database. CLI and dashboard queries count as usage. Time Travel is free.
- **R2:** free tier is 10 GB-month Standard storage, 1 million Class A operations (writes/lists) and 10 million Class B operations (reads), with free egress. Standard storage is $0.0185 per GB-month ($0.015 until 1 January 2027 for new subscriptions, 15 March 2027 for existing ones); Class A is $4.50 per million and Class B $0.36 per million after the free tier.
- **Queues:** included each month are 1 million operations, and a message is about three. See [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/).
- **Workers Logs:** live `wrangler tail` is free and not stored. Workers Logs, if enabled, uses [Observability pricing](https://developers.cloudflare.com/observability/pricing/); it is not enabled by default.

**You, not your agent:** paying for the plan, payment details and billing alerts are yours to do.

## Removing a site completely

There is no delete-site button in the admin. Do the external connections first.

1. Back up D1 (`npx wrangler d1 export ...`) and copy the R2 bucket if you may want the content later. Deletion cannot be undone.
2. Turn off or disconnect Strava's webhook on **Connections → Strava**, and remove GitHub and Forgejo webhooks for `/hooks/projects/…` or `/collect/forge`. **You, not your agent:** settings in Strava, GitHub, Forgejo, Akismet and Turnstile are yours to do.
3. Delete the Worker that does jobs: `npx wrangler delete --name <ICHOR_NAME>-jobs`, and its queue: `npx wrangler queues delete <ICHOR_NAME>-jobs`. Then delete the site's: `npx wrangler delete <ICHOR_NAME>` (`--dry-run` previews it). `npx cf workers delete <ICHOR_NAME>` also works.
4. Delete the database: `npx cf d1 delete <database-id>` (`--force` skips the question).
5. Empty and delete the bucket: list with `npx cf r2 objects list --bucket-name <ICHOR_NAME>-files`, delete the objects in the Cloudflare dashboard or with `rclone delete r2:<ICHOR_NAME>-files`, then `npx cf r2 buckets delete <ICHOR_NAME>-files`. The bucket must be empty with no multipart uploads or notification rules.
6. Remove any custom domain or DNS record pointing at the Worker. If leaving Cloudflare for the domain, change nameservers back at the registrar. **You, not your agent:** DNS and registrar changes are yours to do.
7. Delete local `deploy.env`, `secrets.json` and, if you used the local site, `.cloudflare/state`. Cancel Workers Paid only if this was the last Worker on the account.

## If something goes wrong

- **A migration failed.** Restore D1 Time Travel to a minute before it ran, then fix the cause. Rolling back the Worker code does not undo migrations.
- **You need the old version back.** Run `npx wrangler deployments list --name <ICHOR_NAME>`, then `npx wrangler rollback <version-id> --name <ICHOR_NAME>`. Restore the database too if the old code needs the old tables.
- **Time Travel refuses a timestamp.** It only goes back 30 days on Workers Paid on a `production` database. Check `npx cf d1 get <database-id> --fields version`; use a SQL export for older copies.
- **Pictures are missing after a database restore.** Restore the R2 bucket to `<ICHOR_NAME>-files` too.
- **A change doesn't show for readers.** Signed-out readers get pages from Cloudflare's cache, which can be about a minute behind. Load the page again after that.
- **The browser refuses plain `http://`.** Ichor tells browsers to use only `https` for its address for 180 days after each visit.
- **The owner key does not work.** Make a new one with `npm run online owner-key` (or `npm run owner-key` locally) and use the printed key. Local and online keys differ.
- **Mastodon or Strava stops after changing `CONNECTION_KEY`.** Reconnect them under **Connections**; try Mastodon a second time if the first fails.
- **`wrangler d1 execute` changed nothing.** Add `--remote`; without it Wrangler uses a local database.
- **Bucket deletion fails because it is not empty.** Delete all objects and multipart uploads first. `--force` skips only the confirmation.
- **`wrangler tail` shows nothing.** It only shows traffic while running. Load a page in another terminal, and check `npx wrangler whoami`.

## Next

- [configuration.md](configuration.md) lists every setting and secret.
- [deploy.md](deploy.md) covers the first deployment.
