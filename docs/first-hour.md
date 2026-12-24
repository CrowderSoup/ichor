# Your first hour with Ichor

This takes you from an empty Ichor site to one that looks like yours: your name, a page, a first post, menus, a theme and a site icon. At the end the admin is installed as an app and a short checklist confirms every piece.

## Before you start

- Ichor is running with an empty database, as at the end of [quickstart.md](quickstart.md) on your computer or [deploy.md](deploy.md) online. Those pages make your owner's key; keep it. Online, `deploy.md` also sets your time zone.
- `<your-domain>` means your site's address, such as `example.com`. A local site is at `http://localhost:8787`.
- Blood, Artery and their crypto are pre-alpha and unaudited.

## Sign in

1. Open `https://<your-domain>/admin/` (or `http://localhost:8787/admin/`).
2. **You, not your agent:** Type your key in `Owner key` and select `Sign in`.

You land on `Today` at `/admin/`. The sidebar shows `Today`, `Inbox`, `Reader`, `Content`, `Numbers`, `Connections` and `Site`. `Projects` and `Goals` stay hidden until something uses them or you turn them on under `Site` > `Advanced`.

## Set your time zone

A new site is on UTC. Set its clock once with your zone, using `America/Denver` as the example. The full list is in [deploy.md](deploy.md#6-set-the-time-zone).

- Online:

      npm run online time-zone America/Denver

- Local: stop `npm run dev`, run this, then start `npm run dev` again:

      npm run time-zone America/Denver

Replace `America/Denver` with your zone. You should see `The site is on the time of America/Denver.` Post times and the admin's day now use it.

## Name your site and add your author card

1. Select `Site` in the sidebar.
2. Under `Basics`, fill `Site name`, `Tagline` and `Address`. `Address` is the whole address the site answers at now: `https://example.com`, your `workers.dev` address with `https://` before it, or `http://localhost:8787` on your computer. Keep `Distances` at `Imperial (mi, ft)` unless you want `Metric (km, m)`. Leave `Whose site it is` on `owner`.
3. Fill `You`: `Name`, optional `Town`, and `Short bio`. Expand `Photo, links and contact details` for a photo, links and email. Under `Links`, choose the kind (`X/Twitter`, `BSky`, `Email`, `Mastodon/ActivityPub`, `GitHub`, `Instagram` or `Other`); use the `Email` rows for email addresses. Leave `Your address on the web` empty and Ichor uses the site's address.
4. Select `Save`.

You should see `Saved.` The site name appears in the sidebar, and `/` shows the name, tagline and your author card, an h-card that other sites read. The footer shows the year and your name.

## Make a page and choose the homepage

1. Select `Content` > `Pages` > `New page`, or open `/admin/pages/new/`.
2. Type a title, such as `About`, and the body below it. Markdown works; [writing.md](writing.md) has the details. Leave `Address` empty to build it from the title or type `about`. `Goes out` is already set to now; leave `This is a gallery` off.
3. Select `Publish`. The editor reopens at `/admin/pages/about/` with `Save changes` and `View`. The page is public at `/page/about/`. Pages publish at once and have no drafts.
4. Select `Site` > `What shows where` > `The homepage`. In `Page to show on the homepage`, choose `About` instead of `None, just your posts`. Leave `All your posts are at` on `Posts live at /blog/`, or choose `Full posts feed on the homepage`; the checkbox then sends `/blog/` to `/`. Select `Save`.

`/` now shows your author card, your page, and recent articles below it while posts live at `/blog/`.

## Write your first post

Before you publish: Ichor does not tell other sites about links in your posts yet. To turn that on, save your `Address` above, select `Connections`, and under `Going out` turn on `Tell sites when you link to them`. Posts published before you turn it on are never announced.

1. Select `Write` in the sidebar, or open `/admin/posts/new/`.
2. A new post starts as a `Note`. Choose `Article` in the top bar for a titled post, or `Photo` for pictures. The kind menu holds the rest, such as `Reply`, `Like` and `Bookmark`.
3. For an article, type a title in the top field and write in the content box. For a note, just write. `Tags` and `Address` are optional; the address follows the title until you change it.
4. Select `Publish`.

You should see `Published to the main feed.` The editor reloads at `/admin/posts/<slug>/` with a `View` button. The post is at `/blog/post/<slug>/` and in `/blog/`; articles also appear on `/` with the default `/blog/` setting.

For a quick note, type in `What are you working on?` on `Today` and select `Post`. It publishes a note at once and offers `See it`; `Save draft` keeps it private.

## Add menu links

A new site has no menus, so the built-in theme shows no links beside the site title.

1. Select `Site` > `Menus`. Add a link under `Top`: in `Pick a page, or paste a link` enter `/blog/`, in `What to call it` enter `Posts`, and select `Add`. Add another: `/page/about/` called `About`. Optionally add a `Footer` link: `/blog/feed/` called `Subscribe`.
2. Select a link to edit its name or address and `Save`, or `Remove` it. Drag the handle beside a link, or focus it and use the arrow keys, to reorder it.

You should see `Posts is in the menu.`, and the link appears in the public header. Menus save as you go. Addresses must start with `/`, `https://`, `http://`, `mailto:` or `#`.

## Pick or change a theme

On a new database the only installed theme is the built-in `Webstead Default 2026`, and it is live. The admin has no gallery of ready-made themes.

1. Select `All themes, or upload one →` in the `Theme` section of `Site`, or open `/admin/site/themes/`.
2. To change it, upload a zip holding `theme.json`, `templates/` and `static/`: choose it in `Zip file` and select `Upload as draft`. You can also `Download` the built-in theme, edit it and upload it back; [themes.md](themes.md) has the details.
3. On the draft card select `Preview the draft`. The site opens with `Theme preview: <slug> isn't the live theme.`
4. When it looks right, select `Publish and switch to it` and confirm.

The theme is marked `on your site`, and `/` shows it to visitors. The built-in theme then has `Switch to this`, to go back. Changes wait as drafts until published. An AI agent can edit themes too; see [agents.md](agents.md).

## Add a site icon

1. Select `Content` > `Media`, or open `/admin/files/`. Drop an image on `Drop files anywhere on this page, or choose them`, or choose one. Use a PNG or JPG; SVG is not accepted here.
2. Select `Site` > `Basics`. In `Site icon`, choose your image instead of `None`. The newest upload is first in the list, under `None`. Select `Save`.

You should see `Saved.` A new browser tab shows the icon, and `/favicon.ico` leads to the image under `/media/`. Until you choose one, the site uses `/static/favicon.svg`.

## Set robots.txt

Under `Site` > `Advanced`, open `How long to keep visits, robots.txt, and parts of this admin`. The `robots.txt` field starts empty, and `/robots.txt` is served as an empty file until you fill it. For example:

```
User-agent: *
Allow: /
```

Select `Save`, and `/robots.txt` returns the rules you typed. [configuration.md](configuration.md) covers the other settings there.

## Install the admin as an app

1. On the device you want it on, sign in at `https://<your-domain>/admin/` and reload once. There is no Install button inside the admin.
2. Use your browser's install command:
   - In Chrome on a computer or Android, use the install icon in the address bar or the browser menu. See Google's [Use web apps](https://support.google.com/chrome/answer/9658361).
   - On iPhone or iPad in Safari, select Share, then Add to Home Screen, and turn on Open as Web App if offered. See Apple's [Bookmark a website in Safari on iPhone](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios).
3. **You, not your agent:** Confirm the install on your device.

An `Ichor` icon opens `/admin/` in its own window. After the admin loads once, the newest reader edition, kept items and a blank page for writing are saved for offline use; work written offline goes out when you reconnect unless you sign out.

## Checklist

- `/admin/` opens `Today` with your key, and the sidebar has your site name.
- `/` shows your site name, tagline and author card.
- `/page/<slug>/` opens your page, and `The homepage` selects it.
- `/blog/post/<slug>/` opens your first post, and `/blog/` lists it.
- Your menu links appear on the public site.
- `Themes` shows your theme `on your site`, or the built-in one is fine.
- The browser tab shows your icon, and `/robots.txt` is as you want it.
- Telling other sites about links is on, if you want it.
- The site shows your local time, not UTC.
- The `Ichor` app icon opens the admin.

## If something goes wrong

| What you see | Why | Fix |
| --- | --- | --- |
| `This site has no owner key yet. Make one with: npm run owner-key on your own computer, or npm run online owner-key for a site that is online.` | No key is in the site's database yet. | Run the command for your site. Stop `npm run dev` first locally. The key is shown once. |
| `That isn't the key.` | It was mistyped, or a newer key replaced it. | Paste the exact key. If it is lost, make a new one with the same command; every browser is signed out. |
| Save on `Site` shows `Nothing was saved yet.` | A marked field failed its check. | Fix it. `Address` needs `https://` (or `http://` on your computer) at the start; a link needs a URL unless its kind is `Email`. |
| `Site icon` only offers `None`. | Nothing is in Media yet. | Upload an image under `Content` > `Media`, then reload `Site`. |
| An upload says `isn't a kind of file this site keeps` or `isn't an image this site can show`. | That file type is not accepted; SVG is not accepted in Media. | Use PNG, JPG, GIF, WebP, AVIF or HEIC. |
| Adding a menu link says `Start it with / for a page here, or https:// for another site.` or `That address is already in this menu.` | The address is not a site path or URL, or it is already in that menu. | Use `/blog/`, `/page/about/` (with the real slug) or a full `https://` address. |
| A new page says `Give the page a title.` or `Write something first.` | Pages need a title and content. | Fill both; pages publish at once. |
| A new post says `Write something first.` | A note or article has no content. | Write something, or choose `Photo` and add a photo. |
| `Stop npm run dev first.` after a time zone command | The local site is running. | Stop `npm run dev` with `Ctrl+C`, run the command, and start it again. |
| A theme zip is refused under `Zip file`. | It lacks `theme.json`, `templates/` or `static/`, has a bad template, or is too large. | Check those parts, or read the error and [themes.md](themes.md). Nothing was changed. |
| No install option appears in the browser. | The app installs only after a signed-in admin page has loaded. | Open `https://<your-domain>/admin/`, reload, and use the browser's install command again. |
| Links in a post are not announced. | Sending is off, or it was off when the post went out. | Turn on `Tell sites when you link to them` under `Connections` > `Going out` before publishing, with a valid `Address` set. Posts published earlier are never announced. |

## Next

- Write more posts and pages: [writing.md](writing.md)
- Edit or make a theme: [themes.md](themes.md)
- Connect Mastodon, Strava and webmentions: [connections.md](connections.md)
- Read the admin's reader and inbox: [reader-and-inbox.md](reader-and-inbox.md)
- Connect apps and AI agents: [agents.md](agents.md)
- Every setting and environment variable: [configuration.md](configuration.md)
