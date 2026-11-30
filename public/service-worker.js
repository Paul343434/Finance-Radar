const offlinePage = '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finance Radar · offline</title><style>body{margin:2rem;background:#090909;color:#f5f5f5;font:1rem system-ui}button{background:#ffffff;color:#111111;border:0;border-radius:8px;padding:.75rem 1rem;font:inherit}</style><h1>Finance Radar</h1><p>Verbinde dein Handy mit dem Internet, um aktuelle Kurse zu laden.</p><button onclick="location.reload()">Erneut versuchen</button></html>';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, { cache: 'no-store' }).catch(() => new Response(offlinePage, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
  })));
});
