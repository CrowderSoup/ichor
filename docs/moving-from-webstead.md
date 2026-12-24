# Moving from webstead

This guide brings a webstead site's content into Ichor: first in a rehearsal on your computer, then on a temporary `workers.dev` address, then on your domain. You will also see what changes, what stays behind and how to go back.

## Before you start

- Do [quickstart.md](quickstart.md) steps 1 and 2 so you have the tools, Node, Blood and the Ichor folder, then run `npm install` there. Have the webstead project and the Python environment it runs in (its Django settings, database and file storage) on the same computer.
- You need a Cloudflare account on the **Workers Paid** plan with **R2** turned on. A page takes more CPU than the Free plan's 10 ms and loading many visits exceeds Free D1's daily rows. **You, not your agent:** create the account at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up), get Workers Paid, enable R2, and handle domain registrar, DNSSEC, Strava, GitHub and Forgejo settings. [deploy.md](deploy.md) has the account screens and [maintenance.md](maintenance.md) has costs.
- Keep the export folder private: it contains drafts, private projects, emails and visit data. Git ignores folders named `export*`.
- Run every command in the Ichor folder. Replace `<webstead-folder>`, `<export-folder>` and `<your-domain>` with your paths, a new folder name such as `export`, and your domain such as `example.com`.

## What moves, stays and changes

**Comes across:** posts including drafts, deleted posts, tags, photos, history and revisions; pages, menus and redirects; public and private projects; goals; themes with every revision and file; uploads; your profile card; site settings including the time zone and its clock changes until 2100; comments, webmentions, Mastodon and Bluesky posts and replies, Strava activities and tracks, commits, releases and collected posts; visit history (each visitor reduced to a hash made with a discarded key); bot decisions; and user names and emails without passwords.

**Left behind:**

- At the end, the exporter prints `Not exported, since Ichor has no place for them yet:` for tables it does not carry and `Not found, so not in the export:` for missing files. Read both lists.
- Passwords, groups, permissions, sessions, content types, log entries and theme install records are not moved and are not printed in the left-behind list.
- App and agent tokens are not moved; apps and agents sign in again. Mastodon and Strava connections are not moved; reconnect them in the admin. Bluesky is set with `BLUESKY_HANDLE` in `deploy.env`.
- Outgoing webmentions start off. Turn on **Tell sites when you link to them** under Connections when ready; posts published while it is off are not announced later.

**Changes in the copy:**

- Addresses starting with webstead's media address, storage address, or any `--media-url` you pass (ending in `/`) are rewritten to `/media/...` and those files are collected. Other links keep pointing at the old site.
- Exact start and end coordinates in activity posts and revisions are removed on load. The GPX track file is carried over; webstead tracks are not trimmed.
- Ichor renders Markdown as CommonMark, not Python-Markdown: lists nest at two spaces, a list can follow a line of text directly, and `#tag` is not a heading. Check posts that use those.
- Loading replaces all Ichor content. Tokens stay. Files are written to the bucket; objects already there are not deleted.

## Step 1: Export from webstead

1. In the Ichor folder, use the Python that runs webstead. Activate its virtualenv if it has one; it must find webstead's Django settings, database and storage.
2. Choose a new export folder name; the exporter refuses one that already exists.
3. Run:

   ```sh
   python3 tools/export_webstead.py --webstead <webstead-folder> --out <export-folder>
   ```

   For example `python3 tools/export_webstead.py --webstead ../webstead --out export`. If uploads also had another address, add `--media-url https://old.example/bucket/` (repeatable, trailing slash).
4. It prints a row count per table and a file count, then any `Not found...` or `Not exported...` lists. Read them. `python3 tools/export_webstead.py --help` lists the options again.
5. If webstead's uploads are public, add `--links` to the export command to list their addresses in `uploads.json` instead of copying them. Then download them:

   ```sh
   python3 tools/fetch_uploads.py <export-folder>
   ```

   It prints `X of Y uploads are here.` and `Not fetched:` for failures. It only downloads `https://` addresses and can be rerun to retry. If uploads are private, do not use `--links`; let the exporter read them from storage.

The folder now has `data.json`, `files/`, `files.json`, `visits.jsonl`, and `uploads.json` if you used `--links`. Keep it private.

## Step 2: Rehearse locally

1. If you have not made the local demo database, run `npm run dev:db` (see [quickstart.md](quickstart.md)). Stop `npm run dev` with Ctrl+C if it is running.
2. Load the export:

   ```sh
   node tools/load.mjs <export-folder>
   ```

   It writes files to the local bucket, replaces content in one batch, checks row counts and loads visits in pieces. Expect `Loaded 567 visits.` (if visits were included) and `Loaded 1234 rows and 9 files.` If a row count differs afterwards, content was already replaced: load a fresh export, or delete `.cloudflare/state` and run `npm run dev:db`. If the batch itself fails, old content stays. Add `--no-visits` to skip visits.
3. Run `npm run dev` and open `http://localhost:8787`. Sign in at `/admin/login/` (or `/admin/`) with `local-owner-key`. Check posts, pages, drafts, themes, the home page, a post, `/blog/feed/`, pictures, comments and webmentions. To run the minutely work locally, run `curl localhost:8787/cdn-cgi/local/scheduled`.
4. For a fresh rehearsal after webstead changes, export into a new folder, stop the dev server and load it. To discard the rehearsal, stop `npm run dev`, delete `.cloudflare/state` and run `npm run dev:db` again, as in [quickstart.md](quickstart.md#start-over). This touches only your computer.

## Step 3: Put a copy on Cloudflare at workers.dev

1. **You, not your agent:** approve the sign-ins in the browser. Run `npx cf auth login` and `npx wrangler login` (loading uses Wrangler too); `npx cf auth whoami` should show your account. If your shell has `CLOUDFLARE_API_TOKEN`, run `unset CLOUDFLARE_API_TOKEN` first.
2. Create the database and bucket. Pick a location hint nearest to you (`wnam`, `enam`, `weur`, `eeur`, `apac` or `oc`):

   ```sh
   npx cf d1 create --name ichor --primary-location-hint wnam
   npx cf r2 buckets create --name ichor-files --location-hint wnam
   ```

   Copy the database `uuid` from the first output. If this account already has an Ichor, pick another name, such as `studio`, and use `studio` and `studio-files` in these commands and in `ICHOR_NAME`; the same name replaces the old site.
3. Run `cp deploy.env.sample deploy.env` and edit it. Set `ICHOR_NAME` to the name you chose, `ICHOR_D1_ID` to your database's `uuid`, and `ICHOR_PLACEMENT` to match the hint (see the table in [configuration.md](configuration.md#choosing-ichor_placement)). Leave `ICHOR_DOMAINS` empty. Commands read this file themselves.
4. Write `secrets.json` with values for the names in `ICHOR_SECRETS`, such as `{"CONNECTION_KEY": "..."}`. Every name in `secrets.json` must be in `ICHOR_SECRETS` or deploy refuses. For a move, reuse the old site's webhook secrets so its webhooks keep working; `openssl rand -base64 32` makes a `CONNECTION_KEY`. A new site needs no secrets. Git ignores the file.
5. Run:

   ```sh
   npm run deploy
   ```

   It applies migrations, builds and deploys with `secrets.json` if present. Near the end you get an address like `https://ichor.<your-name>.workers.dev`; if asked to choose a `workers.dev` name, pick one. A new address can answer 404 for five minutes, and minutely work can take a quarter hour to start. `npm run deploy -- --dry-run` shows the commands only.
6. Load the content into the deployed site:

   ```sh
   npm run online load <export-folder>
   ```

   It reads `deploy.env`, uploads the files, shows the current title, post count and page count, and asks you to type `replace`. Anything else changes nothing. `npm run online load <export-folder> -- --yes` skips the question; `-- --no-visits` skips visits. Loading has no dry run. When it finishes it prints `Loaded N rows and M files.` and `Loaded N visits.` Files go to R2 first and rows go in as one transaction; if the row load fails, old content stays, though uploaded files remain.
7. Make your owner key:

   ```sh
   npm run online owner-key
   ```

   **You, not your agent:** it prints the key once; keep it in a password manager. Signing in at `/admin/` (or `/admin/login/`, which leads to `/admin/`) brings you to **Today**. If no key exists, the login page names both key commands. The export already carries webstead's time zone; to change it later, run `npm run online time-zone America/Denver` with your zone.
8. Look around at the `workers.dev` address: pages, admin, a draft, an upload. `npx wrangler tail <ICHOR_NAME>` shows errors. Sending webmentions is off. Mastodon and Strava can wait, because they return to the address they were connected at. Until the domain step, nothing here changes the old site.

## Step 4: Move the domain

1. **You, not your agent:** move the domain's DNS to Cloudflare with every record it has now: mail (MX, SPF, DKIM), every subdomain, and `_atproto`. Leave them all **DNS only** (gray cloud), with the site's own record pointing at the old server. Turn DNSSEC off at the registrar before changing nameservers, then set the nameservers Cloudflare assigned. Nothing visible changes; it can take a day to settle. See Cloudflare's [full setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) and [DNSSEC](https://developers.cloudflare.com/dns/dnssec/) guides.
2. Turn off Strava's webhook on the old webstead site: Strava allows one webhook for each app. **You, not your agent:** changing Strava settings is yours to do.
3. Export webstead again into a new folder (with `fetch_uploads.py` if you used `--links`) and load it with `npm run online load <new-export-folder>`. Do not post on either site between this load and the next step.
4. In `deploy.env`, set `ICHOR_DOMAINS=<your-domain>` (add `www.<your-domain>` separated by a space if you want both). In Cloudflare DNS, delete the site's own A record pointing at the old server (the exact-name A, AAAA or CNAME record). Then immediately run `npm run deploy`. It refuses while the old record exists, and without the deploy the site is down. Cloudflare creates the new record and certificate. For a day or two some of the internet still asks the old nameservers and gets the old site, Strava and Forgejo too; keep the old site running. If the old DNS provider still answers during this time, the old notes say to point the domain's A records at the two addresses Cloudflare gives for the domain; those addresses are not explained, so check the DNS records Cloudflare created in its dashboard.
5. At `https://<your-domain>/admin/`:
   - **Site → Basics:** set **Address** to `https://<your-domain>` and **Save**.
   - **Connections → Mastodon:** connect and approve the sign-in. **You, not your agent:** approving is yours to do.
   - **Connections → Strava:** connect and approve. If it says **Your site checks once an hour**, press **Turn on** to restore the webhook. **You, not your agent:** approving is yours to do.
   - **Connections:** turn on **Tell sites when you link to them** when you want outgoing webmentions.
   - **Connections → Older posts:** press **Look for older posts**, wait for the count, then **Bring them in** if you want older Mastodon or Bluesky posts.
6. Sign in again with apps and agents; their old tokens are not brought over. Make new tokens or connect under **Connections → Apps and agents**. See [agents.md](agents.md).

## After the move and how to go back

To update later: `git pull`, `npm install`, `npm run deploy`. Back up D1 and the bucket as [maintenance.md](maintenance.md) describes; Time Travel can take D1 back to any minute of the last 30 days.

To go back:

- **From a local rehearsal:** stop `npm run dev`, delete `.cloudflare/state` and run `npm run dev:db`. Nothing online changed.
- **Before moving the domain:** the old webstead still owns the domain. Stop using the Ichor copy, or remove it as described in [maintenance.md](maintenance.md#removing-a-site-completely). Do not delete anything on webstead.
- **After moving the domain:** remove the domain from `ICHOR_DOMAINS` in `deploy.env`, run `npm run deploy`, and put the old site's A record back in Cloudflare DNS pointing at the old server. Turn Strava's webhook off in Ichor and back on in webstead if needed. Keep the old webstead site and its bucket for a while; other sites may show pictures straight from there. Changes made in Ichor after the move exist only in Ichor.

## If something goes wrong

- **Export fails with Django or settings errors.** It is not using webstead's Python environment, or `<webstead-folder>` is wrong. Activate webstead's virtualenv and check the path.
- **`... already exists.`** Pick a new export folder name.
- **`Not found, so not in the export:` lists uploads.** They are missing from webstead storage or use an unknown address. Add `--media-url <address>/` and export to a new folder.
- **`tools/fetch_uploads.py` reports `not an https address` or `Not fetched:`.** It only downloads public `https://` links. Make uploads public, export without `--links`, or fetch them by hand.
- **`Something is running on localhost:8787`.** Stop `npm run dev` and try again.
- **Deploy says `ICHOR_D1_ID in deploy.env has to be your database's id`.** Copy the `uuid` from `npx cf d1 list` into `deploy.env`.
- **`secrets.json has ..., which ICHOR_SECRETS ... doesn't name`.** Add the name to `ICHOR_SECRETS` or remove it from `secrets.json`.
- **A local load reports a row-count difference.** Content was already replaced; load a fresh export or reset `.cloudflare/state`. If a remote row load fails, old content stays but uploaded files remain; visits load afterwards, so a failure there can leave some visits.
- **The domain shows a certificate warning or 404.** Wait a few minutes; check `ICHOR_DOMAINS` is set and `npm run deploy` succeeded after deleting the old record.
- **Pictures are broken.** An upload was missing or not loaded. Check the export's `Not found` list and that the bucket has the `media/...` and `themes/...` objects; run `fetch_uploads.py` again and load a fresh export.
- **Mastodon or Strava will not connect.** Check `CONNECTION_KEY` is 32 characters or more, and `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` are set for Strava. They are not carried over from webstead; see [configuration.md](configuration.md).

## Next

- [first-hour.md](first-hour.md) walks through the admin after the move.
- [connections.md](connections.md) covers Mastodon, Bluesky, Strava, webmentions and comments.
- [configuration.md](configuration.md) lists every setting and secret.
- [maintenance.md](maintenance.md) covers updates, backups, time zone and removing a site.
