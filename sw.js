// PLATELI V4 · service worker for the admin notifications (registered only when an admin turns push on).
// No fetch handler: it never caches or changes the site.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "PLATELI", body: e.data ? e.data.text() : "" }; }
  e.waitUntil((async () => {
    // an open admin page reloads its orders at once (and rings)
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    wins.forEach((w) => w.postMessage({ type: "plateli-push", order: d.order || null }));
    await self.registration.showNotification(d.title || "PLATELI", {
      body: d.body || "", tag: d.tag || "plateli", renotify: true, requireInteraction: true,
      icon: "/img/icon-192.png", badge: "/img/badge-96.png", vibrate: [200, 100, 200, 100, 300],
      data: { url: d.url || "/#admin" },
    });
    // receipt: this device showed it (signed by the server, so it cannot be faked)
    if (d.ack && d.ev && d.dk) {
      try { await fetch("/api/notify-hook?p=push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ev: d.ev, dk: d.dk, ack: d.ack }) }); } catch {}
    }
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/#admin", self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) {
        await w.focus();
        if (!w.url.includes("#admin") && "navigate" in w) await w.navigate(url);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
