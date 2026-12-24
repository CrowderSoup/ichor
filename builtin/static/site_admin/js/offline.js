// On every admin page: the app that opens without a connection, and what still has to go out.
(() => {
  const { pushToast } = window.siteAdmin;
  const outbox = window.ichorOutbox;
  const saved = document.querySelector('meta[name="ichor-saved"]')?.content;
  const make = (tag, className, ...children) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.append(...children);
    return element;
  };
  const link = (label, href) => Object.assign(make("a", "wb-link", label), { href });
  const when = (iso) => {
    const at = new Date(iso);
    const today = at.toDateString() === new Date().toDateString();
    return at.toLocaleString([], { ...(today ? {} : { weekday: "short", month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });
  };
  const things = (count) => (count === 1 ? "1 thing" : `${count} things`);

  // A line on top: whether this is a saved page, and what waits
  const line = make("div", "wb-away");
  line.setAttribute("role", "status");
  line.hidden = true;
  const isHere = location.pathname === "/admin/offline/";
  document.querySelector(".wb-main, .wb-sheet")?.prepend(line);
  let items = [];
  const draw = () => {
    const stuck = items.filter((item) => item.stuck).length;
    const waiting = items.length - stuck;
    const parts = [];
    drawWaiting();
    // It says all of this itself.
    if (here) return;
    if (!navigator.onLine) parts.push("You're offline.");
    if (saved) parts.push(`This page was saved ${when(saved)}.`);
    if (waiting) parts.push(`${things(waiting)} ${waiting === 1 ? "goes" : "go"} out when your site can be reached.`);
    if (stuck) parts.push(`${things(stuck)} didn't go through.`);
    line.replaceChildren(make("span", "", parts.join(" ")));
    if (items.length) line.append(link("See what", "/admin/offline/"));
    if (saved && navigator.onLine) line.append(link("Get the newest", location.href));
    line.classList.toggle("wb-stuck", stuck > 0);
    line.hidden = !parts.length;
  };
  const look = async () => {
    items = await outbox.all().catch(() => []);
    draw();
  };

  // The page about this device, which also stands in for one that isn't saved
  const here = document.querySelector("[data-device]");
  if (here && !isHere) {
    here.querySelector("h1").textContent = "You're offline";
    here.querySelector("[data-lead]").textContent = "That page isn't saved on this device. This is what you have with you.";
  }
  const drawWaiting = () => {
    const list = here?.querySelector("[data-waiting-list]");
    if (!list) return;
    list.hidden = !items.length;
    list.querySelector("div").replaceChildren(
      ...items.map((item) => {
        const words = make("div", "wb-grow", make("b", "", item.what), ...(item.title ? [" ", item.title] : []));
        if (item.said) words.append(make("p", "wb-said", item.said));
        words.append(make("p", "wb-mono", item.stuck ? `${item.stuck}` : `Since ${when(item.at)}`));
        const drop = make("button", "wb-link", item.draft ? "Throw away" : "Cancel");
        drop.type = "button";
        drop.addEventListener("click", async () => {
          if (item.draft && !confirm("Throw away what you wrote? It isn't anywhere else.")) return;
          await outbox.remove(item.id);
          look();
        });
        const row = make("div", "wb-row", words);
        if (item.draft) row.append(link("Open", item.href));
        else if (item.stuck) {
          const again = make("button", "wb-link", "Try again");
          again.type = "button";
          again.addEventListener("click", async () => {
            await outbox.put({ ...item, stuck: "" });
            sendNow();
          });
          row.append(again);
        }
        row.append(drop);
        return row;
      }),
    );
  };
  const drawPages = async () => {
    const list = here?.querySelector("[data-saved-list]");
    if (!list || !window.caches) return;
    const pages = await caches.open("ichor-pages");
    const rows = [];
    for (const request of await pages.keys()) {
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith("/admin/reader/") || pathname === "/admin/reader/") continue;
      const { headers } = await pages.match(request);
      const day = pathname.match(/(\d{4})-(\d\d)-(\d\d)/);
      const name = decodeURIComponent(headers.get("X-Title"));
      const label = day ? `${name}, ${new Date(day[1], day[2] - 1, day[3]).toLocaleDateString([], { month: "long", day: "numeric" })}` : "What you kept";
      rows.push([pathname, make("div", "wb-row", make("div", "wb-grow", link(label, pathname), make("p", "wb-mono", `Saved ${when(headers.get("X-Saved-At"))}`)))]);
    }
    rows.sort(([a], [b]) => (a < b ? 1 : -1));
    list.querySelector("div").replaceChildren(...rows.map(([, row]) => row));
    list.querySelector("[data-empty]").hidden = rows.length > 0;
  };

  const sendNow = async () => {
    const { sent, signedOut } = await outbox.send().catch(() => ({ sent: [] }));
    if (sent.length) {
      pushToast({ level: "success", text: sent.length === 1 ? `${sent[0].what} went out.` : `${things(sent.length)} went out.` });
      if (!saved) saveSoon();
    }
    if (signedOut) pushToast({ level: "warning", text: `Sign in to send ${things(items.length)}.`, link: { url: "/admin/", label: "Sign in" } });
    look();
  };

  // Saving. After something changed on this page, the saved one is old.
  const tell = (save) => navigator.serviceWorker?.ready.then((worker) => worker.active?.postMessage({ save }));
  let timer;
  const saveSoon = () => {
    if (!location.pathname.startsWith("/admin/reader/")) return;
    clearTimeout(timer);
    timer = setTimeout(() => navigator.onLine && tell([...new Set([location.pathname, "/admin/reader/kept/"])].filter((path) => /\/reader\/(kept\/|[\d-]{10}\/)?$/.test(path))), 2500);
  };
  document.addEventListener("reader:changed", saveSoon);
  document.addEventListener("quick:done", saveSoon);
  if (navigator.serviceWorker && !saved) {
    navigator.serviceWorker.register("/static/site_admin/sw.js", { scope: "/admin/" }).catch(() => {});
    navigator.serviceWorker.ready.then(async (worker) => {
      const last = Number(localStorage.getItem("ichor-saved-ahead"));
      const has = await caches.has("ichor-pages");
      if (navigator.onLine && (!has || Date.now() - last > 30 * 60000)) {
        localStorage.setItem("ichor-saved-ahead", Date.now());
        tell("everything");
      }
      worker.periodicSync?.register("edition", { minInterval: 6 * 3600000 }).catch(() => {});
    });
  }

  // Signing out clears this device, so ask first when something would be lost.
  document.querySelectorAll('form[action$="/admin/logout/"]').forEach((form) =>
    form.addEventListener("submit", (event) => {
      if (items.length && !confirm(`${things(items.length)} you did without a connection ${items.length === 1 ? "hasn't" : "haven't"} gone out. Logging out throws that away.`)) event.preventDefault();
    }),
  );

  Object.assign(window.siteAdmin, { isSaved: Boolean(saved), offlineLook: look });
  outbox.watch(look);
  addEventListener("online", () => setTimeout(sendNow, 800));
  addEventListener("offline", draw);
  document.addEventListener("visibilitychange", () => !document.hidden && items.some((item) => !item.stuck) && sendNow());
  look().then(() => items.some((item) => !item.stuck) && sendNow());
  drawPages();
})();
