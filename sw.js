// Keeps a copy of the site so the desk opens without a connection, and shows the
// notification when someone's turn comes. The newest version always wins online.
const COPY = "awla-1", SLOW = 5000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event, url = new URL(request.url);
  const ours = url.origin === location.origin, shared = ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname);
  if (request.method !== "GET" || !(ours || shared)) return;   // never the queue's own data
  // Asks the server every time, so an update never mixes old files with new ones.
  const ask = !ours ? request : request.mode === "navigate" ? new Request(request.url, { cache: "no-cache", credentials: "same-origin" }) : new Request(request, { cache: "no-cache" });
  // Waits for the whole file: a connection that drops halfway would leave a page without its style.
  const fresh = fetch(ask).then(async (answer) => (ours && answer.status === 200 ? new Response(await answer.blob(), { headers: answer.headers }) : answer));
  event.waitUntil(fresh.then(async (answer) => {
    if (!(answer.status === 200 || answer.type === "opaque")) return;
    const copy = answer.clone();
    await (await caches.open(COPY)).put(ours ? url.origin + url.pathname : request, copy);
  }).catch(() => { /* no connection */ }));
  const kept = () => caches.open(COPY).then((copy) => copy.match(ours ? url.origin + url.pathname : request));
  const soon = fresh.then((answer) => { if (answer.status === 429 || answer.status >= 500) throw new Error("busy"); return answer.clone(); });
  event.respondWith(Promise.race([soon, new Promise((_, no) => setTimeout(no, SLOW))]).catch(async () => (await kept()) || fresh.then((answer) => answer.clone())));
});

self.addEventListener("push", (event) => {
  let x = {};
  try { x = event.data.json(); } catch { /* shown with the site's name only */ }
  event.waitUntil(self.registration.showNotification(x.title || "اللي بعده", { body: x.body || "", icon: "icons/192.png", tag: `ticket-${x.code}`, renotify: true, requireInteraction: true, vibrate: [300, 120, 300], dir: "auto", data: x.code }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const page = new URL(`index.html?join=${encodeURIComponent(event.notification.data || "")}`, self.registration.scope).href;
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
    const open = all.find((c) => c.url.split("#")[0] === page);
    return open ? open.focus() : clients.openWindow(page);
  }));
});
