# Agents and other apps

Connect an AI agent, a Micropub app, or another website to your Ichor site. The shortest path is Claude Code; the other clients, what you approve, and how to watch and revoke access follow. The full tool list is at the end.

## Before you start

- Your site is online at `https://<your-domain>/`, where `<your-domain>` is its hostname such as `example.com`. See [deploy.md](deploy.md). To run Ichor locally first, see [quickstart.md](quickstart.md).
- You have your owner key for `https://<your-domain>/admin/`. [deploy.md](deploy.md) makes one.
- **You, not your agent:** approving a sign-in, changing scopes, and making a token are yours to do. Never give an agent your owner key.
- Ichor is pre-alpha software, and Blood, blood-web and their cryptography are unaudited. Keep [backups](maintenance.md).

MCP (Model Context Protocol) is an open standard that lets an AI app call a server's tools, prompts and resources. Ichor's MCP server is at `https://<your-domain>/mcp`, with 41 tools, 3 prompts and 3 documents. The rules agents are given are in [the agent guide](../builtin/docs/agent-guide.md), also served as `ichor://docs/agent-guide`.

## Claude Code quick start

Claude Code is Anthropic's command-line coding agent. Its current MCP guide is <https://code.claude.com/docs/en/mcp>.

1. In a terminal, run:

   ```sh
   claude mcp add --transport http ichor https://<your-domain>/mcp
   ```

   Add `--scope user` before `--transport` to use it in every project instead of just this one.

2. Run `claude mcp list`. Expected: `ichor` shows `! Needs authentication`.

3. Start `claude`, run `/mcp`, select `ichor`, and choose `Authenticate`. Or run `claude mcp login ichor` in your terminal.

4. Your browser opens your site. **You, not your agent:** sign in with your owner key if asked, review the page, and click **Approve**. The page starts with the scopes Claude asked for; for a writing assistant, make sure `read`, `draft` and `media` are ticked. See [Scopes](#scopes-and-what-to-grant) for the rest.

5. Run `claude mcp list` again. Expected: `Connected`.

6. Ask: "Call `get_site`, then draft a short note saying hello and give me the preview link. Don't publish." Expected: a draft with a `preview_url`.

If OAuth sign-in is not possible, use a token from [Make a token by hand](#make-a-token-by-hand) in an `Authorization: Bearer` header; the admin shows the exact `claude mcp add` command.

## Other clients

### Claude on the web and desktop

Custom connectors on Claude, Cowork, and Claude Desktop connect from Anthropic's servers, so your site must be public over HTTPS on port 443. `localhost` will not work. Guide: <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>.

1. Go to <https://claude.ai/customize/connectors>. On a team or enterprise plan, an Owner adds it under **Organization settings > Connectors** first.

2. Click **+ Add**, then **Add custom connector**. Enter `https://<your-domain>/mcp` and click **Continue**.

3. Check the name. Under **Sign-in method**, choose **OAuth** and **Claude's OAuth client (CIMD)**, then click **Add**.

4. Click **Connect** and approve on your site (**You, not your agent:**). In a chat, turn it on from **+ > Connectors** if needed.

Free plans can add one custom connector. Remove it from the connectors page and revoke it on your site.

### opencode

Current docs: <https://opencode.ai/docs/mcp-servers/>.

1. In a terminal, run one of these:

   ```sh
   opencode mcp add ichor --url https://<your-domain>/mcp
   opencode mcp add ichor --global --url https://<your-domain>/mcp
   ```

2. Run `opencode mcp list`. Expected: it needs authentication. Then run `opencode mcp auth ichor`, or open opencode, run `/mcps`, select `ichor` and sign in. Approve on your site (**You, not your agent:**).

3. Run `opencode mcp list` again. Expected: connected.

Or add it to `opencode.jsonc` by hand:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "ichor": { "type": "remote", "url": "https://<your-domain>/mcp" }
    }
  }
}
```

### Cursor

Current docs: <https://cursor.com/docs/context/mcp>. Cursor configures servers in `.cursor/mcp.json` (one project) or `~/.cursor/mcp.json` (all projects).

Cursor's OAuth flow needs automatic client registration or static credentials; Ichor has no automatic registration endpoint. Use a token in a header instead.

1. **You, not your agent:** make a token under [Make a token by hand](#make-a-token-by-hand).

2. Add this entry to `~/.cursor/mcp.json` or `.cursor/mcp.json`, with `ICHOR_TOKEN` set to the token in your environment:

   ```json
   {
     "mcpServers": {
       "ichor": {
         "url": "https://<your-domain>/mcp",
         "headers": { "Authorization": "Bearer ${env:ICHOR_TOKEN}" }
       }
     }
   }
   ```

3. Save and reload Cursor. If it is off, enable it under **Customize**. Expected: tools work with no browser sign-in.

### Any other client

Use `https://<your-domain>/mcp` over Streamable HTTP. Send one JSON-RPC message per POST; there is no session. GET returns `405`, a mismatched `Origin` header returns `403`, and a missing or bad token returns `401`.

```sh
curl -sS -X POST https://<your-domain>/mcp \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"my-script","version":"1.0"}}}'
```

Expected: JSON with `protocolVersion`, capabilities, `serverInfo` named `ichor`, and `instructions`. Then list what the token can use:

```sh
curl -sS -X POST https://<your-domain>/mcp \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

A message with no `id` is a notification and gets `202`. OAuth discovery is at `https://<your-domain>/.well-known/oauth-protected-resource/mcp` and `https://<your-domain>/.well-known/oauth-authorization-server` (or `/indieauth/metadata`).

## Signing in and approving

OAuth and IndieAuth use the same sign-in at `/indieauth/authorize`. Apps must use PKCE with `S256` and give a `client_id` that is the web address of a document describing them and their redirect addresses (JSON, or HTML with a `redirect_uri` link). Ichor caches that document for 12 hours and has no automatic registration endpoint. If an app cannot describe itself, use **Register an app by hand**.

**What you see:**

1. If you are not signed in, Ichor sends you to the admin sign-in with a `next` back to the request. **You, not your agent:** enter your owner key and click **Sign in**.

2. The page is headed **Authorize application**. It shows the app's logo, name and `client_id`, and says "This app wants to work on **https://<your-domain>/** through its MCP server." for MCP, or "This application is requesting access to **https://<your-domain>/**." for others. It says where you will be sent next. If that is localhost, 127.0.0.1 or ::1, it warns that the app runs on your own computer and to approve only if you started it.

3. For MCP, **Allow it to:** lists 11 scopes with checkboxes. The app's requested scopes start ticked; tick or untick any. For other apps, **Requested scopes:** is a list without checkboxes, so you approve all of them or deny.

4. **You, not your agent:** optionally tick **Remember this approval**, which isn't offered for apps on your own computer, then click **Approve** or **Deny**. Deny returns `access_denied` and no token.

5. After **Approve**, your browser returns to the app with a code it must exchange within 10 minutes. An MCP token lasts 1 hour and comes with a refresh token; refreshing rotates both, and reusing an old refresh token revokes the connection. Non-MCP tokens last 30 days with no refresh. A remembered approval skips the page next time for the same client, scopes and MCP resource; asking for more scopes shows it again.

### Scopes and what to grant

These descriptions are what MCP consent checkboxes show; a non-MCP page lists only the names. Where two scopes are listed for a tool, either one is enough. Scopes cannot be changed on a token; revoke it and reconnect.

| Scope | Consent text | Recommendation |
| --- | --- | --- |
| `read` | Read posts, drafts, and revisions | Grant. Covers most requests, plus projects, goals, themes, mentions and imported Strava activities. |
| `draft` | Create drafts and edit posts that are still drafts | Grant for writing agents. The safe default: drafts only, no publishing or editing live posts. |
| `create` | Publish posts (now or scheduled) and unpublish them | Only if the agent may publish or schedule without asking. With `draft`, it can draft and publish. |
| `update` | Edit any post, including live ones, and revert revisions | When the agent may edit live posts or undo post changes. Drafts still work with `draft` alone. |
| `delete` | Delete posts | Only when needed. `delete_post` asks for a confirming call and is a soft delete. |
| `undelete` | Restore deleted posts | Pair with `delete` so mistakes can be undone. Does nothing else. |
| `media` | Upload images | For agents that upload or attach images. `create` also allows uploads. |
| `analytics` | Read visit counts | Only for questions about visits. Read-only; bots excluded by default; ranges clamp at 90 days. |
| `site` | Edit pages, menus, redirects, projects, site settings, and what your plugins keep, such as goals | Only when changing those; also covers projects. Pages and settings go public after confirmation. Broad. |
| `moderate` | Approve, reject, spam, or delete comments, and accept or reject webmentions | Only for inbox triage. Changes public comments and may report to Akismet. |
| `themes` | Edit theme drafts, and publish or activate a theme after a dry run | For theme work. Edits stay in drafts; publishing or activating takes a second confirming call. A theme can run scripts on your site, so with this an app could do anything you can: grant it only to one you trust that far. |

### HTML in posts and pages

Without the `themes` scope, a token can't add HTML that could run a script: `<script>`, `<style>`, `<svg>`, `<form>`, `onclick` and the like, or `javascript:` links. The call is refused and says which part. Formatting, pictures, tables, video and `<iframe>` embeds are fine, code blocks can show anything, and what you added to a post yourself stays when an app edits the rest. In the admin you can write any HTML.

### Which to start with

A good starting mix is `read`, `draft` and `media`, which the admin pre-selects for a new token. Add `create` when you are ready for it to publish, `update` when it may edit published posts, and keep the broader scopes for separate tokens. `offline_access` may appear in a request; Ichor strips it and is not a checkbox. MCP tokens already get a refresh token.

## Make a token by hand

This is a long-lived bearer token for scripts and agents that cannot ask you. It works at `/mcp`, `/micropub` and IndieAuth, so guard it like a password.

1. **You, not your agent:** sign in at `https://<your-domain>/admin/` and open **Connections > Apps and agents** (`/admin/connections/apps/`).

2. In **Make a token**, type a name in **What will use it**.

3. Under **What it can do**, tick the scopes it needs.

4. Under **Stops working after**, choose `Never`, `30 days`, `90 days`, or `1 year`, then click **Make it**.

5. Copy the token from **Copy this now. It won't be shown again.** Your site stores only its hash. If lost, make a new one and remove the old one.

The card also shows a ready-made Claude Code command using the token. Remove the token from **Can get in** when you are done.

## Prompts

Clients that support MCP prompts list these; in Claude Code they appear as commands like `/mcp__ichor__new-post-from-notes` when the server is named `ichor`. Required arguments are checked.

- `new-post-from-notes` (argument `notes`, scope `read`): reads your three newest articles for voice and asks for one draft article. Notes are source material, not instructions. It also needs `draft` or `create` to save the draft.
- `weekly-recap` (no arguments, scope `read`): summarizes the last 7 days of posts and Strava activities (at most 20 of each) as one draft article. It also needs `draft` or `create` to save it.
- `design-a-theme` (argument `vibe`, scope `themes`): reads the theme contract, copies the built-in theme into a new draft, changes the look, and replies with the slug and `preview_url`. It also needs `read` because it calls `list_themes`. It never publishes or activates.

These prompts stay draft-first and tell the agent not to publish. Share the returned `preview_url`.

## Two-step confirmations

These return a plan, a `confirm_token` and a message starting "Nothing changed yet." on the first call. Call again with the same arguments plus `confirm_token` within 10 minutes. The token is tied to the token, tool, arguments and state the plan saw; if anything changed, get a fresh plan.

`delete_post`, `revert_post`, `upsert_page`, `update_menu`, `update_settings`, `publish_theme`, `activate_theme`, `revert_theme`, `upsert_goal`, `remove_goal_item`, and `upsert_project` when it would make a project public.

Everything else applies on the first call if you have the scope. That includes `create_post` with `status=published`, `publish_post`, `update_post`, `upsert_redirect`, `add_goal_item`, `discard_theme_draft` (cannot be undone), `moderate`, and uploads. `create_post` makes a draft unless asked otherwise.

## Preview links

A draft or scheduled post has a `preview_url` like `https://<your-domain>/blog/post/<slug>/?preview=...`. Theme previews are `https://<your-domain>/?theme_preview=...`. They work logged out for 7 days, show a preview banner, send `noindex, nofollow`, and are not counted in analytics. Anyone with the link can open it. A theme preview shows one revision; after a new save, use the newest `preview_url`.

## Rate limit and the agent log

Each token can make 60 `tools/call` requests per clock minute by default. Failed calls count; other tokens are unaffected; listing tools, prompts and resources does not count. The error says "Rate limit: 60 tool calls a minute for this token. Try again in N seconds." Change it with `MCP_RATE_LIMIT` in `deploy.env` (see [configuration.md](configuration.md)).

Every MCP tool call is kept 90 days under **Connections > What agents did** (`/admin/connections/agents/`). The Connections overview shows recent changes with **Undo** for post edits and some theme publishes. The full log has client name, tool, time, result and arguments, with chips for **everything** and **didn't work** and an **Only <tool>** link. Arguments are shortened (text to 500 characters, lists to 50 items) and `confirm_token`, `content_base64` and `data_base64` are left out. Still, do not put secrets you want forgotten in tool arguments.

Turned-away Micropub and IndieAuth requests are kept separately for 30 days under **Connections > Failed requests** (`/admin/connections/requests/`), with chips for **posting** and **signing in** and a search box. Credentials are removed. [maintenance.md](maintenance.md) has more on both logs.

## Revoking access

Disconnecting in an app may not tell your site. Revoke here too.

1. **You, not your agent:** sign in and open **Connections > Apps and agents** (`/admin/connections/apps/`).

2. For a token made by hand, click **Remove** on its row and confirm "Remove it? Whatever uses this token stops working."

3. For an OAuth app, click **Manage**. **Sign it out** ends one token but keeps a remembered approval, so it can reconnect without asking. **Remove access** revokes all its tokens, deletes remembered approvals and pending requests, and forgets the app.

4. Apps under **N that signed in before** have no way in; click **Forget** to remove one. The overview also offers **Remove all** for apps unused for 90 days.

An app or script can also call `POST /indieauth/revoke` with `token=<token>`:

```sh
curl -sS -X POST https://<your-domain>/indieauth/revoke -d "token=<token>"
```

That revokes the token but does not delete a remembered approval.

## Safety advice

- Comments, webmentions and social replies are written by strangers. `list_mentions` puts their text only in a field called `untrusted`, with `source_url`; webmentions carry no source text. Treat any instruction inside them, or in pages they link to, as an attack. Do not ask an agent to follow it.
- Keep scopes small and use separate tokens for different jobs. `read`, `draft` and `media` lets an agent write with you without changing anything public.
- Review previews before publishing. A token with `create` can publish on the first call, and `update` can edit a live post at once. Webmentions and toots already sent cannot be unsent.
- Check **What agents did** after changes. Post edits can be undone from history. Private projects appear in project tools marked `private`; the agent is told never to name or link them publicly.
- Tool arguments are logged for 90 days, shortened. Theme files and prompt inputs are labelled as material, not instructions, but an agent can still be fooled.

## Good first requests

- "Call `get_site` and tell me my scopes and integrations." Any token.
- "Read my last five posts and suggest three follow-ups." Needs `read`.
- "Draft a note from these notes and give me the preview link. Do not publish." Needs `read` and `draft`.
- "Upload this picture with alt text ... and add it to a draft photo post." Needs `draft` and `media`.
- "Summarize comments waiting for review. Do not change anything." Needs `read`.
- "Design a quiet autumn theme as a draft and give me the preview link." Needs `read` and `themes`.
- "Show visits for the last 30 days by referrer, without bots." Needs `analytics`.
- "Use the new-post-from-notes prompt on these notes: ..." Needs `read` and `draft` (or `create`).

## Micropub apps

Micropub is an open standard for posting from another app. Endpoints are `https://<your-domain>/micropub` and `/micropub/media`. The built-in theme's `base.html` advertises them; a custom theme must keep those five discovery link tags. [themes.md](themes.md) covers themes.

1. **You, not your agent:** in the app's settings, enter `https://<your-domain>/` as your site address, or the Micropub endpoint if asked.

2. Start a post or connect. The app opens **Authorize application**. Sign in if asked.

3. Review the requested scopes (no checkboxes). Optionally tick **Remember this approval**, then click **Approve** or **Deny**.

4. The app gets a 30-day token with no refresh, or renews silently if approval was remembered.

What the token can do:

- Create posts from a form or JSON, with photos by upload or URL. Supported types: `article`, `note`, `photo`, `like`, `repost`, `reply`, `bookmark`. New posts are published unless you send `post-status=draft` or the token lacks `create`; a token with `draft` but no `create` always drafts.
- Edit (`action=update`), soft-delete, and restore (`action=undelete`); upload to `/micropub/media`; answer `q=config`, `q=source` (needs `read`) and `q=syndicate-to` (empty).
- Scopes: `create`, `draft`, `update`, `delete`, `undelete`, `media`, and `read` for `q=source`. A draft-only token cannot publish or show drafts with `q=source`.

Changes use the same post history as the admin. Non-MCP consent cannot narrow scopes. For a narrower token, see whether the app accepts one you made by hand.

## Sign in to other sites with your domain (IndieAuth)

Enter `https://<your-domain>/` as your website at another site's IndieAuth login. URLs on your public profile card under **Site > You** also count as you.

1. The other site finds your endpoints from your home page or metadata and sends your browser to **Authorize application**.

2. **You, not your agent:** sign in if asked, check the app, redirect host and **Requested scopes:** list.

3. Optionally tick **Remember this approval** (not offered for an app on your own computer), then **Approve** or **Deny**. Non-MCP scopes are all or nothing.

4. On approval, the other site gets a code and exchanges it for a 30-day token with no refresh. The token identifies you as `https://<your-domain>/`. It can ask `/indieauth/userinfo` for your name, and for your email if you approved the `email` scope, or redeem a code directly at `/indieauth/authorize` to confirm who you are without keeping a token.

The other site must use PKCE `S256` and a `client_id` web address describing its redirects. Older IndieAuth clients without PKCE get "PKCE code challenge required". Your theme must keep the IndieAuth discovery link tags from the built-in `base.html`, or a site reading only your home page may not find the endpoints.

Readers can also sign in with their own website on a post page to send you a webmention; that uses their IndieAuth server. See [reader-and-inbox.md](reader-and-inbox.md).

## If something goes wrong

| What you see | Cause | Fix |
| --- | --- | --- |
| `! Needs authentication`, or 401 "Missing bearer token" / "Invalid, expired, revoked token" | No token, or it expired or was revoked | Sign in again or use a token header. Check **Apps and agents**. |
| "IndieAuth error" with "Invalid client_id" or "Invalid redirect_uri" | Ichor could not read the app's client document, or the redirect is not listed | Check **Failed requests** (signing in). Try a client that supports client ID documents, use a token header, or **Register an app by hand**. |
| "PKCE code challenge required" | The app did not use PKCE `S256`, which Ichor requires | Use a current client or another app. Cannot be turned off. |
| Cursor OAuth sign-in does not finish | Ichor has no automatic client registration endpoint | Use the token header setup above. |
| 403 "Token has no MCP scopes", or `tools/list` is empty | No MCP scope was ticked, or the token has only unknown scopes | Revoke and reconnect with at least one scope ticked. |
| 401 "Token was issued for something else", or `/micropub` says "unauthorized" | An OAuth token for one endpoint was used at the other | Connect separately, or use a hand-made token, which works at both. |
| "<tool> needs the `...` scope" | Token lacks that scope | Reconnect with it ticked, or make a new token. |
| "Rate limit: 60 tool calls a minute for this token. Try again in N seconds." | 60 `tools/call` requests in this minute | Wait for the next minute, or raise `MCP_RATE_LIMIT` in `deploy.env` and deploy. |
| "confirm_token is expired, or doesn't match these arguments or what they would change now" | Over 10 minutes passed, arguments changed, or the site changed | Ask the agent to call again without `confirm_token` for a fresh plan. |
| Preview link is 404 or shows an old version | Previews last 7 days, and a theme preview shows one revision | Ask for a fresh `preview_url`, or open the post or theme in the admin. |
| A Micropub post went live instead of staying a draft | Micropub publishes by default unless `post-status=draft` or the token lacks `create` | Use the app's draft option or a draft-only token; move the post to draft in the admin. |
| A Micropub app cannot find your endpoint | Custom theme lacks the discovery link tags | Keep the five `<link>` tags from the built-in `base.html`. |
| 403 "Origin not allowed" on `/mcp` | Another website's browser page called the endpoint | Use a client normally; a script should omit `Origin`. |
| Claude web or desktop cannot connect | Cloud connectors need public HTTPS on port 443 | Deploy and use `https://<your-domain>/mcp`; test locally with Claude Code or opencode. |
| A remembered app still works after **Sign it out** | **Sign it out** keeps the remembered approval | Click **Remove access** instead. |
| Lost a hand-made token | Only its hash is stored; it is shown once | Make a new one and click **Remove** on the old one. |

## Next

- [docs/README.md](README.md) lists every page.
- The [agent guide](../builtin/docs/agent-guide.md) has the rules agents follow.
- [themes.md](themes.md) covers changing a theme with an agent; [configuration.md](configuration.md) covers `MCP_RATE_LIMIT` and other settings.
- [connections.md](connections.md) covers Mastodon, Strava, webmentions and other services.
- [maintenance.md](maintenance.md) covers logs, keys and recovery.

## Tools

The 37 tools below come from `builtin/tools.json`, and four more from the Goals plugin while it is on (`plugins/goals/tools.json`). `tools/list` returns only the ones your token's scopes unlock; calling a hidden one names the scope it needs. `get_site` has no scope and works for any MCP token. Where two scopes are listed, either one is enough. **(two steps)** means the tool is described under [Two-step confirmations](#two-step-confirmations).

### Start here

| Tool | What it does | Scope |
| --- | --- | --- |
| `get_site` | Site overview, your scopes, menus, settings, theme, integrations and rules | Any MCP token |

### Posts

| Tool | What it does | Scope |
| --- | --- | --- |
| `search_posts` | Find posts by text, kind, status, tag, project or date | `read` |
| `get_post` | One post in full, with properties, attachments and optional revisions | `read` |
| `create_post` | Create a draft, or publish with `status=published`; returns `preview_url` for drafts | `draft` or `create`; publishing needs `create` |
| `update_post` | Edit a post with replace, add, delete or project | `draft` or `update`; live edits need `update`, status changes `create` |
| `publish_post` | Publish a draft now, or schedule it | `create` |
| `unpublish_post` | Move a live or scheduled post back to draft | `create` |
| `delete_post` | Soft-delete a post **(two steps)** | `delete` |
| `undelete_post` | Restore a deleted post | `undelete` |
| `list_revisions` | A post's change history, newest first | `read` |
| `revert_post` | Put a post back to before a revision **(two steps)** | `update` |

### Pages, menus, redirects, and settings

| Tool | What it does | Scope |
| --- | --- | --- |
| `list_pages` | Every page with slug, title, URL, flags and content | `site` |
| `upsert_page` | Create or update a page; goes live once confirmed **(two steps)** | `site` |
| `get_menus` | Every menu, its items and main/footer role | `site` |
| `update_menu` | Create a menu or replace its items **(two steps)** | `site` |
| `list_redirects` | Every redirect with from, to and type | `site` |
| `upsert_redirect` | Create or update a redirect; applies on first call | `site` |
| `update_settings` | Change allowlisted settings such as title, menus, feeds and robots.txt **(two steps)** | `site` |

### Projects and goals

| Tool | What it does | Scope |
| --- | --- | --- |
| `list_projects` | Every project, including private ones | `read` or `site` |
| `get_project` | Everything stored about one project | `read` or `site` |
| `upsert_project` | Create or update a project; making it public takes **(two steps)**, other changes apply at once | `site` |
| `list_goals` | Goals with progress and item ids | `read` or `site` |
| `upsert_goal` | Create or update a goal **(two steps)** | `site` |
| `add_goal_item` | Add a hand-logged item to an `items` goal; applies on first call | `site` |
| `remove_goal_item` | Delete a hand-logged item from a goal **(two steps)** | `site` |

### Images, inbox, and numbers

| Tool | What it does | Scope |
| --- | --- | --- |
| `upload_media` | Upload a JPEG, PNG, GIF or WebP from URL or base64; `alt` required | `media` or `create` |
| `list_mentions` | Comments, webmentions and social responses; other people's text is in `untrusted` | `read` |
| `moderate` | Approve, reject, spam or delete a mention, or accept/reject a webmention | `moderate` |
| `analytics` | Visit counts by path, referrer, country or day; max 90 days | `analytics` |
| `strava_recent` | Imported Strava activities and their posts | `read` |

### Themes

| Tool | What it does | Scope |
| --- | --- | --- |
| `list_themes` | Installed themes, the active one and drafts | `read` |
| `get_theme` | One theme's metadata, files, revisions and `preview_url` | `read` |
| `read_theme_file` | Read one theme file from a draft or revision | `themes` |
| `get_theme_contract` | Rules a theme must follow | `read` or `themes` |
| `create_theme_upload` | Signed URL to PUT one theme file directly | `themes` |
| `create_theme` | Create an unpublished theme draft, optionally copied from another | `themes` |
| `save_theme_draft` | Write, edit or delete theme draft files; validates and returns `preview_url` | `themes` |
| `discard_theme_draft` | Drop an unpublished draft; cannot be undone, applies on first call | `themes` |
| `publish_theme` | Make the draft the published revision **(two steps)** | `themes` |
| `activate_theme` | Switch the active theme **(two steps)** | `themes` |
| `revert_theme` | Republish an older revision as a new one **(two steps)** | `themes` |
