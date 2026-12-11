/* PetaKita - MODE MANDIRI. Dipakai otomatis bila server Java tidak ada (mis. aplikasi di HP yang dipasang dari hosting statis).
   Mengganti panggilan /api/* dengan logika yang berjalan di perangkat dan memanggil layanan peta publik langsung dari peramban.
   Laporan, parkir, dan ulasan tersimpan di perangkat ini saja (tidak dibagikan ke pengguna lain). */
(() => {
'use strict';
// ---- Konfigurasi: ganti ke server Anda sendiri bila perlu ----
const K = {
  osrm: { mobil: 'https://routing.openstreetmap.de/routed-car', motor: 'https://routing.openstreetmap.de/routed-car', sepeda: 'https://routing.openstreetmap.de/routed-bike', jalan: 'https://routing.openstreetmap.de/routed-foot' },
  photon: 'https://photon.komoot.io/api/', nominatim: 'https://nominatim.openstreetmap.org', overpass: 'https://overpass-api.de/api/interpreter',
  aq: 'https://air-quality-api.open-meteo.com/v1/air-quality', tileJalan: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maksTile: 600 };
const PK = window.PK = { mandiri: false, tileJalan: K.tileJalan, konfig: K };
const asli = window.fetch.bind(window);
class Gal extends Error { constructor(s, m) { super(m); this.s = s; } }
const resp = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
PK.ready = asli('/api/status', { cache: 'no-store' }).then(r => (r.ok && (r.headers.get('content-type') || '').includes('json')) ? r.json() : Promise.reject()).then(() => false, () => true).then(m => (PK.mandiri = m));
window.fetch = async (url, opt) => {
  const u = typeof url === 'string' ? url : url.url;
  if (!u.startsWith('/api/') || !(await PK.ready)) return asli(url, opt);
  return tangani(u, opt || {});
};
async function tangani(u, opt) {
  const url = new URL(u, location.origin), m = (opt.method || 'GET').toUpperCase(), h = H[m + ' ' + url.pathname];
  try {
    if (!h) return resp(404, { error: 'Endpoint tidak ditemukan' });
    return resp(200, await h(m === 'GET' ? Object.fromEntries(url.searchParams) : (opt.body ? JSON.parse(opt.body) : {})));   // GET menerima query, POST/DELETE menerima isi permintaan
  } catch (e) { if (e instanceof Gal) return resp(e.s, { error: e.message }); console.error(e); return resp(500, { error: 'Kesalahan: ' + e.message }); }
}

// ---- util ----
const klem = (v, a, b) => Math.max(a, Math.min(b, v)), s = o => o == null ? '' : String(o), n = (o, d) => typeof o === 'number' && isFinite(o) ? o : d;
const r1 = v => isNaN(v) ? null : Math.round(v * 10) / 10;
function jarak(a1, o1, a2, o2) { const R = 6371008.8, t = Math.PI / 180, dp = (a2 - a1) * t, dl = (o2 - o1) * t, h = Math.sin(dp / 2) ** 2 + Math.cos(a1 * t) * Math.cos(a2 * t) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))); }
function jarakKePolyline(lat, lon, g) {
  const kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 110540; let best = Infinity;
  for (let i = 0; i + 1 < g.length; i++) {
    const ax = (g[i][0] - lon) * kx, ay = (g[i][1] - lat) * ky, bx = (g[i + 1][0] - lon) * kx, by = (g[i + 1][1] - lat) * ky, dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? klem(-(ax * dx + ay * dy) / L, 0, 1) : 0; best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  } return best;
}
function koordinat(q) { const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(q || ''); if (!m) return null; const a = +m[1], o = +m[2]; return Math.abs(a) > 90 || Math.abs(o) > 180 ? null : [a, o]; }
const titik = t => { const k = koordinat(t); if (!k) throw new Gal(400, "Format titik harus 'lat,lon'"); return k; };
const num = (q, k) => { const v = parseFloat(q[k]); if (isNaN(v)) throw new Gal(400, 'Parameter wajib: ' + k); return v; };
const potong = (x, m) => s(x).replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, m);
const simpan = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { throw new Gal(507, 'Penyimpanan perangkat penuh: hapus data lama lalu coba lagi'); } };
const muat = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const memo = new Map();
async function ext(url, { post, ttl = 0, nom = false } = {}) {
  const key = url + '#' + (post || ''), h = memo.get(key); if (h && Date.now() - h.t < ttl) return h.v;
  if (nom) await giliranNominatim();
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 25000); let r;
  try { r = await asli(url, post ? { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: post, signal: ac.signal } : { signal: ac.signal }); }
  catch (e) { throw new Gal(502, 'Layanan eksternal tidak terjangkau: ' + (e.name === 'AbortError' ? 'waktu habis' : 'periksa koneksi internet')); } finally { clearTimeout(to); }
  if (!r.ok) throw new Gal(502, 'Layanan eksternal membalas HTTP ' + r.status + ' (' + url.split('?')[0] + ')');
  let v; try { v = await r.json(); } catch (e) { throw new Gal(502, 'Balasan layanan eksternal tidak valid (server mungkin sibuk)'); }
  if (memo.size > 300) memo.clear(); memo.set(key, { t: Date.now(), v }); return v;
}
let nomQ = Promise.resolve(), nomLast = 0;
const giliranNominatim = () => { const p = nomQ.then(async () => { const w = nomLast + 1100 - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); nomLast = Date.now(); }); nomQ = p.catch(() => {}); return p; };

// ---- geocoding & POI ----
const tempat = (nama, alamat, lat, lon, jenis) => ({ nama, alamat, lat, lon, jenis });
async function saran(q, lat, lon) {
  const k = koordinat(q); if (k) return [tempat(k[0].toFixed(5) + ', ' + k[1].toFixed(5), 'Titik koordinat', k[0], k[1], 'koordinat')];
  if (!q || q.trim().length < 2) return [];
  const j = await ext(K.photon + '?q=' + encodeURIComponent(q.trim()) + '&limit=7' + (isNaN(lat) ? '' : '&lat=' + lat + '&lon=' + lon), { ttl: 60000 }), out = [];
  for (const f of j.features || []) {
    const p = f.properties || {}, c = (f.geometry || {}).coordinates || []; if (c.length < 2) continue;
    const bag = []; if (p.street) bag.push(p.street + (p.housenumber ? ' ' + p.housenumber : ''));
    for (const key of ['district', 'city', 'state', 'country']) if (p[key] && !bag.includes(p[key])) bag.push(p[key]);
    out.push(tempat(p.name || p.street || 'Tanpa nama', bag.join(', '), c[1], c[0], s(p.osm_value)));
  } return out;
}
const KAT = { restoran: '["amenity"~"^(restaurant|fast_food|food_court)$"]', kafe: '["amenity"="cafe"]', spbu: '["amenity"="fuel"]', atm: '["amenity"~"^(atm|bank)$"]', kesehatan: '["amenity"~"^(hospital|clinic|pharmacy|doctors)$"]',
  masjid: '["amenity"="place_of_worship"]', minimarket: '["shop"~"^(convenience|supermarket)$"]', parkir: '["amenity"="parking"]', hotel: '["tourism"~"^(hotel|guest_house|hostel)$"]' };
const overpass = (q, ttl) => ext(K.overpass, { post: 'data=' + encodeURIComponent(q), ttl });
async function poi(lat, lon, r, kat) {
  const j = await overpass(`[out:json][timeout:20];nwr(around:${Math.min(r, 3000)},${lat},${lon})${KAT[kat] || '["amenity"]'}["name"];out center 40;`, 120000), out = [];
  for (const e of j.elements || []) {
    const t = e.tags || {}, c = e.center || e; if (c.lat == null) continue; const id = e.type + '/' + e.id, wm = s(t.wikimedia_commons);
    let foto = s(t.image); if (!foto.startsWith('https://')) foto = wm.startsWith('File:') ? 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(wm.slice(5)) + '?width=480' : '';
    out.push({ id, nama: s(t.name), jenis: s(t.amenity || t.shop || t.tourism), lat: c.lat, lon: c.lon, alamat: (s(t['addr:street']) + ' ' + s(t['addr:housenumber']) + ' ' + s(t['addr:city'] || t['addr:suburb'])).trim(),
      jam: s(t.opening_hours), telepon: s(t.phone || t['contact:phone'] || t['contact:mobile']), situs: s(t.website || t['contact:website']), foto, jarak: Math.round(jarak(lat, lon, c.lat, c.lon)), ulasan: ringkasUlasan(id) });
  } return out.sort((a, b) => a.jarak - b.jarak);
}
async function udara(pts) {
  const res = pts.map(() => [NaN, NaN]);
  try {
    let j = await ext(K.aq + '?latitude=' + pts.map(p => p[0].toFixed(4)).join(',') + '&longitude=' + pts.map(p => p[1].toFixed(4)).join(',') + '&current=pm2_5,us_aqi', { ttl: 600000 });
    if (!Array.isArray(j)) j = [j]; j.slice(0, res.length).forEach((x, i) => { const c = x.current || {}; res[i] = [n(c.pm2_5, NaN), n(c.us_aqi, NaN)]; });
  } catch (e) { console.warn('Data kualitas udara tidak tersedia:', e.message); }
  return res;
}
const kategoriPm25 = p => isNaN(p) ? 'Tidak ada data' : p <= 12 ? 'Baik' : p <= 35.4 ? 'Sedang' : p <= 55.4 ? 'Tidak sehat bagi kelompok sensitif' : p <= 150.4 ? 'Tidak sehat' : p <= 250.4 ? 'Sangat tidak sehat' : 'Berbahaya';

// ---- laporan hambatan (lokal di perangkat) ----
const JENIS = { banjir: [8, 1], rob: [12, 1], hajatan: [12, 1], pasar: [6, 0], jalan_rusak: [720, 0], kecelakaan: [3, 0], lain: [12, 0] };
const NAMA_HAMBATAN = { banjir: 'Genangan banjir', rob: 'Banjir rob', hajatan: 'Jalan ditutup (hajatan)', pasar: 'Pasar tumpah', jalan_rusak: 'Jalan rusak parah', kecelakaan: 'Kecelakaan', lain: 'Hambatan lain' };
function laporanAktif() { const a = muat('pk.laporan', []), b = a.filter(r => Date.now() - r.waktu <= (JENIS[r.jenis] || JENIS.lain)[0] * 3600000); if (b.length !== a.length) simpan('pk.laporan', b); return b; }

// ---- lalu lintas: pola historis + data simulasi lokal ----
const SEL = 0.0015, BEBAS = 40 / 3.6, TTL = 600000, LALIN = new Map();
function historis() { const d = new Date(), h = d.getHours(), wk = d.getDay() === 0 || d.getDay() === 6; if (wk) return h >= 10 && h < 21 ? 0.65 : 0.9; return h >= 6 && h < 9 ? 0.5 : h >= 16 && h < 20 ? 0.42 : h >= 9 && h < 16 ? 0.7 : h >= 20 && h < 23 ? 0.8 : 0.95; }
function rasio(lat, lon) { const c = LALIN.get(Math.floor(lat / SEL) + ',' + Math.floor(lon / SEL)); return c && Date.now() - c.t < TTL ? [klem(c.ema / BEBAS, 0.05, 1), 1] : [historis(), 0]; }
const warna = r => r >= 0.65 ? '#1fa463' : r >= 0.35 ? '#f2b01e' : '#d93a2f', status = r => r >= 0.65 ? 'lancar' : r >= 0.35 ? 'padat' : 'macet';
function rng(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function simulasi(lat, lon, geometri) {
  const now = Date.now(), R = rng(Math.floor(lat * 1000) + Math.floor(now / TTL)), dasar = historis(), pts = [], gauss = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(2 * Math.PI * R());
  if (geometri && geometri.length) { let prev = null; for (const c of geometri) { if (prev) { const k = Math.max(1, Math.ceil(jarak(prev[1], prev[0], c[1], c[0]) / 60)); for (let q = 1; q <= k; q++) pts.push([prev[0] + (c[0] - prev[0]) * q / k, prev[1] + (c[1] - prev[1]) * q / k]); } prev = c; } }
  else for (let a = -12; a <= 12; a++) for (let b = -12; b <= 12; b++) if (R() < 0.18) pts.push([lon + b * SEL, lat + a * SEL]);
  const fase = R() * 6; let c = 0;
  pts.slice(0, 4000).forEach((p, k) => { const r = klem(dasar + 0.32 * Math.sin(k / 9 + fase) + gauss() * 0.08, 0.08, 1); LALIN.set(Math.floor(p[1] / SEL) + ',' + Math.floor(p[0] / SEL), { i: Math.floor(p[1] / SEL), j: Math.floor(p[0] / SEL), ema: r * BEBAS, t: now }); c++; });
  return c;
}

// ---- rute ----
function teks(type, mod, nama, exit) {
  const ke = nama ? ' ke ' + nama : '', di = nama ? ' di ' + nama : '';
  const arah = { left: 'kiri', right: 'kanan', 'slight left': 'serong kiri', 'slight right': 'serong kanan', 'sharp left': 'tajam ke kiri', 'sharp right': 'tajam ke kanan' }[mod] || '';
  switch (type) {
    case 'depart': return 'Mulai perjalanan' + (nama ? ' menuju ' + nama : '');
    case 'arrive': return 'Anda telah tiba di tujuan' + (mod === 'left' ? ', tujuan di sebelah kiri' : mod === 'right' ? ', tujuan di sebelah kanan' : '');
    case 'fork': return 'Ambil percabangan ' + (arah || 'lurus') + ke;
    case 'merge': return 'Bergabung' + ke;
    case 'on ramp': return 'Ambil jalur masuk ' + arah + ke;
    case 'off ramp': return 'Ambil jalur keluar ' + arah + ke;
    case 'roundabout': case 'rotary': case 'roundabout turn': return 'Masuk bundaran' + (exit > 0 ? ', ambil jalur keluar ke-' + exit : '') + ke;
    case 'exit roundabout': case 'exit rotary': return 'Keluar dari bundaran' + ke;
    default:
      if (mod === 'uturn') return 'Putar balik' + di;
      if (mod === 'straight' || !mod) return (type === 'continue' || type === 'new name' ? 'Lanjutkan lurus' : 'Lurus') + di;
      return 'Belok ' + arah + ke;
  }
}
const KELAS = { motorway: 1.3, trunk: 1.3, primary: 1.25, secondary: 1.1, tertiary: 1.0, residential: 0.95, unclassified: 0.95, service: 0.95, living_street: 0.85, pedestrian: 0.75, footway: 0.75, cycleway: 0.75, path: 0.75, track: 0.8 };
function baca(o) {
  const r = { g: ((o.geometry || {}).coordinates || []).map(c => [c[0], c[1]]), langkah: [], peringatan: [], jarak: n(o.distance, 0), durasi: n(o.duration, 0), durasiLalin: 0, faktor: 1, langsung: 0, pm25: NaN, aqi: NaN, mult: 1, dosis: NaN, metrik: 0, parah: 0, sempit: 0, label: 'Alternatif', alasan: '', datakelas: false };
  if (r.g.length < 2) throw new Gal(400, 'Geometri rute kosong');
  for (const lg of o.legs || []) for (const st of lg.steps || []) {
    const mv = st.maneuver || {}, nama = st.name || st.ref || '';
    r.langkah.push({ teks: teks(s(mv.type), s(mv.modifier), nama, n(mv.exit, 0)), jarak: Math.round(n(st.distance, 0)), durasi: Math.round(n(st.duration, 0)), lokasi: mv.location || [], tipe: s(mv.type), jalan: nama });
  } return r;
}
function lalinRute(r, moda) {
  let tot = 0, sf = 0, live = 0;
  for (let i = 0; i + 1 < r.g.length; i++) {
    const a = r.g[i], b = r.g[i + 1], d = jarak(a[1], a[0], b[1], b[0]), k = Math.max(1, Math.ceil(d / 150));
    for (let q = 0; q < k; q++) { const t = (q + 0.5) / k, rs = rasio(a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t); sf += d / k / Math.max(0.25, rs[0]); live += rs[1] * d / k; tot += d / k; }
  }
  const f = tot ? sf / tot : 1; r.faktor = moda === 'mobil' ? f : moda === 'motor' ? 1 + (f - 1) * 0.7 : 1; r.langsung = tot ? live / tot : 0; r.durasiLalin = r.durasi * r.faktor;
}
function hambatan(r, lap) {
  let mnLa = 90, mxLa = -90, mnLo = 180, mxLo = -180; for (const p of r.g) { mnLa = Math.min(mnLa, p[1]); mxLa = Math.max(mxLa, p[1]); mnLo = Math.min(mnLo, p[0]); mxLo = Math.max(mxLo, p[0]); }
  for (const h of lap) {
    if (h.lat < mnLa - 0.001 || h.lat > mxLa + 0.001 || h.lon < mnLo - 0.001 || h.lon > mxLo + 0.001 || jarakKePolyline(h.lat, h.lon, r.g) > 40) continue;
    if (h.parah) r.parah++;
    r.peringatan.push({ jenis: h.jenis, teks: (NAMA_HAMBATAN[h.jenis] || 'Hambatan') + ' dilaporkan warga' + (h.catatan ? ': ' + h.catatan : ''), lat: h.lat, lon: h.lon, parah: !!h.parah, id: h.id });
  }
}
async function jalanOSM(r, moda, knd) {
  try {
    const panjang = new Map(), lok = new Map();
    for (const st of r.langkah) if (st.jalan) { panjang.set(st.jalan, (panjang.get(st.jalan) || 0) + st.jarak); if (!lok.has(st.jalan)) lok.set(st.jalan, st.lokasi); }
    if (!panjang.size) return;
    const stride = Math.max(1, Math.floor(r.g.length / 120)), pts = []; for (let i = 0; i < r.g.length; i += stride) pts.push(r.g[i][1].toFixed(5), r.g[i][0].toFixed(5));
    const z = r.g[r.g.length - 1]; pts.push(z[1].toFixed(5), z[0].toFixed(5));
    const j = await overpass(`[out:json][timeout:25];way(around:20,${pts.join(',')})["highway"]["name"];out tags;`, 600000), tag = new Map();
    for (const e of j.elements || []) { const t = e.tags || {}; if (!tag.has(t.name)) tag.set(t.name, t); }
    r.datakelas = true; let sum = 0; const cek = moda === 'mobil' && (knd === 'suv' || knd === 'mobil'), batas = knd === 'suv' ? 4.5 : 3.5;
    for (const [nama, pj] of panjang) {
      const t = tag.get(nama); if (!t) { sum += pj; continue; }
      const hw = s(t.highway); sum += pj * (KELAS[hw] ?? 1); if (!cek) continue;
      const lebar = parseFloat(s(t.width).replace(/[^0-9.]/g, '')), sempit = !isNaN(lebar) ? lebar < batas : (hw === 'track' || hw === 'living_street' || hw === 'service');
      if (sempit) { r.sempit++; const l = lok.get(nama) || [];
        r.peringatan.push({ jenis: 'jalan_sempit', teks: nama + (isNaN(lebar) ? ' diduga sempit (jalan lingkungan)' : ' selebar sekitar ' + lebar.toFixed(1) + ' m') + '; berisiko sulit berpapasan untuk ' + (knd === 'suv' ? 'SUV' : 'mobil'), lat: l.length > 1 ? l[1] : 0, lon: l.length > 1 ? l[0] : 0, parah: false }); }
    }
    const named = [...panjang.values()].reduce((a, b) => a + b, 0); r.mult = (sum + Math.max(0, r.jarak - named)) / Math.max(1, Math.max(r.jarak, named));
  } catch (e) { console.warn('Analisis jalan dilewati:', e.message); }
}
async function rute(q) {
  const a = titik(q.dari), b = titik(q.ke), moda = q.moda || 'mobil', prio = q.prioritas || 'tercepat', knd = q.kendaraan || 'mobil';
  if (moda === 'umum') throw new Gal(501, 'Rute transportasi umum butuh data jadwal (GTFS) dan mesin multimodal seperti OpenTripPlanner yang belum terpasang.');
  const base = K.osrm[moda]; if (!base) throw new Gal(400, 'Moda tidak dikenal: ' + moda);
  if (jarak(a[0], a[1], b[0], b[1]) < 15) throw new Gal(400, 'Titik awal dan tujuan terlalu berdekatan');
  const j = await ext(`${base}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?alternatives=3&steps=true&geometries=geojson&overview=full`, { ttl: 60000 });
  if (j.code !== 'Ok') throw new Gal(400, `Rute tidak ditemukan (${j.code}) ${j.message || ''}`);
  return proses(j, moda, prio, knd);
}
async function proses(osrm, moda, prio, knd) {
  const rs = (osrm.routes || []).map(baca), catatan = []; if (!rs.length) throw new Gal(400, 'Tidak ada rute');
  const tugas = rs.map(r => jalanOSM(r, moda, knd)), samp = [], awal = [];
  rs.forEach(r => { awal.push(samp.length); for (let k = 0; k < 5; k++) { const p = r.g[Math.floor((k + 0.5) / 5 * (r.g.length - 1))]; samp.push([p[1], p[0]]); } });
  const aq = await udara(samp); await Promise.all(tugas);
  const lap = laporanAktif(), fm = moda === 'mobil' ? 0.5 : moda === 'sepeda' ? 1.4 : 1.0;
  rs.forEach((r, i) => {
    lalinRute(r, moda); hambatan(r, lap); let sp = 0, sa = 0, np = 0, na = 0;
    for (let k = 0; k < 5; k++) { const v = aq[awal[i] + k]; if (!isNaN(v[0])) { sp += v[0]; np++; } if (!isNaN(v[1])) { sa += v[1]; na++; } }
    if (np) { r.pm25 = sp / np; r.dosis = r.pm25 * r.mult * fm * r.durasiLalin / 60; } if (na) r.aqi = sa / na;
  });
  if (!rs[0].datakelas && ['mobil', 'sepeda', 'jalan'].includes(moda)) catatan.push('Kelas/lebar jalan dari OpenStreetMap tidak terbaca; penilaian lebar jalan dan pengali paparan dilewati.');
  if (moda === 'motor' && K.osrm.motor === K.osrm.mobil) catatan.push('Profil motor memakai graf mobil. Rute gang sempit khusus roda dua butuh mesin dengan profil sepeda motor (lihat README).');
  if (isNaN(rs[0].pm25)) catatan.push('Data kualitas udara tidak tersedia; prioritas "sehat" hanya memakai kelas jalan.');
  const cepat = Math.min(...rs.map(r => r.durasiLalin));
  rs.forEach(r => {
    if (prio === 'terpendek') r.metrik = r.jarak + 2000 * r.parah + 600 * r.sempit;
    else if (prio === 'sehat') { const d = isNaN(r.dosis) ? r.durasiLalin * r.mult : r.dosis; r.metrik = d * (1 + 0.4 * r.parah) * (1 + 0.1 * r.sempit) + (r.durasiLalin > 1.4 * cepat ? 1e9 : 0); }
    else r.metrik = r.durasiLalin + 600 * r.parah + 240 * r.sempit;
  });
  rs.sort((x, y) => x.metrik - y.metrik);
  const sehat = rs.filter(r => !isNaN(r.dosis)).sort((x, y) => x.dosis - y.dosis)[0], tercepat = [...rs].sort((x, y) => x.durasiLalin - y.durasiLalin)[0], terpendek = [...rs].sort((x, y) => x.jarak - y.jarak)[0], pilih = rs[0];
  rs.forEach(r => { const p = []; if (r === tercepat) p.push('Tercepat'); if (r === terpendek) p.push('terpendek'); if (r === sehat) p.push('paling sehat'); r.label = p.length ? p.join(', ') : r === pilih ? 'Disarankan' : 'Alternatif'; });
  pilih.alasan = prio === 'terpendek' ? 'Jarak paling pendek' : prio === 'sehat' ? (isNaN(pilih.dosis) ? 'Menghindari kelas jalan dengan paparan polusi lebih tinggi' : 'Paparan PM2.5 terendah' + (pilih.durasiLalin > cepat * 1.02 ? `, dengan tambahan waktu ${Math.round((pilih.durasiLalin / cepat - 1) * 100)}% dari rute tercepat` : '')) : 'Estimasi tiba tercepat berdasarkan lalu lintas';
  if (pilih.sempit < tercepat.sempit) pilih.alasan += `; menghindari ${tercepat.sempit - pilih.sempit} jalan sempit untuk kendaraan Anda`;
  if (pilih !== tercepat && pilih.parah < tercepat.parah) pilih.alasan += `; menghindari ${tercepat.parah - pilih.parah} hambatan berat yang dilaporkan`;
  return { rute: rs.map((r, i) => { const pe = r.pm25 * r.mult; return { id: i, label: r.label, rekomendasi: i === 0, alasan: i === 0 ? r.alasan : '', jarak: Math.round(r.jarak), durasi: Math.round(r.durasi), durasiLalin: Math.round(r.durasiLalin), faktorLalin: Math.round(r.faktor * 100) / 100,
    sumberLalin: r.langsung > 0.3 ? 'pengguna-aktif' : 'estimasi-historis', udara: { pm25: r1(r.pm25), pm25Efektif: r1(pe), kategori: kategoriPm25(pe), dosis: isNaN(r.dosis) ? null : Math.round(r.dosis), aqiUS: isNaN(r.aqi) ? null : Math.round(r.aqi) }, peringatan: r.peringatan, geometri: r.g, langkah: r.langkah }; }),
    catatan, moda, prioritas: prio, dibuat: new Date().toISOString() };
}

// ---- parkir, ulasan ----
const POLA_KERJA = [.1, .1, .1, .1, .1, .2, .35, .5, .55, .55, .65, .85, .9, .85, .7, .65, .7, .9, 1, 1, .9, .7, .4, .2], POLA_LIBUR = [.1, .1, .1, .1, .1, .15, .2, .3, .4, .6, .8, .95, 1, 1, 1, 1, 1, 1, 1, .95, .85, .6, .35, .2];
async function prediksiParkir(lat, lon) {
  const d = new Date(), pola = d.getDay() === 0 || d.getDay() === 6 ? POLA_LIBUR : POLA_KERJA; let catatan = '', poi = 0, kap = 0;
  try { const j = await overpass(`[out:json][timeout:20];nwr(around:300,${lat},${lon})["amenity"];out count;nwr(around:300,${lat},${lon})["amenity"="parking"];out tags;`, 300000);
    for (const e of j.elements || []) { if (e.type === 'count') poi = parseFloat((e.tags || {}).total) || 0; else kap += parseFloat((e.tags || {}).capacity) || 0; } }
  catch (e) { catatan = 'Data POI sekitar tidak tersedia; memakai pola jam saja.'; }
  const padat = Math.min(1, poi / 80), pasokan = kap > 0 ? Math.max(0.35, 1 - kap / 300) : 1, kurva = []; let terbaik = 6, best = 101;
  for (let h = 0; h < 24; h++) { const v = Math.round(100 * padat * pola[h] * (0.4 + 0.6 * pasokan)); kurva.push(v); if (h >= 6 && h <= 22 && v < best) { best = v; terbaik = h; } }
  const skor = kurva[d.getHours()];
  return { skor, label: skor < 35 ? 'Mudah' : skor < 65 ? 'Sedang' : 'Sulit', sumber: 'Estimasi dari kepadatan tempat sekitar × pola jam (bukan data langsung)', jamTerbaik: terbaik, kurva, tempatSekitar: Math.round(poi), kapasitasTerdata: Math.round(kap), catatan };
}
function ringkasUlasan(id) { const u = muat('pk.ulasan', []).filter(x => x.poi === id); return { rata: u.length ? Math.round(u.reduce((a, x) => a + x.bintang, 0) / u.length * 10) / 10 : 0, jumlah: u.length }; }

// ---- offline (tile peta jalan disimpan oleh Service Worker) ----
const tx = (lon, z) => klem(Math.floor((lon + 180) / 360 * 2 ** z), 0, 2 ** z - 1);
const ty = (lat, z) => { const r = klem(lat, -85.05, 85.05) * Math.PI / 180; return klem(Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z), 0, 2 ** z - 1); };
const JOB = muat('pk.offline', []).map(j => j.status === 'berjalan' ? { ...j, status: 'terhenti' } : j);
function unduh(b) {
  const lat0 = n(b.selatan, 0), lon0 = n(b.barat, 0), lat1 = n(b.utara, 0), lon1 = n(b.timur, 0), zmin = Math.max(0, n(b.zmin, 10)), zmax = Math.min(17, n(b.zmax, 15));
  if (zmin > zmax || lat0 >= lat1 || lon0 >= lon1) throw new Gal(400, 'Area atau rentang zoom tidak valid');
  if (!(typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.controller)) throw new Gal(400, 'Peta offline butuh aplikasi yang dibuka lewat HTTPS dengan Service Worker aktif. Muat ulang halaman sekali, lalu coba lagi.');
  const urls = []; for (let z = zmin; z <= zmax; z++) for (let x = tx(lon0, z); x <= tx(lon1, z); x++) for (let y = ty(lat1, z); y <= ty(lat0, z); y++) urls.push(K.tileJalan.replace('{z}', z).replace('{x}', x).replace('{y}', y));
  if (urls.length > K.maksTile) throw new Gal(400, `Area terlalu besar: ${urls.length} tile (batas ${K.maksTile}). Perkecil area atau turunkan zoom maksimum.`);
  const job = { id: Math.random().toString(36).slice(2, 10), nama: potong(b.nama, 60) || 'Area tanpa nama', lapis: 'jalan', total: urls.length, selesai: 0, gagal: 0, status: 'berjalan', zmin, zmax }; JOB.push(job);
  (async () => { for (const u of urls) { try { const r = await asli(u); if (!r.ok) throw 0; await r.arrayBuffer(); job.selesai++; await new Promise(r => setTimeout(r, 150)); } catch (e) { job.gagal++; } }
    job.status = job.gagal ? 'selesai dengan kegagalan' : 'selesai'; simpan('pk.offline', JOB); })();
  return job;
}

// ---- navigasi indoor (graf demo; ganti dengan denah gedung Anda) ----
const INDOOR = {"gedung": "Mal Contoh Nusantara (data demo)", "utara": 20, "catatan": "Sumbu x = timur, y = utara pada denah (meter). 'utara' = putaran denah terhadap utara sebenarnya (derajat). Ganti dengan denah gedung Anda.", "node": [{"id": "pintu", "nama": "Pintu Utama", "lantai": 1, "x": 0, "y": 0, "tipe": "pintu"}, {"id": "lobi", "nama": "Lobi", "lantai": 1, "x": 0, "y": 20, "tipe": "koridor"}, {"id": "kopi", "nama": "Gerai Kopi", "lantai": 1, "x": -18, "y": 26, "tipe": "gerai"}, {"id": "toilet1", "nama": "Toilet Lantai 1", "lantai": 1, "x": -12, "y": 8, "tipe": "toilet"}, {"id": "esk1", "nama": "Eskalator A", "lantai": 1, "x": 22, "y": 26, "tipe": "eskalator"}, {"id": "esk2", "nama": "Eskalator A", "lantai": 2, "x": 22, "y": 26, "tipe": "eskalator"}, {"id": "kor2", "nama": "Koridor Lantai 2", "lantai": 2, "x": 0, "y": 26, "tipe": "koridor"}, {"id": "bioskop", "nama": "Bioskop", "lantai": 2, "x": -24, "y": 44, "tipe": "gerai"}, {"id": "elek", "nama": "Gerai Elektronik", "lantai": 2, "x": 18, "y": 46, "tipe": "gerai"}, {"id": "musala", "nama": "Musala", "lantai": 2, "x": -8, "y": 8, "tipe": "fasilitas"}], "sisi": [["pintu", "lobi"], ["lobi", "kopi"], ["lobi", "toilet1"], ["lobi", "esk1"], ["esk1", "esk2"], ["esk2", "kor2"], ["kor2", "bioskop"], ["kor2", "elek"], ["kor2", "musala"]]};
function indoorRute(dari, ke) {
  const N = new Map(INDOOR.node.map(x => [x.id, x])), adj = new Map(INDOOR.node.map(x => [x.id, []]));
  if (!N.has(dari) || !N.has(ke)) throw new Gal(400, 'Titik tidak dikenal');
  INDOOR.sisi.forEach(([a, b]) => { adj.get(a).push(b); adj.get(b).push(a); });
  const biaya = (a, b) => a.lantai !== b.lantai ? 15 : Math.hypot(a.x - b.x, a.y - b.y), d = new Map([...N.keys()].map(k => [k, Infinity])), prev = new Map(), done = new Set(); d.set(dari, 0);
  for (;;) { let u = null; for (const k of N.keys()) if (!done.has(k) && d.get(k) < Infinity && (u === null || d.get(k) < d.get(u))) u = k; if (u === null || u === ke) break; done.add(u);
    for (const v of adj.get(u)) { const c = d.get(u) + biaya(N.get(u), N.get(v)); if (c < d.get(v)) { d.set(v, c); prev.set(v, u); } } }
  if (!prev.has(ke) && dari !== ke) throw new Gal(400, 'Tidak ada jalur dalam gedung');
  const jalur = []; for (let k = ke; k !== undefined; k = prev.get(k)) jalur.unshift(k);
  let total = 0; const langkah = [];
  for (let i = 0; i + 1 < jalur.length; i++) {
    const a = N.get(jalur[i]), b = N.get(jalur[i + 1]), lt = a.lantai !== b.lantai, dx = b.x - a.x, dy = b.y - a.y, jr = lt ? 0 : Math.hypot(dx, dy);
    const arah = lt ? null : Math.round((((Math.atan2(dx, dy) * 180 / Math.PI + INDOOR.utara) % 360) + 360) % 360 * 10) / 10;
    total += jr; langkah.push({ dari: a.id, ke: b.id, jarak: Math.round(jr), arah, namaTujuan: b.nama, teks: lt ? (b.lantai > a.lantai ? 'Naik' : 'Turun') + ' lewat ' + a.nama + ' ke lantai ' + b.lantai : 'Jalan lurus ' + Math.round(jr) + ' meter menuju ' + b.nama });
  } return { total: Math.round(total), langkah };
}

// ---- tabel endpoint ----
const H = {
  'GET /api/status': async () => ({ mandiri: true, lalinK: 3, offlineMaksTile: K.maksTile, lapisOffline: ['jalan'], zona: Intl.DateTimeFormat().resolvedOptions().timeZone, alamat: [] }),
  'GET /api/saran': async q => saran(q.q || '', parseFloat(q.lat), parseFloat(q.lon)),
  'GET /api/cari': async q => {
    if (koordinat(q.q)) return saran(q.q, NaN, NaN);
    const a = await ext(K.nominatim + '/search?format=jsonv2&limit=8&accept-language=id&q=' + encodeURIComponent(q.q || ''), { ttl: 300000, nom: true });
    return a.map(r => tempat(r.name || s(r.display_name).split(',')[0], s(r.display_name), +r.lat, +r.lon, s(r.type)));
  },
  'GET /api/balik': async q => {
    const lat = num(q, 'lat'), lon = num(q, 'lon'), j = await ext(`${K.nominatim}/reverse?format=jsonv2&zoom=18&accept-language=id&lat=${lat}&lon=${lon}`, { ttl: 300000, nom: true });
    if (j.error) return tempat('Titik di peta', 'Alamat tidak ditemukan di data OpenStreetMap', lat, lon, 'koordinat');
    const dn = s(j.display_name), t = tempat(j.name || (j.address || {}).road || dn.split(',')[0], dn, lat, lon, s(j.type)); t.rincian = j.address || {}; return t;
  },
  'GET /api/poi': async q => poi(num(q, 'lat'), num(q, 'lon'), parseInt(q.r) || 800, q.kat || ''),
  'GET /api/rute': async q => rute(q),
  'GET /api/udara': async q => { const v = (await udara([[num(q, 'lat'), num(q, 'lon')]]))[0]; return { pm25: v[0], aqiUS: v[1], kategori: kategoriPm25(v[0]) }; },
  'GET /api/laporan': async () => ({ laporan: laporanAktif() }),
  'POST /api/laporan': async b => {
    const jenis = JENIS[b.jenis] ? b.jenis : 'lain', lat = n(b.lat, 999), lon = n(b.lon, 999); if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Gal(400, 'Koordinat tidak valid');
    const a = laporanAktif(), dup = a.find(r => r.jenis === jenis && jarak(lat, lon, r.lat, r.lon) < 30); if (dup) { dup.skor++; simpan('pk.laporan', a); return dup; }
    const r = { id: Math.random().toString(36).slice(2, 10), jenis, lat, lon, catatan: potong(b.catatan, 200), waktu: Date.now(), skor: 1, parah: JENIS[jenis][1] === 1 }; a.push(r); simpan('pk.laporan', a.slice(-2000)); return r;
  },
  'POST /api/laporan/konfirmasi': async b => { let a = laporanAktif(); const r = a.find(x => x.id === b.id); if (!r) return { ok: false }; r.skor += b.masihAda === false ? -1 : 1; if (r.skor <= -2) a = a.filter(x => x !== r); simpan('pk.laporan', a); return { ok: true }; },
  'GET /api/lalin': async q => {
    const [S, W, N, E] = (q.bbox || '-90,-180,90,180').split(',').map(Number), fs = [], now = Date.now();
    for (const c of LALIN.values()) { if (now - c.t > TTL) continue; const la = c.i * SEL, lo = c.j * SEL; if (la > N || la + SEL < S || lo > E || lo + SEL < W) continue; const r = klem(c.ema / BEBAS, 0.05, 1);
      fs.push({ type: 'Feature', properties: { warna: warna(r), status: status(r), kmj: Math.round(c.ema * 3.6), simulasi: true }, geometry: { type: 'Polygon', coordinates: [[[lo, la], [lo + SEL, la], [lo + SEL, la + SEL], [lo, la + SEL], [lo, la]]] } }); }
    return { type: 'FeatureCollection', features: fs };
  },
  'POST /api/lalin/ping': async () => ({ ok: true }),
  'POST /api/lalin/simulasi': async b => ({ sel: simulasi(n(b.lat, 0), n(b.lon, 0), b.geometri) }),
  'GET /api/parkir': async () => ({ parkir: muat('pk.parkir', null) }),
  'POST /api/parkir': async b => {
    const lat = n(b.lat, 999), lon = n(b.lon, 999); if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Gal(400, 'Koordinat tidak valid');
    let foto = ''; if (b.foto) { if (!s(b.foto).startsWith('data:image/jpeg;base64,') || b.foto.length > 4_000_000) throw new Gal(400, 'Foto harus JPEG dan tidak terlalu besar'); foto = b.foto; }
    const p = { lat, lon, catatan: potong(b.catatan, 200), foto, waktu: Date.now() }; simpan('pk.parkir', p); return p;
  },
  'DELETE /api/parkir': async () => { localStorage.removeItem('pk.parkir'); return { ok: true }; },
  'GET /api/parkir/prediksi': async q => prediksiParkir(num(q, 'lat'), num(q, 'lon')),
  'GET /api/ulasan': async q => ({ ulasan: muat('pk.ulasan', []).filter(u => u.poi === q.poi).reverse(), ringkas: ringkasUlasan(q.poi) }),
  'POST /api/ulasan': async b => {
    if (!/^(node|way|relation)\/\d{1,12}$/.test(s(b.poi))) throw new Gal(400, 'ID tempat tidak valid'); if (!(b.bintang >= 1 && b.bintang <= 5)) throw new Gal(400, 'Bintang harus 1-5');
    const u = { poi: b.poi, nama: potong(b.nama, 40) || 'Anonim', bintang: Math.round(b.bintang), teks: potong(b.teks, 500), waktu: Date.now() }; const a = muat('pk.ulasan', []); a.push(u); simpan('pk.ulasan', a.slice(-1000)); return u;
  },
  'GET /api/offline': async () => ({ area: JOB }),
  'POST /api/offline/unduh': async b => unduh(b),
  'GET /api/indoor': async () => INDOOR,
  'GET /api/indoor/rute': async q => indoorRute(q.dari || '', q.ke || ''),
};
PK._uji = { H, tangani, LALIN };   // untuk pengujian
})();
