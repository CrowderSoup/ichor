# Writing posts and pages

You will be able to publish each kind of post, add photos and GPX tracks, undo changes, use the trash, and set up pages, projects and goals. Everything here is in your admin, so sign in first.

## Before you start

- Sign in at `https://<your-domain>/admin/`. Replace `<your-domain>` with your site's address, such as `example.com`. For a local site see [quickstart.md](quickstart.md); for Cloudflare see [deploy.md](deploy.md).
- The sidebar lists **Today**, **Inbox**, **Reader**, **Content**, **Projects**, **Goals**, **Connections** and **Site**. **Projects** appears once you have one, and it and **Goals** after you turn them on under **Site** → **Sections**. No terminal is needed.

## Choose a kind of post

Click **Write** in the sidebar, or press `C` when not typing in a field. This opens `/admin/posts/new/`; a blank post starts as a **Note**.

The top has **Note**, **Article**, **Photo** and a **More…** menu: **Respond** (Reply, Like, Repost, RSVP), **Places & events** (Check-in, Activity, Event), **Save** (Bookmark), and **Projects** (Release, Digest). Projects appears once you have a project, or when editing a Release or Digest.

| Kind | Use it for | Needs to publish or schedule | Default place |
| --- | --- | --- | --- |
| Article | A titled story in Markdown. | Content. | Main feed |
| Note | A short update. | Content. | Main feed |
| Photo | Pictures with optional caption. | A caption or a photo. | Main feed |
| Activity | A workout with a map. | Activity type and GPX track, unless already published without one. | Stream only |
| Like, Repost, Reply | A response to a URL. | The target URL. Content is optional, though replies usually need words. | Stream only |
| Event | An event with a start time. | **Starts**. | Stream only |
| RSVP | Your answer to an event. | Event URL and Yes, No, Maybe or Interested. | Stream only |
| Check-in | A place you are at. | Latitude and longitude. | Stream only |
| Bookmark | A link you are saving. | The URL. | Stream only |
| Release | Notes for a project version, usually from a repo tag. | Content. | Main feed |
| Digest | A weekly project summary, usually automatic. | Content. | Stream only |

**More…** asks for extras. Like, Repost, Reply, RSVP and Bookmark ask for the target URL ("What do you like?", "What are you sharing?", "What are you replying to?", "Which event?", "What are you saving?") and optional content. Event adds **Starts** (required), **Ends, if you know**, **Where** and **Its own page, if it has one**. RSVP adds Yes, No, Maybe or Interested. Check-in adds **Where are you?**, latitude and longitude, **Use my location**, a map and earlier places within 5 km. Activity adds what you did and the GPX file. Photo, Activity and Check-in show Photos; elsewhere put pictures [in the text](#pictures-in-the-text). An empty **Title** gets a made-up one.

### Where each kind appears

By default **Article**, **Note**, **Photo** and **Release** are **Main feed**. **Activity**, **Like**, **Repost**, **Reply**, **Event**, **RSVP**, **Check-in**, **Bookmark** and **Digest** are **Stream only**. None are **Hidden**. **Goes to** shows the current place.

To change a kind, open **Site** → **What shows where**, pick **Main feed**, **Stream only** or **Hidden**, and click **Save**. The page explains: "The main feed is your homepage, stream and RSS. “Stream only” shows when someone asks for everything. Hidden posts still have their own address." `/blog/feed/` and `/stream/` use main-feed kinds by default; `?all=1` asks for every non-hidden kind. A hidden post keeps its `/blog/post/<slug>/` address and sitemap entry. A Release or Digest linked to a private project stays off the site until the project is public.

The built-in theme shows no stream, writing, now, about, projects or goals pages; those need a theme that has them ([themes.md](themes.md)).

## Write, save, schedule and publish

The writer has kind controls and status at the top, title, toolbar and body in the middle, and a tray with **Goes to**, **Project**, **Tags**, **Address** and **History and more**. **Move to the trash** or **Delete it for good** is at the bottom.

### Autosave, drafts and address

A post nobody can see yet saves itself while you type. After about one and a half seconds idle the status reads **Saving…**, then **Saved just now**. This covers new, draft and scheduled posts; an empty new post waits until you add something. The first autosave makes it a draft at `/admin/posts/<slug>/`.

Drafts may be incomplete. **Publish** and **Schedule it** check required fields and list anything missing at the top. A published post does not autosave: the status says **Not saved yet**; click **Save changes** (or `Ctrl+S` / `Cmd+S`). A live post refuses autosave with "People can see this, so it saves when you say so." A scheduled post autosaves and keeps its schedule. Without a connection it says **Not saved** and tries again; keep the page open until it says it is saved.

**Address** is the last part of `/blog/post/<address>/`. It follows the title until you edit it; clear it and it follows the title again. A public post says "Changing it breaks links people already have." Use letters, numbers, underscores and hyphens, up to 255 characters. A clash gives "Another post has that address." An empty address is made from the title, or the kind and a timestamp.

### Publish, schedule, preview and take back

- **Publish** makes the post public now. The notice says "Published to the main feed.", "Published. It's in the stream, not the main feed." or "Published. Only people with the link will find it." Status becomes **Published** and **View** appears.
- **Schedule** (or **Change time**) opens **When should it go out?**. Pick a future **Date and time** in the site's time zone and click **Schedule it**. Status becomes **Goes out <date and time>**, with **Change time** and **Publish now**; it goes out then automatically.
- **History and more** → **Take it off the site and make it a draft** removes a public post (scheduled: **Don't send it, make it a draft**). It returns to draft and history stays.
- A draft or scheduled post has **Private link, works for 7 days** under **History and more**. **Preview** saves first and opens it. Anyone with the link can read that post; it is `noindex` and not cached. Reopening the writer gives a fresh link once it expires. Public and trashed posts have no preview link.

The tray's **Project** links the post to a project; articles can show on its public page, and a private project's link is hidden while the post stays public. With a project chosen, **Commits you can pull in as notes** offers the last 7 days' commits (or latest): click **＋** or **Add all of them** to append Markdown list items; noise commits are left out.

## Markdown

What you write is Markdown, plain text with formatting marks, and the editor shows it as it will read. Marks such as `**` appear only where your cursor is. **Markdown**, at the right of the toolbar, shows the source as it is; your browser remembers the choice.

The toolbar stays in reach while you scroll, and sits above the keyboard on a phone. It acts where the cursor is.

| To get | Do this |
| --- | --- |
| Anything | Type `/` on an empty line, or click **+** beside it, and pick: Image, Heading, List, Quote, Code, Table, Divider, Link. |
| Bold, italic, code | `Ctrl+B`, `Ctrl+I`, `Ctrl+E`, or the buttons that appear at a selection. |
| A link | `Ctrl+K`, then paste an address or type part of the name of something on your site. Pasting an address on selected words works too. With the cursor in a link, a card opens, changes or removes it; `Ctrl` and a click follow it. |
| Headings | `Ctrl+Alt+2` and `Ctrl+Alt+3`. |
| Lists, quotes | `Ctrl+Shift+7` (numbers), `Ctrl+Shift+8` (bullets), `Ctrl+Shift+9` (quote). `Tab` and `Shift+Tab` move an item in and out, and Enter on an empty one ends the list. |
| A line break in a paragraph | `Shift+Enter`. |
| Find and replace | `Ctrl+F`. |

On a Mac, use `Cmd` for `Ctrl`. Enter in the title moves to the text.

**Tables** are filled in where they stand: `Tab` goes to the next cell and adds a row at the end, and Enter on an empty last row leaves the table. Its buttons add, align and remove rows and columns.

**Pasting** from a website, Google Docs or Word keeps headings, lists, links, bold, italic, code and tables, as Markdown. `Ctrl+Shift+V` pastes only the words.

CommonMark Markdown covers paragraphs, headings, bold, italic, inline and fenced code, bullet and numbered lists, quotes, links, images, rules and tables: `| Name | Value |` above `| --- | --- |` above `| One | 1 |`. Raw HTML passes through because this is your own site, including a `<div>`, `<details>` or `<table>` block that starts a line. Do not paste untrusted HTML. Headings get IDs for in-page links. Comments and other people's text are plain text.

## Tags

In the tray, type a tag and press `Enter` or `,` to make a chip. Backspace in an empty field removes the last chip; click one to remove it. Tags are lowercased and cleaned; duplicates and empty values drop. Matching existing tags are suggested as you type. **Suggest tags** offers existing tags found in the title and body, adding your most-used tags up to 10. Tags link to `/blog/tag/<tag>/`; pages have no tags, and goals can count posts by tag.

## Photos, alt text and uploads

In **Photo**, **Activity** and **Check-in**, the Photos box says "Drop photos here" and "or paste them, or choose files". Cards have **Describe it** (alt text, up to 255 characters), **Caption, if you like** (up to 2000), **← Earlier**, **Later →**, **Remove**. 

### Pictures in the text

Everywhere else, pictures go in the text. Paste one, drop it (a line shows where it will go), or use **Image** or `/`. It shows at the cursor right away, and the cursor waits under it, next to **Alt**, for what is on it; you can describe it while it uploads. Enter goes to the next picture without a description, or on to a new paragraph.

Click a picture, or reach it with the arrow keys, to pick it: Backspace removes it, Enter writes below it. Drag it to move it. **Replace** keeps the description. **1 to describe** in the toolbar counts pictures without a description, and goes to the next one.

One that doesn't arrive says so and offers **Try again**; a post isn't published or saved by you until it arrived or is removed. In the source a picture is `![description](/media/...)`. Pages have their Photos box as well, for galleries.

### What is accepted

Pictures: JPEG, PNG, GIF, WebP, AVIF, HEIC, up to 40 MB each. **Content** → **Media** also takes MP4, WebM, MOV, M4V video and PDF, TXT, CSV, ZIP, GPX, EPUB, MP3, M4A, OGG, WAV documents; up to 5 GB each. Others get "<name> isn't a kind of file that can go here." If one of several is refused, the others are kept. Logos: 1 MB. Choosing files needs JavaScript.

Files go straight from your device to storage, and each shows how far it is. A form that you send meanwhile waits for them. A film is then prepared in the background, which takes a minute or so: until then Media says "<name> is being prepared."

Before a photo or video gets its address, Ichor removes location: GPS and place fields in image metadata (including XMP and IPTC city, state, country) and, in videos, coordinate text, place boxes, and the measurement tracks and drone subtitles that cameras add to MP4 and MOV files. Other data stays. Files stored before this version keep what they had then. Files are public at `/media/<key>`. App-added web photos copy if under 2 MB; otherwise a Markdown image link stays. Alt text is kept. Removing a photo or track from a post leaves the file in Media for history.

On **Content** → **Media**, drop or choose files. Chips filter **all**, **no description**, **unused** and each kind. Click a file to edit **Describe it for people who can't see it** and **Caption**, **Copy address**, see **Used in**, or **Delete it for good** when unused. A used file says "It's still used (<kind>: <title>), so it wasn't deleted."

## GPX tracks and activity posts

A GPX file is a GPS track log from a watch, phone or fitness app. Activity posts use one for a map and numbers.

1. Pick **Activity** (More… → **Places & events** → **Activity**).
2. In **What did you do?**, enter a type such as `Hike`, `Run` or `Bike ride`. It is required.
3. Under **GPX track, for the map**, choose a `.gpx` file. Its name must end in `.gpx`, and it must be readable GPX XML, or you get "That isn't a GPX file this site can read."
4. Under **Before the track is saved**:
   - **Cut the first and last** is checked by default and cuts **500** meters each end; change the number to cut more or less. Shorter tracks lose a quarter each end; each track or route in the file loses its own ends, and marked places (waypoints) go. A track with no points far enough from its ends keeps none. It must be zero or more: "GPX trim distance must be a number of meters, zero or greater."
   - **Blur the route by 5 to 20 meters** moves each point by a random offset.
   - **Remove the times** removes every `<time>` element.
5. Add photos if wanted, then **Publish** or **Schedule it**. Drafts may lack a track, but publishing or scheduling requires one; an Activity already published without one can save without it.

Cutting or blurring removes `<bounds>`; comments and processing instructions go; a document type declaration is refused. A new upload replaces the track; tick **take it off** beside the current file to remove it, leaving the file in Media. The default theme maps the track and numbers using **Distances** under **Site** → **Basics**.

## History and undo

Open a post, expand **History and more** and click **See what changed, or go back**. **Changes** lists changes newest first with who ("You", "An agent", "An app", "Ichor" or a connected service), what (started, edited, published, scheduled, made draft, trashed, restored, reverted) and when. Click one for **This change**: old and new values (title, address, kind, links, date, tags, project, trash state, photo count) and a text diff. The first change says "There's nothing before this."

**Go back to before this** restores that earlier version, including address, tags, project, trash state and photo order. It is another change, so you can undo it, and changes only this site; webmentions sent and copies elsewhere are not taken back. Deleted photos give "Went back to the earlier version. Some of its photos have been deleted since." If another post has the old address: "That didn't work: another post now uses the address <slug>."; change that address first.

Changes within 30 minutes of an autosave share one entry. The page shows the latest 200 changes. History covers posts only. Many one-click actions elsewhere offer **Undo** in their notice.

## Trash

Moving a post to the trash takes it off the site, feeds and sitemap but keeps it in the admin.

- From a post: **History and more** → **Move to the trash**, with **Undo** in the notice.
- From **Content** → **Posts**: **Remove** on a row, or tick posts and use **Move to the trash**.

**Content** → **Trash** lists removed posts. **Put back** restores its previous status (draft, scheduled or published); a trashed post's writer has **Put it back**. Imported posts show "won't be collected again".

**Delete for good** is only offered from the trash, so it takes two decisions. Confirm "Delete this for good? It can't be brought back." This removes the post, attachment links and history; files stay in Media. It cannot be undone. On a post not in the trash it says "Move it to the trash first."

## Pages versus posts

Pages are for things like About or a gallery, under **Content** → **Pages**. They have no post kinds, tags, feed placement, comments, drafts, scheduling, history or trash.

1. Click **New page** (`/admin/pages/new/`).
2. Fill in **Title** and **Content**, both required. The editor is the same as for posts.
3. Set **Address**: letters, numbers, underscores and hyphens. Empty makes one from the title; `new` is refused; a clash says "Another page has that address."
4. Set **Goes out**, the page's date. A page with a future date is public at once; it does not schedule the page.
5. Tick **This is a gallery** if photos should show as a slider in the theme.
6. Add photos if wanted, then click **Publish** or **Save changes**; **View** opens it.

A page lives at `/page/<slug>/`. With a theme that has `/now/` or `/about/` templates, a page with that slug is served there and `/page/now/` redirects. Those pages need a theme that has them; the built-in theme does not ([themes.md](themes.md)).

Add a page to a menu under **Site** → **Menus** with its URL. The Pages list shows **Where it's linked**: **In the menu**, **In the footer**, both or **Not in a menu**. To use it as homepage content, pick it under **Site** → **What shows where** → **The homepage** → **Page to show on the homepage**. To delete, open the page, expand **More**, click **Delete this page** and confirm "Delete this page for good? It can't be brought back." The page and attachment links go; files stay in Media. Pages have no undo.

## Projects

Projects give things you make a card and page with logo, status, links and related projects, and can show commits and releases. They also give Release and Digest posts a subject.

If **Projects** is missing from the sidebar, open **Site** → **Advanced** → **Turn Projects or Goals on or off →** (`/admin/site/sections/`) and click **Turn on Projects**; turning it off only hides the admin menu.

- **Add from a repo**: paste a repository address such as `https://github.com/you/thing` and click **Add it**. Ichor fills name, description, live site, language as **Built with**, start date, branch and logo when found. GitHub works; Forgejo needs `FORGEJO_URL` ([connections.md](connections.md)). It starts private.
- **Add by hand**: fill **Name**, **Status** (Active, Maintained, Paused, Retired), **What it is** (Markdown), **Family** (None, vSuite, IndieWeb, Hardware, Games, Dotfiles) and **Built with**. **Logo** takes SVG, PNG, WebP or JPEG up to 1 MB, or **Get it from the repo**; SVG logos cannot run. **Color** shows behind the first letter without a logo. **Repo and details** has **Repository**, **Branch**, **Live at**, **Started**, **Runs on**, **Address, after /projects/** and **Goes with**. Click **Save**.

A new project says **Only you.** On **Who can see it**, open **Make it public…** and click **Yes, make it public** to publish it and collect commits and releases; a private repo shows "repo went private" in Today and Connections. **Make it private** hides its page and Release and Digest posts; articles stay up without the link.

On **Content** → **Projects**, drag rows to set order. Public projects have **Homepage** (**Show it on the homepage**); **Could use** hints missing pieces. **Delete this project** removes it and its collected commits; posts stay. Project pages at `/projects/` and `/projects/<slug>/` need theme templates; the built-in theme has none, so those addresses return 404 ([themes.md](themes.md)).

Choosing a **Project** in the writer offers its commits as notes; **Written about it** lists articles with **Write something** or **Write another**. Releases usually come from repo tags; Digests are written each Monday at 7:00 AM for the past week, one per project family or project, up to 10 commits each. Editing a collected post's title, text or project stops source updates; Digests skip noise and name only public projects.

## Goals

Goals track what you want to get done this year. They are a plugin, which is off on a new site: turn it on under **Site** → **Sections** with **Turn on Goals**. **Turn it off** there takes it out of the menu, off your site and away from your agents; what you kept stays, and is back when you turn it on. Open **Goals** (`/admin/goals/`); year chips switch years. **Start <year>** copies the previous year's active goals without logged items or picked posts. **New goal** opens `/admin/goals/new/`.

1. Under **How does it count?**, pick **Posts you pick** (`linked_posts`), **Every post of a kind** (`post_kinds`), **Things you log** (`items`), or **Your best on Strava** (`strava_best`): pick or tag posts; count chosen kinds; log items; track your best Strava activity.
2. Fill in **What do you want to do?**, **How many** (above zero) and **Of what** (unit for the first three).
3. Add the mode's fields:
   - **Posts you pick**: optional **Tag**, and **Posts you picked** (URLs or slugs, one per line). Picked posts count any date; tagged posts count when published in the dates.
   - **Every post of a kind**: tick at least one kind under **Which kinds count**.
   - **Things you log**: under **Logged so far**, add **Title**, **Who made it**, **Date** and **Link**; tick **Remove** to delete.
   - **Your best on Strava**: **Measure** (Distance, Moving time or Elevation gain) and optional **Activity types** (such as `Run, TrailRun`; blank means any). The target uses Site **Distances**: km or miles, minutes for moving time, meters or feet for elevation.
4. Add **A note about it**. Under **When, order and address**, set **Year** for January 1 to December 31, or clear it and give **Starts on** and **Ends on** (end not before start). **Short name** is the slug. Keep **Show it on your site** ticked.
5. Click **Save goal**. **Delete this goal** removes it and what you logged; the message offers **Undo**. Untick **Show it on your site** to hide it.

What counts: **Posts you pick** counts live picked posts and live posts with its tag published in the dates (drafts and trash do not); related live posts get **Count it** or **No**, and **No** stops asking. **Every post of a kind** counts live posts of those kinds in the dates. **Things you log** counts every logged item. **Your best on Strava** is the best live Strava activity in the dates, narrowed by activity types when given, by distance, moving time or elevation; manual Activity posts have no Strava numbers.

Admin cards show count, target, progress bar, what counted and **Done!** at target (bar stops at 100). Today shows a **Goals** summary. Everything you do with goals can be undone from the message that says it was done. Goals show only in a theme that renders them on the homepage or Now page; the built-in theme does not ([themes.md](themes.md)).

## If something goes wrong

| Symptom | Cause | Fix |
| --- | --- | --- |
| **Publish** or **Schedule it** lists problems. | A required field is missing or invalid. | Fix the listed item or save as a draft. |
| "Another post has that address." or page clash. | The slug is taken. | Choose another Address, or change the other item first. |
| Photo or Media file refused. | Unsupported content or extension. | Convert to JPEG, PNG, GIF, WebP, AVIF or HEIC for pictures, or an accepted video or document. Remove a refused file from the batch and retry. |
| "A picture in the text didn't arrive." | The upload failed. | Click **Try again** on the picture, or **Remove**, then save or publish. |
| **Not saved yet**, "This changed somewhere else", or **Not saved**. | It is public, another tab saved it, or there is no connection. | Click **Save changes** (`Ctrl+S`). Save again keeps yours; reload gets the other. Without a connection, keep the page open. |
| GPX or Activity refused. | Missing type or track, wrong name, unreadable GPX, or negative trim. | Add the type, export a `.gpx`, or use trim of 0 or more meters. |
| History revert fails. | Another post has the old address, or photos were deleted. | Change that address and retry; re-upload missing photos. |
| **Delete for good** refused, or a file will not delete. | Post is not in the trash, or the file is still used (the message names where). | Trash the post first. Remove the file from the place under **Used in**, then delete it. |
| A public project has no page, or goals do not show. | The theme lacks project or goal templates; the built-in theme has none. | Use a theme that includes them ([themes.md](themes.md)). |

## Next

- [Reader and inbox](reader-and-inbox.md): follow blogs, reply from the reader, and moderate comments and webmentions.
- [Connections](connections.md): connect Mastodon, Bluesky, Strava and repositories, and set up comments and webmentions.
- [Themes](themes.md): add project pages, goal lists, a stream and the other pages the built-in theme leaves out.
- [Agents](agents.md) and [Configuration](configuration.md): let an agent work on posts, and change site settings.
