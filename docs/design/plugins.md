# Plugins, starting with goals

A design. Of the steps [below](#getting-there), the first two are built. [Connectors](connectors.md) only bring posts in. Goals need more: data of their own, pages in the admin, something
to show on the site, and tools for agents. This says how a plugin gets those, with goals as the first one.

## The idea

**A plugin answers questions. Ichor does everything.** That is the rule connectors have, one step further. A plugin's functions are asked
three kinds of things:

| Question | Function | What Ichor does with the answer |
|---|---|---|
| What should the site show? | `show` | Keeps it, and gives it to the theme |
| What is on this admin page? | `page` | Draws it, with the admin's own parts |
| Someone did this. What changes? | `act` | Saves it, all or nothing, and offers to undo it |

A plugin has real tables, but Ichor makes them and writes to them. It never sends HTML, and never runs while a visitor waits.

## What goals are today

About 600 lines of Blood for counting and the admin, and 190 for agents. Three tables: `goals`, `goal_items` (books you logged) and `goal_posts`
(posts you said do or don't count). Four ways to count:

| | Reads | Example |
|---|---|---|
| Posts you pick, or with a tag | posts | 40 hikes |
| Every post of a kind | posts | 40 blog posts |
| Things you log | only its own data | 12 books |
| Your best on Strava | activities | Half as a long run |

It shows up in five places: the Goals pages, a card on Today, the theme's `goals`, four agent tools, and a switch under **Sections**. All of
that stays, and themes don't have to change.

## The files

```
plugins/goals/
  plugin.json     what it is, and what it may do
  plugin.js       the functions
  tools.json      the agent tools, as they are described to agents now
```

```json
{
  "api": 1, "version": "1.0.0", "name": "goals", "label": "Goals",
  "about": "Track what you want to get done this year.",
  "icon": "flag",
  "reads": ["posts"],
  "shows": ["goals"],
  "menu": true,
  "tables": { }
}
```

Ichor can read this without running anything. `reads` is what the owner agrees to when installing: here, posts that are public, and nothing
else. `tables` is below. A plugin that leaves out `hosts`, as this one does, can't reach the internet at all.

A connector is a plugin whose `plugin.json` has `connect` in it. So `connectors/` becomes `plugins/`, and there is one kind of thing to
install, update and turn off. Nobody else has written one yet, so this is the time to change it.

## Its data

A plugin says which tables it needs, and Ichor makes them: real ones in the site's own database, with columns, indexes and references.

```json
"tables": {
  "goals": {
    "title": "text", "slug": { "type": "text", "unique": true }, "note": "text", "mode": "text", "target": "number", "unit": "text",
    "year": "integer?", "starts": "day?", "ends": "day?", "tag": "text", "options": "json", "place": "integer", "active": "yes/no"
  },
  "items": { "goal": { "to": "goals" }, "title": "text", "creator": "text", "day": "day?", "url": "text" },
  "picks": { "goal": { "to": "goals" }, "post": { "to": "site.posts" }, "counts": "yes/no" }
}
```

In the database that is `plugin_goals_goals`, `plugin_goals_items` and `plugin_goals_picks`. Every row also has an `id`, and a `revision` that Ichor
counts. An id is never used again. A `?` means that it may be empty.

- **Types** are `text`, `integer`, `number`, `yes/no`, `day`, `time` (a moment, kept in UTC) and `json`.
- **`to`** is a row of a table above it, of the same table, or a post. When a goal is deleted its items go with it, and so do the picks of a post that is
  deleted for good. With `goals?` the item would stay, and refer to nothing.
- **What a new row leaves out** is `""`, 0, no or null. A day, a time or a reference has to be there, unless it has a `?`.
- **`"index": true`** makes a column quick to look up. References have that already. For columns together, a table has `"index": [["project", "at"]]`, or
  `"unique": [["project", "sha"]]`.

**The plugin chooses how it stores things, column by column.** What it wants to search, sort, count or connect is a column. What it only wants to
have back is `json`, such as `options` above, with the kinds of post or sports that a goal counts. A table with nothing but a `json` column is a
store of documents. A plugin that keeps nothing leaves `tables` out. So there is one way that covers all of these, and going from loose to strict later
is adding a column, not moving to another kind of storage.

### Reading

```js
await rows("items", { where: { goal: 3 }, order: "-day", limit: 50 })
await rows("commits", { where: { project: 3, at: { from: "2026-12-01" } }, after: last })          // the next page
await row("goals", 3)                                                                              // or null
await total("commits", { where: { project: 3 }, by: "day", sum: "lines" })                        // [{ by: "2026-12-01", total: 120 }, ...]
await posts({ kinds, tag, ids, like, from, to, limit, after })                                      // public posts, newest first
await activities({ sports, from, to, order: "-distance", limit: 1 })                               // the longest one
```

`where` takes a value, null, a list, or `from`, `to` and `before`. `rows` gives 500 at most, and `after` takes the last one of them to go on from. The database
does the work, so this holds for a hundred thousand rows as well as for four. A name that doesn't exist is an error that says which do.

A post comes as `{ id, title, name, url, kind, at, day, tags }`, where `name` is what to call it when it has no title. `like` is a word in the title or a tag.
There is also `slug(text)`, which makes a name for an address.
 and a Strava activity as `{ post, title, url, sport, at, day, distance, time, climb }`, in meters
and seconds. Drafts, private projects' posts and scheduled posts are never in them. `day` is in the site's time zone, and so are `from` and `to`, which are
both included. Every call is told what day it is today, because a plugin has no clock.

**There is no SQL in a plugin.** The tables are next to your drafts and tokens, and D1 has no way to let a query see only some of them. Ichor would have
to understand any SQL well enough to be sure of it, and one mistake there gives everything away. With names and values instead, Ichor writes the SQL,
and only for tables that the plugin has. The price is that a question nobody thought of can't be asked until `rows` or `total` learns it. If a
plugin ever needs all of SQL, it can get a database that is only its own, as a Durable Object, but that can't refer to posts and needs its own backups.

### Writing

A plugin returns what changes, for one row or for hundreds:

```js
return { add: { items: [{ goal: 3, title: "Piranesi" }] }, change: { goals: [goal] }, remove: { picks: [12] } }
```

A new goal and its first items can go in together: the goal gets a name for the moment, `{ as: "new", title: "12 books" }`, and the items say
`goal: "new"`. Ichor puts in the real id.

Ichor checks that each value fits its column, and writes it all in one transaction: everything, or nothing. If a row changed since the plugin read it, its
`revision` tells, nothing is written, and Ichor asks the plugin again.

### When a new version needs other tables

- **New tables, columns and indexes** are made by Ichor, by comparing `plugin.json` with what is there. A new day, time or reference needs a `?`.
- **Nothing is renamed or changed to another type.** The plugin adds a new column, and its `upgrade({ from })` fills it from the old one, some
  rows at a time.
- **What a version no longer names stays** in the database until the owner cleans up, so that going back a version works.

Turning a plugin on makes its tables. Turning it off leaves them. They are in the same backups as everything else.

## What the site shows

```js
async function show({ site }) {
  const goals = (await rows("goals", { where: { active: true }, order: "place" })).filter((goal) => hasBegun(goal, site.today));
  return { goals: await Promise.all(goals.map((goal) => progressOf(goal, site))) };
}
```

Ichor keeps the answer, and a page with `goals` in its theme reads that. It is the same shape as now, so no theme changes. `date("2026-12-31")` makes a day
a date that themes can write in their own way. HTML, and links that aren't web addresses, are refused.

`show` runs again in the background:

- after something is saved for the plugin,
- after a public post appears, changes or goes,
- when a new day begins, because goals start and end.

Triggers in the database notice such changes, so nothing that changes a post has to know about plugins. Drafts don't count.

If the answer is different, it is saved, and like any change that makes Ichor drop its cached pages. If it is the same, nothing happens. So after you publish a
post, the count can be a few seconds behind. After you log a book it isn't: Ichor runs `show` before it answers you.

**If the plugin breaks, the site keeps showing the last answer**, and **Problems** says what went wrong. The other way is to run it whenever a page is
made. That is less to build, but then a slow or broken plugin makes a slow or broken homepage.

## Its admin pages

`page` says what is there, not how it looks:

```js
async function page({ site, path }) {
  return {
    title: "2026 goals",
    actions: [{ label: "New goal", to: "new" }],
    cards: goals.map(({ goal, items }) => ({
      title: goal.title, to: `${goal.id}`, number: "7", of: "12", percent: 58, line: "You log each one · 5 to go, 2 days left",
      form: { act: "log", button: "Add", fields: [{ name: "title", ask: "Title", needed: true }, { name: "creator", ask: "Who made it" }] },
      rows: items.slice(0, 3).map((item) => ({ title: item.title, line: item.creator })),
    })),
  };
}
```

Ichor draws that with the cards, rows and buttons the admin has already. A page is made of a few parts: cards, rows, a form, and chips
to switch between, such as years. `today` returns a card for the Today page in the same way.
A form has sections with fields. A field has a type (`text`, `long`, `number`, `day`, `url`, `yes/no`, `choice`, `choices`, `posts`, or `rows` with fields of
their own), and a field or section can depend on another field: `when: { mode: "items" }`. Posts are typed by address, and the plugin gets their ids.
`to` is always an address inside of the plugin's own pages. Links elsewhere are `url`.

Why not let it send HTML? Because a script on an admin page can do **anything you can**: publish, delete, or make itself a token. No list of
permissions helps against that. It also means that every plugin looks like the rest of the admin, works on a phone, and follows a new design by itself.
The price is that a plugin can't have a screen nobody thought of. If one needs that later, it goes in a sealed frame.

The Goals list looks as it did. The form to edit one has every field, and only those for Strava are laid out a little differently.

## Doing something

```js
async function act({ site, name, id, fields }) {
  if (name === "log") {
    if (!fields.title) return { problems: { title: "Give it a title first." } };
    const goal = await row("goals", id);
    const done = await total("items", { where: { goal: id } });
    return { add: { items: [{ goal: id, title: fields.title, creator: fields.creator, day: site.today }] }, say: `Logged. That's ${done + 1} of ${goal.target}.` };
  }
}
```

**One time through, when you log a book:**

1. You type a title and click **Add**. Ichor checks that it is you, and that the form came from your admin.
2. It calls `act` with `log`, the goal's id and the fields. The plugin returns one new row for `items`.
3. Ichor writes the row, and remembers how to take it back.
4. It runs `show`, sees that `goals` is different, and saves that too. The cached pages go.
5. You see "Logged. That's 7 of 12." with **Undo**, which takes the row out again. The plugin has no code for undoing.

Because `act` returns changes and doesn't make them, undo works for everything a person does: Ichor keeps the rows as they were, for a day. With a goal
that was deleted, all that was logged for it comes back too. If something was changed again since, undoing says so and does nothing. In Ichor's own
goals only logging and counting can be undone, and deleting a goal is for good.

## Agents

The four tools keep their names, arguments and answers. `tools.json` describes them, and a call goes to `tool({ site, name, args })`. It returns one of three things:

- `{ answer: { message, ... } }`, when there is nothing to save.
- `{ refuse: "Goal soups has no item 9." }`, for the agent to read and fix.
- What changes, as `act` does, with `then` for later. Once that is saved, Ichor calls `done({ site, then, added })`, where `added` has the ids of new rows, and
  that gives the answer. So it can say how far along the goal is now.

The two-step tools get simpler. The first call runs the plugin, shows its `plan` and what it wants to `say`, and saves nothing. The second does the same and
saves it. Ichor does that for any tool marked `confirm`. The token of the first only works while the plan and the rows it is about are the same. An agent's
scopes and arguments are checked before the plugin is asked.

`posts` in `tools.json` names the arguments that are posts. An agent gives addresses and the plugin gets ids. The other way around, `{ $posts: [3, 5] }` in an
answer is written as addresses, so a plugin never reads a draft, and an agent that may see it still knows which it is.

## On, off and gone

**A plugin is self-contained, so off is off.** The switch under **Sections** turns all of it on or off. Off means that it isn't in the menu or on Today,
shows nothing on the site, has no agent tools, and never runs. Its data stays, and is there when it is turned on again. Nothing else in Ichor may
count on a plugin being there.

Today the switch only hides the menu. A site that has it off, and goals in its theme, would lose them from the site. So on such a site Goals starts as on.
Goals comes with Ichor, and is off on a new site.

Removing a plugin for good asks whether to drop its tables. That comes with the installer.

## What a plugin could do wrong

- **Show something false or rude** where the theme shows its data. It is text there, never HTML, and links are checked.
- **Spoil its own data**, by saving nonsense that fits the columns. What a person did can be undone. For the rest there are backups.
- **Be slow or never end.** It is stopped, by the same limits as connectors.

It can't read drafts, tokens, visitors' addresses or another plugin's tables, and it can't publish. A plugin that has `hosts` and `reads` could send
out what it reads, which is why `reads` only ever has what is public.

## Getting there

Each step can ship by itself.

1. **Tables.** Done. Making them from `plugin.json`, `rows`, `row`, `total`, and writing in one transaction (`app/plugins/`). A copy of the goals is in
   the tables, with the same ids, to try things on. Nothing reads it yet. `upgrade` comes with the first version that needs it.
2. **Counting.** Done. `posts`, `activities` and `show`. `dev/goals.test.mjs` runs both versions on goals of every kind, in several time zones and on many days,
   and what themes get is the same. It left out three things of a goal that no theme was told of: `tag_id`, `kinds` and `activity_types`. What the plugin shows is kept
   up to date on the site, but nothing uses it yet.
3. **The admin.** Done. `page`, `act` and `today`, the parts that Ichor draws (`app/plugins/pages.blood`), and undo. The pages are at `/admin/plugins/goals/` and
   the card is on `/admin/?try=goals`, both without a link to them. They work on the copy, so what is changed there doesn't show on the site, and
   is gone when the goals are copied again. `dev/check_goals.py` compares them with Ichor's own.
4. **Agents.** Done. `tool` and `done`, with the confirming step (`app/plugins/tools.blood`). They are at `/mcp?try=goals` and work on the copy.
   `dev/check_goals.py` calls both versions with the same arguments and compares what they say.
5. **The switch.** The goals are copied again, as they are by then, and the plugin takes over. Off is off, the Blood code goes, and `connectors/`
   becomes `plugins/`. The old tables stay for one release, so that going back is possible.

Until the last step the old code and the old tables are what the site uses.

It worked if the checks for goals pass without changes to what they expect, and no Blood file has the word goal in it, apart from the theme's list
of names.

**It won't be less code.** Around 790 lines of Blood become a few hundred of JavaScript, and what Ichor needs to run plugins, now with tables, is probably
more than was saved. For goals alone this wouldn't be worth it. It is for the plugins after it, which get all this for nothing.

## Not in this

- **Projects.** Their thousands of commits fit in tables like these. But they also have public pages, webhooks, private ones that must never show, and
  posts that point to them, and this design has no answer for those yet. Goals first, and then we know which parts hold.
- **A look of its own on the site.** Themes decide how goals look, as now. A plugin that nobody's theme knows needs a way to be placed on a page, which
  is for the first one that has this problem.
- **Installing plugins from others.** Everything here is made for it, but the page, the catalog and the updates are a step of their own.
