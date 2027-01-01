// Portraits of the people in a story, from Wikipedia/Wikimedia Commons, freely licensed only.
// Each photo comes with its author and licence, shown in small print on the card (the licence requires it).
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'portraits');
const UA = { 'User-Agent': 'STQ-news-bot/1.1 (https://x.com/STQ_sa; news cards, free-licence photos only) node-fetch' }; // Wikimedia asks bots for a contact: generic agents get 429
const FREE = /^(public domain|pd|cc0|cc[- ]by(-sa)?[- ]?\d|cc by(-sa)? \d|attribution|gfdl)/i;
const PERSON = /politician|president|prime minister|king|crown prince|prince|emir|sheikh|sultan|minister|leader|diplomat|monarch|general|officer|businessman|chancellor|ruler|secretary|spokes|official|commander|senator|statesman|footballer|football|soccer|association football|manager|coach|player|athlete|sportsperson|سياسي/i;
const clean = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

async function getJson(u, tries = 3) {
  for (let i = 1; ; i++) {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30000) });
    if (r.ok) return r.json();
    if (r.status !== 429 || i >= tries) throw new Error(`${r.status} ${u.slice(0, 120)}`);
    await new Promise((ok) => setTimeout(ok, 1500 * i)); // rate limited: wait a moment and try again
  }
}

// title = exact English Wikipedia article title, e.g. "Isaac Herzog".
async function portrait(title) {
  const key = title.replace(/[^\w.-]+/g, '_').slice(0, 80);
  fs.mkdirSync(DIR, { recursive: true });
  const meta = path.join(DIR, key + '.json');
  if (fs.existsSync(meta)) {
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    const age = Date.now() - fs.statSync(meta).mtimeMs;
    if (m.file && fs.existsSync(m.file) && age < 30 * 86400e3) return m; // photo: keep a month
    if (!m.file && age < 2 * 86400e3) return null; // no free photo: ask again after 2 days
  }
  const save = (m) => { fs.writeFileSync(meta, JSON.stringify(m)); return m.file ? m : null; };

  const API = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1';
  const pg = (await getJson(`${API}&prop=pageimages|description&piprop=name&titles=${encodeURIComponent(title)}`)).query.pages[0];
  if (!pg || pg.missing || !pg.pageimage || !PERSON.test(pg.description || "")) return save({ title });
  const q = await getJson(`${API}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1000&titles=${encodeURIComponent('File:' + pg.pageimage)}`);
  const info = q.query.pages[0].imageinfo?.[0];
  const em = info?.extmetadata || {};
  const lic = clean(em.LicenseShortName?.value);
  if (!info || !FREE.test(lic) || /non-free|fair use/i.test(lic)) return save({ title, rejected: lic || 'no licence' });
  const artist = clean(em.Artist?.value).slice(0, 40);
  const r = await fetch(info.thumburl || info.url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('image ' + r.status);
  const file = path.join(DIR, key + (/\.png$/i.test(info.thumburl || '') ? '.png' : '.jpg'));
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return save({ title, file, mainName: pg.pageimage, credit: `${artist ? artist + ' / ' : ''}${lic}` });
}

// Variety (the owner's order, Jan 2027: the same photo of a person every time bores the reader): besides the
// article's main photo, the other freely licensed photos of that person on the article are kept as a pool, and
// each post takes the next one in turn. Only files whose name carries the person's name (so it is them), no
// logos, maps, flags, signatures or charts.
const SKIP_FILE = /\.(svg|gif|tiff?|webm|ogv|pdf)$|signature|logo|flag|map|coat[_ ]of|seal|emblem|chart|graph|results|election|diagram|locator|icon|cartoon|caricature|\bai\b|generated|painting|artwork|art\b|meme|parody|satir|illustrat|drawing|depict|jesus|statue|wax|mural|graffiti|poster|cover|magazine|stamp|coin|banknote|doll|figure|tattoo/i;
// A real photograph only (a real mistake: an AI painting of Trump from his article went out): not in an art/AI/meme
// category, and either taken by a camera (its metadata has the date it was taken) or filed under photographs.
const ART_CAT = /ai[- ]generated|artificial intelligence|paintings?|artworks?|caricatur|memes?|parod|drawings?|illustrations?|cartoons?|satir|fiction|statues?|sculptures?|wax figures|murals?|graffiti|posters?|digital art|fan art/i;
async function pool(title, mainName) {
  const API = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1';
  const words = title.replace(/\(.*?\)/g, '').split(/[\s_]+/).filter((w) => w.length >= 4 && !/^(bin|ibn|abdul|abdel)$/i.test(w));
  const surname = words[words.length - 1];
  if (!surname) return [];
  const pg = (await getJson(`${API}&prop=images&imlimit=60&titles=${encodeURIComponent(title)}`)).query.pages[0];
  const names = ((pg && pg.images) || []).map((i) => i.title.replace(/^File:/, ''))
    .filter((n) => n !== mainName && !SKIP_FILE.test(n) && new RegExp(surname, 'i').test(n) && /\.(jpe?g|png)$/i.test(n));
  return names.slice(0, 12);
}
async function fetchFree(fileName, key) {
  const API = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1';
  const q = await getJson(`${API}&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1000&titles=${encodeURIComponent('File:' + fileName)}`);
  const info = q.query.pages[0].imageinfo?.[0];
  const em = info?.extmetadata || {};
  const lic = clean(em.LicenseShortName?.value);
  if (!info || !FREE.test(lic) || /non-free|fair use/i.test(lic)) return null;
  if ((info.width || 0) < 400) return null; // too small for a full card
  const cats = clean(em.Categories?.value);
  if (ART_CAT.test(cats) || ART_CAT.test(clean(em.ImageDescription?.value))) return null;
  if (!em.DateTimeOriginal?.value && !/photograph/i.test(cats)) return null;
  const r = await fetch(info.thumburl || info.url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  const file = path.join(DIR, key + (/\.png$/i.test(info.thumburl || '') ? '.png' : '.jpg'));
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  const artist = clean(em.Artist?.value).slice(0, 40);
  return { file, credit: `${artist ? artist + ' / ' : ''}${lic}` };
}
// The main photo, or the next one of the pool (rotating; a photo that is not free is dropped from the pool).
async function varied(title) {
  const m = await portrait(title);
  if (!m) return null;
  const key = title.replace(/[^\w.-]+/g, '_').slice(0, 80);
  const vf = path.join(DIR, key + '.pool2.json'); // pool2: the old pools may hold non-photos, built again
  let v = null;
  try { v = JSON.parse(fs.readFileSync(vf, 'utf8')); } catch {}
  if (!v || Date.now() - (v.at || 0) > 30 * 86400e3) {
    let names = [];
    try { names = await pool(title, m.mainName); } catch (e) { console.warn('[portraits] pool', title, e.message); }
    v = { at: Date.now(), names, got: {}, n: 0 };
  }
  const opts = [null, ...v.names]; // null = the main photo
  for (let tries = 0; tries < opts.length; tries++) {
    const i = v.n % opts.length; v.n++;
    const name = opts[i];
    if (name === null) { fs.writeFileSync(vf, JSON.stringify(v)); return m; }
    let g = v.got[name];
    if (!g || !fs.existsSync(g.file)) {
      g = await fetchFree(name, `${key}.p${v.names.indexOf(name)}`).catch(() => null);
      if (!g) { v.names = v.names.filter((x) => x !== name); continue; }
      v.got[name] = g;
    }
    fs.writeFileSync(vf, JSON.stringify(v));
    return { title, file: g.file, credit: g.credit };
  }
  fs.writeFileSync(vf, JSON.stringify(v));
  return m;
}

// Who holds an office NOW, from Wikidata (not from the model's memory, which may be out of date).
// role: president | monarch | prime_minister; iso: country code. The holder's Wikipedia description must
// name the same office (e.g. Iran's head of state is the Supreme Leader, not the president), or no photo.
const ROLES = {
  president: { props: ['P35', 'P6'], word: /\bpresident\b/i },
  monarch: { props: ['P35'], word: /\b(king|queen|emir|amir|sultan|monarch|grand duke)\b/i },
  prime_minister: { props: ['P6'], word: /\b(prime minister|premier|chancellor)\b/i },
};
const holders = new Map(); // "role:iso" -> { title, at }, kept 6 hours
async function currentHolder(role, iso) {
  const key = `${role}:${iso}`;
  const c = holders.get(key);
  if (c && Date.now() - c.at < 6 * 3600e3) return c.title;
  const title = await lookupHolder(role, iso);
  holders.set(key, { title, at: Date.now() });
  return title;
}
async function lookupHolder(role, iso) {
  const R = ROLES[role];
  if (!R || !/^[a-z]{2}$/i.test(iso || '')) return null;
  for (const prop of R.props) {
    const q = `SELECT DISTINCT ?title WHERE { ?c wdt:P297 "${iso.toUpperCase()}". ?c p:${prop} ?st. ?st ps:${prop} ?p; a wikibase:BestRank.
      FILTER NOT EXISTS { ?st pq:P582 ?end } ?a schema:about ?p; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. }`;
    const j = await getJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q));
    const titles = [...new Set(j.results.bindings.map((b) => b.title.value))];
    if (titles.length !== 1) continue;
    const pg = (await getJson(`https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=description&titles=${encodeURIComponent(titles[0])}`)).query.pages[0];
    if (pg && R.word.test(pg.description || '')) return titles[0];
  }
  return null;
}

// people = [{ name, wiki, role, role_iso }] from the editor. Returns those that have a free photo.
async function portraits(people = []) {
  const out = [];
  for (const p of people.slice(0, 2)) {
    try {
      const wiki = p.wiki || (p.role ? await currentHolder(p.role, p.role_iso) : null);
      if (!wiki) continue;
      const m = await varied(wiki);
      if (m) out.push({ name: p.name, file: m.file, credit: m.credit });
      else console.log('[portraits] no free photo for', wiki);
    } catch (e) {
      console.warn('[portraits]', p.wiki, e.message);
    }
  }
  return out;
}

module.exports = { portraits, portrait, currentHolder };

if (require.main === module) {
  portraits(process.argv.slice(2).map((w) => ({ name: w, wiki: w })))
    .then((r) => console.log(r.length ? r : 'no free photo found'))
    .catch((e) => console.log('FAIL', e.message));
}
