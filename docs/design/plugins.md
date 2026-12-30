# Plugins, starting with goals

A design, not built yet. [Connectors](connectors.md) only bring posts in. Goals need more: data of their own, pages in the admin, something
to show on the site, and tools for agents. This says how a plugin gets those, with goals as the first one.

## The idea

**A plugin answers questions. Ichor does everything.** That is the rule connectors have, one step further. A plugin's functions are asked
three kinds of things:

| Question | Function | What Ichor does with the answer |
|---|---|---|
| What should the site show? | `show` | Keeps it, and gives it to the theme |
| What is on this admin page? | `page` | Draws it, with the admin's own parts |
| Someone did this. What changes? | `act` | Saves it, all or nothing, and offers to undo it |

A plugin never writes to the database, never sends HTML, and never runs while a visitor waits.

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
  "menu": true
}
```

Ichor can read this without running anything. `reads` is what the owner agrees to when installing: here, posts that are public, and nothing
else. A plugin that leaves out `hosts`, as this one does, can't reach the internet at all.

A connector is a plugin whose `plugin.json` has `connect` in it. So `connectors/` becomes `plugins/`, and there is one kind of thing to
install, update and turn off. Nobody else has written one yet, so this is the time to change it.

## Its data

Each goal is **one JSON document** with what belongs to it: its settings, the books logged, the posts picked and the ones declined.

```js
{ id: 3, title: "12 books", mode: "items", target: 12, year: 2026, items: [{ id: 7, title: "Piranesi", creator: "Susanna Clarke", date: "2026-03-02" }] }
```

They are kept in one table for all plugins: `plugin_data (plugin, kind, id, data, revision)`. Ichor fills in `plugin` itself, so one can't
see another's.

Why not tables of its own? Then a plugin would run SQL and change tables during updates, and could break the site's database while doing it. With
documents, installing and removing one changes no tables, and a backup or export has everything. The price is no fast search inside
the documents. For dozens of goals that doesn't matter. For thousands of commits it would, which is one reason that projects need more thought.

If two changes to the same goal cross, `revision` shows it, and Ichor asks the plugin again with the newer document.

## What it can ask for

Two functions, besides the language itself:

```js
await saved("goal")          // its own documents, or one: saved("goal", 3)
await posts({ kinds, tag, ids, from, to, like })   // public posts, newest first
```

A post comes as `{ id, title, url, day, kind, tags, activity }`. `activity` has a Strava activity's type, distance, time and climb. Drafts,
private projects' posts and scheduled posts are never in it. `day` is already in the site's time zone, and every call is told what day it is
today, because a plugin has no clock.

## What the site shows

```js
async function show({ site }) {
  const goals = (await saved("goal")).filter((goal) => isOnSite(goal, site.today));
  return { goals: await Promise.all(goals.map((goal) => progressOf(goal, site))) };
}
```

Ichor keeps the answer, and a page with `goals` in its theme reads that. It is the same shape as now, so no theme changes.

`show` runs again in the background:

- after something is saved for the plugin,
- after a public post appears, changes or goes,
- when a new day begins, because goals start and end.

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
    cards: goals.map((goal) => ({
      title: goal.title, to: `${goal.id}`, number: "7", of: "12", percent: 58, line: "You log each one · 5 to go, 2 days left",
      form: { act: "log", button: "Add", fields: [{ name: "title", ask: "Title", needed: true }, { name: "creator", ask: "Who made it" }] },
      rows: goal.items.slice(0, 3).map((item) => ({ title: item.title, line: item.creator })),
    })),
  };
}
```

Ichor draws that with the cards, rows and buttons the admin has already. A page is made of a few parts: cards, rows, a form, and chips
to switch between, such as years. A form's fields have a type (text, number, date, choice, tags, posts, a list of rows), and can depend on another
field: `when: { mode: "items" }`.

Why not let it send HTML? Because a script on an admin page can do **anything you can**: publish, delete, or make itself a token. No list of
permissions helps against that. It also means that every plugin looks like the rest of the admin, works on a phone, and follows a new design by itself.
The price is that a plugin can't have a screen nobody thought of. If one needs that later, it goes in a sealed frame.

The Goals list will look as it does now. The form to edit one keeps every field, but may be laid out a little differently.

## Doing something

```js
async function act({ site, name, id, fields }) {
  if (name === "log") {
    const goal = await saved("goal", id);
    if (!fields.title) return { problems: { title: "Give it a title first." } };
    goal.items.push({ id: nextId(goal), title: fields.title, creator: fields.creator, date: site.today });
    return { save: [goal], say: `Logged. That's ${goal.items.length} of ${goal.target}.` };
  }
}
```

**One time through, when you log a book:**

1. You type a title and click **Add**. Ichor checks that it is you, and that the form came from your admin.
2. It calls `act` with `log`, the goal's id and the fields. The plugin reads the goal and returns the changed one.
3. Ichor saves it, and keeps the one from before.
4. It runs `show`, sees that `goals` is different, and saves that too. The cached pages go.
5. You see "Logged. That's 7 of 12." with **Undo**, which puts the kept one back. The plugin has no code for undoing.

Because `act` returns changes and doesn't make them, undo works for everything. Today only logging and counting have it, and deleting a goal is for good.

## Agents

The four tools keep their names, arguments and answers. `tools.json` describes them, and a call goes to `tool({ name, args })`, which returns an answer
and maybe changes, as `act` does.

The two-step tools get simpler. The first call runs the plugin, shows what would change, and saves nothing. The second does the same and saves it.
Ichor does that for any tool marked `confirm`, and checks an agent's scopes before the plugin is asked.

## On, off and gone

The switch under **Sections** now turns the whole plugin on or off. Off means that it isn't in the menu, doesn't run, shows nothing on the site and has no
tools, and that its data stays. Today the switch only hides the menu, so someone who has the menu off and goals on their site keeps it on when this comes.
Goals comes with Ichor, and is off on a new site.

Removing a plugin for good asks whether to delete its data. That comes with the installer.

## What a plugin could do wrong

- **Show something false or rude** where the theme shows its data. It is text there, never HTML, and links are checked.
- **Lose its own data**, by saving nonsense. The version from before is kept.
- **Be slow or never end.** It is stopped, by the same limits as connectors.

It can't read drafts, tokens, visitors' addresses or another plugin's data, and it can't publish. A plugin that has `hosts` and `reads` could send
out what it reads, which is why `reads` only ever has what is public.

## Getting there

Each step can ship by itself.

1. **Counting.** `saved`, `posts` and `show`, with the goals still in their old tables. Both versions run on real goals and on odd ones, and
   what themes get has to be the same. This also shows how long it takes in Cloudflare's runtime.
2. **The admin.** `page` and `act`, and the parts that Ichor draws.
3. **Agents.** `tool`, with the confirming step.
4. **The move.** Goals become documents, with the same ids and addresses. The old tables stay for one release, so that going back is
   possible. The Blood code goes, and `connectors/` becomes `plugins/`.

It worked if the checks for goals pass without changes to what they expect, and no Blood file has the word goal in it, apart from the theme's list
of names.

**It won't be less code.** Around 790 lines of Blood become a few hundred of JavaScript, and what Ichor needs to run plugins is probably as much as was
saved. For goals alone this wouldn't be worth it. It is for the plugins after it, which get all this for nothing.

## Not in this

- **Projects.** They have public pages, webhooks, private ones that must never show, thousands of commits, and posts that point to them. This design has
  no answer for public pages or that much data yet. Goals first, and then we know which parts hold.
- **A look of its own on the site.** Themes decide how goals look, as now. A plugin that nobody's theme knows needs a way to be placed on a page, which
  is for the first one that has this problem.
- **Installing plugins from others.** Everything here is made for it, but the page, the catalog and the updates are a step of their own.
