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

Nothing waits. A machine is a value that says how far it is. It says what it asks, and is called again with the answers.

| Piece | Where | What it is |
|---|---|---|
| `Part<T>` | `core/step.blood` | What a machine gives back: `.Ask { what }`, or `.Done { value }` |
| `Answers` | `core/step.blood` | What came of a question: `next()` gives the rows of the next statement, and `object()`, `info()` and `site()` what storage or another site said |
| `core.ask_all` | `core/step.blood` | Statements for the database, in one trip, all or nothing |
| `cf.ask_put`, `cf.ask_object`, `cf.ask_delete` | `packages/cf` | The same for storage |
| `jobs.ask_other`, `jobs.reply_of` | `jobs/work.blood` | A request to another site, and its answer. `core/elsewhere.blood` sees to its safety |

**Public pages** all go one way, `site/pages/steps.blood`. `site/pages/page.blood` says which page an address is. A page has `asks` (what it can ask by its address), `open` (is it there, or somewhere else?) and `hear`, which gets its answers in rounds until it says `.Shows`.

**Screens of the admin** all go one way too, `admin/visit.blood`: who it is, and what goes around every screen, comes in one trip with what the screen can ask by its address. `admin/screens.blood` says which screen an address is. `admin/posts.blood` is the one to copy: an enum whose cases are its states, with

- `asks(req)`: what it can ask by its address and its form alone. Only reading.
- `hear(move s, v, mut a)`: gives back the state that it goes on from, and a `Part`. `v` is the `Visit`: the request, the site, who is on.

**A change to a post** is `posts/draft.blood` (`ask_draft`, `draft_in`, `writes`) and `posts/save_steps.blood`. **Files** go in through `posts/keep_steps.blood`. A machine that uses another has it in one of its states, and hands it the answers, as `CommentSteps` does.

- **Ask together.** What can be known at once is one batch. What depends on a row can often be a subquery instead of another trip (`core.offset_of` is one).
- **Write together.** Between two steps everything can stop. Writes that belong together are one batch, so nothing is left half done.
- **A function that waited is split in two**: `ask_x(..) -> cf.Statement`, and `x_in(rows)`, which only reads. As long as something else still needs the old one it stays, made of those two.
- **Settings come with the request** (`envKeys`), not as steps.
- **A plugin that waits is a state.** Its run is paused and goes on with the answer. It doesn't start again.
- **Big jobs are many small steps** that say what comes next, so that they can stop and go on later.

A small area has one file. One that outgrows its file becomes a folder with a file per job, never a row of files with the same beginning.

## How an island works

An island is a part of a page that Blood keeps drawing in the browser. The Worker draws it first, with the same code, so it is there before anything has loaded.

- They live in `packages/desk`, a folder per area, and `packages/browser` makes one `islands.wasm` of them all. `Frame.island(..)` puts one on a screen.
- An island is blood-web's `init`, `update` and `view`. It talks to the same addresses that the forms use, with `cmds.fetch`, and shows what they say by drawing `<admin-says>` (`packages/desk/sayings.blood`).
- Islands on one page tell each other things by broadcast. The reader has one per post, and `reader/news.blood` is what they say.
- What Blood can't do in a browser is an element that the island draws and that tells it what happened: the text box, the map, a tab that opens later, the warning before leaving. They are in `builtin/static/site_admin/js/writer.js`, and each does one thing.
- Files are read and sent by the island itself (`cmds.read_files`, `web.Multipart`), one after the other. They are in memory meanwhile, so there is a most (`MOST` in `writer/photos.blood`).
- blood-web's ready-made parts (`web.ui`) aren't used. Our dialogs, menus and suggestions are Blood already, and theirs would lose something: messages have no Undo, and moving a row takes a key more.
- Small behaviour of forms that have nothing to keep, such as sorting a list, stays in `admin.js`.
- `tools/build.mjs` puts `islands.wasm` and blood-web's scripts in a folder named after what is in it, so browsers can keep them for good. Cloudflare serves it without asking the Worker, and `ISLANDS` tells the app where it is.
- Tests with made-up answers are in `packages/desk/tests.blood`. `npm run check -- islands` does the same things in Chrome.

## The files

`README.md` says what each folder of `app/` is for. `worker.js` connects the module to Cloudflare, and `host/blood-worker.js` is blood-web's own file, never edited.

## Where it stands

| | |
|---|---|
| The foundation, two Workers and the queue, safe requests in Blood | done |
| Public pages, plugins and jobs, the admin, Micropub, sign-in and MCP as machines | done; the bridge, `read_ahead.js` and the memory of queries are gone |
| Layers, and Strava as a plugin | done, see [strava.md](strava.md) |
| What goes away | gone, with `migrations/0027_only_blood_web.sql` |
| Islands in the admin: the inbox, the palette, the reader, the writer with its tags | done |
| The public site's scripts: the map, the filters, the bar when signed in | still JavaScript, in `builtin/static/js/`. Themes write the HTML that they work on, and an island draws its own |

`npm run look` shows all of it with a copy of what is online.
