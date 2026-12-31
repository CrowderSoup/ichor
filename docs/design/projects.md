# Projects as a plugin

How projects became a plugin. All of the steps [below](#getting-there) are built. [Plugins](plugins.md) says how a plugin works, with goals as the first one, and all of that holds here:
a plugin answers questions, Ichor does everything. Projects need five things that goals didn't. This is about those.

## What projects were

Around 1,700 lines of Blood, six tables, and some forty places elsewhere in Ichor that ask about them.

| | Where |
|---|---|
| The list and a page for each project | `/projects/`, `/projects/<slug>/`, and cards on the homepage and About |
| Commits, releases and version tags from GitHub and Forgejo | webhooks, and reading a whole history |
| Posts that are written by themselves | one for each release, and a weekly digest |
| What a post is about | the writer, `/writing/?project=`, the post's page, history, agents |
| Private projects | everywhere, by not being there |
| The admin | the list, the form, starting from a repo, "nobody wrote about this week" on Today |
| Agents | `list_projects`, `get_project`, `upsert_project`, and `project` in the post tools |

What goals have no answer for: **posts point to projects, some projects are private, they have pages of their own, they hear from other servers, and
they make posts.**

## 1. A post can be about something

Goals point to posts. Here it is the other way around, and Ichor needs the answer all the time: whether a release may be seen depends on
whether its project is public. It can't ask a plugin that.

So Ichor gets a small idea of its own: a **subject**, something that posts can be about. It knows five things of it: whose it is, its
name, its address, where its page is, and whether it is public. A plugin says which of its tables has them:

```json
"subjects": { "table": "projects", "as": "project", "label": "Project", "name": "name", "slug": "slug", "public": "public" }
```

Ichor writes the plugin's tables, so it keeps `subjects` right in the same transaction. The plugin does nothing for it.

From then on the writer's **Project** menu, `/writing/?project=ichor`, the post tools' `project`, a post's `public_project`, history and the palette all ask
`subjects`, and none of them knows what a project is. `as` and `label` are the words that they use. A plugin for trips or book series would get
all of that by adding one line.

**A post is about one thing at most**, as now, whichever plugin that is from. With two such plugins, a post can't be in a series and about a project. That
keeps every list of posts one simple lookup. If it becomes a problem, that is a table more.

## 2. Private is Ichor's job

A mistake in a plugin must not be able to show a private project. Because of `"public"` above, Ichor knows which rows are private, and
so are all rows that refer to them, such as their commits.

- **When a plugin is asked for something the public will see, private rows aren't there.** `rows`, `row` and `total` leave them out by themselves
  in `show` and whenever posts are made. The plugin can't forget to check, because there is nothing to check. Only the admin and agents see all.
- **A post says which subjects it names.** A digest names several. When one turns private, Ichor takes the posts that name it off the site in the same
  transaction. Then it asks the plugin to write them again without it. If the plugin is slow or broken, they stay off. One that you edited becomes a draft,
  as now.
- **It holds when the plugin is off**, because it is in `subjects` and in `posts`, not in the plugin.

A private project is answered like one that doesn't exist, as now. Today each query has to remember all this by itself.

## 3. Pages of its own

```json
"pages": [
  { "at": "/projects/", "template": "projects/index.html", "shows": ["families", "featured", "project_totals"] },
  { "at": "/projects/{slug}/", "template": "projects/detail.html", "shows": ["project", "card", "heatmap", "changelog", "timeline"] }
]
```

As now, a page is there if the theme has its template. Ichor has the address, menu, sitemap and errors, and the theme decides how it looks. No theme has
to change.

`show` gives what is on them, next to what the homepage uses:

```js
async function show({ site }) {
  return {
    project_cards, project_totals, live_commit,
    pages: {
      "/projects/": { title: "Projects", has: { families, featured, project_totals } },
      "/projects/ichor/": { title: "Ichor", text: "For link previews.", has: { project, card, heatmap, changelog, timeline } },
    },
  };
}
```

Each page is kept as a row, and a visit reads just that row. **No plugin runs while a visitor waits.** After a push, `show` runs in the
background, and only pages that are different are saved.

**Posts are filled in by Ichor.** A project's timeline has pages, filters and whole posts with pictures, and all of that can change
without the plugin. So it only says which:

```js
timeline: { $posts: { about: [3], or: digestIds, per: 20, show: [{ value: "releases", label: "Releases", kinds: ["release"] }] }, with: { 812: { commits, commit_count } } }
```

Ichor finds those posts when the page is made, only public ones, and handles `?show=` and `?page=`. `with` adds the plugin's own facts to
one of them, such as this project's commits in a digest's week. The admin's "Written about it" works the same way and includes your drafts, which the plugin
never sees.

One post in the middle of something else is `{ $post: 812 }`, such as the notes of a version. The owner's text is `{ $markdown: text }`, or `{ $plain: text, most: 200 }`
for the start of it: Ichor makes the HTML, because a plugin can't.

**When something turns private, all that its plugin showed is gone at once**, in the same transaction, and the plugin is asked again without it. If it was
just thinking about the old state, that answer isn't kept.

`show` takes about 0.35 seconds for 20 projects and 2,800 commits, all pages together, so it isn't asked for one page at a time.

## 4. Hearing from other servers

```json
"hosts": ["api.github.com", { "setting": "forgejo" }],
"settings": {
  "forgejo": { "ask": "Your Forgejo", "type": "url" }, "forgejo_token": { "ask": "Its token", "secret": true, "for": "forgejo" },
  "github_hook": { "ask": "Webhook secret", "secret": true }
},
"hooks": [{ "name": "github", "label": "GitHub", "event": ["x-github-event"], "signature": ["x-hub-signature-256"], "starts": "sha256=", "secret": "github_hook" }],
"daily": { "digests": "07:00" }
```

- **`settings`** are fields on the plugin's page under Connections, instead of variables that need a deploy. Secrets are stored like tokens are now. The plugin never sees
  one: Ichor adds a token to requests for its host, and checks signatures itself. A variable that is on the Worker already keeps
  working and wins, so you don't have to do anything.
- **`hooks`**: Ichor checks the signature first, and only then asks `hook({ site, name, headers, body })`. It has to answer without the
  internet: with what changes, and with `later`, a list of small jobs. The address for new webhooks is `/hooks/projects/github`, and `/collect/forge` keeps working.
- **`work({ site, job, so_far })`** does those jobs in the background, a step at a time, as connectors do: one page of commits, then `more` with where to go on. Ichor
  has the waiting, trying again and Problems, which are there already.
- **`daily`** is a job that is there every morning, on the site's clock.

GitHub and Forgejo are both in this plugin. They answer nearly the same, and commits mean nothing without projects. A plugin that needs
another plugin is a problem I'd rather not have.

## 5. Making posts

What `work` returns can have posts, which is what connectors do already:

```js
return { posts: [{ id: "7001:v1.2", kind: "release", title: "Ichor v1.2", text, at, url, about: 3, names: [3], facts: { tag: "v1.2", prerelease: false } }] };
```

All rules for collected posts stay: the same `id` is the same post, what you edited is never overwritten, what you deleted doesn't come back. The ids stay exactly
as they are, or every release would be posted again. `facts` is what the theme gets as `forge_release`, so Ichor doesn't need to know what a release is.

`plugin.json` says `"makes": ["release", "digest"]`. A plugin without it can't publish anything, as goals can't. It can only make those kinds, and
only in the background.

## Its data

| Table | |
|---|---|
| `families` | name, slug, place |
| `projects` | name, slug, public, family, status, description, stack, color, logo, links, dates, repo, place, featured, and two small ones: that its repo turned private, and which busy weeks you skipped |
| `related` | project, other |
| `commits` | project, sha, subject, at, url |
| `releases` | project, tag, sha, dates, prerelease, url, post |

**Families become a list of your own.** They are written into Ichor's code now: vSuite, IndieWeb, Hardware, Games and Dotfiles, which are yours and nobody else's.

Tables need to learn four things:

- **`put`**, which adds a row or changes the one with the same project and sha, for a hundred commits at a time, and removing all rows that fit a `where`.
- **`total` by two things, and by day or week of a time**, such as commits per project and week. That is one question instead of twenty.
- **A reference to a file**, for the logo. The plugin gives an address or gets an upload, and Ichor fetches, checks and stores it.
- **`"collected": true`** on `commits`, for rows that can be read again. Undo leaves those out and has them collected again, or
  deleting a big project would first copy thousands of rows.

## The admin

The parts that are there cover most of it. New ones: dragging into an order, a switch that works at once, a field for a picture, and a button that
runs an action which may ask a forge something, such as starting from a repo.

What changes for you:

- **Everything can be undone**, also deleting a project and making it private. Its posts are connected again. Now "It can't be brought back".
- **The card beside the form shows what was saved**, and no longer changes while you type. That takes a script, and plugins can't have any in the admin.
- **Connections** has the fields for GitHub and Forgejo.

Today gets the busy weeks nobody wrote about, and repos that turned private, from the plugin's `today`. When you start writing about a project, Ichor asks
the plugin for `material({ about, week })`: the lines to start from.

## Agents

The three tools move to `tools.json` with the same names, arguments and answers. `upsert_project` asks for confirmation only when it makes something public, so a plugin
can say `confirm` for one call as well as for a whole tool. The post tools keep `project`, which now comes from `subjects`.

## Off

Off is off: no menu, no `/projects/`, no cards, no tools, and webhooks and digests stop. The data stays.

**Release and digest posts stay on the site**, because they are posts, with your comments and links to them, but they no longer say which project they are about. It is the same as
disconnecting Mastodon. Those of private projects stay hidden. A site that has projects starts with the plugin on, and a new one with it off.

## Getting there

The first two went out by themselves, and the rest at once.

1. **Subjects.** Done. The table, `posts` pointing to it, and Ichor asking it instead of `projects` (`app/site/subjects.blood`). Until the switch, triggers in the
   database keep it the same as `projects`, with the same ids. On a copy of a real site, 1,383 pages were the same as before, also with a project turned
   private. `dev/check_private.py` goes over every public page to look for a private project. Whether a post names several subjects comes with step 3, because
   only digests do. Until then those are written again right after a project turns private, as before.
2. **The site.** Done. The plugin's tables with a copy of the data, what `total` needed to learn, `show` with pages, and `$posts` (`plugins/projects/`, `app/plugins/show/shown.blood`).
   On a copy of a real site, 187 pages were the same as Ichor's own, and a project's page took about half the time. `dev/check_projects.py` compares them with a theme that writes
   down all there is, and `dev/check_private.py` looks for private projects with the plugin too. It is a `"draft"`: it only runs where someone puts it in the database, as those
   checks do, so a site doesn't notice it.
3. **Collecting.** Done. Settings, hooks, `work` and posts (`app/plugins/background.blood`), and a page for the settings (`app/plugins/settings_page.blood`).
   `dev/check_collecting.py` has a made-up GitHub and Forgejo.
4. **The admin.** Done, with families as a list of your own.
5. **Agents.** Done. The tools pass the same checks as before.
6. **The switch.** Done. `migrations/0026_projects_plugin.sql` says that the plugin isn't decided yet. The first who looks at the site after that, a visitor or the minute's run, has it
   copy everything and show it, which takes a second (`settle_plugins`). The old tables stay for a release, and nothing writes them any more.

On a copy of a real site with 20 projects and 2,800 commits, all 1,218 public pages were the same as before, and saving each project without a change changed nothing.

**It isn't less code**, taken together. What it gives is that Ichor no longer knows about repos, that private things are safe in one place instead of in
forty, and that the next plugin can have pages, webhooks and posts too. After this, a plugin can do nearly all that Ichor's own parts do. So the place to
find and install them comes next.

## Not in this

- **Other forges**, such as GitLab. With this it is a change to one plugin.
- **Commits of private projects.** They aren't collected now either.
- **A plugin's page in a theme that has no template for it.** That is for the first plugin from someone else that needs it.
