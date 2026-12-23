# Putting Ichor online

First at its own `workers.dev` address, with a copy of everything, while the old site stays where it is.
Then the domain. Until step 9 nothing here changes the old site.

It needs the Workers Paid plan: rendering a page takes more than the 10 ms of processor time that the free
plan allows, and loading a few hundred thousand visits writes more rows than its D1 allows in a day.

## The first time

If your shell sets `CLOUDFLARE_API_TOKEN`, for Terraform say, `cf` and `wrangler` use that instead of your sign-in, and it may
not be allowed to deploy. `unset CLOUDFLARE_API_TOKEN` first, in that shell.

1. Sign in, with both, since loading goes through Wrangler: `npx cf auth login` and `npx wrangler login`.
2. Make the database and the bucket. The names matter. (For crowdersoup.com, Terraform in `crowder-cloud` made them.)

       npx cf d1 create --name ichor
       npx cf r2 buckets create --name ichor-files

3. `cp deploy.env.sample deploy.env`, fill it in, and load it: `set -a; . ./deploy.env; set +a`.
   Leave `ICHOR_DOMAINS` empty.
4. Write `secrets.json`, `{"NAME": "value"}` for each name in `ICHOR_SECRETS`. Git ignores it. Use the webhook secrets of
   the old site, so its webhooks go on working. `openssl rand -base64 32` makes a `CONNECTION_KEY`; losing it only means
   connecting Mastodon and Strava again.
5. Make the tables, and put it up:

       npx cf d1 migrations apply "$ICHOR_D1_ID"
       npx artery deploy --secrets-file secrets.json

6. Bring the content over. It asks before it replaces anything.

       node tools/load.mjs <export folder> --remote

7. Make the key you sign in with. It is shown once.

       npx cf d1 query "$ICHOR_D1_ID" --sql "$(node tools/owner_key.mjs --sql)"

8. Give a new address five minutes to be known everywhere; until then it sometimes answers 404. The minutely work can take
   a quarter of an hour to begin. Then look around at the `workers.dev` address: pages, the admin, a draft, an upload. `npx wrangler tail ichor` shows errors.
   Sending webmentions is off. Mastodon and Strava can wait, since they come back to the address they were connected at.

## Moving the domain

9. Move the domain's DNS to Cloudflare, with every record it has now: mail (MX, SPF, DKIM), every subdomain, and
   `_atproto`. Leave them all "DNS only", and the site's own record pointing at the old server. Turn DNSSEC off at the
   registrar before changing nameservers. Nothing visible changes, and it can settle for a day.
10. On the old site, turn off Strava's webhook: Strava allows one for each app.
11. Export again, and load that as in step 6. Don't post between this and the next step.
12. Set `ICHOR_DOMAINS` in `deploy.env` and load it again. Then delete the site's own A record and straight away
    `npx artery deploy --secrets-file secrets.json`: the deploy refuses while that record is there, and the site is gone without it.
    Cloudflare makes the new record and the certificate.
    For a day or two some of the internet still asks the old nameservers and gets the old site, Strava and Forgejo too.
    Point the site's A records there at the two addresses that Cloudflare gives for the domain.
13. In the admin: set the site's address on the Site page, connect Mastodon and Strava, and turn on Strava's webhook. Under
    Connections, turn on telling sites that you link to them, when you want that. Older posts from Mastodon and Bluesky
    can be brought in there too.
14. Sign in again with apps and agents. Their old tokens aren't brought over.

To go back: take the domain out of `ICHOR_DOMAINS`, deploy, and put the A record back. Keep the old site and its
bucket for a while; other sites may show pictures straight from there.

## After that

`npx artery deploy --secrets-file secrets.json` puts up a new version. Apply migrations first. `npx cf d1 time-travel` can take
the database back to any minute of the last 30 days.
