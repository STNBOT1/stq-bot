// 3D map video for picture-only map cards (the owner's choice): real satellite imagery (Sentinel-2 cloudless 2016
// by EOX, CC BY 4.0, credited in the corner of the map) on real terrain (AWS Terrain Tiles). The camera starts high
// over the whole country (lit up, its neighbours dimmed), comes down onto the spot in 3D, turns slowly, the pin drops.
// The first frame is the end state (X shows a video's first frame as its preview).
// Three levels of tiles: the country (z6), the area (z8) and the spot (z10 imagery, z9 terrain), cached in data/tiles.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ffmpeg = require('ffmpeg-static');
const countries = require('i18n-iso-countries');

const ROOT = path.join(__dirname, '..');
const NM = path.join(ROOT, 'node_modules');
const CACHE = path.join(ROOT, 'data', 'tiles');
const PAGE = path.join(ROOT, 'assets', 'map3d.html');
const LIB = {
  'three.module.min.js': path.join(NM, 'three', 'build', 'three.module.min.js'),
  'd3-array.min.js': path.join(NM, 'd3-array', 'dist', 'd3-array.min.js'),
  'd3-geo.min.js': path.join(NM, 'd3-geo', 'dist', 'd3-geo.min.js'),
  'topojson-client.min.js': path.join(NM, 'topojson-client', 'dist', 'topojson-client.min.js'),
};
// The imagery layer (EOX maps; config map3dLayer, or MAP3D_LAYER for a test): s2cloudless_3857 (Sentinel-2 2016,
// CC BY 4.0), s2cloudless-2024_3857 (2024, sharper, CC BY-NC-SA 4.0), terrain-light_3857 (a terrain map with roads
// and towns, OpenStreetMap data). Each layer has its own tile cache.
const LAYER = () => process.env.MAP3D_LAYER || require('./config').map3dLayer || 's2cloudless_3857';
const ATT = { 's2cloudless_3857': 'Sentinel-2 cloudless 2016 © EOX · Copernicus', 'terrain-light_3857': 'Terrain Light © EOX · © OpenStreetMap contributors' };
const att = (l) => ATT[l] || `Sentinel-2 cloudless ${(/(\d{4})/.exec(l) || [, ''])[1]} © EOX · Copernicus`;
const IMG = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/${LAYER()}/default/g/${z}/${y}/${x}.jpg`;
const ICACHE = () => (LAYER() === 's2cloudless_3857' ? CACHE : path.join(CACHE, LAYER()));
const ELV = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

const T = (la, lo, z) => { const n = 2 ** z; return [(lo + 180) / 360 * n, (1 - Math.log(Math.tan(la * Math.PI / 180) + 1 / Math.cos(la * Math.PI / 180)) / Math.PI) / 2 * n]; };
const grid = (la, lo, z, c, r) => { const [fx, fy] = T(la, lo, z); return { z, x0: Math.floor(fx - c / 2 + 0.5), y0: Math.floor(fy - r / 2 + 0.5), cols: c, rows: r }; };

async function get(url, file) {
  if (fs.existsSync(file)) return;
  let err;
  for (let k = 0; k < 3; k++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
      const r = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(t));
      if (r.ok) { fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); return; }
      err = new Error(`${r.status} ${url}`);
    } catch (e) { err = e; }
  }
  throw err;
}

// Centre of the country (its largest part), for the opening shot.
let TOPO = null;
function countryCentre(num) {
  const topojson = require('topojson-client');
  const d3 = require('d3-geo');
  TOPO = TOPO || JSON.parse(fs.readFileSync(path.join(NM, 'world-atlas', 'countries-50m.json'), 'utf8'));
  const f = topojson.feature(TOPO, TOPO.objects.countries).features.find((x) => String(x.id) === String(num));
  if (!f) return null;
  let geom = f.geometry;
  if (geom.type === 'MultiPolygon') {
    const parts = geom.coordinates.map((c) => ({ type: 'Polygon', coordinates: c }));
    geom = parts.sort((a, b) => d3.geoArea(b) - d3.geoArea(a))[0];
  }
  const [lon, lat] = d3.geoCentroid(geom);
  return { lat, lon };
}

async function fetchTiles(lat, lon, clat, clon) {
  fs.mkdirSync(CACHE, { recursive: true }); fs.mkdirSync(ICACHE(), { recursive: true });
  const levels = [
    { img: grid(clat, clon, 6, 7, 5), elv: grid(clat, clon, 6, 7, 5) },
    { img: grid(lat, lon, 8, 6, 6), elv: grid(lat, lon, 8, 6, 6) },
    { img: grid(lat, lon, 10, 6, 6), elv: grid(lat, lon, 9, 4, 4) },
    // The spot up close (the owner asked for a closer, more exact last shot): z12 imagery on z11 terrain.
    { img: grid(lat, lon, 12, 6, 6), elv: grid(lat, lon, 11, 4, 4) },
    // The sharpest level (Sentinel-2's full 10 m detail) around the pin itself.
    { img: grid(lat, lon, 13, 8, 8), elv: grid(lat, lon, 12, 4, 4) },
  ];
  const jobs = [];
  for (const l of levels) {
    const a = l.img, b = l.elv;
    for (let j = 0; j < a.rows; j++) for (let i = 0; i < a.cols; i++) jobs.push([IMG(a.z, a.x0 + i, a.y0 + j), `i${a.z}_${a.x0 + i}_${a.y0 + j}.jpg`]);
    for (let j = 0; j < b.rows; j++) for (let i = 0; i < b.cols; i++) jobs.push([ELV(b.z, b.x0 + i, b.y0 + j), `e${b.z}_${b.x0 + i}_${b.y0 + j}.png`]);
  }
  // A few at a time (polite to the tile servers).
  for (let k = 0; k < jobs.length; k += 12) await Promise.all(jobs.slice(k, k + 12).map(([u, f]) => get(u, path.join(f[0] === 'i' ? ICACHE() : CACHE, f))));
  return levels;
}

// Where the spot is, for the viewer: "35 كم جنوب شرق تعز" from the nearest big city of the same country (Natural
// Earth populated places, Arabic names). Nothing when the spot is that city itself or no city is near.
let PLACES = null;
const DIRS = ['شمال', 'شمال شرق', 'شرق', 'جنوب شرق', 'جنوب', 'جنوب غرب', 'غرب', 'شمال غرب'];
function refLine(lat, lon, iso, city) {
  PLACES = PLACES || JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'places.json'), 'utf8'));
  const R = Math.PI / 180;
  const km = (a, b, c, d) => 6371 * 2 * Math.asin(Math.sqrt(Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2));
  const cands = PLACES.filter((p) => p[3] >= 100000 && (!iso || p[4] === iso)).map((p) => ({ p, d: km(lat, lon, p[1], p[2]) })).sort((a, b) => a.d - b.d);
  const n = cands[0];
  if (!n || n.d < 6 || n.d > 250) return '';
  if (city && String(city).replace(/^ال/, '').includes(n.p[0].replace(/^ال/, ''))) return '';
  const y = Math.sin((lon - n.p[2]) * R) * Math.cos(lat * R);
  const x = Math.cos(n.p[1] * R) * Math.sin(lat * R) - Math.sin(n.p[1] * R) * Math.cos(lat * R) * Math.cos((lon - n.p[2]) * R);
  const brg = (Math.atan2(y, x) / R + 360) % 360;
  const d = n.d < 20 ? Math.round(n.d) : Math.round(n.d / 5) * 5;
  return `${d} كم ${DIRS[Math.round(brg / 45) % 8]} ${n.p[0]}`;
}

// The towns and villages around the spot, with Arabic names (Wikidata, within 35 km), for labels on the last shot.
// Settlements first (by how known they are), then Yemen's sub-districts (عزلة); no mountains, no whole districts.
// Cached per spot; nothing if Wikidata is slow (the map is still made).
const SETTLE = new Set(['Q486972', 'Q515', 'Q3957', 'Q532', 'Q1549591', 'Q15284', 'Q5119', 'Q200250', 'Q1637706', 'Q2989398', 'Q12225020']);
async function nearbyPlaces(lat, lon) {
  const f = path.join(CACHE, `near_${lat.toFixed(3)}_${lon.toFixed(3)}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const q = `SELECT ?item ?lab ?loc ?sl ?t WHERE { SERVICE wikibase:around { ?item wdt:P625 ?loc. bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "35". } ?item rdfs:label ?lab. FILTER(lang(?lab)="ar") ?item wikibase:sitelinks ?sl. OPTIONAL { ?item wdt:P31 ?t. } } ORDER BY DESC(?sl) LIMIT 400`;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'stq-map/1.0' }, signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) throw new Error('wikidata ' + r.status);
    const by = new Map();
    for (const b of (await r.json()).results.bindings) {
      const id = b.item.value.split('/').pop();
      const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.loc.value); if (!m) continue;
      const e = by.get(id) || { id, n: b.lab.value, lon: +m[1], lat: +m[2], sl: +b.sl.value, types: new Set() };
      if (b.t) e.types.add(b.t.value.split('/').pop());
      by.set(id, e);
    }
    const out = [];
    for (const e of by.values()) {
      const isl = e.types.has('Q12225020') || /^عزلة /.test(e.n);
      if (![...e.types].some((t) => SETTLE.has(t)) && !isl) continue;
      if (/^(مديرية|محافظة|جبل|وادي) /.test(e.n)) continue;
      const n = e.n.replace(/،.*$/, '').replace(/\s*\(.*\)\s*$/, '').replace(/^عزلة /, '').trim();
      if (!n || n.length > 22 || /^(القرية|المدينة|السوق|الوادي)( (العليا|السفلى|الداخل))?$/.test(n)) continue;
      out.push({ n, lat: e.lat, lon: e.lon, k: isl ? 2 : 1, sl: e.sl });
    }
    out.sort((a, b) => a.k - b.k || b.sl - a.sl);
    fs.writeFileSync(f, JSON.stringify(out.slice(0, 60)));
    return out.slice(0, 60);
  } catch (e) { console.warn('[map3d] nearby places:', e.message); return []; }
}

// card: the map card (lat, lon, iso, city, place); cardPng: the rendered picture card (its frame and band are kept).
async function renderMap3d(card, cardPng, outDir) {
  const lat = Number(card.lat), lon = Number(card.lon);
  const iso = String(card.iso || '').toLowerCase();
  const num = iso ? countries.alpha2ToNumeric(iso.toUpperCase()) : null;
  const c = (num && countryCentre(num)) || { lat, lon };
  // A huge country (Russia, the US): open over the spot's region, not the middle of the country.
  const far = Math.hypot(c.lat - lat, (c.lon - lon) * Math.cos(lat * Math.PI / 180)) > 12;
  const levels = await fetchTiles(lat, lon, far ? lat : c.lat, far ? lon : c.lon);
  const near = (await nearbyPlaces(lat, lon)).filter((p) => !card.city || p.n.replace(/^ال/, '') !== String(card.city).replace(/^ال/, ''));
  const meta = JSON.stringify({ lat, lon, levels, centre: far ? { lat, lon } : c, near });
  const topo = 'window.TOPO=' + fs.readFileSync(path.join(NM, 'world-atlas', 'countries-50m.json'), 'utf8') + ';';
  const html = fs.readFileSync(PAGE, 'utf8');

  const fd = path.join(outDir, 'frames3d');
  fs.mkdirSync(fd, { recursive: true });
  const opts = { args: ['--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
  if (process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(opts);
  try {
    const pg = await browser.newPage({ viewport: { width: 1144, height: 720 } });
    pg.on('pageerror', (e) => console.warn('[map3d] page:', e.message));
    await pg.route('http://m3d.local/**', async (route) => {
      const p = new URL(route.request().url()).pathname;
      const send = (body, type) => route.fulfill({ status: 200, contentType: type, body });
      if (p === '/' || p === '/index.html') return send(html, 'text/html; charset=utf-8');
      if (p === '/meta.json') return send(meta, 'application/json');
      if (p === '/topo.js') return send(topo, 'text/javascript');
      if (p === '/font.ttf') return send(fs.readFileSync(path.join(ROOT, 'assets', 'Cairo.ttf')), 'font/ttf');
      if (p.startsWith('/lib/') && LIB[p.slice(5)]) return send(fs.readFileSync(LIB[p.slice(5)]), 'text/javascript');
      if (p.startsWith('/tiles/')) {
        const b = path.basename(p); const f = path.join(b[0] === 'i' ? ICACHE() : CACHE, b);
        if (fs.existsSync(f)) return send(fs.readFileSync(f), f.endsWith('.png') ? 'image/png' : 'image/jpeg');
      }
      return route.fulfill({ status: 404, body: '' });
    });
    const q = new URLSearchParams({ num: num || '', city: card.city || '', place: card.place || '', ref: refLine(lat, lon, iso, card.city), att: att(LAYER()) });
    await pg.goto('http://m3d.local/?' + q.toString());
    await pg.waitForFunction('window.READY === true', null, { timeout: 120000 });
    // 7 s at 24 fps: 0.4 s still, 3.8 s down onto the spot, then a slow turn; the pin drops at 4.2 s.
    const N = 168;
    for (let i = 0; i < N; i++) {
      const t = i / 24;
      const z = i === 0 ? 1 : Math.min(Math.max((t - 0.4) / 3.8, 0), 1);
      const az = i === 0 ? 0 : Math.max(0, t - 4.2) * 4;
      const pin = i === 0 ? 1 : Math.min(Math.max((t - 4.2) / 0.5, 0), 1);
      const r = 1 + ((t - 4.7) > 0 ? ((t - 4.7) * 1.2) % 2.4 : 0);
      await pg.evaluate((a) => window.draw(...a), [z, az, pin, r]);
      await pg.screenshot({ path: path.join(fd, 'f' + String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 90 });
    }
  } finally {
    await browser.close().catch(() => {});
  }
  const file = path.join(outDir, 'card.mp4');
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-loop', '1', '-i', cardPng, '-framerate', '24', '-i', path.join(fd, 'f%04d.jpg'),
    '-filter_complex', '[0][1]overlay=0:0:shortest=1,drawbox=x=0:y=0:w=iw:h=ih:color=0xb3261e:t=8,format=yuv420p',
    '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart', file]);
  fs.rmSync(fd, { recursive: true, force: true });
  return file;
}

// The editor guesses coordinates itself, which can be kilometres off for a small town: the place's own coordinates
// from Wikidata replace them (an item with the same Arabic name within 80 km of the guess; towns and villages first,
// then the best-known). Returns null when nothing matches (the guess is kept).
const norm = (x) => String(x || '').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[،,(].*$/, '').trim()
  .replace(/^(مدينة|مديرية|محافظة|عزلة|قرية|بلدة|منطقة|ميناء|مطار)\s+/, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').replace(/\s+/g, ' ');
async function geocode(city, lat, lon) {
  const n = norm(city);
  if (!n || n.length < 2 || lat == null || lon == null) return null;
  const re = n.replace(/[.*+?^${}()|[\]\\]/g, '').replace(/ا/g, '[اأإآ]').replace(/ه/g, '[هة]').replace(/ي/g, '[يى]');
  const q = `SELECT ?item ?lab ?loc ?sl ?t WHERE { SERVICE wikibase:around { ?item wdt:P625 ?loc. bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "80". } ?item rdfs:label ?lab. FILTER(lang(?lab)="ar" && REGEX(?lab, "${re}")) ?item wikibase:sitelinks ?sl. OPTIONAL { ?item wdt:P31 ?t. } } LIMIT 300`;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'stq-map/1.0' }, signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) throw new Error('wikidata ' + r.status);
    const by = new Map();
    for (const b of (await r.json()).results.bindings) {
      if (norm(b.lab.value) !== n) continue;
      const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.loc.value); if (!m) continue;
      const id = b.item.value.split('/').pop();
      const e = by.get(id) || { lon: +m[1], lat: +m[2], sl: +b.sl.value, set: false };
      if (b.t && SETTLE.has(b.t.value.split('/').pop()) && b.t.value.split('/').pop() !== 'Q12225020') e.set = true;
      by.set(id, e);
    }
    const best = [...by.values()].sort((a, b) => (b.set - a.set) || (b.sl - a.sl) || (Math.hypot(a.lat - lat, a.lon - lon) - Math.hypot(b.lat - lat, b.lon - lon)))[0];
    return best ? { lat: best.lat, lon: best.lon } : null;
  } catch (e) { console.warn('[map3d] geocode:', e.message); return null; }
}

module.exports = { renderMap3d, geocode, attribution: () => att(LAYER()) };
