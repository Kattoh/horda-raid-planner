// Service worker del Raid Planner: permite instalar la web como app y recibe los avisos al celular.
// Siempre pide la versión nueva a internet; si no hay conexión, usa la guardada.
const CACHE = 'raidplanner-v7';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Solo archivos de esta web; Supabase, Discord y Blizzard van directo a internet
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Los videos se piden por partes y no se guardan en el celular
  if (new URL(req.url).pathname.includes('/media/') || req.headers.has('range')) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./')))
  );
});

// ---------- Avisos al celular ----------
// El servidor manda {title, body, url, tag, at}. En el texto, {at} y {time} se
// reemplazan por la fecha y hora de la raid en la hora de este dispositivo.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const fmt = (opt) => { try { return d.at ? new Date(d.at).toLocaleString('es-CL', opt) : ''; } catch (_) { return ''; } };
  const body = String(d.body || '')
    .replace('{at}', fmt({ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))
    .replace('{time}', fmt({ hour: '2-digit', minute: '2-digit' }));
  e.waitUntil(self.registration.showNotification(d.title || 'Horda de aventura', {
    body, icon: 'icons/icon-192.png', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || './' },
  }));
});

// Al tocar el aviso se abre la web (o se usa la pestaña que ya estaba abierta)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
        return c.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w));
      }
    }
    return self.clients.openWindow(url);
  }));
});
