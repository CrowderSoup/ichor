# Connectors

A connector brings what you do elsewhere to your site. Each one was Blood code inside Ichor. This makes
them small JavaScript files with one job: **say what is there.** Ichor does everything else.

## Who does what

| The connector | Ichor, always |
|---|---|
| Knows a service's API | Decides when to ask, and tries again |
| Turns its answers into one plain shape | Signs in, keeps tokens, adds them to requests |
| | Makes safe Markdown, titles and addresses |
| | Never collects something twice, and leaves alone what you edited or deleted |
| | Joins threads, and spots the same post on two networks |
| | Copies pictures, checks replies for spam, shows what went wrong |

The left side is `app/collect/networks.blood`. The right side is `social.blood`, `reactions.blood` and `collected.blood`, and stays in
Blood. That line exists already: the engine asks a `Network` the same few things whichever one it is. This moves the left side out.

## A connector

Two files in `plugins/bluesky/`. What it is, which Ichor can read without running anything:

```json
{
  "api": 1,
  "version": "1.0.0",
  "name": "bluesky",
  "label": "Bluesky",
  "hosts": ["public.api.bsky.app"],
  "connect": { "kind": "name", "ask": "Your handle", "example": "avery.example" },
    "check": 25
}
```

And what it does:

```js
async function account({ typed }) { }          // whose account this is: { id, name, handle, url, photo }
async function posts({ account, page }) { }    // the owner's posts, newest first: { items, next }
async function gone({ account, ids }) { }      // which of these no longer exist
async function reactions({ account, id }) { }  // everything on one post: { counts, likes, reposts, replies, allLikes, allReposts }
async function news({ account, since }) { }    // which posts something happened to: { ids, next, more }
```

Only `posts` is required, and `account` unless Ichor finds that out itself (see [Signing in](#signing-in)). Without `gone`, nothing is deleted here because it was deleted there. Without `reactions` there
are none. Without `news`, reactions are noticed by their counts.

### A post

```js
{
  id: "at://did:plc:…/app.bsky.feed.post/…",   // never changes
  url: "https://bsky.app/profile/…",
  at: "2026-12-28T18:39:49.142Z",
  seen: "2026-12-28T18:39:50.001Z",            // when the service first saw it; the earlier of the two counts
  text: "Look at this", marks: [{ from: 8, to: 12, url: "https://…" }],   // or html: "<p>…</p>"
  parent: "at://…",                            // the owner's post this goes on from
  warning: "", tags: [], counts: [4, 1, 0],
  pictures: [{ key, url, alt }],
  card: { url, title },
  more: [{ text: "Watch the video on Bluesky", url }, { quoting: "@rob.example", url }, { list: ["Yes", "No"] }]
}
```

`skip: true` with an `id` and `at` stands for something that isn't taken in, such as a boost. It has to be in the list, because the
engine notices what was deleted by what is missing.

An article is the same with `kind: "article"`, a `title` and its `html`. It keeps its headings, lists, code and pictures, by way of
`to_markdown` and `safe_markdown`, which are here already. Anything else is a short post, whose HTML comes down to text and links.

**A connector never writes Markdown.** It gives text and says which parts are links (`marks` count bytes, as Bluesky does), or gives the
service's HTML. Ichor makes Markdown from either with `runs.blood`, as now. So a connector can't put markup on your site, and doesn't need
an HTML parser.

### Asking the service

```js
const answer = await get("https://public.api.bsky.app/xrpc/…");   // { data, next }
```

`get` is the only way out. It can only read, and only from `hosts`. For Mastodon the host is the server you signed in to. Ichor adds the
token, so the connector never sees it. `data` is the JSON, and `next` is the `Link` header's next page if there is one.

A connector needs no code for things going wrong. A rate limit, a server that is down or a refused token ends the call, and Ichor says so in
the admin and tries again if that may help. Only "no longer exists" is something to catch, because just the connector knows what
it means: `catch (e) { if (e.missing) … }`. For services that say it in their own way there is `missing()`.

`getFeed(url)` reads RSS, Atom and JSON feeds with the reader's own code, so no connector has to read XML.

### Signing in

`connect.kind` picks a way that Ichor knows. The connector gives addresses, never code, for this.

- `name`: a public account, only its name is asked. Bluesky.
- `oauth`: with `authorize`, `token`, `revoke` and `scopes`, and `register`, where Ichor signs itself up first. These are paths on the
  server that the owner types in. Mastodon, and later Strava, which has one address and tokens that have to be renewed. Right after signing
  in, `account({ server })` says whose account it is, and from then on `account.server` is that server. Ids start with the server's host,
  as in `hachyderm.io/123`, because another server can have the same number.
- `site`: an address. Ichor finds its feed, and makes sure that the site is yours (see [RSS](#rss-your-own-other-sites)).
- `key`: a key to paste, stored like a token. For later.

## How it runs

In [Psychoscript](https://github.com/anomalyco/psychoscript), whose interpreter is also written in Blood. It is built into Ichor's module, so that
`get` is an ordinary function in Blood that uses `cf.Fetch`, with nothing in between.

Each call starts empty and is one step of a job: one page of posts, or one post's reactions. What to go on from is `next`, which Ichor keeps.
Nothing is remembered in the connector, so any step can be done again. Every call has a limit on steps, memory, requests and what it
returns. One that goes over it is stopped, and shows up under **Problems** like any other failure.

Tried with a prototype of `posts` for Bluesky, on 50 real posts, in Node:

| | |
|---|---|
| Time, with the answer already there | about 19 ms, 45 ms the first time |
| Memory of the whole instance | 4 MB |
| An endless loop | stopped by the step limit |
| Added to the module | at most 3.2 MB, on 6.8 MB. Cloudflare allows 64 MB |

This is slower than Blood, and it runs in the background once every ten minutes. No page waits for it.

## What changes in the database

- `accounts` only allows Mastodon and Strava, one of each. It gets any connector's name, what was typed to connect, and **an id of its own**.
  A connector says whether there can be `many`. Feeds can from the start. Mastodon and Bluesky can't yet, and that is then only
  a line in a file and a list in the admin.
- `social_posts` says whose post it is there, by the network's own id for the account, which stays the same when it is connected again.
  Before, a post belonged to whichever account was on that server, so with two on one server, each would take the other's posts for
  deleted.
- Jobs and cursors go by the network's name, and for a connector that can have `many` by the account too, as in `rss:3`.
- Bluesky becomes a row there. You connect it in the admin, like Mastodon, and no longer with `BLUESKY_HANDLE` and a deploy. A site that
  has `BLUESKY_HANDLE` gets its row by itself, once.
- **Ids stay exactly as they are**, in `social_posts` and `collected_posts`. Otherwise every post would be collected again.

- `posts` whose original is elsewhere are marked so (see RSS).

The admin, the "also on" links and the agent's tools take names from the connector's file, instead of asking whether it is Mastodon or Bluesky.
Eight files ask that now, besides the collectors.

## RSS: your own other sites

What you write on another site of yours shows up here in full, with "Appeared first on ichorproject.com" and a link. The connector is
short, because `getFeed` does the reading:

```js
async function posts({ account }) {
  const feed = await getFeed(account.server);
  return { items: feed.posts.map((p) => ({ kind: "article", id: p.url, url: p.url, at: p.at, title: p.title, html: p.html, skip: p.isPart || p.isCopy })) };
}
```

**It has to be yours.** The other site's home page has to link to this one with `rel="me"`, as is usual on the IndieWeb:

```html
<a href="https://crowdersoup.com/" rel="me">
```

Only someone who can change that site can do that, and nobody links to a stranger that way. On a site with Ichor it is one of the links under
**Site**. Ichor looks for it when you connect and once a day after that. If it is gone, nothing more is brought in and **Problems**
says so. That matters most when a domain runs out and someone else buys it. A site with several authors isn't for this: everything in the feed counts as yours.

**The original stays the original.**

- The page here names it as `rel="canonical"`, in the `Link` header, so that it works with every theme. That way search engines know which came first, and it isn't in the sitemap.
- It sends no webmentions, as nothing does that a connector brought. The original did.
- In this site's own feed it has RSS's `<source>`. A connector skips what has one, or two sites that read each other would copy the same
  post back and forth.

**What feeds are like**

- Only new posts are brought in. Older ones come with **Older posts**, as far back as the feed goes.
- A feed only has the last few posts, so one that isn't in it may be fine. `gone` asks for the page itself, and only 404 or 410 count.
- An edit there shows up here, unless you edited it here.
- A feed with only the start of each post isn't brought in, and connecting says so.
- Links such as `/page/maintenance/` are taken from the post's own address.
- Pictures stay on the other site at first. Copying them means changing the text, which is for later.

**Ichor's own feed** had links without a host and ended each post with "View on site", which would end up in every copy. Now its links are
whole, the text is all there is, and it is in `content:encoded`, which says that it is the whole post.

## What a connector could do wrong

It can't read your drafts, tokens, database or other sites, and can't write anywhere. **It can put words in your mouth**: what
it says you posted is published. So installing one from someone else means trusting them to publish on your site. The first version only has
those that come with Ichor. Installing others needs its own design: a page that says what it may do, pinned versions, and new posts as
drafts until you trust it.

## Where they live, and installing more

Those that come with Ichor are folders in its own repository, `plugins/<name>/`, so that the engine and all of them change and are tested
together. They're loaded the way an installed one would be, with nothing special about them. One that someone else writes is the same folder
in a repository of its own.

Later the admin gets a page with the plugins you have, their updates, and a search for new ones. That comes after goals and projects are
plugins, because those need more than connectors do, such as pages and stored data. What it will be:

- **A catalog that is a Git repository**, as [Thorn](https://github.com/anomalyco/thorn) has [one](https://github.com/anomalyco/thorn-packages).
  An entry names the author's repository, a version and the hash of its files. Adding one is a pull request. It is published as a static index,
  so there is no service to keep running.
- **Ichor keeps its own copy** of what is installed, with its older versions, as it does with themes. The catalog can be away, or drop a
  plugin, and the site goes on.
- **Nothing updates by itself.** An update shows what changes in what it may do, and asking for another host needs a yes again.

Three rules hold from the start, because they can't be changed later:

- A `name` is lowercase letters and digits, belongs to one plugin, and never changes. It is kept with every post. A `-` in it
  would also be taken for a part of a collector's state, such as `bluesky-reactions`.
- `version` goes up with every change, and the same version is always the same files.
- `api` says which version of this design it was written for, so that Ichor can refuse one it doesn't fit.

## Getting there

Each step can ship by itself.

1. **The engine stops knowing names.** Done. `social.blood` gets the batch size, the notifications and the schedule from the `Network`, and
   `accounts` changes. Still all Blood.
2. **Bluesky.** Done. The interpreter, `get`, and `plugins/bluesky`. Both versions read the same recorded answers, and what they
   write has to be the same **byte for byte**: a post whose text comes out differently looks edited there, and would be written again.
3. **RSS**, the first new one. Done. It comes before Mastodon because it is new for your site, and because an article is the best test of a design
   that was made for short posts. If it takes more than `article`, `getFeed`, `site` and marking the original, the design was wrong somewhere.
4. **Mastodon**, which adds `oauth`, `next` and `news`. Done. Both versions gave the same for 462 real posts and what people made of 70 of them.
   The Blood versions are gone.

It worked if a new connector is one folder, `check_social.py` passes without changes to what it expects, and all that is left of `networks.blood` is the shapes.

## Not in this

- **Strava.** An activity has numbers and a track, waits to be picked, and comes by webhook. That is a second kind of item next to
  `posts`, for after this works. Signing in is made to fit it. [Strava as a plugin](strava.md) is the design for it.
- **GitHub and Forgejo.** Commits and releases belong to projects, so they come along when projects become a plugin.
- **Feeds of others.** Those are for the reader. They don't become your posts.
- **Posting to other networks.** Ichor only reads there, and `get` keeps it so.

## Found out along the way

- **Psychoscript as a dependency.** Blood only fetches a package from a repository that has its workspace at the root, and Psychoscript's is in
  `blood/`. So `tools/packages.mjs` gets that folder at one commit, before every build. Its `regex` comes with Blood. If Psychoscript or
  Blood changes this, it becomes an ordinary dependency.
- **In Cloudflare's own runtime**, on this machine, the prototype takes about 27 ms for 50 posts. Its 25 kB answer is right, and an endless loop is
  stopped. It adds 2.9 MB to the module, 1 MB compressed.

## Still to find out

- Whether its JavaScript has all that connectors need. The prototype used optional chaining, `for…of`, `encodeURIComponent` and `await`, and all of it worked.
