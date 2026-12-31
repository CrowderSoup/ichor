// The admin used to keep pages on the device. It doesn't any more, so this only clears that away, wherever it still is.
addEventListener("install", () => skipWaiting());
addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith("ichor-")) await caches.delete(name);
      indexedDB.deleteDatabase("ichor");
      await registration.unregister();
    })(),
  ),
);
