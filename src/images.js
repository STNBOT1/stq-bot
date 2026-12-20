// A picture of the thing the story is about (an organisation's logo, a railway, a passport...), the way a person
// writing the post would look one up. Freely licensed only (Wikimedia Commons), so we can post it.
//   wiki:  exact English Wikipedia title of the organisation/project/place (its logo or main photo, via Wikidata)
//   query: English words to search Commons photos with, when there is no article (e.g. "passport visa stamp")
//   logo:  true to prefer the logo (organisations), false to prefer a photo (projects, places, objects)
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'images');
const UA = { 'User-Agent': 'STQ-news-bot/1.0 (news cards)' };
const COMMONS = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2';
const FREE = /^(public domain|pd|cc0|cc[- ]by(-sa)?[- ]?\d|cc by(-sa)? \d|attribution|gfdl)/i;
const clean = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

async function getJson(u, tries = 3) {
  for (let i = 1; ; i++) {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30000) });
    if (r.ok) return r.json();
    if (r.status !== 429 || i >= tries) throw new Error(`${r.status} ${u.slice(0, 120)}`);
    await new Promise((ok) => setTimeout(ok, 1500 * i));
  }
}

// Free licence and a usable size: returns { url, credit } or null.
async function fileInfo(fileName, { logo } = {}) {
  const t = 'File:' + String(fileName).replace(/^File:/i, '');
  const q = await getJson(`${COMMONS}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=960&titles=${encodeURIComponent(t)}`);
  const info = q.query.pages[0].imageinfo?.[0];
  if (!info) return null;
  const em = info.extmetadata || {};
  const lic = clean(em.LicenseShortName?.value);
  if (!FREE.test(lic) || /non-free|fair use/i.test(lic)) return null;
  if (!logo && (info.width < 500 || /svg/.test(info.mime || ''))) return null; // photos: big enough, no drawings
  const artist = clean(em.Artist?.value).slice(0, 40);
  return { url: info.thumburl || info.url, credit: `${artist ? artist + ' / ' : ''}${lic}` };
}

// Wikidata item of an English Wikipedia article: its logo (P154) and main image (P18).
async function wikidataFiles(title) {
  const j = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&sites=enwiki&props=claims&titles=${encodeURIComponent(title)}`);
  const ent = Object.values(j.entities || {})[0];
  if (!ent || ent.missing !== undefined) return {};
  const val = (p) => ent.claims?.[p]?.[0]?.mainsnak?.datavalue?.value || null;
  return { logo: val('P154'), image: val('P18') };
}

async function commonsSearch(query) {
  const j = await getJson(`${COMMONS}&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&prop=info`);
  return ((j.query || {}).pages || []).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => p.title);
}

async function topicImage({ wiki = '', query = '', logo = false } = {}) {
  const key = (wiki || query).replace(/[^\w.-]+/g, '_').slice(0, 80) + (logo ? '_logo' : '');
  if (!key.replace(/_/g, '')) return null;
  fs.mkdirSync(DIR, { recursive: true });
  const meta = path.join(DIR, key + '.json');
  if (fs.existsSync(meta)) {
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    const age = Date.now() - fs.statSync(meta).mtimeMs;
    if (m.file && fs.existsSync(m.file) && age < 30 * 86400e3) return m;
    if (!m.file && age < 86400e3) return null;
  }
  const save = (m) => { fs.writeFileSync(meta, JSON.stringify(m)); return m.file ? m : null; };

  const tries = []; // [fileName, isLogo]
  if (wiki) {
    try {
      const f = await wikidataFiles(wiki);
      if (logo) { if (f.logo) tries.push([f.logo, true]); if (f.image) tries.push([f.image, false]); }
      else { if (f.image) tries.push([f.image, false]); if (f.logo) tries.push([f.logo, true]); }
    } catch (e) { console.warn('[images] wikidata', wiki, e.message); }
  }
  if (query) {
    try { for (const t of (await commonsSearch(query)).slice(0, 5)) tries.push([t, false]); } catch (e) { console.warn('[images] search', query, e.message); }
  }
  for (const [name, isLogo] of tries) {
    try {
      const info = await fileInfo(name, { logo: isLogo });
      if (!info) continue;
      const r = await fetch(info.url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (!r.ok) continue;
      const file = path.join(DIR, key + (/\.png$/i.test(info.url) ? '.png' : '.jpg'));
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      console.log('[images]', wiki || query, '->', name);
      return save({ wiki, query, file, credit: info.credit, logo: isLogo, source: name });
    } catch (e) { console.warn('[images]', name, e.message); }
  }
  console.log('[images] nothing free for', wiki || query);
  return save({ wiki, query });
}

module.exports = { topicImage };
