# Strava as a plugin

A design. Nothing of it is built yet. [Plugins](plugins.md) and [Projects as a plugin](projects.md) say how a plugin works, and all of that holds here: a plugin answers
questions, Ichor does everything.

Strava is the last collector that is written in Blood, about 580 lines in `app/collect/strava.blood`, with its own two pages and a webhook of its own kind.
Moving it needs four new things, and the first is the big one: what a post is. None of them is only for Strava.

## 1. A post has a core, and layers on top

An activity isn't a thing of its own. It is a post, with a few facts that a photo doesn't have. The same goes for an event, a check-in and a release. So a post is made of two parts.

**The core** is what every post has, and only Ichor decides what is in it: title, text, address, kind, when it was published, tags, files, what it is about, what it answers, and where it came
from. Lists, feeds, search, history and privacy only need the core.

**A layer** is a named set of facts on top. A post can have several, or none. There are two sorts:

| | Shared | A plugin's own |
|---|---|---|
| Such as | `activity`, `event`, `checkin`, `release` | `strava`: kudos, average speed, heart rate |
| Who says what is in it | Ichor | the plugin, in `plugin.json` |
| Who can fill it | you, an app, or any plugin that says so | only that plugin |
| Who can read it | themes, and plugins that ask for it | themes, and that plugin |
| When the plugin is off | stays | kept, but not shown |

Something belongs in a shared layer when it still means something without the plugin. A run has a distance, whoever measured it. Kudos only exist on Strava. That is
also how goals can count runs without knowing Strava, and how a Garmin plugin can come later.

Either sort is described with the types that plugins' tables have already:

```json
"layers": { "strava": { "kudos": "number", "average_speed": "number", "max_heartrate": "number" } },
"fills": ["activity"]
```

And a post says which it has:

```js
return { posts: [{
  id: "1234567", kind: "activity", title: "Morning Run", text: "Ran 5.2 mi in 42:11 (8:07/mi pace).", at, url,
  layers: { activity: { sport: "Run", began, ended, distance: 8368.6, moving: 2531, climb: 95.1 }, strava: { kudos: 4, average_speed: 3.3 } },
  track: { places: [[45.1, -122.1], …], heights: […], seconds: […] },
  pictures: [{ key, url, alt }],
}] };
```

Ichor checks each fact against its type, so a layer can't have HTML or a distance that is a word.

**One place for all of it.** Such facts are in four places now: `mf2` on the post, the `activities` table, `facts` of what a plugin collected, and `stored` for themes. Distance is in two of
them. They become one column, `posts.layers`, as JSON. It is part of what history keeps, so undo and older versions have it too. Adding up a year of activities reads that
column, with an index on when they began. `mf2` stays for what apps send that Ichor doesn't know.

Three rules:

- **A layer never changes the core.** A plugin can't use one to publish a post, or to make it public.
- **What you change stays yours**, one fact at a time. If you correct a distance, Strava no longer changes that distance, but still changes the rest.
- **Themes keep working.** `activity`, `stored`, `event_data`, `checkin_data` and `forge_release` keep their names there, and are filled from the layers.

Because the types are known, the writer can show fields for a layer by itself. Then you can write down a hike without Strava, with its distance, and goals count it.

## 2. Where you live stays private, whatever the plugin does

Ichor makes the GPX file from `track`, and cuts 500 meters from both ends, as now. The plugin can't turn that off. A layer has no type for a place, apart from
`checkin`, which `fills` has to name.

An activity that is private there has `private: true`. Ichor then posts it only if you picked it by hand, and takes a post down when its activity turns private. It isn't
up to the plugin to remember that.

**What this doesn't stop:** the plugin does see the whole track, and it writes the text of a post. One from someone else could put a place in that text. For
the one that comes with Ichor this is no problem. For installing others, the page that asks you has to say it: "can see where your activities begin".

## 3. Signing in with an app of your own

Mastodon lets a site sign itself up. With Strava you make an app there first, and its tokens end after a few hours. So `connect` learns two things:

```json
"connect": {
  "kind": "oauth", "server": "https://www.strava.com", "app": { "id": "client_id", "secret": "client_secret" },
  "authorize": "/oauth/authorize", "token": "/oauth/token", "revoke": "/oauth/deauthorize", "scopes": "activity:read_all", "renews": true
},
"settings": {
  "client_id": { "ask": "Client ID", "worker": "STRAVA_CLIENT_ID" },
  "client_secret": { "ask": "Client secret", "secret": true, "worker": "STRAVA_CLIENT_SECRET" }
}
```

You can fill those in on the page instead of deploying them. What is on the Worker keeps working and wins. Ichor renews the token by itself, and the plugin never sees it.

## 4. A webhook that isn't signed

GitHub signs what it sends. Strava doesn't. It checks once that the address is yours, and after that anyone who knows the address could send something. So Ichor makes an address with
a long random word in it that only Strava is told, which it does already, and that becomes a kind of hook:

```json
"hooks": [{ "name": "strava", "label": "Strava", "kind": "subscribed", "at": "/api/v3/push_subscriptions" }]
```

Ichor subscribes, answers the check, and unsubscribes. The plugin still can only read. What comes in is a hint and never the truth: `hook` answers with a job, and the job asks Strava
itself. An hourly look, `every: { "new": 60 }`, finds what the webhook missed.

## What you see

- **Connections → Strava** has the sign-in, the two fields, **Post new activities by themselves**, and whether Strava tells your site right away. It doesn't get a place in the menu.
- **Bring in older ones** is a page of the plugin. For that, a list on a plugin's page can have boxes to tick, with one button for all that are ticked.
- **Off is off:** nothing is read, and the webhook and the `strava_recent` tool are gone. Your activities, maps and photos stay, and goals still count them. Only kudos and
  the like aren't shown.
- A text or title that you changed here stays yours, as now.

## What can go wrong when switching

- **Everything could be posted twice.** Activities from before Ichor were never written down as collected. The plugin would take them for new. So the switch first notes
  each one in `collected_posts` with the id it has on Strava. An empty fingerprint there means that it follows Strava, as those do now.
- **Photos could come twice** for the same reason. The ids of those that are here move along.
- **Totals could change.** Activities that were written by hand have a type but no numbers in the table, and may have some in `mf2`. Those would start to count. The rehearsal lists each one first.
- **A long track may be too much for a plugin.** A ride of six hours has over 20,000 points. This is the first thing to measure. If it is too slow, the plugin only gives the address of the
  track, and Ichor reads it without the plugin.
- **The old webhook address** `/strava/webhook/` keeps working for one release.

## Getting there

1. **Measure** a long track in the plugin runtime, because it decides what `track` is.
2. **Layers.** `posts.layers`, the shared ones, and everything that is in the four places moved there. Releases and goals use it right away. This ships by itself, and no page may change.
3. **What Strava needs.** Cutting tracks, private ones, signing in with an own app, subscribed hooks, boxes to tick. The Blood version keeps running.
4. **The plugin**, in `plugins/strava/`. `dev/check_strava.py` has a made-up Strava, and what it expects of posts, tracks and photos doesn't change.
5. **The switch**, rehearsed on a copy of a real site: every page the same as before, and a second look at Strava finds nothing to post.

It worked if no Blood file has the word Strava in it, apart from what moves the data over, and goals give the same numbers with Strava off.

## Not in this

- **Sending anything to Strava.** Plugins only read.
- **More than one athlete.** Nothing here prevents it.
- **New kinds of posts from plugins.** A plugin adds facts to the kinds that are there. A kind of its own also needs a way for themes to show it.
- **Choosing how much is cut from a track.** It stays 500 meters. It would be a setting of Ichor's own, not the plugin's.
