// What was said or written without a connection, until the site has it. Pages use this and so does sw.js,
// which can send it after the app was closed.
self.ichorOutbox = (() => {
  const news = "BroadcastChannel" in self ? new BroadcastChannel("ichor-outbox") : null;
  const within = async (mode, use) => {
    const db = await new Promise((resolve, reject) => {
      const opening = indexedDB.open("ichor", 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore("outbox", { keyPath: "id" });
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const change = db.transaction("outbox", mode);
        const answer = {};
        use(change.objectStore("outbox"), answer);
        change.oncomplete = () => resolve(answer.value);
        change.onerror = change.onabort = () => reject(change.error);
      });
    } finally {
      db.close();
    }
  };
  const all = async () => {
    const items = await within("readonly", (store, answer) => {
      store.getAll().onsuccess = (event) => (answer.value = event.target.result);
    });
    return items.sort((a, b) => a.at - b.at);
  };
  const get = (id) =>
    within("readonly", (store, answer) => {
      store.get(id).onsuccess = (event) => (answer.value = event.target.result);
    });
  // `id` is what it is about, so something newer about the same thing takes its place.
  const put = async (item) => {
    await within("readwrite", (store) => store.put({ at: Date.now(), ...item }));
    news?.postMessage("changed");
    // Not in every browser. The others send when the app is opened.
    self.navigator.serviceWorker?.ready.then((worker) => worker.sync?.register("outbox")).catch(() => {});
  };
  // With `at`, only if it is still the same one
  const remove = async (id, at) => {
    await within("readwrite", (store) => {
      store.get(id).onsuccess = (event) => event.target.result && (!at || event.target.result.at === at) && store.delete(id);
    });
    news?.postMessage("changed");
  };

  const locks = self.navigator.locks;
  // The writer keeps what it has open, and saves that itself.
  const isOpen = (id) => (locks ? locks.request(`ichor-writing-${id}`, { ifAvailable: true }, (lock) => !lock) : false);
  const hold = (id) => locks?.request(`ichor-writing-${id}`, () => new Promise(() => {}));

  const sendAll = async () => {
    const sent = [];
    for (const item of await all()) {
      if (item.stuck || (item.draft && (await isOpen(item.id)))) continue;
      const data = new FormData();
      item.fields.forEach(([name, value]) => data.append(name, value));
      let response;
      let answer;
      try {
        response = await fetch(item.url, { method: "POST", body: data, headers: { Accept: "application/json" } });
        answer = await response.json();
      } catch {
        break; // no connection, or something in between that isn't the site
      }
      if (response.status === 401) return { sent, signedOut: true };
      if (response.status >= 500) break;
      if (response.ok) {
        await remove(item.id, item.at);
        sent.push(item);
      } else {
        // Sending it again wouldn't help. Someone has to look.
        await put({ ...item, stuck: answer.text || Object.values(answer.errors || {}).flat()[0] || "The site didn't take it." });
      }
    }
    return { sent };
  };
  // One at a time, whichever page or worker begins
  const send = () => (locks ? locks.request("ichor-outbox", sendAll) : sendAll());

  return { all, get, put, remove, send, hold, watch: (run) => news && new BroadcastChannel("ichor-outbox").addEventListener("message", run) };
})();
