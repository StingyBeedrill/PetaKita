/* PetaKita Service Worker: aplikasi tetap terbuka tanpa sinyal, tile peta yang pernah dilihat/diunduh tersimpan di perangkat. */
const V = 'pk-app-v1', T = 'pk-tile-v1';
const SHELL = ['./', 'index.html', 'mandiri.js', 'manifest.webmanifest', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'ikon-180.png', 'ikon-192.png', 'ikon-512.png', 'ikon.svg'];
const LUAR = /^(tile\.openstreetmap\.org|server\.arcgisonline\.com|tile\.opentopomap\.org|tiles\.openfreemap\.org|basemaps\.cartocdn\.com|s3\.amazonaws\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|commons\.wikimedia\.org)$/;
const BERKAS = /\.(png|jpe?g|webp|pbf|mvt|woff2?)(\?|$)|\/\d+\/\d+\/\d+(\.\w+)?(\?|$)/;
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== T).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const layak = x => x && (x.ok || x.type === 'opaque');
async function batasi(c, maks) { const ks = await c.keys(); if (ks.length > maks) await Promise.all(ks.slice(0, ks.length - maks).map(k => c.delete(k))); }
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {   // berkas aplikasi: pakai salinan lokal, perbarui di latar belakang
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(h => {
      const net = fetch(r).then(x => { if (x.ok) { const k = x.clone(); caches.open(V).then(c => c.put(r, k)); } return x; }).catch(() => h);
      return h || net;
    })); return;
  }
  if (!LUAR.test(u.hostname)) return;
  if (BERKAS.test(u.pathname + u.search)) {   // tile, huruf, gambar: salinan lokal lebih dulu
    e.respondWith(caches.open(T).then(async c => {
      const h = await c.match(r); if (h) return h;
      const x = await fetch(r); if (layak(x)) { c.put(r, x.clone()); if (Math.random() < 0.02) batasi(c, 8000); } return x;
    }));
  } else {   // gaya peta, TileJSON, CSS: jaringan lebih dulu, cadangan dari salinan lokal
    e.respondWith(fetch(r).then(x => { if (layak(x)) { const k = x.clone(); caches.open(T).then(c => c.put(r, k)); } return x; }).catch(() => caches.match(r)));
  }
});
