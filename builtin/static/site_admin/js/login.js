// Signed out, so nothing private stays here to read. What was written and not sent does.
window.caches?.keys().then((names) => names.filter((name) => ["ichor-pages", "ichor-pictures"].includes(name)).forEach((name) => caches.delete(name)));
