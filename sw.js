/* FlexiMed service worker: keeps the app and its partner data usable offline.
   Backend calls (Supabase) always go to the network. */
const VERSION = 'fm-v4';
const SHELL = ['./', 'index.html', 'admin.html', 'manifest.webmanifest', 'assets/app.css?v=1', 'assets/config.js?v=1', 'assets/i18n.js?v=3',
  'assets/data.js?v=1', 'assets/core.js?v=3', 'assets/patient.js?v=3', 'qr.html', 'assets/img/icon-192.png', 'assets/img/ehealthflex-logo.png',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { mode: u.startsWith('http') ? 'cors' : 'same-origin' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.hostname.endsWith('supabase.co') || u.hostname.endsWith('jit.si')) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: u.origin === location.origin && !u.search.includes('v=') });
    const net = fetch(e.request).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
