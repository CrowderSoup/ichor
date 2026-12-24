// Makes the admin open without a connection: it keeps the newest editions, what was kept, and an empty page
// to write on. Everything else comes from the site, as ever. Signing out throws away what is saved.
importScripts("/static/site_admin/js/outbox.js");

const PAGES = "ichor-pages";
const PICTURES = "ichor-pictures";
const PARTS = "ichor-parts";
const SHARED = "ichor-shared";
const READER = "/admin/reader/";
const KEPT = "/admin/reader/kept/";
const WRITER = "/admin/posts/new/";
const NEW_PAGE = "/admin/pages/new/";
const HERE = "/admin/offline/";
const DAY = /^\/admin\/reader\/\d{4}-\d\d-\d\d\/$/;
const EDITIONS = 7;
const MOST_PICTURES = 200;
const PATIENCE = 5000;

const isSaved = (path) => path === READER || path === KEPT || DAY.test(path);
const inHtml = (text) => text.replace(/&(amp|quot|#x27|#39|lt|gt);/g, (_, name) => ({ amp: "&", quot: '"', "#x27": "'", "#39": "'", lt: "<", gt: ">" })[name]);

// --- Saving ---

const picturesIn = (text) => [...text.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/g)].map((found) => new URL(inHtml(found[1]), self.location.origin)).filter((url) => url.protocol === "https:" || url.origin === self.location.origin).map(String);

// What a page is made of, for one that nobody opened yet
const savePartsOf = async (text) => {
  const parts = await caches.open(PARTS);
  const wanted = [...text.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="(\/static\/[^"]+\.(?:js|css|svg)[^"]*)"/g)].map((found) => inHtml(found[1]));
  await Promise.all(
    wanted.map(async (url) => {
      if (await parts.match(url)) return;
      const response = await fetch(url);
      if (!response.ok) return;
      await Promise.all((await parts.keys(url.split("?")[0], { ignoreSearch: true })).map((older) => parts.delete(older)));
      await parts.put(url, response);
    }),
  );
};

const save = async (path, response) => {
  // What the page had to say, it has said.
  const text = (await response.text()).replace(/(<script id="site-admin-messages-data"[^>]*>)[\s\S]*?(<\/script>)/, "$1[]$2");
  const title = inHtml(text.match(/<title>([^<]*)/)?.[1] || "").split(" · ")[0];
  const pages = await caches.open(PAGES);
  const keep = (at) => pages.put(at, new Response(text, { headers: { "Content-Type": "text/html; charset=utf-8", "X-Saved-At": new Date().toISOString(), "X-Title": encodeURIComponent(title) } }));
  await savePartsOf(text);
  await keep(path);
  // Today's edition has no day in its address until tomorrow.
  const day = path === READER && text.match(/data-day-url="([^"]+)"/)?.[1];
  if (day && DAY.test(day)) await keep(day);
  const days = (await pages.keys()).map((request) => new URL(request.url).pathname).filter((at) => DAY.test(at)).sort().reverse();
  await Promise.all(days.slice(EDITIONS).map((at) => pages.delete(at)));
};

// The pictures of saved pages, newest pages first, and none that no page shows any more
const savePictures = async () => {
  const pages = await caches.open(PAGES);
  const paths = (await pages.keys()).map((request) => new URL(request.url).pathname).filter(isSaved);
  const wanted = new Set();
  for (const path of [READER, KEPT, ...paths.filter((at) => DAY.test(at)).sort().reverse()]) {
    const page = await pages.match(path);
    if (page) picturesIn(await page.text()).forEach((url) => wanted.size < MOST_PICTURES && wanted.add(url));
  }
  const pictures = await caches.open(PICTURES);
  const have = new Set();
  for (const request of await pictures.keys()) {
    if (wanted.has(request.url)) have.add(request.url);
    else await pictures.delete(request);
  }
  if (self.navigator.connection?.saveData) return;
  const missing = [...wanted].filter((url) => !have.has(url));
  const next = async () => {
    for (let url = missing.shift(); url; url = missing.shift()) {
      try {
        const response = await fetch(url, { mode: "no-cors", referrerPolicy: "no-referrer", credentials: "same-origin", signal: AbortSignal.timeout(20000) });
        if (response.ok || response.type === "opaque") await pictures.put(url, response);
      } catch (error) {
        if (error.name === "QuotaExceededError") return;
      }
    }
  };
  await Promise.all([next(), next(), next(), next()]);
};

// Ahead of time, so the site is told that nobody has read it yet.
const saveAhead = async (paths) => {
  for (const path of paths) {
    try {
      const response = await fetch(path, { headers: { "X-Ichor-Ahead": "1" }, redirect: "manual" });
      if (response.ok) await save(path, response);
    } catch {
      return;
    }
  }
  await savePictures();
};
const EVERYTHING = [HERE, WRITER, NEW_PAGE, READER, KEPT];

// --- Answering ---

const savedPage = async (path) => {
  const saved = await (await caches.open(PAGES)).match(path);
  if (!saved) return null;
  const text = (await saved.text()).replace("<head>", `<head><meta name="ichor-saved" content="${saved.headers.get("X-Saved-At")}">`);
  return new Response(text, { headers: { "Content-Type": "text/html; charset=utf-8" } });
};
const NOTHING = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline</title><body style="font:16px system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;color-scheme:light dark"><h1>You're offline</h1><p>Nothing is saved on this device yet.</p><p><a href="">Try again</a></p>`;

const page = async (event, path) => {
  const answer = fetch(event.request).then((response) => {
    // One with a question in its address can be filled in already. Those aren't for later.
    if (response.ok && isSaved(path) && !new URL(event.request.url).search) event.waitUntil(save(path, response.clone()).then(savePictures));
    return response;
  });
  const waited = isSaved(path) || path === WRITER || path === NEW_PAGE ? new Promise((resolve) => setTimeout(resolve, PATIENCE)).then(() => savedPage(path)) : null;
  try {
    // On a bad connection the saved one is better than a white page.
    return (waited && (await Promise.race([answer, waited]))) || (await answer);
  } catch {
    return (await savedPage(path)) || (await savedPage(HERE)) || new Response(NOTHING, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  } finally {
    answer.catch(() => {});
  }
};

// Styles, scripts and fonts. A new version has a new address.
const part = async (request) => {
  const parts = await caches.open(PARTS);
  const url = new URL(request.url);
  const saved = await parts.match(request.url);
  const lasts = url.searchParams.has("v") || url.hostname === "fonts.gstatic.com";
  if (saved && lasts && (saved.type !== "opaque" || request.mode === "no-cors")) return saved;
  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      const copy = response.clone();
      const older = url.origin === self.location.origin ? await parts.keys(url.pathname, { ignoreSearch: true }) : [];
      await Promise.all(older.map((other) => parts.delete(other)));
      await parts.put(request.url, copy);
    }
    return response;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
};

const picture = async (request) => {
  try {
    return await fetch(request);
  } catch {
    return (await (await caches.open(PICTURES)).match(request.url, { ignoreVary: true })) || Response.error();
  }
};

// Something shared from another app: pictures wait here for the writer, and an address becomes a bookmark.
const shared = async (request) => {
  const data = await request.formData();
  const said = (name) => String(data.get(name) || "").trim();
  const files = data.getAll("photos").filter((file) => file.size);
  const about = said("url") || said("text").match(/https?:\/\/\S+/)?.[0] || "";
  const text = [said("title"), said("text").replace(about, "").trim()].filter((words, i, both) => words && both.indexOf(words) === i).join("\n\n");
  const query = new URLSearchParams();
  if (files.length) {
    const waiting = await caches.open(SHARED);
    await Promise.all((await waiting.keys()).map((old) => waiting.delete(old)));
    await Promise.all(files.map((file, i) => waiting.put(`/shared/${i}/${encodeURIComponent(file.name || "photo")}`, new Response(file, { headers: { "Content-Type": file.type } }))));
    query.set("kind", "photo");
    query.set("shared", "1");
    if (text || about) query.set("text", [text, about].filter(Boolean).join("\n\n"));
  } else if (about) {
    query.set("kind", "bookmark");
    query.set("about", about);
  } else {
    query.set("kind", "note");
    query.set("text", text);
  }
  return Response.redirect(`${WRITER}?${query}`, 303);
};

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const here = url.origin === self.location.origin;
  if (request.method === "POST" && here && url.pathname === "/admin/write/share/") return event.respondWith(shared(request));
  if (request.method !== "GET") return;
  if (request.mode === "navigate") {
    if (here && url.pathname.startsWith("/admin/") && !url.pathname.startsWith("/admin/login/")) event.respondWith(page(event, url.pathname));
  } else if (request.destination === "image") event.respondWith(picture(request));
  else if ((here && url.pathname.startsWith("/static/")) || ["fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) event.respondWith(part(request));
});
self.addEventListener("message", (event) => event.data?.save && event.waitUntil(saveAhead(event.data.save === "everything" ? EVERYTHING : event.data.save)));
self.addEventListener("sync", (event) => event.tag === "outbox" && event.waitUntil(self.ichorOutbox.send()));
// While nobody looks, in browsers that allow it: the morning's edition is there before the connection is needed.
self.addEventListener("periodicsync", (event) => event.tag === "edition" && event.waitUntil(saveAhead(EVERYTHING)));
