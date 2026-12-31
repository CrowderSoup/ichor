# Ichor as a state machine

blood-web's Worker never waits: the app returns what it wants to know as a step, and is called again with the answer. Ichor's functions used to wait in the middle for the database. This is how they become steps.

## What was agreed on December 30

**Two rules.** Things are done the way blood-web does them, and code is thrown away sooner than the framework is worked around. And Ichor does for its owner what it does today, even where it works differently inside.

| About | What it becomes |
|---|---|
| JavaScript on the server | Two pieces of ours, and no more: an action that puts a message on the queue (`actions` is blood-web's own way to add one), and the receiver that takes it off and hands it to blood-web. No wrapped database, no wrapped fetch, no memory of queries, no bridge. |
| Requests to strangers' addresses | Blood. blood-web's fetch doesn't follow redirects, so each hop is a step, and its address is checked like the first. |
| Work after a response | A Cloudflare queue, the way SST does it. The clock picks up what is left over. The `jobs` table still says what there is to do; a message only says "look". |
| Workers | Two, made of the same module: one for the site, one for jobs, plugins and the clock. What crashes in a job can't reach a visitor. |
| Admin | Pages made on the server, with islands in Blood where something is live: tags, writer, palette, reader, inbox. |
| Text editor | CodeMirror stays, as the text box in a slot of the writer's island. |
| Public site | Ichor's own scripts (map, filters, the bar when signed in) are islands. A theme's own script stays what its author wrote, the built-in one's too. |
| Namespaces | One for each area. `pub` only what another area needs. |
| Plugins | Strava becomes one, with layers, as strava.md says. |
| Goes away | The offline admin, visitor numbers (counting, page and the `analytics` tool), and what the goals, projects and Strava moves left behind: tables, columns and code. The migration drops them when this goes live, after a backup. Going back means restoring that. |

What can't be done without working around blood-web is done the way SST would do it.

Nothing goes live by itself. It is ready when every check passes, no old way is left, and one command shows it on this machine with a copy of the real data and nothing sent to other sites.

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
worker.js                  the site: blood-web's Worker, and the action for the queue
jobs.js                    the other Worker: takes from the queue, and has the clock
host/blood-worker.js       blood-web's own file, never edited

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

1. **The foundation**, and the post page as the first machine. Done.
2. **What goes away goes first**, so that nobody converts it.
3. **Two Workers and the queue.** Safe requests to other sites in Blood.
4. **Public pages.** Every page is compared with what the live code makes of the same data.
5. **Plugins and jobs.** A plugin that waits is paused, and goes on with the answer.
6. **Layers, and Strava as a plugin.**
7. **The admin, Micropub, sign-in and MCP**, one at a time, each into its own namespace.
8. **The bridge goes**, with `read_ahead.js` and what is in `host/` besides blood-web's own file.
9. **Islands**, one screen at a time.
