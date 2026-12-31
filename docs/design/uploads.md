# Uploads

Agreed on 2026-12-31: every file someone uploads goes straight from their device to storage, as in vUpload. Not built yet.

## The way of a file

1. **Start.** The browser says what it has: a name, a kind, a size and what it is for. Ichor checks that this may be sent, writes a row for it, and answers with an address that only takes exactly that file, for 15 minutes.
2. **Send.** The browser sends the file to that address, which is R2's own. It is read from disk as it goes, so neither the page nor the Worker ever holds it.
3. **Complete.** The browser says that it's there. Ichor looks at the file itself: whether the size is right, and whether it begins like what it says it is. It takes out where the file was made, and only then gives it its real address.

A form then only has the ids of its files. An upload that is never completed is deleted after a day, its file and its row.

## What is private stays private

- A new file is under `pending/`, which no address of the site leads to. `/media/` only ever has files that were checked and cleaned.
- What was sent is never made public as it is. The cleaned file is a new one, and the one that was sent is deleted.
- If a file can't be cleaned, it isn't kept, and the owner hears why.

## Large files

- Pictures are cleaned while the browser waits. They are small enough to be read whole.
- Films are cleaned by the jobs Worker, a piece at a time, so their size doesn't matter to its memory. Only the parts that say something about a place are read and written again. R2 copies the others by itself. Until it's done, the media page says that the film is being prepared.

## What an upload is for

| For | May be | Afterwards |
|---|---|---|
| Media, photos, notes, the card | What the site keeps today | A file of the site |
| A plugin's picture | SVG, PNG, WebP or JPEG up to 1 MB | A file of the site |
| A track | GPX | Read by the save that names it, then deleted |
| A theme, or a file for one | As today | Read by the import, then deleted |
| A list of feeds | OPML | Read by the import, then deleted |

## Who doesn't send files this way

- **Micropub apps** post files to the site itself, because their protocol says so.
- **Pictures shared from another app** on a phone. The phone itself posts them to the site, before any page of Ichor is open.
- **Files that Ichor fetches**, such as pictures from Mastodon, have no browser.

All of them end in the same check and the same cleaning as all others.

Agents ask for an address, like the browser does.

## In the code

- The signing is in Blood, and so are reading a part of a file and putting one together from pieces: they are signed requests to R2.
- One element in JavaScript, `<file-upload>`, sends files, since Blood would have to hold each one in memory. It says what became of each, and islands and plain forms both use it. The three ways that files are sent today go.

## What it takes

- A key for the bucket, made once in Cloudflare's dashboard, as two secrets. Without it uploads say what is missing, and the setup asks for it.
- A rule on the bucket that lets the site's own address send to it. `npm run deploy` sets it.
- Scripts. Writing and publishing still work without them, but choosing files doesn't.
