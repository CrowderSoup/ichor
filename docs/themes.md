# Themes

By the end, you will have a copy of the built-in theme that you changed, previewed, published and put on your live site. You will also know how to undo a change, switch on extra pages such as `/now/` and `/projects/`, and fix the errors that validation refuses.

## What a theme is

A theme controls how your site looks. It contains `theme.json` (name, description and optional constants), `templates/` (HTML templates in Ichor's Django-like template language) and `static/` (CSS, JavaScript, images and fonts). The built-in theme is **Ichor Default**, slug `ichor-default`. It is read-only and always available as a fallback.

A theme does not hold content or app logic. A page your theme leaves out comes from the site's plain templates, then from the built-in theme. The extra pages a theme can switch on, such as `/now/` and `/stream/`, are the exception: they exist only if your theme has the template.

The full template variables, fields and tags are in the [Theme Author Guide](../builtin/docs/theme-author-guide.md) and [Theme Spec](../builtin/docs/theme-spec.md). Over MCP, an agent can call `get_theme_contract` for the current site.

### Drafts, publishing, activating and previewing

- A theme has one published revision and at most one draft. A revision is a complete snapshot of its files. Every edit saves a draft; the live site does not change.
- **Publish** makes the draft the published revision and gives it a version number (`version 1`, `version 2`, and so on). If the theme is active, the live site changes at once. If it is not active, visitors see nothing new.
- **Activate** makes a theme active. Its published revision goes live, and a newer draft stays waiting. If it was never published, activating publishes its draft as version 1 and makes it live.
- **Revert** copies an older published version forward as a new revision. History is kept, a waiting draft is left alone, and a revert can itself be reverted.
- **Discard** drops a waiting draft. A theme that was never published has **Delete theme** instead, which removes the theme. A theme that has been published cannot be deleted; switch away from it to stop using it.
- **Preview** opens a signed link for 7 days that shows one revision with a banner reading `Theme preview: <slug> isn't the live theme.` It needs no sign-in, sends `noindex, nofollow`, is not cached and is not counted as a visit. It runs in a sandbox: scripts work, but as if on another site, so they can't use cookies or storage, and forms don't send. Each save makes a new link, and the old draft's link stops working.

There is no theme editor in the admin. Change files with an agent over MCP or by uploading a zip; use the admin to download, upload, preview, publish, switch and revert. Every save or upload checks the whole theme first, and a failure changes nothing. Publish and revert check the templates again.

## Before you start

If your site is not running yet, do [quickstart.md](quickstart.md) for a local site or [deploy.md](deploy.md) for an online one. You need either an AI agent connected to your site over MCP (see [agents.md](agents.md); it needs the `themes` scope) or access to `https://<your-domain>/admin/`. `<your-domain>` is your site's address, such as `example.com`.

**You, not your agent:** sign in to the admin with your passkey or your owner key, and approve any agent connection or live publish plan you have not seen.

Examples use **Avery Example**, `example.com` and slug `avery-theme`. A slug is the short name for the theme.

## Route 1: Ask an agent over MCP

This is the easiest route. The agent reads the contract, copies the built-in theme, edits a draft and gives you a `preview_url`. It must not publish or activate until you approve.

The server offers the prompt `design-a-theme`. Pick it if your agent shows MCP prompts, or paste one of these requests:

> Use the `design-a-theme` prompt with this vibe: deep green and cream, calm and readable, serif headings. Save it as a draft and give me the preview link. Do not publish or activate it.

> Use `get_theme_contract` first. Create `avery-theme` with label `Avery Theme` from `ichor-default`. Use `#2f6f73` for the accent and a cream and pale green background. Save it as a draft and give me the preview link. Do not publish or activate it yet.

The agent calls `create_theme` with `copy_from="ichor-default"`, then `save_theme_draft`, and replies with the slug and `preview_url`. The live site has not changed. To make another change:

> In `avery-theme`, change the footer to say "Notes from Avery Example at example.com." and match the accent shadow to the new green. Save it, show me the new preview link, and wait for me to say go ahead.

Publishing, activating and reverting return a plan with a `confirm_token` and change nothing on the first call. Have the agent show you the plan and preview before it makes the second call. Examples:

> Show me what publishing `avery-theme` would change.

> Go ahead and publish `avery-theme`, then switch the live site to it.

> Switch the live site back to `ichor-default`.

> Go back to version 1 of `avery-theme`.

> Discard the draft of `avery-theme` without changing the live site.

A successful save says `The live site hasn't changed.` and includes a `preview_url`. If a call returns `valid: false`, nothing was saved; fix the file and line in `issues`.

## Route 2: Download the built-in theme, edit it, upload it

This needs no MCP connection and starts from working files.

1. **You, not your agent:** open `https://<your-domain>/admin/` and sign in.
2. Click **Site** in the sidebar, then **All themes, or upload one →** in the Theme section. You are on the page headed **Themes** (`/admin/site/themes/`).
3. In the **Ichor Default** card, click **Download**. You get `ichor-default.zip`, containing one folder `ichor-default` with `theme.json`, `templates/` and `static/`.
4. Unzip it and open the folder in a text editor.
5. In `theme.json`, change the label to `Avery Theme` and the slug to `avery-theme`. The download already includes `"slug": "my-theme"`; you can keep that slug instead if you prefer. Change `author` to `Avery Example` if you like. The top of the file should start:

   ```json
   {
     "slug": "avery-theme",
     "label": "Avery Theme",
     "author": "Avery Example",
     "version": "0.1.0",
     "description": "A green and cream version of the default theme.",
     "settings": {
   ```

   `slug` cannot be `ichor-default`.
6. Make the changes in the worked example below, or your own.
7. Zip the `ichor-default` folder again. The zip must have `theme.json`, `templates/` and `static/` at its top level, or all inside one single top-level folder. Do not put a folder inside another folder.
8. On the **Themes** page, under **Upload a theme**, choose the zip in **Zip file** and click **Upload as draft**. A message says `Uploaded avery-theme as a draft. Preview it, then publish or activate it.` and a card for **Avery Theme** appears with `never published` and **A draft is waiting**.
9. Click **Preview the draft** and check the page and banner. The changes are not live yet.
10. Click **Publish and switch to it** and confirm `Publish this draft and switch the live site to it?`. The message says `avery-theme is live now.` and the card shows **on your site** and `version 1`.

To edit later, upload a new zip with the same slug. It replaces the draft and leaves the published version live. Then use **Preview the draft** and **Publish it**.

### Worked example: change colours and the footer

You edit two files: `theme.json` and `templates/base.html`.

**Colours.** `templates/base.html` already turns `theme.settings` into CSS custom properties inside its `<style>` block. These lines are part of that block (other variables sit between them):

```html
        --paper: {{ theme.settings.paper_color|default:"#f6f2ea" }};
        --accent: {{ theme.settings.accent_color|default:"#d56b30" }};
        --accent-deep: {{ theme.settings.accent_deep_color|default:"#9a4c2b" }};
        --accent-shadow: {{ theme.settings.accent_shadow_color|default:"rgba(213, 107, 48, 0.18)" }};
        --bg-start: {{ theme.settings.gradient_start_color|default:"#f5efe6" }};
        --bg-end: {{ theme.settings.gradient_end_color|default:"#fbfaf7" }};
```

`static/css/theme.css` uses those variables and can be left alone. In `theme.json`, change these existing fields under `settings.fields`:

| Field | Old `default` | New `default` |
| --- | --- | --- |
| `accent_color` | `#d56b30` | `#2f6f73` |
| `accent_deep_color` | `#9a4c2b` | `#1f4a4d` |
| `paper_color` | `#f6f2ea` | `#eef5f1` |
| `gradient_start_color` | `#f5efe6` | `#e6f0ec` |
| `gradient_end_color` | `#fbfaf7` | `#f7fbf9` |
| `accent_shadow_color` | `rgba(213, 107, 48, 0.18)` | `rgba(47, 111, 115, 0.18)` |

For example, the `accent_color` block becomes:

```json
      "accent_color": {
        "type": "color",
        "label": "Accent",
        "default": "#2f6f73"
      },
```

There is no settings form. Templates read a setting as `{{ theme.settings.<name> }}`. A static CSS file cannot read settings, so pass values through CSS variables in `base.html`.

**Footer.** In `templates/base.html`, find the `footer-meta` block:

```html
      <div class="footer-meta">
        <span>© {% now "Y" %}</span>
        <a href="/">{% author_hcard_name %}</a>
      </div>
```

Change the name and add a line under the block:

```html
      <div class="footer-meta">
        <span>© {% now "Y" %} Avery Example</span>
        <a href="/">{% author_hcard_name %}</a>
      </div>

      <p class="footer-note">Notes from Avery Example at example.com.</p>
```

`{% now "Y" %}` prints the current year, and `author_hcard_name` works without a `{% load %}` line. Save, zip, upload and preview. You should see cooler green/blue colours, the new footer text and the current year. The background pattern is still the original image; edit `static/img/pattern.svg` to change it.

## Route 3: Write one from scratch

A theme needs `theme.json` with a `slug` (for zip upload), at least one file in `templates/`, and at least one file in `static/`. Any page you leave out falls back to the site's plain template, then the built-in one.

Create this folder layout:

```
avery-notes/
  theme.json
  templates/
    base.html
  static/
    css/
      site.css
```

`theme.json`:

```json
{
  "label": "Avery Notes",
  "slug": "avery-notes",
  "settings": {
    "fields": {
      "accent": { "type": "color", "default": "#2f6f73" }
    }
  }
}
```

`templates/base.html`:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{% block title %}{{ settings.title }}{% endblock %}</title>
  <link rel="stylesheet" href="{% theme_static 'css/site.css' %}">
  <link rel="indieauth-metadata" href="{% url 'indieauth-metadata' %}">
  <link rel="authorization_endpoint" href="{% url 'indieauth-authorize' %}">
  <link rel="token_endpoint" href="{% url 'indieauth-token' %}">
  <link rel="micropub" href="{% url 'micropub-endpoint' %}">
  <link rel="webmention" href="{% url 'webmention-endpoint' %}">
  <style>
    :root {
      --accent: {{ theme.settings.accent|default:"#2f6f73" }};
    }
  </style>
  {% block head %}{% endblock %}
</head>
<body>
  <header>
    <p><a href="/">{{ settings.title }}</a></p>
    {% if menu_items %}
    <nav aria-label="Main navigation">
      {% for item in menu_items %}
      <a href="{{ item.url }}">{{ item.text }}</a>
      {% endfor %}
    </nav>
    {% endif %}
  </header>
  <main id="content">{% block content %}{% endblock %}</main>
  <footer>
    <p>© {% now "Y" %} Avery Example</p>
    {% if footer_menu_items %}
    <nav aria-label="Footer navigation">
      {% for item in footer_menu_items %}
      <a href="{{ item.url }}">{{ item.text }}</a>
      {% endfor %}
    </nav>
    {% endif %}
  </footer>
</body>
</html>
```

`static/css/site.css`:

```css
body {
  max-width: 44rem;
  margin: 2rem auto;
  padding: 0 1rem;
  font-family: system-ui, sans-serif;
  color: #14201d;
  background: #f7fbf9;
}
a { color: var(--accent); }
```

Keep the five `<link>` tags in `<head>`; without them IndieAuth sign-in, Micropub posting and incoming Webmentions stop working. `theme_static`, `static` and `author_hcard_name` work without `{% load %}`, though `{% load static author %}` is accepted.

Zip `avery-notes`, upload it on the **Themes** page with **Upload as draft**, preview it, then click **Publish and switch to it**. Because this theme only defines `base.html`, page bodies use the site's plain templates. Add `templates/core/page.html`, `templates/core/index.html`, `templates/blog/post.html` or others when you want to style them yourself.

## Theme settings and constants

Write a value once under `settings.fields` and read it as `theme.settings.<name>`:

```json
{
  "label": "Avery Notes",
  "settings": {
    "fields": {
      "accent_color": { "type": "color", "default": "#2f6f73" },
      "overlay_shadow": { "type": "color_alpha", "default": "rgba(0, 0, 0, 0.08)" },
      "layout": { "type": "select", "choices": ["wide", "narrow"], "default": "wide" }
    }
  }
}
```

Each field can have `default`, `type`, and optional `label`, `help` and `choices`. Types are `string`, `text`, `boolean`, `number`, `color`, `color_alpha` or `select`; they describe the value and do not change it. A field without `default` is missing from `theme.settings`.

Read `theme.metadata` for all of `theme.json`, and `theme.slug`, `theme.label` and `theme.static_prefix` (also on `active_theme`). Metadata is optional except `label` or `name` (and `slug` for zip upload). `version` must be a string if present. Change a constant by editing its `default` in `theme.json` and publishing.

## Turning on extra pages from a theme

These pages exist only when your theme has the template:

| Template | Address | What it shows |
| --- | --- | --- |
| `projects/index.html` | `/projects/` | Public projects, by family, with totals; `/page/projects/` redirects here |
| `projects/detail.html` | `/projects/<slug>/` | One public project and its timeline |
| `blog/stream.html` | `/stream/` | Every post in one stream; `/blog/` redirects here and the homepage no longer gets the full feed |
| `blog/archive.html` | `/writing/` | Articles by year, with search (`?q=`), tag and project filters |
| `core/now.html` | `/now/` | The page with slug `now`; `/page/now/` redirects here |
| `core/about.html` | `/about/` | The page with slug `about` next to the author card; `/page/about/` redirects here |

With no template, the address is a 404, except `/stream/`, which redirects to the posts listing. Link only to pages that are on:

```html
{% if theme_pages.now %}<a href="{{ theme_pages.now }}">Now</a>{% endif %}
{% if theme_pages.about %}<a href="{{ theme_pages.about }}">About</a>{% endif %}
{% if theme_pages.projects %}<a href="{{ theme_pages.projects }}">Projects</a>{% endif %}
{% if theme_pages.writing %}<a href="{{ theme_pages.writing }}">Writing</a>{% endif %}
{% if theme_pages.stream %}<a href="{{ theme_pages.stream }}">Stream</a>{% endif %}
```

Create the `now` and `about` pages in **Content → Pages** or with `upsert_page`; if missing, the template still renders and `page` is `None`. `/projects/` is built from public projects. The values are paths (`/now/`, `/stream/`). For each page's variables, call `get_theme_contract` or read the [Theme Author Guide](../builtin/docs/theme-author-guide.md).

## Previewing

A **Preview** or **Preview the draft** link appears on each card on the **Themes** page. It opens `https://example.com/?theme_preview=<token>`. The token sits in that URL only; clicking an ordinary link in the preview drops it and shows the live theme. To preview another page, copy `?theme_preview=<token>` onto its address, for example `https://example.com/about/?theme_preview=<token>`. Redirects generated by Ichor, such as `/blog/` to `/stream/`, keep the token.

The link lasts 7 days. Each save makes a new draft and a new link; the old link stops showing the draft.

## Undoing a change

On the theme's card on the **Themes** page:

- **Discard** removes a waiting draft. **Delete theme** removes a theme that was never published and frees its slug.
- Open **Earlier versions** and click **Go back to this** to revert. The confirmation warns that the live site changes at once if this theme is active. The message is `<slug> is back to version <number>.`, with `It is live now.` when active. The list shows up to the 10 most recent published versions.
- **Switch to this** on another theme, or the built-in theme, stops using the current one. A published theme stays in the list and cannot be deleted.

## Limits and what validation refuses

Every save or upload checks the whole theme; nothing is saved if a check fails. A failed upload does not replace the existing draft or live site.

- **Files:** exactly `theme.json` at the root plus files under `templates/` and `static/`. At least one file in each folder. At most 300 files and 25 MB total. Paths at most 200 characters; no backslashes, control characters, empty parts, `.`, `..`, or hidden names starting with a dot.
- **Endings:** under `templates/`: `.html`, `.htm`, `.txt`, `.xml`, `.md`, `.css`, `.js`, `.json`, `.svg`. Under `static/`: those plus `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.woff2`, `.ico`. `templates/` files and `theme.json` must be UTF-8 text and at most 256 KB each. `static/` files may be binary and up to 5 MB each.
- **`theme.json`:** valid non-empty JSON; `label` or `name`; `version` a string if present; `settings` and `settings.fields` objects; each field an object with a type from the seven above; for `select`, `choices` a list if given. If `slug` is present it must match the theme's slug. A new slug is lowercase letters, digits and single hyphens, at most 64 characters, no leading or trailing hyphen, and not `ichor-default`. A zip upload needs a top-level `slug`.
- **Templates:** every template must compile. Quoted names in `{% extends %}` and `{% include %}` must exist in the theme, the site's plain templates, or the built-in theme. Dynamic include names are only checked when rendered and can fail then. `{% load %}` may name only `static`, `i18n`, `l10n`, `tz`, `cache`, `author` or `theme`; the theme tags do not need loading. Limits are 40 nested includes/extends, 60 nested template tags (refused when compiling) and 16 MB of output.
- **Zips:** normal zip with stored or deflated entries; encrypted entries are refused. Only `theme.json`, `templates/` and `static/` are kept; `__MACOSX` and hidden files are skipped. More than 350 entries or oversized entries are refused. A single top-level folder is stripped; otherwise files are read from the root.

The admin shows the first five validation messages and then `And N more.`; MCP returns every issue in `issues` with file and line where known. No theme code runs on the server, and there is no build step.

## If something goes wrong

- **Upload says the zip needs a `slug`:** add `"slug": "avery-theme"` at the top level of `theme.json`. A zip from the built-in download already has `my-theme`.
- **Upload says `ichor-default is the built-in theme. Pick another slug.`:** change `slug` and `label` to your own.
- **Slug still not found:** the zip has too many folder levels. Put `theme.json`, `templates/` and `static/` at the root or inside one folder.
- **A validation message appears under Zip file:** fix what it names. Nothing was saved. If `And N more.` hides a message, use MCP to see all issues.
- **A click says `It changed in the meantime`:** another tab or agent changed the theme. Reload the **Themes** page and try again.
- **Published but not live:** the theme is not active. Click **Switch to this** on its published version, or use **Publish and switch to it**.
- **Preview looks like the live site or has no banner:** the `?theme_preview=...` part was lost, expired, or replaced by a newer save. Get a fresh link from the **Themes** page.
- **`/now/`, `/about/`, `/projects/`, `/writing/` or `/stream/` is 404:** the theme lacks that template. Add the exact path from the table above.
- **`/blog/` redirects to `/stream/`:** the theme has `templates/blog/stream.html`. Remove it to restore `/blog/`.
- **The site shows the built-in theme:** the active theme had nothing published or its storage could not be read. Check the **on your site** pill, re-publish or switch theme.

## Next

- [Theme Author Guide](../builtin/docs/theme-author-guide.md) and [Theme Spec](../builtin/docs/theme-spec.md) for every variable and rule.
- [agents.md](agents.md) for connecting an agent with the `themes` scope.
- [configuration.md](configuration.md) for site settings, menus and other admin options themes read.
- [writing.md](writing.md) for creating the pages and posts your theme shows.
- [README.md](README.md) for the rest of the documentation.
