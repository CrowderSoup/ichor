# Put Ichor online

At the end your site is on the internet, at a free `workers.dev` address or at your own domain.

It runs on Cloudflare: the program as a Worker, the text in a D1 database, the pictures in an R2 bucket (a place for files).

## Before you start

**You, not your agent:**

1. Make an account at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. In the dashboard, get the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/). Making a page takes
   more work than the free plan allows. [Maintenance](maintenance.md) has the costs.
3. Turn on [R2](https://developers.cloudflare.com/r2/get-started/) for the account.

## The quick way

If you don't have Ichor on your computer yet, paste this in a terminal. When it asks where you want your site, answer `2`:

```sh
curl -fsSL https://raw.githubusercontent.com/CrowderSoup/ichor/main/install.sh | sh
```

If you have it, go to its folder and answer `2` there:

```sh
cd ichor
npm run setup
```

It opens your browser to sign in to Cloudflare, and asks for a name, your time zone and your domain, if you have one. Then it makes what the site needs and puts it online.

**You, not your agent:** it shows a code. Scan it with your phone and press **Create your passkey**: from then on you sign in with your face, your finger or your device's PIN.
After that it shows a key, once, for a day when you have no passkey at hand. Keep it in a password manager. The code and the key both let someone in, so keep them out of chats.

It never replaces something else on your account. If it stops halfway, run `npm run setup` again and it goes on from there.

**Check:** your phone shows a page called Today. On another device, open the address with `/admin/` after it. Do [Your first hour](first-hour.md) next.

The rest of this page does the same by hand. Use [step 8](#8-use-your-own-domain) to add a domain later.

## By hand

Do the [quickstart](quickstart.md#by-hand) up to step 2, so that you have the tools and the `ichor` folder. Every command here is run in that folder.

### 1. Sign in

**You, not your agent:** this opens your browser, where you approve it.

```sh
npx cf auth login
```

**Check:** `npx cf auth whoami` shows your account.

### 2. Make the database and the bucket

**Is there an Ichor on this Cloudflare account already?** Then this one needs another name, such as `studio`. Write `studio` and `studio-files` in place of
`ichor` and `ichor-files` below. With the same name, the new site would replace the old one.

Pick the code that is nearest to you: `wnam` or `enam` for western or eastern North America, `weur` or `eeur` for western or eastern Europe,
`apac` for Asia, `oc` for Oceania. Put it in place of `wnam`:

```sh
npx cf d1 create --name ichor --primary-location-hint wnam
npx cf r2 buckets create --name ichor-files --location-hint wnam
```

**Check:** the first shows a `uuid`, which looks like `6f1c2d3e-4b5a-4c6d-8e7f-901234567890`. That is your database's id. You need it in the next step.


### 3. Write down the settings

```sh
cp deploy.env.sample deploy.env
```

Open `deploy.env` in a text editor and fill in:

- `ICHOR_NAME`: leave `ichor`, unless you picked another name in step 2.
- `ICHOR_D1_ID`: your database's id.
- `ICHOR_PLACEMENT`: where the program runs. It should be near the database.

  | You used | Write |
  |---|---|
  | `wnam` | `gcp:us-west2` |
  | `enam` | `gcp:us-east4` |
  | `weur` | `gcp:europe-west1` |
  | somewhere else | see [Configuration](configuration.md#choosing-ichor_placement) |

Leave the rest as it is.

### 4. Make a key for your files

Files go straight from your browser to the bucket, so that their size doesn't matter. That takes a key.

1. **You, not your agent:** open [R2's API tokens](https://dash.cloudflare.com/?to=/:account/r2/api-tokens) and choose **Create Account API token**. Give it **Object Read & Write**, for the bucket `ichor-files` only.
2. It shows an **Access Key ID** and a **Secret Access Key**, once. Write both in a new file next to `deploy.env`, called `secrets.json`:

   ```json
   { "STORAGE_KEY_ID": "the Access Key ID", "STORAGE_SECRET": "the Secret Access Key" }
   ```

**Check:** `ICHOR_SECRETS` in `deploy.env` names `STORAGE_KEY_ID` and `STORAGE_SECRET`. Without the key all else works, but uploads say that it is missing.

### 5. Deploy

```sh
npm run deploy
```

It makes the tables and a queue, builds Ichor and puts it online as [two Workers](configuration.md#two-workers): one for your site, and one that does work in the background. If you are asked to choose a `workers.dev` name, pick one: it becomes part of the address.

**Check:** near the end is an address like `https://ichor.<your-name>.workers.dev`. A new address can take five minutes to work everywhere, and may say 404 until then.

To see what it would do without doing it, run `npm run deploy -- --dry-run`.

### 6. Make your key and your passkey

**You, not your agent:** the first shows a key that signs you in, once. Keep it in a password manager. The second shows a code to scan with your phone, where you make a passkey.
Both let someone in, so keep them out of chats.

```sh
npm run online owner-key
npm run online passkey
```

In this order, because a new key signs everyone out.

**Check:** your phone shows a page called Today, and the terminal says that it worked.

Then go to **Site**, write the site's whole address, `https://` included, in **Address**, and save. Feeds and other sites use it.

### 7. Set the time zone

```sh
npm run online time-zone America/Denver
```

Use your own zone from [this list](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), in the column "TZ identifier". Without this the site is on UTC.

### 8. Use your own domain

Skip this if the `workers.dev` address is enough.

1. **You, not your agent:** [add the domain to your Cloudflare account](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/). Cloudflare then shows
   two nameservers. Enter those two where you bought the domain. Don't copy them from another domain of yours: they can differ, and the wrong pair doesn't work.
   Wait until Cloudflare shows the domain as active.
   If the domain has email or other sites, check that Cloudflare copied all its DNS records first.
2. If the domain already shows a website, that site is replaced. Delete its `A`, `AAAA` or `CNAME` record for this exact name in Cloudflare's DNS page: the deploy refuses while it is there.
3. In `deploy.env`, set `ICHOR_DOMAINS="example.com www.example.com"`, with your domain. The first is your site's address, and the second leads to it.
4. Run `npm run deploy` again.
5. Run `npm run online passkey` and scan the code. A passkey only works at the address where it was made, so the new address needs its own. Your key works at both.
6. In the admin, under **Site**, set **Address** to `https://example.com` and save.

**Check:** `https://example.com` shows your site. The `workers.dev` address stops working, which is meant to happen. Apps and agents you had connected have to be connected again.

## After this

- Do [Your first hour](first-hour.md) next.
- Keep `deploy.env`, and `secrets.json`, somewhere safe. Git leaves them out on purpose.
- To update later: `git pull`, `npm install`, `npm run deploy`. See [Maintenance](maintenance.md).

## If something goes wrong

| What you see | What to do |
|---|---|
| `ICHOR_D1_ID in deploy.env has to be your database's id` | Copy the `uuid` from `npx cf d1 list` into `deploy.env`. |
| `secrets.json has ..., which ICHOR_SECRETS in deploy.env doesn't name` | Add that name to `ICHOR_SECRETS`, or take it out of `secrets.json`. |
| Not allowed, or an authentication error | Your terminal may have a token for something else. Run `unset CLOUDFLARE_API_TOKEN`, then do step 1 again. |
| The deploy says a DNS record already exists | See step 8, part 2. |
| The domain stays "pending" in Cloudflare | The nameservers where you bought it aren't the two that Cloudflare shows for this domain. |
| 404 right after the first deploy | Wait five minutes. |
| Your own domain can't be found, right after the deploy | If you opened it before the deploy, your computer remembers for up to half an hour that it wasn't there. Try it on your phone, without Wi-Fi. |
| `This site has no owner key yet` | Do step 6. |
| `This link is over` | It works once, for 15 minutes. Run `npm run online passkey` for a new one. |
| Anything else | `npx wrangler login`, then `npx wrangler tail ichor` shows errors as they happen. Use your `ICHOR_NAME` if it isn't `ichor`. |
