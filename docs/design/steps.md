# Ichor as a state machine

Ichor runs on a changed copy of blood-web's `blood-worker.js`, because its functions wait in the middle for the database. blood-web's own Worker never waits: the app returns what it wants to know as a step, and is called again with the answer. This is how Ichor gets there, so that the changed copy can go.

## Why not the easy way

A small layer can run today's code on blood-web's Worker: when an answer is missing, the function stops, and runs again from the start once it is there. A throwaway copy of Ichor did that and passed all 22 checks. But what runs again costs time. In milliseconds of CPU, on a copy of the real data and without the database's own time:

| | Today | Running again | With answers fetched ahead |
|---|---|---|---|
| Home | 2.8 | 11.4 | 5.1 |
| Admin's first page | 1.5 | 5.1 | 1.8 |
| Plugins looking for news | 87 | 770 | not tried |

So that layer is only the bridge: what isn't converted yet runs on it, and it goes at the end.

## How an area works

| File | What is in it |
|---|---|
| `x.blood` | rules, without the database |
| `x_data.blood` | queries, and rows as typed structs |
| `x_steps.blood` | the machine: what to ask, and what to do with the answer |
| `x_tests.blood` | tests that hand a step an answer, without a server |

Public pages need less. They all go the same way, so one machine (`site/page_steps.blood`) takes every page there, and a page only says what it asks, which template it has and what that gets (`site/post_page.blood`). What a machine gives back is a `Part`: a question, or what came of it.

A small area has one file. One that outgrows its file becomes a folder with a file per job, never a row of files with the same beginning.

- **Ask together.** What a page needs and can know at once is one batch, not one query after another.
- **Write together.** Between two steps everything can stop. Writes that belong together are one batch, so nothing is left half done.
- **Settings come with the request** (`envKeys`), not as steps.
- **A plugin that waits is a state.** Its run is paused and goes on with the answer. It doesn't start again.
- **Big jobs are many small steps** that say what comes next, so that they can stop and go on later.

## The files at the end

```text
worker.js                  entry: page cache, work after a response, timer
host/
  blood-worker.js          blood-web's own file, never edited
  app.js                   the instance that all requests share, and what happens when it crashes
  fetch.js                 safe requests to other sites
  edge.js  public_address.js  size.js  visit.js
front/                     the Worker near the reader

app/
  app.blood                picks the area for an address, nothing else
  step.blood               ask, answer or fail: shared by every machine
  context.blood            what every request knows: site, owner, theme
  core/                    days, diff, forms, zip, patterns (was base/)
  posts/                   what a post is, whoever writes it
    post.blood             the core of a post
    posts_data.blood
    save_steps.blood       the one way a post is changed
    markup.blood  subjects.blood
    responses.blood  comments_steps.blood  webmentions_steps.blood
  layers/                  what plugins and Ichor add to a post
    layers.blood  activity.blood  track.blood  event.blood  checkin.blood  release.blood
  site/                    the public site
    page_steps.blood       the way of every public page
    home_page.blood  post_page.blood  stream_page.blood  own_page.blood
    site.blood             what every page asks and gets
    visits.blood
  themes/
  admin/                   one file per screen
  reader/                  following, feeds, editions
  networks/                the owner's posts and reactions elsewhere (was collect/)
  plugins/
    manifest.blood         what plugin.json says
    run_steps.blood        runs a plugin, pauses it, continues it
    tables/                a plugin's own tables
      table.blood          tables, columns and the values they hold
      create.blood         making them, and adding to them later
      read.blood           rows and totals
      write.blood          adding, changing and removing, all or nothing
      undo.blood           what was there before, and going back
    pages_steps.blood  tools_steps.blood  background_steps.blood
    shown.blood  settings.blood
  agents/                  MCP and its tools
  apps/                    sign-in, IndieAuth, Micropub
  jobs/                    the queue, and which job is next (was background/)

plugins/                   bluesky  mastodon  rss  goals  projects  strava
packages/
  worker/                  the one export that blood-web calls
  cf/                      requests, answers, D1, R2 and fetch as steps
  desk/                    all of the admin's HTML
  script/  psychoscript/   the plugin runtime
  dtl/  site_html/  photo/
```

At the end the bridge, `read_ahead.js`, `collect/strava.blood` and `plugins/moved.blood` are gone. Files move when their area is converted, not all at once.

## The order

1. **The foundation**: Blood 0.0.28, blood-web's newest, the step code and the bridge. All requests share one instance now, so tests show that requests at the same time stay apart, and what one that crashes does to the others.
2. **Public pages**, the post page first. Every page is compared with what the live code makes of the same data. The post page is done: all 1,131 addresses gave the same, and a first visit takes 1 trip to the database where it took 7 to 11.
3. **Plugins and jobs**, where the bridge is slowest. Nothing is deployed before this.
4. **The admin, Micropub, sign-in and MCP**, one at a time.
5. **The bridge goes.**

Layers and Strava (strava.md) come after 3, so that Strava is written this way from the start.
