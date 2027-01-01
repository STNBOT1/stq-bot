// A daily post of beautiful photos of Saudi Arabia (the owner's request, Jan 2027, like «القارة السعودية في الشتاء»):
// two free-licensed photographs from Wikimedia Commons on one theme, each with our mark and the photographer's
// credit (the licence asks for it), sent to the owner once a day at config.gallery.hour (Riyadh time) to approve.
// Only real photographs (taken by a camera, not art or AI), never a photo used before.
//
// The owner asks for one any time by sending «معرض» in Telegram: the photos come to him first, with «✅ انشر».
// On the server without posting:  node src/gallery.js   (writes the two pictures, prints the text)
const fs = require('fs');
const path = require('path');
const config = require('./config');
const R = require('./render');
const store = require('./store');

const API = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2';
const UA = { 'User-Agent': 'STQ-news-bot/1.1 (https://x.com/STQ_sa; news cards, free-licence photos only) node-fetch' }; // Wikimedia asks bots for a contact: generic agents get 429
const FREE = /^(public domain|pd|cc0|cc[- ]by(-sa)?[- ]?\d|cc by(-sa)? \d|attribution)/i;
const NOT_PHOTO = /map|logo|flag|diagram|chart|plan\b|drawing|painting|illustrat|poster|stamp|coin|banknote|\bai\b|generated|render|sketch|screenshot/i;
const ART_CAT = /ai[- ]generated|paintings?|artworks?|drawings?|illustrations?|maps?\b|logos?|digital art|renders?|caricatur|cartoon|satir|parod|memes?|comic|photoshop|manipulated|collage/i;
// Artists whose files are caricatures or edited pictures, never photographs (a caricature of King Abdullah went out).
const NOT_PHOTOGRAPHER = /donkeyhotey|caricatur|cartoon/i;
const clean = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const DIR = path.join(__dirname, '..', 'data', 'gallery');

const THEMES = () => (config.gallery && config.gallery.themes) || [
  { title: 'القارة السعودية في الشتاء ❄️🇸🇦', q: ['snow Tabuk Saudi Arabia', 'Jabal al-Lawz snow', 'rain Riyadh', 'fog Abha', 'clouds Asir mountains'], months: [12, 1, 2] },
  { title: 'الرياض في الليل 🌃🇸🇦', q: ['Riyadh skyline night', 'King Abdullah Financial District night', 'Kingdom Centre night', 'Riyadh night'] },
  { title: 'جدة والبحر 🌊🇸🇦', q: ['Jeddah Corniche', 'Jeddah waterfront', 'Al Rahma Mosque Jeddah', 'Red Sea Jeddah sunset'] },
  { title: 'العُلا 🏜️🇸🇦', q: ['AlUla rock', 'Hegra Saudi Arabia', 'Elephant Rock AlUla', 'AlUla old town'] },
  { title: 'أبها والجنوب ⛰️🇸🇦', q: ['Abha mountains', 'Asir mountains', 'Al Soudah', 'Rijal Almaa village'] },
  { title: 'الدرعية 🏰🇸🇦', q: ['At-Turaif Diriyah', 'Diriyah mud buildings', 'Diriyah'] },
  { title: 'حافة العالم 🏞️🇸🇦', q: ['Edge of the World Riyadh', 'Tuwaiq escarpment'] },
  { title: 'رمال الربع الخالي 🐪🇸🇦', q: ['Rub al Khali dunes', 'Empty Quarter desert', 'sand dunes Saudi Arabia'] },
  { title: 'ملوك المملكة العربية السعودية 🇸🇦', q: ['King Abdulaziz Ibn Saud photograph', 'King Faisal of Saudi Arabia', 'King Fahd of Saudi Arabia', 'King Abdullah of Saudi Arabia', 'King Salman bin Abdulaziz', 'King Khalid of Saudi Arabia', 'King Saud bin Abdulaziz'], old: true, ordered: true },
  { title: 'من تاريخ المملكة 📜🇸🇦', q: ['Riyadh 1950s', 'Jeddah old photograph', 'Masmak fort', 'Saudi Arabia 1940s', 'Dhahran 1940s'], old: true, person: false },
  { title: 'جدة التاريخية 🏘️🇸🇦', q: ['Al-Balad Jeddah', 'Historic Jeddah houses', 'Nassif House Jeddah'] },
  { title: 'الحرمين الشريفين 🕋🇸🇦', q: ['Masjid al-Haram', 'Prophet\'s Mosque Medina', 'Kaaba'] },
];

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Wikimedia sometimes answers "too many requests" with status 200 and an error body (the owner got «ما لقيت صور»
// at once for every person): read the body, and wait and try again as asked.
async function getJson(u) {
  for (let i = 1; ; i++) {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30000) });
    const txt = await r.text();
    let j = null;
    try { j = JSON.parse(txt); } catch {}
    const limited = r.status === 429 || !j || /ratelimit|maxlag/i.test((j.error && j.error.code) || '');
    if (r.ok && j && !j.error) return j;
    if (!limited || i >= 5) throw new Error('Commons ' + r.status + ' ' + ((j && j.error && j.error.code) || txt.slice(0, 60)));
    console.warn('[gallery] Wikimedia busy, waiting');
    await wait(Math.min(60, Number(r.headers.get('retry-after')) || 8 * i) * 1000);
  }
}

function pick(pages, used, old) {
  return (pages || []).map((p) => {
    const i = (p.imageinfo || [])[0];
    if (!i || used[p.title] || !/\.jpe?g$/i.test(p.title) || NOT_PHOTO.test(p.title)) return null;
    const em = i.extmetadata || {};
    const lic = clean(em.LicenseShortName && em.LicenseShortName.value);
    const cats = clean(em.Categories && em.Categories.value);
    if (!FREE.test(lic) || /non-free|fair use/i.test(lic) || ART_CAT.test(cats) || ART_CAT.test(p.title)) return null;
    if (NOT_PHOTOGRAPHER.test(clean(em.Artist && em.Artist.value)) || ART_CAT.test(clean(em.ImageDescription && em.ImageDescription.value))) return null;
    if (!old && !(em.DateTimeOriginal && em.DateTimeOriginal.value)) return null; // taken by a camera (old photos: scans)
    if (old ? (i.width || 0) < 600 : ((i.width || 0) < 1600 || (i.height || 0) < 1000)) return null;
    return { title: p.title, url: i.thumburl || i.url, orig: i.url, credit: `${clean(em.Artist && em.Artist.value).slice(0, 40) || 'Wikimedia Commons'} · ${lic}` };
  }).filter(Boolean);
}

// Free, real, big photographs for one search, not used before.
async function find(q, used, { old } = {}) {
  const j = await getJson(`${API}&generator=search&gsrnamespace=6&gsrlimit=40&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1280`);
  return pick(j.query && j.query.pages, used, old);
}

// A person or a club: the photos in its English Wikipedia article (chosen by editors, so they really show him),
// found by name; two requests in all.
async function fromArticle(name, used) {
  const WP = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2';
  const s = await getJson(`${WP}&list=search&srlimit=1&srsearch=${encodeURIComponent(name)}`);
  const title = ((s.query && s.query.search) || [])[0];
  if (!title) return [];
  const j = await getJson(`${WP}&generator=images&gimlimit=50&titles=${encodeURIComponent(title.title)}&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1280`);
  return pick(j.query && j.query.pages, used, true);
}

// Every photo is looked at before it is sent (the owner's order after a caricature of King Abdullah and a photo of
// palm trees came in his set): a real photograph, respectful, and clearly showing the subject.
async function looksRight(file, subject, isPerson) {
  const { execFileSync } = require('child_process');
  const ffmpeg = require('ffmpeg-static');
  const jpg = file.replace(/\.\w+$/, '') + '.chk.jpg';
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', file, '-vf', 'scale=640:-2', '-frames:v', '1', '-q:v', '5', jpg]);
  const data = fs.readFileSync(jpg).toString('base64');
  fs.rmSync(jpg, { force: true });
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });
  const r = await client.messages.create({ model: config.model, max_tokens: 1500,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: { photo: { type: 'boolean' }, respectful: { type: 'boolean' }, fits: { type: 'boolean' }, why: { type: 'string' } }, required: ['photo', 'respectful', 'fits', 'why'], additionalProperties: false } } },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
      { type: 'text', text: `A Saudi news account wants to share this picture in a set titled «${subject}».
photo: true only for a real, unedited photograph (false for a caricature, cartoon, drawing, painting, AI image, meme, edited or exaggerated face).
respectful: false if it mocks or belittles anyone, shows something indecent or gory, or puts a leader of Iran, the Houthis, Hezbollah or a hostile group beside the subject.
fits: ${isPerson ? 'true only if that person (or that club: its players, stadium, fans or badge) is clearly the main subject (not a street, building or crowd merely named after him), sharp and well lit.' : 'true only if the photo clearly shows that subject AND is striking: the kind of artistic photo people share on X (strong light, golden hour or night, fog, clean composition, rich colour, close details). A plain, dull or snapshot-like documentary photo is false.'}
why: one short English line.` }] }] });
  require('./cost').claude(r.usage, 'gallery');
  const j = JSON.parse(r.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  if (!(j.photo && j.respectful && j.fits)) console.log('[gallery] rejected:', j.why);
  return j.photo && j.respectful && j.fits;
}

// Our mark top-left and the photographer's credit bottom-right, on a 4:5 picture (two side by side fill the post).
// Unsplash: artistic, free-licence photos (the owner wants the look of photographers' posts on X). Only with
// UNSPLASH_ACCESS_KEY in .env (a free key); each photo used is reported to Unsplash as their rules ask, and the
// photographer is credited. Places and things only: Unsplash has no news photos of people or clubs.
async function unsplash(q, used) {
  const key = (process.env.UNSPLASH_ACCESS_KEY || '').trim();
  if (!key) return [];
  const r = await fetch(`https://api.unsplash.com/search/photos?per_page=30&orientation=portrait&content_filter=high&query=${encodeURIComponent(q)}`, { headers: { Authorization: `Client-ID ${key}` }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('unsplash ' + r.status);
  return ((await r.json()).results || []).filter((p) => !used['us:' + p.id] && (p.likes || 0) >= 5).map((p) => ({
    title: 'us:' + p.id, url: p.urls.raw + '&w=1600&fm=jpg&q=85', credit: `${p.user.name} · Unsplash`, ping: p.links.download_location, key,
  }));
}

async function stamp(file, credit, out, { fill = false } = {}) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const src = require('url').pathToFileURL(file).href;
  const body = `<img class="bg" src="${src}"><img class="ph" src="${src}"><div class="bug"><span class="bx">ST<b>Q.</b></span> ${esc(R.HANDLE)}</div>`;
  const css = `.bg{position:absolute;inset:-40px;width:calc(100% + 80px);height:calc(100% + 80px);object-fit:cover;filter:blur(28px) brightness(.7)}
${fill ? '.ph{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' : '.ph{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}'}
.bug{position:absolute;top:22px;left:22px;direction:ltr;color:#fff;font-size:26px;font-weight:800;text-shadow:0 1px 4px rgba(0,0,0,.7);display:flex;align-items:center;gap:8px}
.bx{border:3px solid #fff;padding:0 6px 3px;font-weight:900;line-height:.95}.bx b{color:#ff6b5e}
.cr{position:absolute;right:14px;bottom:12px;direction:ltr;color:#fff;font-size:17px;font-weight:600;background:rgba(0,0,0,.45);padding:2px 10px 4px;border-radius:4px}`;
  return R.htmlShot(body, css, out, { transparent: false, w: 1080, h: 1350 });
}

// One subject per batch (the owner's choice: «مرتبة», all the photos of one thing, e.g. King Abdullah): the
// theme he named («معرض الملك عبدالله»), else one picked at random. A subject not in the list: Claude turns it
// into English searches for Commons.
async function themeFor(topic) {
  const all = THEMES();
  if (!topic) {
    const month = new Date().getMonth() + 1;
    const ok = all.filter((t) => !t.months || t.months.includes(month));
    return ok[Math.floor(Math.random() * ok.length)];
  }
  const norm = (x) => String(x).replace(/[^\p{L}\s]/gu, '').replace(/\s+/g, ' ').trim();
  const hit = all.find((t) => norm(t.title).includes(norm(topic)) || norm(topic).includes(norm(t.title)));
  if (hit) return hit;
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });
  // The text comes after the model's thinking block: read the text blocks, with a fixed JSON shape.
  const r = await client.messages.create({ model: config.model, max_tokens: 2000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: { q: { type: 'array', items: { type: 'string' } }, old: { type: 'boolean' }, person: { type: 'boolean' }, title: { type: 'string' } }, required: ['q', 'old', 'person', 'title'], additionalProperties: false } } },
    messages: [{ role: 'user', content:
    `A Saudi news account wants real photographs of: «${topic}». Give 4 short English search queries for Wikimedia Commons that find photos of exactly that (a person: their common English names, e.g. "King Abdullah bin Abdulaziz", "Abdullah of Saudi Arabia"). old = true for a person or a historical subject (old photos allowed). person = true for a person, a club or a team (photos of him or of its players, stadium and fans), false for a place or a thing. For a club, queries like "<club English name> players", "<club> stadium", "<club> fans". title = a short Arabic title with 1-2 emoji (Saudi royals with their titles: «ولي العهد الأمير محمد بن سلمان»، «خادم الحرمين الشريفين الملك سلمان»). The first query is the person's or club's exact English Wikipedia article name.` }] });
  require('./cost').claude(r.usage, 'gallery');
  const txt = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let t;
  try { t = JSON.parse(txt); } catch { t = { q: [topic], old: true, person: true, title: topic }; }
  return { title: t.title || topic, q: (t.q || []).slice(0, 4), old: !!t.old, person: t.person ?? !!t.old };
}

async function make(state, n = 4, topic = '') {
  fs.mkdirSync(DIR, { recursive: true });
  state.galleryUsed = state.galleryUsed || {};
  const t = await themeFor(topic);
  if (!t || !t.q.length) return null;
  const cands = [];
  for (const q of [...t.q].sort(() => Math.random() - 0.5)) {
    if (cands.length >= n * 3) break;
    try {
      const person = t.person ?? !!t.old;
      let got = [];
      if (!person) { try { got = await unsplash(q, state.galleryUsed); } catch (e) { console.warn('[gallery]', e.message); } }
      if (!person && got.length < n) { try { got = got.concat(await find(q + ' incategory:"Quality images"', state.galleryUsed, { old: t.old })); } catch {} await wait(1500); }
      if (person && !cands.length) { try { got = await fromArticle(q, state.galleryUsed); } catch (e) { console.warn('[gallery] article', e.message); } await wait(1500); }
      if (got.length < n) got = got.concat(await find(q, state.galleryUsed, { old: t.old }));
      for (const x of got) if (!cands.some((p) => p.title === x.title)) cands.push({ ...x, theme: t.title });
    } catch (e) { console.warn('[gallery]', q, e.message); }
    await wait(1500); // gently: one search at a time
  }
  // Download and look at each one until there are n good photos (at most 3n looks).
  const picks = [];
  for (const [k, c] of cands.slice(0, n * 3).sort(() => Math.random() - 0.5).entries()) {
    if (picks.length >= n) break;
    try {
      const r = await fetch(c.url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (!r.ok) continue;
      const raw = path.join(DIR, `cand${k}.jpg`);
      fs.writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
      if (await looksRight(raw, t.title, t.person ?? !!t.old)) {
        picks.push({ ...c, raw });
        if (c.ping) fetch(c.ping, { headers: { Authorization: `Client-ID ${c.key}` } }).catch(() => {});
      }
      else state.galleryUsed[c.title] = Date.now(); // never again
    } catch (e) { console.warn('[gallery] check', e.message); }
  }
  if (picks.length < 2) return null;
  const files = [];
  for (const [n, c] of picks.entries()) {
    const raw = c.raw;
    files.push({ file: await stamp(raw, c.credit, path.join(DIR, `photo${n}.png`), { fill: !(t.person ?? !!t.old) }), alt: `${c.theme.replace(/[^\p{L}\p{N}\s]/gu, '').trim()} — 📷 ${c.credit}` });
  }
  if (files.length < 2) return null;
  const titles = [...new Set(picks.map((p) => p.theme))];
  const text = titles.length === 1 ? titles[0] : 'من المملكة 🇸🇦 📷';
  return { text, files: files.map((f) => f.file), alts: files.map((f) => f.alt), used: picks.map((c) => c.title), themes: picks.map((c) => c.theme), credits: picks.map((c) => c.credit) };
}

async function post(state, { dryRun } = {}) {
  const g = await make(state);
  if (!g) { console.warn('[gallery] no photos found'); return null; }
  if (dryRun) { console.log('[gallery] (dry run)', g.text, g.files.join(' ')); return g; }
  const id = await require('./x').postWithMedia(g.text, g.files.map((f, i) => ({ path: f, type: 'photo', alt: (g.alts || [])[i] })));
  for (const t of g.used) state.galleryUsed[t] = Date.now();
  console.log('[gallery] posted:', g.text, id);
  return g;
}

// The owner gets the day's photos in his Telegram alerts and posts them himself (his order, Jan 2027).
async function preview(state, topic = '') {
  const { notify } = require('./notify');
  const TGB = require('./tg-bot');
  // The owner's choice (Jan 2027): 10 photos in his Telegram, then one question; «✅ انزلها» posts them all.
  const g = await make(state, (config.gallery && config.gallery.count) || 10, topic);
  if (!g) { await notify('📷 ما لقيت صور مناسبة. أرسل «معرض» بعد شوي أجرب مرة ثانية.', { title: 'STQ' }); return null; }
  for (const t of g.used) state.galleryUsed[t] = Date.now(); // not sent again
  state.galleryPending = { at: Date.now(), text: g.text, files: g.files, alts: g.alts, used: g.used };
  store.save(state);
  for (const [i, f] of g.files.entries()) await TGB.sendPhoto(f, `${i + 1}/${g.files.length} · 📷 ${g.credits[i]}`).catch((e) => console.warn('[gallery] send', e.message));
  await notify(`📷 ${g.text}\n${g.files.length} صور. أنزلها في حسابك؟ (تنزل ثريد: 4 صور في كل تغريدة، واسم المصور في الـ ALT)`, { title: 'STQ', approveId: 'gal:ok', approveLabel: '✅ انزلها' });
  return g;
}

// The owner's press: post the photos he saw as a thread (X takes 4 photos a post), or bring other ones.
async function onPress(state, id, { dryRun } = {}) {
  const { notify } = require('./notify');
  if (id === 'gal:new') return preview(state);
  const g = state.galleryPending;
  if (!g || Date.now() - g.at > 24 * 3600e3 || !g.files.every((f) => fs.existsSync(f))) { await notify('📷 انتهت الصور. أرسل «معرض» أجيب لك جديدة.', { title: 'STQ' }); return; }
  state.galleryPending = null;
  store.save(state);
  if (dryRun) { await notify('🧪 (تجربة) ما نشرت الصور.', { title: 'STQ' }); return; }
  const X = require('./x');
  const items = g.files.map((f, i) => ({ path: f, type: 'photo', alt: (g.alts || [])[i] }));
  const parts = [];
  for (let i = 0; i < items.length; i += 4) parts.push(items.slice(i, i + 4));
  let first = null, last = null;
  for (const [k, part] of parts.entries()) {
    const text = k === 0 ? g.text : `📷 ${k + 1}/${parts.length}`;
    last = await X.postWithMedia(text, part, null, last || undefined);
    if (!first) first = last;
  }
  const url = `https://x.com/${config.brand.handle.replace('@', '')}/status/${first}`;
  await notify(`✅ نزلت ${g.files.length} صور: ${g.text}\n${url}`, { title: 'STQ', click: url, approveId: 'del:' + first, approveLabel: '🗑️ احذف' });
}

// Several times a day at random times (the owner's choice: not always at 9): config.gallery.times a day
// (default 3) between 10:00 and 23:00 Riyadh time, drawn afresh each day.
async function tick(state, opts) {
  const cfg = config.gallery;
  if (!cfg) return;
  const day = store.today();
  const now = new Date();
  const mins = (d) => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).split(':').map(Number); return h * 60 + m; };
  if (!state.galleryPlan || state.galleryPlan.day !== day) {
    const n = cfg.times || 3, from = 10 * 60, to = 23 * 60, slot = (to - from) / n;
    const at = Array.from({ length: n }, (_, k) => Math.round(from + k * slot + Math.random() * (slot - 20)));
    state.galleryPlan = { day, at: at.filter((m) => m > mins(now)), done: 0 };
    console.log('[gallery] today at', at.map((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`).join(', '));
    store.save(state);
  }
  const p = state.galleryPlan;
  if (!p.at.length || mins(now) < p.at[0]) return;
  p.at.shift();
  store.save(state);
  await preview(state);
  store.save(state);
}

module.exports = { tick, post, make, stamp, preview, onPress, find, fromArticle };

if (require.main === module) {
  const state = store.load();
  post(state, { dryRun: process.argv[2] !== 'now' }).then(() => { if (process.argv[2] === 'now') store.save(state); return R.closeBrowser(); }).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
