# Reader, inbox and numbers

You will be able to follow other blogs, read a daily edition, keep posts, reply from the reader, use the admin offline, moderate comments and webmentions, and understand Numbers. The reader and inbox are private to your admin.

## Before you start

- Sign in at `https://<your-domain>/admin/`. Replace `<your-domain>` with your site's address. See [quickstart.md](quickstart.md) for a local site and [deploy.md](deploy.md) for Cloudflare.
- Following blogs needs no accounts elsewhere. You paste a site's address; Ichor looks for its feed (RSS, Atom or JSON Feed) or reads the page if it marks up its posts.
- Comments need all three keys: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` and `AKISMET_API_KEY`. See [connections.md](connections.md).
- Replies from Mastodon and Bluesky need those accounts connected under **Connections**. **You, not your agent:** connecting them needs your sign-in and approval in your browser. See [connections.md](connections.md).
- Webmentions are notes other sites send when they link to your posts. Receiving needs no account. Sending is off until you turn it on under **Connections** → **Webmentions**.

## Follow blogs and get a daily edition

Open **Reader** in the sidebar. Its tabs are **Edition**, **Kept** and **Following**.

With nobody followed, the Reader opens on a first-time page. If you have liked, reposted or replied to sites before, it says **Start with people you know** and lists sites you answered most, ticking those you answered at least three times. Otherwise it says **Read people's sites here**. Both have **Or bring your own** with the same address field and import link.

1. Type a site address such as `https://example.com/` (or its feed address) in **Paste a site's address** and click **Follow**.
2. On the first-time page, untick anyone you don't want and click **Follow <count>**. Nobody is told, and the note says the first edition is ready in a minute or two.
3. If the site offers more than one feed, the message says which was picked; choose another under **Following** later.
4. If a site has no feed but marks up posts as h-entry, Ichor reads the page and says "It has no feed, so its page is read instead." Otherwise it says "Couldn't follow <host>: it has no feed, and its page doesn't mark up its posts."
5. If you already follow it you get "You already follow <name>." An unusable address gives "That isn't the address of a site."

Ichor checks followed sites about once an hour, more slowly after failures (up to once a day). Posts are kept 90 days unless kept, and up to the newest 50 per feed are considered.

### Following

**Reader** → **Following** (`/admin/reader/following/`) is headed **Following <number>** and "Nobody is told, and nobody can see this list." Each site is in one group:

- **Up front**: "First in every part of the edition."
- **In the edition**: "Everything they post, after the people up front."
- **In passing**: "One line per post, at the end." Good for frequent posters.
- **Paused**: "Still on your list, but left out."

A row shows the face or initial, name, host and posting pace ("about 3 a week", "last posted Mar 2"), or "looking…" while waiting, "nothing yet", or "nothing new in 90 days". A page read directly adds ", read from the page itself". After three failed tries you see "Not answering: <reason>".

Click a site's name to open its details: **Rename** with a name and **Rename**; a feed selector labelled **Which of <name>'s feeds** when there are several; **Recent posts** (`/admin/reader/from/<id>/`); **Open the site ↗**; **Stop following** ("You don't follow <name> any more. What you kept stays."); and **Where <name> goes** to change group. Stop following has Undo. In the reader's **⋯** menu, **See less of <first>** moves someone down one group (**Up front** → **In the edition**, otherwise to **In passing**) without unfollowing.

### Set when editions come out

On **Following**, the form reads **A new edition**, with day choices **every day**, **on weekdays** and **on Sundays**, and **at** a time in your site's time zone. New sites start **every day** at **6:00 AM**. Changing it says "The next edition is out on <day> at <time>."

An edition is everything that arrived between the previous scheduled time and this one. Once out it does not change. There is no unread count; nothing is marked read until you open the newest edition.

### Reading an edition

**Reader** → **Edition** (`/admin/reader/`) is headed by the day, for example **Monday**, with a line like "12 posts from 5 people, about 18 minutes." While first fetches run it says "<n> sites still to come. This page fills itself in." and reloads after a few seconds when you are near the top and not typing or reading. Older editions are at `/admin/reader/<YYYY-MM-DD>/`; arrows beside the day go to the previous and next scheduled days. Editions are kept 90 days; only scheduled days have one.

An edition has up to three parts: **Long reads** (the first with a wide picture is larger; **Read, <n> min** opens it and becomes **Fold it up**), **Short notes** grouped by person (after four from one person, the first three show with **<n> more from <first>**; long notes have **Read the rest, <n> min**) and **In passing** (one line each). Reading time uses 230 words a minute. Beside the edition, **In this edition** links to each part. Broken pictures become initials or disappear.

Long reads and notes have a time link opening the original, a heart to like, a reply button and a **⋯** menu with **Keep for later**, **Repost**, **Bookmark**, **Write a post about it**, **See less of <first>** and **Open on <host> ↗**. In-passing lines link to the original and have the heart and menu but no reply.

Keys work when not typing in a field: `J` and `K` move between posts, `O` opens or folds a long read or opens the original for a note, `L` likes, `R` replies to a note or long read, and `S` keeps. The footer says **That's <Day>.** or **A day off.**, tallies likes and replies, shows when the next edition is out, and has **Write something** and **Read what you kept (<n>)**.

### Welcome back

After four or more days since you last read the newest edition, **Welcome back** says "You last read on <date>. <n> posts from <m> people came out since. You don't have to read them." It offers **Start with the newest edition**. **If you read a few things** picks up to eight long reads from different sites with **Keep**; **What everyone's been up to** counts what each person wrote and links **Catch up** to their latest 100 posts since you last read. Opening the newest edition updates the read date; saving ahead for offline does not.

### Keeping posts

Press `S`, use **Keep for later** ("Only you see it"), or **Keep** on Welcome back. The **Kept** tab (`/admin/reader/kept/`) says "Only you can see these. They stay until you take them out." Click a title to expand the text; **original ↗** opens the source; **Take out** removes it. It lists your 300 most recently kept posts. Kept posts survive unfollowing and the 90-day cleanup. Their pictures still load from the other site, so they can disappear.

### Like, reply, repost and bookmark

These create ordinary public posts on your site straight away:

- The heart (or `L`) creates a **Like** post for that URL, with text such as "Liked <title>".
- **Repost** and **Bookmark** create those kinds for the URL.
- The reply button (or `R`) opens a reply box: type, then **Reply** or `Ctrl+Enter` / `Cmd+Enter`. **Full editor** opens the writer with Reply, the URL and your text. Selecting text inside a post body shows **Quote in a reply** for up to 600 characters, quoting with `>` lines.
- Use the menu item again to take back a repost or bookmark; click the heart again to take back a like. Taking back moves that post to the trash. Liking the same URL again brings the earlier post back if it still exists. Replies with the same URL and words are treated as one, so retries do not duplicate.

These kinds are **Stream only** by default, so they live at `/blog/post/<slug>/` and in the full stream rather than the main feed; change that under **Site** → **What shows where**. With webmention sending on, a reply box says "Goes on your site, and <first> is told if their site listens"; otherwise "<first> isn't told while webmentions are off". Actions show a notice with **Undo** where possible. A sent reply shows as "You replied"; a queued one says "Your reply, waiting to go out".

## OPML in and out

OPML is an XML list of feeds that other readers import and export.

- **Export yours**: on **Following**, once you follow at least one site, **Export yours** downloads `following.opml` with outlines for the groups (**Up front**, **In the edition**, **In passing**, **Paused**). Stopped sites are left out.
- **Import**: click **Import a list from another reader**, or **Or bring your own**, and choose an `.opml` or `.xml` file. It uploads at once, with no preview, up to 500 feeds. Sites inside an outline named after one of the four groups go into that group; others go into **In the edition**. The notice says "Following <n> more sites. Their posts are on the way." or "You already follow everyone on it." Other messages: "Choose an OPML file. Other readers call it an export." or "There are no feeds in that file." Imported feeds are looked up in the background; problems show on **Following**.

## Outbox and offline

The admin installs as an app and works offline for reading and writing. A service worker saves pages for `/admin/`.

When you open the admin online it saves the newest edition, reader pages you open (keeping the newest 7 dated editions on the device), **Kept**, **On this device**, and the blank new post and page editors, plus their styles and scripts. It saves up to 200 pictures from those reader pages, skipping when the browser asks to save data. Saved copies refresh when you open the admin again online (at most every 30 minutes) and, where allowed, about every 6 hours in the background. Saving ahead does not mark an edition read or trigger **Welcome back**. Older saved editions beyond 7 are removed.

When the site is slow or unreachable, a saved page opens after up to 5 seconds with "This page was saved <time>." and **Get the newest** when online. An unsaved admin page falls back to **On this device** if saved, otherwise "You're offline. Nothing is saved on this device yet." A signed-out login page is not served offline.

Open **On this device** (`/admin/offline/`) or click **See what** in the banner. The banner reports "You're offline.", the saved time, "<n> things go out when your site can be reached." or "<n> didn't go through." The page has:

- **Not sent yet**: queued actions and drafts with what it is (**Like**, **Keep**, **Reply**, **Repost**, **Bookmark**, **See less of them**, **Draft**, **Changes**), the post title, reply text, and "Since <time>" or the stuck reason. **Cancel** drops an action; **Throw away** drops a draft after confirmation; **Open** opens a draft; **Try again** retries a stuck item.
- **To read**: saved editions and **What you kept** with save times; empty text "Nothing yet. The newest edition is saved a moment after you open the admin."
- "Write something. It's saved here, and becomes a draft on your site later." with **Write**.

Queued items wait in this browser's IndexedDB until sent. They send when the browser goes online (after about a second), when you return to the tab, when another admin page opens, or with background sync where supported. A 401 stops sending with "Sign in to send <n> things." and a **Sign in** link; items are not marked stuck. A server error retries later. A 4xx refusal marks that item stuck with the server's reason.

- Reader likes, keeps, reposts, bookmarks and replies queue offline. Doing the opposite to a waiting item cancels it ("Cancelled. It hadn't gone out."). Reply text stays in the box until sent.
- The writer keeps a new unpublished post or changes to a draft or scheduled post on the device. A new draft gets a `?draft=` address and becomes a draft when it reaches the site. Changes to a public post wait for you to save them ("This is public as soon as it's saved, so it waits for you to do that."); next time you open it, a notice offers **Use them** or **Throw them away**.
- Sharing a photo or link from another app to the installed admin opens the writer as a Photo, Bookmark or Note post; photos wait in the browser cache until the writer uploads them.
- Logging out clears this device: session cookie, saved pages, cached pictures and unsent items. With items waiting it warns "<n> things you did without a connection haven't gone out. Logging out throws that away."

## Inbox

Open **Inbox** in the sidebar (`/admin/inbox/`): "People talking to you. Nobody shows up on your site until you, or the spam check, say so." The sidebar and tab bar badge shows how many wait. **Today** shows up to four pending messages under **Needs you** with **Approve** and **Open**.

The list mixes three kinds of message:

- **Comments** on your posts, when comments are enabled and all three keys are set. They always wait for approval unless Akismet marks them spam.
- **Replies from Mastodon and Bluesky** to your posts on those networks, from connected accounts. Likes and reposts from there are **Reactions** and show automatically, not in the message list.
- **Incoming webmentions**: another site saying it linked to, replied to, liked, reposted or bookmarked your post, or linked to a page. Outgoing webmentions are under **Connections** → **Webmentions**.

Tabs are **To review** (pending), **On the site** (approved comments and social replies, accepted webmentions), **Kept off** (rejected) and **Spam**. Search filters the current tab by person, email, message text, source or post title. There are 40 messages per page; an empty **To review** says **All caught up.** and "Go write something."

### Moderate a message

1. Open a tab and click a message. The panel shows the person, type pill (**comment**, **Mastodon reply**, **Bluesky reply**, **webmention**), post, time, comment email and source link.
2. Read the text and the note below: spam-check result and whether this person commented or was approved before; for a webmention, any check error.
3. For a pending comment, optionally type a reply: "Reply if you like. It goes out when you approve." Its note says "Your reply shows under the post, as a comment from you." For a pending webmention the note says "Your reply is posted on your site, and theirs is told about it." Social replies have no reply box; answer on the network.
4. Click an action:
   - **Approve** (pending) or **Not spam, show it** (spam) puts it on your site, with "On your site now." A comment reply is added as an approved comment from you; a webmention reply becomes a new Reply post pointing at the source, and the source is told if sending is on.
   - **Not this one** (pending) or **Take it off the site** (approved) keeps it off or removes it: "Kept off your site."
   - **Spam** marks it and reports it to Akismet when configured: "Marked as spam."
   - **Delete** appears on rejected and spam comments or social replies; it hides the message from all tabs with "Deleted." and a temporary **Undo**. Delete webmentions under **Connections** → **Webmentions** after keeping them off.
5. **Undo** in the notice restores the previous status where available. If you included a reply with an approval, there is no Undo because a reply may already have reached the other site.

Keys on the list: `J` and `K` move, `A` approves the open message and `S` marks it spam.

When you approve a message Akismet is set to handle, Ichor reports ham; marking spam reports spam. If that call fails, the status still changes and the notice adds "The spam filter couldn't be told."

### Comments

Turn comments on under **Site** → **Comments** with **Let people comment** ("You approve each one first.") and click **Save**. Comments need all three keys; see [connections.md](connections.md). Until all are set, the post says "Comments are enabled but spam protection keys are missing." and submission is refused.

A public post offers **Name**, **Email (optional)**, **Website (optional)** and **Comment**, plus a Cloudflare Turnstile check. Name and comment are required; comment is limited to 60,000 characters; email must be valid if given and is never shown publicly; website without a scheme becomes `http://`. After Turnstile, Akismet checks the text:

- `true` stores the comment in **Spam** at once.
- A 200 answer that is neither `true` nor `false` (such as a wrong key) stores it as pending with "The spam check couldn't be asked."
- Akismet not answering 200 rejects the comment with "Unable to verify comment content right now. Please try again later."
- Otherwise it waits in **To review**; Ichor never approves a comment on its own. The visitor sees "Thanks! Your comment is awaiting moderation." and returns to `/blog/post/<slug>/#comments`.

Approved comments show under the post as plain text (not Markdown) with name, website if given and date. Email and IP are kept for moderation and spam checking.

### Replies and reactions from Mastodon and Bluesky

Under **Site** → **Comments**, **Show replies from Mastodon and Bluesky** is on by default. Its note says "Only when the spam check is sure. The rest wait in your inbox. Turned off, they all wait."

With `AKISMET_API_KEY` set, a reply Akismet calls ham is approved automatically when the setting is on and waits in **To review** when off. A reply called spam goes to **Spam**. If Akismet is unreachable, returns an error, or no key is set, the reply waits. Replies from your own account are approved automatically. Connect the services under **Connections** to receive them.

Likes and reposts from those networks are never moderated. The **Reactions** card at the top of **On the site** (with no search) lists up to eight posts, each with its like and repost counts, networks and a **View** link. Under the post, **From other networks** shows them with links to copies there.

### Incoming webmentions

A webmention tells another site that one of its pages links to one of yours. Visitors can send one by signing in with their own site on a post page; other sites post to `/webmention` with a `source` and `target`.

1. An incoming mention is stored pending. The target must be a public post at `/blog/post/<slug>/` or a page at `/page/<slug>/`; the source must be a web address.
2. In the background Ichor fetches the source. It must answer 200, be HTML and contain a link to the target. A source that is gone (410), refuses fetching, is not HTML or lacks the link becomes **Kept off** with the reason. A site that fails or times out is retried a few times, then waits in **To review** with the error shown.
3. When it checks out, it waits in **To review**. **Approve** says "On your site now." and shows it under the post as a webmention (reply, like, repost, bookmark or mention). Rejecting keeps it off; either can be changed later.
4. With a reply typed before approving, a new Reply post is published here pointing at the source; if webmention sending is on, the source is told.

In the Inbox a webmention shows the source host as sender and "Their page replied to your post." or liked, shared, bookmarked or linked to it; **Read it on their site** opens the source. Turn outgoing sending on under **Connections** → **Webmentions** with **Tell sites when you link to them**. While off, nothing is sent and posts published meanwhile are not announced later.

## Numbers

Open **Numbers** (`/admin/numbers/`): "How much your site is read, without the bots it knows about." Range chips are **7 days** (when retention allows), **30 days** (when retention allows) and the longest range, labelled **Year** even when retention is shorter than a year. A new site keeps 90 days, so it shows **7 days**, **30 days** and **Year**, with **30 days** selected first. **Year** means your **Keep visits for (days)** setting, capped at 365 (365 if set to 0 or above 365). Numbers never shows more than 365 days. With retention under 30 days it opens on the longest range; below 8 days that is the only chip.

The report shows total page views and a change pill against the same number of earlier days when those are kept ("up <n>%", "down <n>%" or "no change"); a bar per day, or per week when over 60 days; and a callout for a standout day with 20 or more views, its count and most-read page. Lists show:

- **What they read**: top six pages, titled when found (Home, All posts, post, page or project) or the address.
- **How they found it**: top six sources. No referrer is **Directly**; search engines group as **Search**; known sites like X, Bluesky, Hacker News, Reddit, Facebook, Instagram, LinkedIn and GitHub get names; others use the host. Links from your own site are omitted.
- **Where they are**: top six countries from Cloudflare's two-letter code, expanded by your browser.
- A **Bots** card with a **Look →** link and how many visits in the range were filtered out.

### What is counted

Visits are noted in the background after most public responses, never slowing a page. The admin, analytics, MCP, Strava webhook, collect, static, media, theme files, health check and Cloudflare paths are not noted. Preview pages, theme or post preview links, are marked uncounted.

The report counts only recorded visits that are successful page views (status 200, or old rows with no status), not classed as bots, and not on machine paths. It leaves out `/admin`, `/analytics`, `/mcp`, `/strava/webhook`, `/collect`, `/static`, `/media`, `/theme-files`, `/healthz`, `/cdn-cgi`, feeds (`/blog/feed...`), tag endpoints (`/blog/tags/*`), IndieAuth, Micropub, Microsub and Webmention endpoints, `/.well-known`, `robots.txt`, `sitemap`, `favicon`, `llms.txt`, Mastodon and Strava callbacks, other webhooks, and comment and delete form endpoints. Redirects are not visits; the page they lead to is.

Reloads count again, and feed fetches do not add page views. **Today** separately counts distinct visitors today using the same visitor code and excluding bots; it counts people, not views. A 404 is recorded too and helps the missing-page hints below.

### Privacy and retention

There is no analytics cookie and no tracking script. For a visit Ichor stores the path, referrer, user agent name (in an `agents` table, cut to 512 characters), two-letter country code when present, status, time, and a `visitor` code equal to the first 16 hex characters of a SHA-256 hash of `visitor:<site secret>:<IP address>`. The raw IP is not stored in visits; the code lets Today count one person once. Nothing sends visitor data to another site for analytics. Comments are separate and send IP, browser name and referrer to Turnstile and Akismet as above.

Set **Site** → **Advanced** → **How long to keep visits, robots.txt, and parts of this admin** → **Keep visits for (days)**. Default is 90; "Older ones are deleted. 0 keeps them all." It takes a whole number up to 100000, or 0. Old visits are deleted a few thousand at a time in the background, so shorter retention also shortens comparisons and ranges.

### Bots

Open **Numbers** → **Bots** (`/admin/numbers/bots/`): "This only changes your numbers. It never keeps anyone off your site." Bot filtering is off until it is turned on under **Numbers** → **Bots**; until then visits count as people unless you mark the user agent **Never record**.

1. Tick **Filter out what matches**. The **Regular expression** box starts with a built-in pattern for common bots, crawlers, feed readers, command-line tools, headless browsers and several AI crawlers; you can edit it. An invalid pattern says "That isn't a regular expression this site can use: <reason>."; an empty pattern with the box ticked says "Say what to look for, or turn the filter off."
2. To test, paste an agent into **Try it on** and click **Try**; a pill says **a bot** or **not a bot**.
3. Click **Save**. "Saved. It applies to visits from now on." Existing visits keep their label.

The rule matches the agent name cut to 512 characters unless the agent is marked always counted. Chips are **filtered out** (currently bots), **counted as people**, **never recorded** and **always counted**. The first two show agents with visit counts for the last 30 days; the last two show names only. Search filters by name. Tick rows or the select-all box, then:

- **filtered out**: **Count them** makes them always counted and marks earlier visits as people; **Never record** stops recording them and deletes their earlier visits after confirming "Stop recording these? Their visits so far are deleted, and that can't be undone."
- **counted as people**: **Never record** does the same.
- **never recorded**: **Record again** returns them to the rule; deleted visits do not return. **Download the whole list** downloads `ignored-user-agents.txt`, one per line.
- **always counted**: **Let the rule decide** removes the mark and checks earlier visits against the current rule, marking matches bots.

No visits from an ignored agent are recorded; the name stays on the never-recorded list.

### Where else visits are used

- **Site** → **Redirects** shows **Asked for, not found** from 404 visits in the last 30 days with at least two different visitors, with a suggested target and redirect link. **Site** → **Advanced** summarises it as "Pages people asked for and didn't find, most wanted first." or "Nobody asked for a page that isn't there this month."
- **Connections** → **Problems** lists pages that returned 500 or above in the last day.

## If something goes wrong

| Symptom | Cause | Fix |
| --- | --- | --- |
| Follow says "Couldn't follow <host>: it has no feed..." or not a site. | Wrong address, or no feed and no marked-up posts. | Check the address opens; try its feed address. If it has neither, Ichor cannot read it. |
| Following shows "Not answering: ..." | The site or feed failed several times. | Check the site is up; stop following and follow its new address. |
| A new site's first edition is empty, or says "Nobody you follow posted." | The day's edition time passed before the first fetch; arrivals wait for the next edition. | Wait for the next edition time on Following. Check the feed has posts. |
| Edition says "<n> sites still to come." for long. | First fetch unfinished or background work stopped. | Wait and reload; check **Connections** for a problem and **Following** for "Not answering". |
| An old edition address is not found. | Unscheduled day, older than 90 days, or future. | Use the arrows or the schedule. |
| A reader action says "Saved here. It goes out when your site can be reached." | Offline or site did not answer. | It is in **On this device**; reconnect or return to the tab, or **Cancel** it. |
| Notice says "Sign in to send <n> things." | Sign-in expired (401). | Sign in again from the link, then open **On this device** or reconnect. Items are not lost. |
| Banner says "<n> didn't go through." | The site refused an action (4xx). | Open **On this device**, read the reason, fix it, then **Try again** or **Cancel**. |
| An offline page is missing. | Only saved pages exist, and only after opening the admin online once. | Open online and visit the page; check the browser allows service workers and storage. |
| Logging out lost saved pages or waiting actions. | Logging out clears this device. | Send pending items before logging out. |
| Post says "Comments are enabled but spam protection keys are missing." | Comments are on but one of the three keys is missing. | Set `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` and `AKISMET_API_KEY` as in [connections.md](connections.md), or turn comments off. |
| Comments are on and keyed but none arrive. | Turnstile refused, Akismet failed (not saved), or spam sorted directly into **Spam**. | Check **Spam** and **Kept off**; check the message shown on the post. |
| A genuine comment is in **Spam**. | Akismet called it spam. | Open it, click **Not spam, show it**, add a reply if wanted. |
| Notice after moderating says "The spam filter couldn't be told." | Status changed but Akismet did not answer. | Check `AKISMET_API_KEY`. The status change stands. |
| Social replies never show automatically. | No account connected, missing Akismet key, setting off, or judged spam. | Check **Connections** and **Site** → **Comments**. Without a key all wait in **To review**. |
| A webmention waits with an error, or is kept off with "Source does not link to target". | Source did not answer after retries, or has no link to your page. | Open the source; approve if trusted, otherwise **Not this one**. A missing link means your site is fine. |
| Numbers shows unexpected traffic. | Bot filtering is off until turned on under **Numbers** → **Bots**, or the rule was saved after those visits. | Turn on **Filter out what matches** and **Save**. Use **Never record** to delete an agent's earlier visits. |
| A Bots pattern will not save. | Empty pattern while on, or invalid regular expression. | Enter a valid expression or restore the built-in pattern; test with **Try**. |
| Numbers shows fewer views than expected, or zero for a feed. | Only successful, non-bot page views on real paths inside retention count; previews, feeds, tag endpoints and assets are excluded. | Compare with a normal page view in a private window; check retention and the Bots page. |
| Old dates vanished from Numbers. | **Keep visits for (days)** is shorter than those dates. | Increase the number under **Site** → **Advanced** and **Save**. Deleted visits cannot be recovered. |
| A public project has no page, or goals do not show. | The theme lacks templates for them; the built-in theme has none. | Use a theme that includes them ([themes.md](themes.md)); projects and goals still work in the admin. |

## Next

- [Connections](connections.md): connect Mastodon, Bluesky and Strava, set up comment keys and outgoing webmentions.
- [Writing posts and pages](writing.md): post kinds, pages, projects, goals and placement.
- [Themes](themes.md): add project pages, goal lists and other templates the built-in theme leaves out.
- [Configuration](configuration.md): settings, secrets and other site options.
