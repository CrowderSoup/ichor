# Connections

Ichor can copy Mastodon and Bluesky posts, show what you write on another site of yours, bring in Strava activities and songs you like on TIDAL, collect commits and releases from GitHub or Forgejo, take comments and webmentions, and tell other sites when you link to them. This page sets up each, checks it works, and turns it off.

`https://<your-domain>` means your site's address, such as `https://example.com`. Connect accounts after moving to your final domain; callbacks use the address you connect at.

| Connection | Plain variables in `deploy.env` | Secrets in `secrets.json`, named in `ICHOR_SECRETS` | Redeploy to change |
| --- | --- | --- | --- |
| [Webmentions](#webmentions) | none | none | No |
| [Mastodon](#mastodon) | none | `CONNECTION_KEY` | Yes for the key; admin connects take effect at once |
| [Bluesky](#bluesky) | none | none | No |
| [Your other sites](#your-other-sites) | none | none | No |
| [Strava](#strava) | none | `CONNECTION_KEY` | Yes for the key; the rest is set in the admin |
| [TIDAL](#tidal) | none | `CONNECTION_KEY` | Yes for the key; the rest is set in the admin |
| [GitHub](#github-webhooks-and-projects-from-repos) | none | `CONNECTION_KEY` | Yes for the key; the rest is set in the admin, and the webhook on GitHub |
| [Forgejo](#forgejo-webhooks-and-projects-from-repos) | none | `CONNECTION_KEY` | Yes for the key; the rest is set in the admin, and the webhook on Forgejo |
| [Comments](#comments-turnstile-and-akismet) | `TURNSTILE_SITE_KEY` | `TURNSTILE_SECRET_KEY`, `AKISMET_API_KEY` | Yes for variable and secrets; Site switch is at once |

## Before you start

A Worker is the program that runs your site on Cloudflare. A secret is a value the Worker gets outside code and `deploy.env`; a plain variable is written in `deploy.env`. A webhook is a message another service sends when something changes.

Put plain variables and secret names in `deploy.env`; put secret values in `secrets.json` as `{"NAME": "value"}`. `npm run deploy` reads both, applies migrations and deploys. `npm run deploy -- --dry-run` shows what it would do. See [deploy.md](deploy.md) and [configuration.md](configuration.md).

`ICHOR_SECRETS` lists your secret names; a new site needs none. `npm run deploy` refuses names in `secrets.json` that it does not name. A name in `ICHOR_SECRETS` may be missing from `secrets.json` if an earlier deploy set it. If it has no value there either, the deploy says so and goes on without it.

`CONNECTION_KEY` is 32 characters or more and encrypts Mastodon, Strava and TIDAL tokens. Make one with `openssl rand -base64 32`. Changing it requires reconnecting those accounts; what was copied stays.

## Webmentions

A Webmention is how one site tells another that it linked to it.

**What you get**

Send mentions when a post goes live, for links in the text and pages a like, repost, reply or bookmark is about. Off by default. Receive at `https://<your-domain>/webmention`; they wait for approval. Lists and a test form are under **Connections → Webmentions**. Nothing goes in the deploy files; set the site's address to send.

**Steps**

1. Open **Site → Basics**, fill **Address** with your address, such as `https://example.com`, and click **Save**.
2. Open **Connections**. Under **Going out**, turn on **Tell sites when you link to them**. Leave it off to only receive.
3. Optional test: open **Webmentions** → **Send one by hand**. Fill **Your page**, **The page it links to** and **Kind**, and click **Send**.
4. To receive, give senders `https://<your-domain>/webmention`; the built-in theme advertises it. Senders POST `source`, `target` and `wm-property`. `target` must be a live `/blog/post/<slug>/` or existing `/page/<slug>/` on your host. `source` must answer 200 HTML with an `<a href>` to `target`; gone, non-HTML or non-linking sources are kept off, and fetch failures wait in the Inbox after 4 tries. `wm-property` is `mention`, `reply`, `repost`, `like` or `bookmark` (else `mention`). Answers: `202` taken, `400` with a reason refused.
5. Open **Inbox** → **To review**. **Approve** shows a mention; **Not this one** keeps it off. You can also approve under **Webmentions**.

**How to tell it worked**

**Connections → Going out** shows delivered, refused, waiting and no-answer counts; **Webmentions** filters show sends. A test reports accepted, pending (`202`), timeout or refusal. An approved mention appears under the post and under **Inbox → On the site**; a failed source is under **Webmentions → kept off your site**.

**Disconnect**

Turn off **Tell sites when you link to them**. Posts published while it is off are not announced later; turning it on does not announce old posts. Receiving stays on: `/webmention` keeps answering and mentions arrive in the Inbox to reject. A custom theme can drop `<link rel="webmention">`, not the endpoint. `trusted_domains` hosts skip review; no admin screen yet.

## Mastodon

**What you get**

New posts from one Mastodon account, with their likes and replies. Read-only: Ichor never posts, boosts or replies there.

**What you need**

A Mastodon account on any server and `CONNECTION_KEY` (32 characters or more). Ichor registers its own app, asks for `read:accounts read:statuses read:notifications`, and uses callback `https://<your-domain>/mastodon/auth/callback/`.

**Steps**

1. **You, not your agent:** Make a Mastodon account if needed and note your server's address, such as `https://mastodon.social`.
2. Make a `CONNECTION_KEY` if needed. Put it in `secrets.json`, name `CONNECTION_KEY` in `ICHOR_SECRETS`, and run `npm run deploy`.
3. Open **Connections → More you can connect → Connect** next to Mastodon. Fill **Your server** and click **Connect**.
4. **You, not your agent:** Sign in to your server and approve the app **Ichor**. It returns to the callback and should say "Connected to Mastodon as @username. New posts show up here from now on."

Optional older posts: **Connections → Older posts** (`/admin/connections/older/`). Pick **Since** or leave it empty, click **Look for older posts**, then **Bring them in** or **Leave them**.

**How to tell it worked**

**Connections → Coming in** lists Mastodon with your `@username`; its page shows your name, handle and avatar. Click **Check now** or wait ten minutes; a new public post appears with its likes and replies. Errors are under **Problems**.

**Disconnect**

Open **Connections → Mastodon** and click **Disconnect**. Confirm "Disconnect Mastodon? What was copied stays." The site tries to revoke its token, forgets the account and says "Disconnected Mastodon. What was copied stays." Posts already copied stay.

## Bluesky

**What you get**

New posts from one Bluesky handle, with their likes and replies. Ichor reads the public API and never posts there; no password is needed.

**What you need**

Your full handle, such as `avery.example`. A leading `@` and capitals are ignored.

**Steps**

1. **You, not your agent:** Make a Bluesky account if needed and note your full handle.
2. Open **Connections → Bluesky**, enter your handle and click **Connect**. If nobody has that handle, it says "Bluesky doesn't know @handle."
3. Click **Check now** under **Coming in**, or wait up to ten minutes.

Optional older posts: use **Connections → Older posts** and the Bluesky section as for Mastodon.

**How to tell it worked**

**Connections** lists Bluesky under **Coming in** with your handle. New posts appear with likes and replies; the built-in theme shows replies only when Akismet says they look clean, and the rest wait in your Inbox.

**Disconnect**

Open **Connections → Bluesky** and click **Disconnect**. Posts already copied stay.

## Your other sites

**What you get**

What you write on another site of yours shows up here in full, with "Appeared first on" and a link to it. Search engines are told that the other one is the original, it isn't in your sitemap, and it sends no webmentions. An edit there shows up here too, unless you edited it here. A post goes when its own page there is gone.

Pictures become links to the other site.

**What you need**

- A feed on the other site (RSS, Atom or JSON Feed) that has whole posts, not only the start of each. Another Ichor needs the release that has this too.
- This link on its home page, with your own address, which shows that it is yours:

```html
<a href="https://<your-domain>/" rel="me">
```

Everything in the feed counts as yours, so this isn't for a site with several authors.

**Steps**

1. Put the link on the other site's home page.
2. Open **Connections → Your other sites**, enter its address and click **Connect**. If something is missing, it says what.
3. Write something there. Only new posts come by themselves; for earlier ones use **Connections → Older posts**, which goes as far back as the feed does.

You can connect several.

**How to tell it worked**

**Connections** lists the site under **Coming in**. Ichor looks for the link again once a day. If it is gone, nothing more comes in and **Connections** says so.

**Disconnect**

Open **Connections → Your other sites** and click **Disconnect** next to it. Posts already copied stay.

## Strava

**What you get**

Strava activities become activity posts with a map from the GPX track, photos and numbers. New ones come from Strava's webhook, a look once an hour, or your picking them. Strava is a [plugin](design/plugins.md): turned off, nothing is read, and your activities, maps and photos stay.

**What you need**

- Your own API application at `https://www.strava.com/settings/api`, with **Authorization Callback Domain** set to your host, such as `example.com` (no `https://`, no path). See Strava's [Getting Started](https://developers.strava.com/docs/getting-started/).
- The callback is `https://<your-domain>/strava/auth/callback/` and the scope `activity:read_all`. You don't have to fill those in anywhere.

**Steps**

1. **You, not your agent:** At `https://www.strava.com/settings/api`, create an API application if needed, set **Authorization Callback Domain**, and copy **Client ID** and **Client Secret**.
2. Make a `CONNECTION_KEY` if needed; keep Mastodon's if you have one. Name it in `ICHOR_SECRETS`, add its value to `secrets.json` and run `npm run deploy`.
3. Open **Connections → Strava**, fill in **Client ID** and **Client secret**, and click **Save**. If the Worker has `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`, those are used instead.
4. Click **Connect Strava**. **You, not your agent:** Approve access on Strava. It says "Connected to Strava as <name>." and turns the plugin on.
5. **Post new activities by themselves** is off by default. Turn it on to post new public activities. Private ones never post by themselves.
6. Optional webhook: next to **Your site checks once an hour**, click **Turn on**; it should change to **Strava tells your site right away**. Strava allows one webhook per API application, so turn off an old site's webhook for the same app first.
7. Optional older activities: click **Bring in older ones**, choose **After** and **Before**, click **Show**, tick activities, then **Bring them in**. Private ones only come in this way.

500 meters at both ends of a track are cut off before it is stored, and where an activity began and ended isn't kept.

**How to tell it worked**

The Strava page shows your name, `@username`, picture and controls; **Connections → Coming in** lists Strava with your name. **Check now** asks Strava right away. A new activity appears as an activity post with its map and numbers. Errors are under **Problems**.

**Turning it off, and disconnecting**

**Site → Sections** turns the plugin off and on, and keeps the connection. To end that, open **Connections → Strava** and click **Disconnect**. The site ends its webhook and its access at Strava, forgets the account and says "Disconnected Strava. What was copied stays." If you no longer use Strava, **You, not your agent:** remove the API application.

## TIDAL

**What you get**

Songs that you like on TIDAL become likes on your site, on the day you liked them. Ichor looks once an hour. A song that you no longer like goes again, for older ones within a day. In a theme's stream the songs of a week can be one card, and a theme can show the newest one on every page. TIDAL has no way to read what you played, only what you like.

**What you need**

- Your own app at `https://developer.tidal.com`, with the redirect URI `https://<your-domain>/tidal/auth/callback/` and the scopes `collection.read` and `user.read`.
- A `CONNECTION_KEY`, as for Strava.

**Steps**

1. **You, not your agent:** Make the app at `https://developer.tidal.com`, and copy its **Client ID** and **Client Secret**.
2. Open **Connections → TIDAL**, fill in both, and click **Save**.
3. Turn on **Post songs that you like by themselves** if you want them in your stream. Do that before connecting, and what you liked in the last 30 days is posted too.
4. Click **Connect TIDAL**. **You, not your agent:** Approve access on TIDAL.
5. Optional: click **Bring in older ones**, and choose a day. All that you liked since then is posted.

Where likes are listed is up to **Site**; by default only in the stream.

**How to tell it worked**

It says "Connected to TIDAL as <name>.", and **Connections → Coming in** lists it. **Check now** looks right away. Errors are under **Problems**.

**Turning it off, and disconnecting**

**Site → Sections** turns the plugin off and on. **Connections → TIDAL → Disconnect** forgets the account; what was posted stays. TIDAL offers no way to give a token back, so to end that too, remove Ichor's access in your TIDAL account.

## GitHub webhooks and projects from repos

**What you get**

A project fills in from a public GitHub repository: name, description, language, start date and logo. A public project with a repository collects commits, releases and version tags; releases become posts. Only public projects and public repositories are collected.

**What you need**

The Projects plugin on, under **Site → Sections**, and `CONNECTION_KEY` in `secrets.json` and `ICHOR_SECRETS`, because secrets are kept encrypted with it. A webhook secret, from `openssl rand -hex 32`. Optionally a GitHub token, for higher limits. The webhook's address is `https://<your-domain>/hooks/projects/github` (no trailing slash), its content type `application/json`, and its events `push` and `release` (others do nothing). GitHub signs deliveries with HMAC-SHA256 using the secret.

`GITHUB_WEBHOOK_SECRET` and `GITHUB_TOKEN` on the Worker do the same, and win from what is set in the admin. A webhook for `/collect/forge`, the address from before, keeps working.

**Steps**

1. Open **Connections**, and **Settings** or **Connect** beside GitHub (`/admin/connections/projects/`). Fill **GitHub webhook secret** and click **Save**. You should see "Saved."
2. Open **Projects** (`/admin/projects/`) → **Add from a repo**. Enter `avery/thing`, `https://github.com/avery/thing` or `git@github.com:avery/thing.git` and click **Add it**. You should see "Added <name>. Only you can see it until you make it public."
3. Open the project → **Make it public** → **Yes, make it public**. You should see "It is public now. Its commits and releases will show up in a few minutes." This also reads the whole history; the webhook can wait.
4. **You, not your agent:** In GitHub, open **Settings → Webhooks** and add a webhook ([guide](https://docs.github.com/en/webhooks/using-webhooks/creating-webhooks)). Set **Payload URL** to the address that the same page shows for GitHub, **Content type** to `application/json`, and **Secret** to the same secret. Choose **Pushes** and **Releases** (or send everything), keep **Active** checked and save. GitHub sends a test delivery straight away.

**How to tell it worked**

The dot beside GitHub on **Connections** only means there is a secret, and that the last delivery didn't go wrong. It does not prove the webhook works. Check both:

1. **On GitHub:** open the webhook's **Recent Deliveries**. The test, and later each push or release, should show `202` with `{"ok": true}`. Errors are under **If something goes wrong**.
2. **In Ichor:** **Connections → Coming in** shows when the last push came. The project's edit page shows `owner/repo · last push <date>`; its public page shows the new commit, and a published release becomes a release post. Allow a minute or two after the push.

If a public project's repo turns private, **Today** shows "`<project>`'s repo went private" and nothing new is collected; what is shown stays up.

**Disconnect**

- **You, not your agent:** In GitHub, open **Settings → Webhooks** and delete the webhook.
- In Ichor, click **Make it private** to stop collecting, or **Delete this project**; its posts stay.
- If you no longer use GitHub, tick **Forget this one** under its secrets on the settings page and click **Save**. What is on the Worker goes from `deploy.env` (`ICHOR_SECRETS`) and `secrets.json`, with a deploy.
- To stop with projects altogether, turn them off under **Site → Sections**. Nothing is collected or shown then. The data stays, and so do release and digest posts.

## Forgejo webhooks and projects from repos

**What you get**

The same as GitHub from your own Forgejo: projects from repositories, commits, releases and version tags collected, and pushes and releases arriving by webhook. Reads use `$FORGEJO_URL/api/v1`. Only public projects and public repositories are collected.

**What you need**

The same as for GitHub, and your Forgejo's address, such as `https://git.example.com` (no API path). A token only if your Forgejo asks for one to read public repos. The webhook's address is `https://<your-domain>/hooks/projects/forgejo` (no trailing slash), its content type `application/json`, and its events `push` and `release` (others do nothing). Forgejo signs deliveries with HMAC-SHA256 using the secret.

`FORGEJO_URL`, `FORGEJO_MIRROR_URL`, `FORGEJO_WEBHOOK_SECRET` and `FORGEJO_TOKEN` on the Worker do the same, and win from what is set in the admin.

**Steps**

1. Open **Connections**, and **Settings** or **Connect** beside Forgejo. Fill **Your Forgejo** and **Forgejo webhook secret** and click **Save**. If GitHub has a mirror of your repos under the same owner and names, fill **Where your Forgejo is mirrored** too, and visitors are sent there.
2. Open **Projects** → **Add from a repo**. Enter the full Forgejo address, such as `https://git.example.com/avery/thing` or `git@git.example.com:avery/thing.git`; the host must be that of your Forgejo. Click **Add it**; you should see "Added <name>. Only you can see it until you make it public."
3. Open the project → **Make it public** → **Yes, make it public**, and check it says its commits and releases will show up in a few minutes.
4. **You, not your agent:** In Forgejo, open **Settings → Webhooks** and add a webhook ([guide](https://forgejo.org/docs/latest/user/webhooks/)). Choose **Forgejo** or **Gitea**. Set **Target URL** to the address that the same page shows for Forgejo, **HTTP Method** to `POST`, **POST Content Type** to `application/json`, and **Secret** to the same secret. Choose the push and release events, keep it active and save. Use **Test Delivery** for a test.

**How to tell it worked**

The dot beside Forgejo on **Connections** only means there is a secret, and that the last delivery didn't go wrong. It does not prove the webhook works. Check both:

1. **On Forgejo:** open the webhook's **Recent Deliveries**. A test or real delivery should show `202` with `{"ok": true}`. Errors are under **If something goes wrong**.
2. **In Ichor:** **Connections → Coming in** shows when the last push came. The project's edit page shows `owner/repo · last push <date>`; its public page shows the new commit, and a published release becomes a release post. Allow a minute or two after the push.

If a public project's repo turns private, **Today** shows "`<project>`'s repo went private" and nothing new is collected.

**Disconnect**

- **You, not your agent:** In Forgejo, open **Settings → Webhooks** and delete the webhook.
- In Ichor, click **Make it private** to stop collecting, or **Delete this project**; its posts stay.
- If you no longer use Forgejo, empty its address and forget its secrets on the settings page. What is on the Worker goes from the deploy files, with a deploy.

## Comments (Turnstile and Akismet)

**What you get**

A comment form under each live post. Turnstile checks a person submitted it; Akismet checks the text for spam. Every comment waits in your Inbox; only approved ones show.

**What you need**

Comments are off by default. All three keys are required; if one is missing, the form says "Comments are enabled but spam protection keys are missing."

- `TURNSTILE_SITE_KEY` in `deploy.env`.
- `TURNSTILE_SECRET_KEY` and `AKISMET_API_KEY` in `secrets.json` and `ICHOR_SECRETS`. Turnstile checks at `https://challenges.cloudflare.com/turnstile/v0/siteverify`; Akismet at `https://<key>.rest.akismet.com/1.1/comment-check`.

**Steps**

1. **You, not your agent:** In Cloudflare, create a Turnstile widget for your host, such as `example.com`, and copy its Site Key and Secret Key ([guide](https://developers.cloudflare.com/turnstile/get-started/)). Get an Akismet API key ([docs](https://akismet.com/developers/detailed-docs/comment-check/)).
2. Set `TURNSTILE_SITE_KEY` in `deploy.env`, and the other two in `ICHOR_SECRETS` and `secrets.json`. Run `npm run deploy`.
3. Open **Site → Comments**, tick **Let people comment**, and click **Save**.
4. Open a live post page. It says **Leave a comment** with **Name**, **Email (optional)**, **Website (optional)**, **Comment**, the Turnstile challenge and **Submit comment**.
5. Send a test comment. It returns to `/blog/post/<slug>/#comments` and says "Thanks! Your comment is awaiting moderation."
6. Open **Inbox** → **To review**, open the comment and click **Approve**, **Not this one** or **Spam**. A reply typed before approval is added as an approved comment from you.

**How to tell it worked**

The post page shows the form and Turnstile challenge. The comment appears in **Inbox → To review** with a note such as "The spam check says it looks fine." or "The spam check says it's spam." After **Approve**, it appears under the post and in **Inbox → On the site**.

**Disconnect**

Open **Site → Comments**, untick **Let people comment** and click **Save**. The form and Turnstile widget disappear and new comments stop; approved comments stay. Remove the keys from the deploy files and run `npm run deploy` to stop using them.

## If something goes wrong

- **Deploy refuses a name in `secrets.json`, or says "there is no value for NAME".** For the first, add the name to `ICHOR_SECRETS` or remove it from `secrets.json`. For the second, add its value to `secrets.json`. Then run `npm run deploy`.
- **A setting of Projects says "It can't be kept without CONNECTION_KEY on the Worker."** Add one from `openssl rand -base64 32` to `ICHOR_SECRETS` and `secrets.json` and deploy.
- **"This site can't keep a token safe yet..." or "The token can't be read, because CONNECTION_KEY changed..."**. The first means `CONNECTION_KEY` is missing, under 32 characters, or not in `ICHOR_SECRETS`; add one from `openssl rand -base64 32`, name it and deploy. The second means reconnect Mastodon or Strava, or restore the old key and deploy.
- **A GitHub or Forgejo delivery shows `403` "The signature doesn't match."** Make both sides have the same secret. One on the Worker wins from the one in the admin. The Projects plugin has to be on. `415` means set content type to `application/json`; `413` means body over 5 MiB; `400` means not a JSON object.
- **"This site can only read from GitHub or your Forgejo..." or "This site doesn't know where your Forgejo is."** Use a repo on GitHub, or on the host that **Your Forgejo** has on the settings page.
- **"Sending is off. Turn it on under Connections first."** Turn on **Tell sites when you link to them**. If it says "Set your site's address first, on the Site page...", fill **Address** under **Site → Basics** and save.
- **An incoming webmention never appears in the Inbox.** A gone, non-HTML or non-linking source is under **Webmentions → kept off your site**; a fetch failure appears after up to 4 tries with its error. The target must be a live `/blog/post/<slug>/` or existing `/page/<slug>/` on the same host.
- **Comments say "Comments are enabled but spam protection keys are missing."** Set all three keys in the deploy files and run `npm run deploy`. **"Turnstile verification failed..."** means the site and secret keys do not match, or the answer expired. **"Unable to verify comment content..."** means Akismet did not answer 200; check the key and try later.
- **Strava's webhook will not turn on.** Strava allows one webhook per API application. Delete the old subscription, check the site is on public HTTPS, set the app's callback domain to your host, and click **Turn on** again.
- **A project shows "`<project>`'s repo went private" under Problems.** Make the repo public again, or make the project private or delete it to stop collecting.

## Next

- [reader-and-inbox.md](reader-and-inbox.md): approve comments and replies, and read the inbox.
- [configuration.md](configuration.md): every setting in `deploy.env` and `secrets.json`.
