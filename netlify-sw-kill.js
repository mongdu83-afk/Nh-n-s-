// Chỉ dùng cho link Netlify cũ (nhansu-upharma.netlify.app), 07/12/2026.
// Máy đã từng mở app cũ còn lưu sẵn trang app (service worker) nên không thấy chuyển link.
// Bản này thay thế service worker cũ: xoá bộ nhớ, tự gỡ và đưa người dùng sang link mới.
const NEW = "https://upharma-176d5.web.app";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") {
    const u = new URL(event.request.url);
    event.respondWith(Response.redirect(NEW + u.pathname + u.search + u.hash, 302));
  }
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) {}
    await self.clients.claim();
    try { await self.registration.unregister(); } catch (e) {}
    const list = await self.clients.matchAll({ type: "window" });
    for (const c of list) {
      try { const u = new URL(c.url); await c.navigate(NEW + u.pathname + u.search + u.hash); } catch (e) {}
    }
  })());
});
