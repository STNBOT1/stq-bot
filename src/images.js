// A picture of the thing the story is about (an organisation's logo, a railway, a passport...), the way a person
// writing the post would look one up. Freely licensed only (Wikimedia Commons), so we can post it.
//   wiki:  exact English Wikipedia title of the organisation/project/place (its logo or main photo, via Wikidata)
//   query: English words to search Commons photos with, when there is no article (e.g. "passport visa stamp")
//   logo:  true to prefer the logo (organisations), false to prefer a photo (projects, places, objects)
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'images');
const UA = { 'User-Agent': 'STQ-news-bot/1.1 (https://x.com/STQ_sa; news cards, free-licence photos only) node-fetch' }; // Wikimedia asks bots for a contact: generic agents get 429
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
  const q = await getJson(`${COMMONS}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600&titles=${encodeURIComponent(t)}`);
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
  const j = await getJson(`${COMMONS}&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&prop=info`);
  return ((j.query || {}).pages || []).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => p.title);
}

// Pictures used lately: a photo is not used again for a few days, so the feed does not show the same picture
// on every story about the same place or subject (logos may repeat: they are the organisation's sign).
const USED = path.join(DIR, 'used.json');
const REUSE_DAYS = 4;
function usedList() { try { return JSON.parse(fs.readFileSync(USED, 'utf8')); } catch { return {}; } }
function markUsed(name) {
  const u = usedList();
  u[name] = Date.now();
  for (const [k, t] of Object.entries(u)) if (Date.now() - t > 30 * 86400e3) delete u[k];
  fs.writeFileSync(USED, JSON.stringify(u));
}
const fileKey = (name) => String(name).replace(/^File:/i, '').replace(/[^\w.-]+/g, '_').slice(0, 90);

// Candidate pictures for a subject: [fileName, isLogo], kept 7 days to spare the Wikimedia API.
async function candidates({ wiki, query, logo }, key) {
  const meta = path.join(DIR, key + '.cand2.json');
  if (fs.existsSync(meta) && Date.now() - fs.statSync(meta).mtimeMs < 7 * 86400e3) {
    try { return JSON.parse(fs.readFileSync(meta, 'utf8')); } catch {}
  }
  const tries = [];
  if (wiki) {
    try {
      const f = await wikidataFiles(wiki);
      if (logo) { if (f.logo) tries.push([f.logo, true]); if (f.image) tries.push([f.image, false]); }
      // The football account (the owner's choice): a photo or nothing, never a club crest instead of a photo.
      else { if (f.image) tries.push([f.image, false]); if (f.logo && require('./config').editor !== 'sport') tries.push([f.logo, true]); }
    } catch (e) { console.warn('[images] wikidata', wiki, e.message); }
  }
  // Several searches can be given, separated by "|" (e.g. "C-17 Globemaster unloading | military cargo aircraft").
  for (const q of String(query || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 3)) {
    // An organisation (logo wanted): only files that are logos, never a random photo found by its name
    // (a search for an aid agency returns photos of aid, not the agency).
    try { for (const t of (await commonsSearch(q)).slice(0, 8)) if (!tries.some((x) => x[0] === t) && (logo ? /logo|emblem|seal|شعار/i.test(t) : !/logo|emblem|seal|icon|badge|banner|poster|flag|coat[_ ]of|map\b|شعار|\.svg|\.png$/i.test(t))) tries.push([t, !!logo]); } catch (e) { console.warn('[images] search', q, e.message); }
  }
  if (tries.length) fs.writeFileSync(meta, JSON.stringify(tries));
  return tries;
}

// verify(file, name) → { ok, reason }: optional check that the picture shows the subject; a rejected
// picture is remembered for this subject and the next one is tried (logos are not checked).
async function topicImage({ wiki = '', query = '', logo = false } = {}, { verify, tag = '' } = {}) {
  const key = (wiki || query).replace(/[^\w.-]+/g, '_').slice(0, 80) + (logo ? '_logo' : '');
  if (!key.replace(/_/g, '')) return null;
  fs.mkdirSync(DIR, { recursive: true });
  const all = await candidates({ wiki, query, logo }, key);
  if (!all.length) { console.log('[images] nothing found for', wiki || query); return null; }
  // Fresh pictures first (logos always allowed); if every photo was used lately, the one used longest ago.
  const used = usedList();
  const fresh = all.filter(([n, isLogo]) => isLogo || !used[n] || Date.now() - used[n] > REUSE_DAYS * 86400e3);
  const stale = all.filter((x) => !fresh.includes(x)).sort((a, b) => (used[a[0]] || 0) - (used[b[0]] || 0));
  for (const [name, isLogo] of [...fresh, ...stale]) {
    try {
      const fk = fileKey(name);
      const infoFile = path.join(DIR, 'f_' + fk + '.json');
      let m = null;
      if (fs.existsSync(infoFile)) { m = JSON.parse(fs.readFileSync(infoFile, 'utf8')); if (m.bad || !fs.existsSync(m.file || '')) m = m.bad ? m : null; }
      if (m && m.bad) continue;
      if (!m) {
        const info = await fileInfo(name, { logo: isLogo });
        if (!info) { fs.writeFileSync(infoFile, JSON.stringify({ bad: true })); continue; }
        const r = await fetch(info.url, { headers: UA, signal: AbortSignal.timeout(30000) });
        if (!r.ok) continue;
        const file = path.join(DIR, 'f_' + fk + (/\.png$/i.test(info.url) ? '.png' : '.jpg'));
        fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
        m = { file, credit: info.credit, logo: isLogo, source: name };
        fs.writeFileSync(infoFile, JSON.stringify(m));
      }
      if (verify && !isLogo) {
        const chkFile = path.join(DIR, key + (tag ? '_' + tag : '') + '.chk.json');
        const chk = fs.existsSync(chkFile) ? JSON.parse(fs.readFileSync(chkFile, 'utf8')) : {};
        if (chk[name] === undefined) {
          const v = await verify(m.file, name).catch((e) => { console.warn('[images] check failed:', e.message); return null; });
          if (!v) continue; // could not check: do not risk a wrong picture
          chk[name] = v.ok;
          fs.writeFileSync(chkFile, JSON.stringify(chk));
          console.log('[images] check', name, v.ok ? 'OK' : 'REJECTED', '-', v.shows || '', v.reason || '');
        }
        if (!chk[name]) continue;
      }
      if (!isLogo) markUsed(name);
      console.log('[images]', wiki || query, '->', name);
      return { wiki, query, ...m };
    } catch (e) { console.warn('[images]', name, e.message); }
  }
  console.log('[images] nothing free for', wiki || query);
  return null;
}

module.exports = { topicImage };
