# Configuration reference

This page lists every setting Ichor reads: the environment variables, Worker secrets and bindings, where each is set, what it does and what happens when it is missing. You will be able to find the one you need and change it without guessing.

## Where settings live

Settings are in two files in the Ichor folder, next to `package.json`. Git ignores both.

- `deploy.env`: a copy of `deploy.env.sample`. It holds settings and the **names** of secrets, never secret values. `npm run deploy` and the `npm run online ...` commands read it themselves; you do not load it into the shell. Values in the file win over your shell.
- `secrets.json`: a JSON object holding the **values** of secrets, one per name in `ICHOR_SECRETS`, for example `{"CONNECTION_KEY": "a long random text", "AKISMET_API_KEY": "your key"}`. `npm run deploy` uploads it when it exists. Only names in `ICHOR_SECRETS` become Worker bindings: deploy refuses a name in `secrets.json` that `ICHOR_SECRETS` does not list and warns about a listed name with no value. A new site needs the two for uploads.

Change a value, then run `npm run deploy`; the site changes only when the deploy succeeds. `npm run deploy -- --dry-run` shows what it would run. Site address, comments, webmentions and connections live in the database and are changed in the admin. So do passkeys and the owner key, which [Maintenance](maintenance.md#passkeys) explains.

**You, not your agent:** creating accounts and API keys at Cloudflare, Turnstile, Akismet, Strava, GitHub or Forgejo, and approving Cloudflare sign-ins, are yours to do.

## Settings in `deploy.env`

These are read when the Worker is built and deployed.

| Name | What it does | Required? | Default | Example |
| --- | --- | --- | --- | --- |
| `ICHOR_NAME` | Names the Worker, the D1 database and the R2 bucket (`<name>-files`). Two sites on one account need two names; the same name would replace the first. | Optional. | `ichor` | `ICHOR_NAME=studio` |
| `ICHOR_D1_ID` | The ID of the D1 database bound as `DB`, used by `npm run deploy`, `npm run online ...` and loading. | Yes for an online site. | empty (local uses all zeros) | `ICHOR_D1_ID=6f1c2d3e-4b5a-4c6d-8e7f-901234567890` |
| `ICHOR_DOMAINS` | Space- or comma-separated domains. While empty the site answers only at its `workers.dev` address; when set, `workers.dev` is turned off. The first is the site's address: the others, and `http://`, lead there. | Optional. Keep empty until you move the domain. | empty | `ICHOR_DOMAINS=example.com www.example.com` |
| `ICHOR_PLACEMENT` | Where the Worker runs, near the D1 database. See [Choosing `ICHOR_PLACEMENT`](#choosing-ichor_placement). | Optional. | `gcp:us-west2` (Los Angeles) | `ICHOR_PLACEMENT=gcp:europe-west1` |
| `ICHOR_SECRETS` | Space- or comma-separated names of secrets to bind from `secrets.json`. | For uploads and connections. | the two for uploads | `ICHOR_SECRETS="CONNECTION_KEY AKISMET_API_KEY"` |
| `CLOUDFLARE_ACCOUNT_ID` | The account that all of it is on. | Only if you can use more than one. | your only account | `CLOUDFLARE_ACCOUNT_ID=0123…` |
| `ICHOR_PRETEND` | For checks only: a local server that stands in for every other site and dummy values for keys. `npm run dev:pretend` sets it. Deploy stops while it is set. | Optional. Never set on a live site. | empty | `ICHOR_PRETEND=http://127.0.0.1:8799` |
| `TURNSTILE_SITE_KEY` | Public key for the Cloudflare Turnstile comment challenge. Comments need this, `TURNSTILE_SECRET_KEY` and `AKISMET_API_KEY`. | Optional. | empty | `TURNSTILE_SITE_KEY=0x4AAAAAAAexample` |
| `FORGEJO_URL` | Address of a Forgejo server for projects and starting projects from repos. The admin has a field for it too, and this wins. | Optional. | empty | `FORGEJO_URL=https://git.example.com` |
| `FORGEJO_MIRROR_URL` | Where visitors see your code, when your Forgejo mirrors its repos under the same owner and names. Pages and the feed then link there; the admin and your apps keep the Forgejo's addresses. Mirrors carry commits and tags but not a release's files. Needs `FORGEJO_URL`. | Optional. | empty | `FORGEJO_MIRROR_URL=https://github.com` |
| `MCP_RATE_LIMIT` | MCP tool calls allowed per token per minute. | Optional. | `60` | `MCP_RATE_LIMIT=120` |
| `STRAVA_CLIENT_ID` | Client ID of your Strava API app. Needs `STRAVA_CLIENT_SECRET`. The admin has a field for both too, and these win. | Optional. | empty | `STRAVA_CLIENT_ID=123456` |

Empty text settings are not added to the Worker. Changing one in `deploy.env` has no effect until you deploy.

### Two Workers

`npm run deploy` puts two Workers online, made of the same program. `<ICHOR_NAME>` answers your site. `<ICHOR_NAME>-jobs` has no address: it collects posts, runs plugins and sends webmentions, from a [queue](https://developers.cloudflare.com/queues/) with the same name and once a minute. A job that goes wrong can't slow or stop your site.

For someone who isn't signed in, Cloudflare answers from [its cache](https://developers.cloudflare.com/workers/cache/) when the page is there. The admin, MCP, Micropub, sign-ins, previews, and any page for someone who is signed in are never kept. When something changes you see it at once, and a visitor within about a minute.

### Choosing `ICHOR_PLACEMENT`

A page makes several database queries in a row, so Ichor runs the Worker near the D1 database rather than near the reader. Start with the region that matches the hint you used to create the database:

| D1 hint | Put this | Cloud region |
| --- | --- | --- |
| `wnam` | `gcp:us-west2` | Los Angeles, California |
| `enam` | `gcp:us-east4` | Ashburn, Virginia |
| `weur` | `gcp:europe-west1` | St. Ghislain, Belgium |
| `eeur` | `gcp:europe-central2` | Warsaw, Poland |
| `apac` | `gcp:asia-southeast1` | Jurong West, Singapore |
| `oc` | `gcp:australia-southeast1` | Sydney, Australia |

All six are Google Cloud regions in [Google's region list](https://cloud.google.com/compute/docs/regions-zones). The form is `{provider}:{region}`; AWS and Azure regions work too. Cloudflare places the Worker in its nearest data centre to that cloud region, not inside the cloud provider; only `fetch` requests are placed, not scheduled work. A `cf-placement` response header shows where a request ran. See Cloudflare's [Placement documentation](https://developers.cloudflare.com/workers/configuration/placement/).

To find where an existing database lives, run `npx cf d1 get <your-d1-database-id> --fields running_in_region` and match the answer to the table. D1 chooses its primary location when created, with `--primary-location-hint` (`wnam`, `enam`, `weur`, `eeur`, `apac` or `oc`) or `--jurisdiction` (`eu`, `us` or `fedramp`); see Cloudflare's [D1 data location documentation](https://developers.cloudflare.com/d1/configuration/data-location/).

## Secrets in `ICHOR_SECRETS`

The app reads these ten secret names. Put values in `secrets.json` and their names in `ICHOR_SECRETS`. A missing secret reads as empty and turns its feature off or makes its check fail.

| Name | What it does and where it comes from | Required? | Example |
| --- | --- | --- | --- |
| `STORAGE_KEY_ID`, `STORAGE_SECRET` | A key for the bucket, with Object Read & Write: [step 4 of the setup](deploy.md#4-make-a-key-for-your-files). Files are uploaded straight to the bucket with it. | For uploads. | 32 and 64 letters and digits |
| `CONNECTION_KEY` | 32 characters or more; encrypts Mastodon, Strava and TIDAL tokens. Make one with `openssl rand -base64 32`. Changing it only means reconnecting those accounts. | For Mastodon and Strava. | `k7Yw...` (long random text) |
| `TURNSTILE_SECRET_KEY` | Secret key of your Cloudflare Turnstile widget, used to verify comment answers. Needed with `TURNSTILE_SITE_KEY` and `AKISMET_API_KEY`. | For comments. | `0x4AAAAAAAexample-secret` |
| `AKISMET_API_KEY` | Your Akismet key for checking comments and social replies for spam and receiving moderation decisions. | For comments. | `example1234567890` |
| `STRAVA_CLIENT_SECRET` | Secret of your Strava API app (strava.com/settings/api). Needs `STRAVA_CLIENT_ID`. The admin has a field for it too, and this wins. | Optional. | `replace-with-strava-secret` |
| `GITHUB_WEBHOOK_SECRET` | Verifies GitHub's webhook signatures. The admin has a field for it too, and this wins. | Optional. | `replace-with-random-text` |
| `FORGEJO_WEBHOOK_SECRET` | Verifies Forgejo's and Gitea's webhook signatures. The admin has a field for it too, and this wins. | Optional. | `replace-with-random-text` |
| `GITHUB_TOKEN` | GitHub API token for private repositories and higher rate limits. | Optional. | `ghp_replace_with_token` |
| `FORGEJO_TOKEN` | Forgejo API token for private repositories and higher rate limits. Needs `FORGEJO_URL`. | Optional. | `replace-with-forgejo-token` |

Rotating a secret has consequences listed in [maintenance.md](maintenance.md#rotating-secrets).

## Worker bindings

`cloudflare.config.ts` declares these; they are not changed in the Cloudflare dashboard.

| Binding | Kind and name | Set by | Purpose |
| --- | --- | --- | --- |
| `DB` | D1 database, `<ICHOR_NAME>` | `ICHOR_D1_ID` | All data: posts, pages, settings, tokens, logs. Required. |
| `FILES` | R2 bucket, `<ICHOR_NAME>-files` | `ICHOR_NAME` | Uploads under `media/`; theme files and bundles under `themes/`. Required. |
| `STORAGE_BUCKET`, `STORAGE_AT` | Text | `ICHOR_NAME`, and your account | The bucket's name and address, for uploads. `npm run deploy` also lets your site's address send files there (CORS). |
| `JOBS` | Queue, `<ICHOR_NAME>-jobs` | `ICHOR_NAME` | Tells the second Worker that there is work. Required; the first deploy makes it. |
| `TURNSTILE_SITE_KEY`, `FORGEJO_URL`, `FORGEJO_MIRROR_URL`, `MCP_RATE_LIMIT`, `STRAVA_CLIENT_ID` | Text | Same names in `deploy.env` | Read by the app for those features. |
| `ISLANDS` | Text | `npm run build` | Where the admin's Blood for the browser is. Changes by itself with every change to it. |
| `PRETEND` | Text | `ICHOR_PRETEND`, checks only | Sends every outbound request to a local test server. |
| Names in `ICHOR_SECRETS` | Secret | `secrets.json` at deploy | The ten secrets above. |

## Tools and checks only

| Name | Read by | What it does | Default | Example |
| --- | --- | --- | --- | --- |
| `CHROME` | `dev/check_editor.mjs`, `dev/check_screens.mjs`, `dev/check_islands.mjs` | Chrome executable for those checks. | `google-chrome-stable` | `CHROME=/usr/bin/chromium` |
| `SHOTS` | `dev/check_editor.mjs`, `dev/check_screens.mjs`, `dev/check_islands.mjs` | Existing folder for screenshots. | empty | `SHOTS=/tmp/ichor-shots` |
| `CLOUDFLARE_API_TOKEN` | Cloudflare tools, noticed by `npm run deploy` | If set, used instead of your Cloudflare sign-in and may not be allowed to deploy. Unset it first. | unset | `unset CLOUDFLARE_API_TOKEN` |

## If something goes wrong

- **`ICHOR_D1_ID in deploy.env has to be your database's id`.** Copy the `uuid` from `npx cf d1 list` into `deploy.env`.
- **`secrets.json has ..., which ICHOR_SECRETS ... doesn't name`.** Add the name to `ICHOR_SECRETS` or remove it from `secrets.json`. A name without a value, there or online, is left out, and the deploy says so.
- **A feature says its key or setting is missing.** Add `CONNECTION_KEY` (32+ characters) or `FORGEJO_URL`; for comments add `TURNSTILE_SITE_KEY` to `deploy.env`, both secret keys to both files, and turn on **Let people comment**. Then deploy.
- **`ICHOR_PRETEND is only for checks on this machine`.** Remove it from `deploy.env` and your shell before deploying.
- **Cloudflare says not allowed or authentication fails.** Run `unset CLOUDFLARE_API_TOKEN`, then sign in again as [deploy.md](deploy.md) shows.

## Next

- [deploy.md](deploy.md) puts the site online.
- [maintenance.md](maintenance.md) covers updates, backups, secret rotation and costs.
- [connections.md](connections.md) covers Mastodon, Bluesky, Strava and the rest.
