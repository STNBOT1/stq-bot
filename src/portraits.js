// Portraits of the people in a story, from Wikipedia/Wikimedia Commons, freely licensed only.
// Each photo comes with its author and licence, shown in small print on the card (the licence requires it).
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'portraits');
const UA = { 'User-Agent': 'STQ-news-bot/1.0 (news cards)' };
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
  return save({ title, file, credit: `${artist ? artist + ' / ' : ''}${lic}` });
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
      const m = await portrait(wiki);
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
