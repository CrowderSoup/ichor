# Strava as a plugin

A design. Nothing of it is built yet. [Plugins](plugins.md) and [Projects as a plugin](projects.md) say how a plugin works, and all of that holds here: a plugin answers
questions, Ichor does everything.

Strava is the last collector that is written in Blood, about 580 lines in `app/collect/strava.blood`, with its own two pages and a webhook of its own kind.
Moving it needs four new things. None of them is only for Strava.

## 1. An activity is Ichor's, not Strava's

The `activities` table has the distance, time and climb of each run. Themes read it for the weeks in the stream and for totals, and goals count it. All of
that has to go on when Strava is off. So the table stays in Ichor, and a plugin can say that a post is an activity:

```js
return { posts: [{
  id: "1234567", kind: "activity", title: "Morning Run", text: "Ran 5.2 mi in 42:11 (8:07/mi pace).", at, url,
  activity: { sport: "Run", began, distance: 8368.6, moving: 2531, climb: 95.1, more: { "x-average-speed": 3.3 } },
  track: { places: [[45.1, -122.1], …], heights: […], seconds: […] },
  pictures: [{ key, url, alt }],
}] };
```

Which activity it is on Strava moves from `strava_id` to where every collected post has it, `source` and `source_id`. Then something that reads Garmin, or a folder
of GPX files, can make activities too, and goals count them without knowing where they are from.

## 2. Where you live stays private, whatever the plugin does

Ichor makes the GPX file from `track`, and cuts 500 meters from both ends, as now. The plugin can't turn that off. A post that has where it began in its facts
is refused.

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
- **Off is off:** nothing is read, and the webhook and the `strava_recent` tool are gone. Your activities, maps and photos stay, and goals still count them.
- A text or title that you changed here stays yours, as now.

## What can go wrong when switching

- **Everything could be posted twice.** Activities from before Ichor were never written down as collected. The plugin would take them for new. So the switch first notes
  each one in `collected_posts` with the id it has on Strava. An empty fingerprint there means that it follows Strava, as those do now.
- **Photos could come twice** for the same reason. The ids of those that are here move along.
- **A long track may be too much for a plugin.** A ride of six hours has over 20,000 points. This is the first thing to measure. If it is too slow, the plugin only gives the address of the
  track, and Ichor reads it without the plugin.
- **The old webhook address** `/strava/webhook/` keeps working for one release.

## Getting there

1. **Measure** a long track in the plugin runtime, because it decides what `track` is.
2. **Ichor's side.** Activities by `source`, cutting and private ones, signing in with an own app, subscribed hooks, boxes to tick. The Blood version keeps running.
3. **The plugin**, in `plugins/strava/`. `dev/check_strava.py` has a made-up Strava, and what it expects of posts, tracks and photos doesn't change.
4. **The switch**, rehearsed on a copy of a real site: every page the same as before, and a second look at Strava finds nothing to post.

It worked if no Blood file has the word Strava in it, apart from what moves the data over, and goals give the same numbers with Strava off.

## Not in this

- **Sending anything to Strava.** Plugins only read.
- **More than one athlete.** Nothing here prevents it.
- **Choosing how much is cut from a track.** It stays 500 meters. It would be a setting of Ichor's own, not the plugin's.
