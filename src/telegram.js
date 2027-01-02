// Public Telegram channels: free news items and free clips (instead of paid X searches).
// Needs TG_API_ID / TG_API_HASH in .env and a one-time login (node src/tg-login.js) that saves data/tg.session.
// Channels: config.telegram.channels and data/tg-channels.json (added on the server with node src/tg.js add ...).
//   { "username": "...", "name": "...", "news": true, "clips": true, "trusted": false, "strict": false, "mediaOk": false }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const config = require('./config');

const SESSION = path.join(store.DIR, 'tg.session');
const CHANS = path.join(store.DIR, 'tg-channels.json');
const POOL = path.join(store.DIR, 'tg-pool.json');
const MEDIA = path.join(store.DIR, 'tg-media');
const REQ = path.join(store.DIR, 'tgreq.json');
const RES = path.join(store.DIR, 'tgres.json');
const MIN = 60 * 1000;
const tcfg = () => config.telegram || {};

// Houthi media and outlets aligned with Iran: never read, never added.
const HOUTHI_RE = /houthi|ansar|masirah|الحوثي|أنصار ?الله|انصار ?الله|المسيرة|سبأ|saba|mayadeen|الميادين|almanar|المنار|press ?tv|alalam|قناة العالم|tasnim|تسنيم|farsnews|وكالة فارس|yemen_?armed|يحيى سريع|saree|hezbollah|حزب ?الله|irna|ارنا|إرنا|kayhan|كيهان|resistance|المقاومة الإسلامية|الإعلام الحربي|حماس|qassam|القسام|yemen_news_21|صدى اليمن/i;

const enabled = () => !!((process.env.TG_API_ID || '').trim() && (process.env.TG_API_HASH || '').trim() && fs.existsSync(SESSION));

let client = null;
let connecting = null;
async function tg() {
  if (client && client.connected) return client;
  if (connecting) return connecting;
  connecting = (async () => {
    const { TelegramClient } = require('telegram');
    const { StringSession } = require('telegram/sessions');
    const c = new TelegramClient(new StringSession(fs.readFileSync(SESSION, 'utf8').trim()),
      Number(process.env.TG_API_ID), process.env.TG_API_HASH.trim(), { connectionRetries: 5, floodSleepThreshold: 20 });
    c.setLogLevel('error');
    await c.connect();
    if (!(await c.checkAuthorization())) throw new Error('Telegram session ended: run node src/tg-login.js again');
    client = c;
    return c;
  })().finally(() => { connecting = null; });
  return connecting;
}

function channels() {
  let mine = [];
  try { mine = JSON.parse(fs.readFileSync(CHANS, 'utf8')); } catch {}
  const all = [...(tcfg().channels || []), ...mine];
  const seen = new Set();
  return all.filter((c) => {
    c.username = String(c.username || '').replace(/^@/, '').trim();
    const k = c.username.toLowerCase();
    if (!k || seen.has(k) || HOUTHI_RE.test(c.username + ' ' + (c.name || ''))) return false;
    seen.add(k);
    return true;
  });
}

function mediaOf(m, chan) {
  const url = `tg://${chan}/${m.id}`;
  const v = m.video || m.gif;
  if (v) {
    const a = (v.attributes || []).find((x) => x.className === 'DocumentAttributeVideo');
    return { type: 'video', url, durationMs: a ? Math.round(a.duration * 1000) : 0, size: Number(v.size || 0) };
  }
  if (m.photo) return { type: 'photo', url };
  return null;
}

// Messages of one channel as posts: an album (several messages with one groupedId) is one post.
function toPosts(msgs, ch, title) {
  const groups = new Map();
  for (const m of msgs) {
    if (!m || m.className !== 'Message') continue;
    const k = m.groupedId ? 'g' + String(m.groupedId) : 'm' + m.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  const out = [];
  for (const ms of groups.values()) {
    ms.sort((a, b) => a.id - b.id);
    const text = (ms.find((m) => m.message) || {}).message || '';
    const items = ms.map((m) => mediaOf(m, ch.username)).filter(Boolean).slice(0, 4);
    const first = ms[0];
    out.push({
      chan: ch.username, name: ch.name || title || ch.username, id: first.id, text: String(text),
      time: (first.date || 0) * 1000, views: ms.reduce((n, m) => Math.max(n, m.views || 0), 0),
      fwd: !!first.fwdFrom, items, link: `https://t.me/${ch.username}/${first.id}`,
    });
  }
  return out;
}

// ---- clip pool: recent posts with videos/photos from clip channels (searched for free) ----
let pool = null;
function loadPool() {
  if (pool) return pool;
  try { pool = JSON.parse(fs.readFileSync(POOL, 'utf8')); } catch { pool = []; }
  return pool;
}
function savePool() {
  const now = Date.now();
  pool = loadPool().filter((p) => now - p.time < 24 * 3600e3).slice(-4000);
  try { fs.writeFileSync(POOL, JSON.stringify(pool)); } catch {}
}

// ---- reading ----
const lastRead = new Map();
const titles = new Map();
let warned = 0;
async function readChannels(state) {
  if (!enabled()) return { items: [], errors: [] };
  const list = channels();
  if (!list.length) return { items: [], errors: [] };
  const now = Date.now();
  const every = (tcfg().everySeconds || 60) * 1000;
  state.tgSince = state.tgSince || {};
  const items = [];
  const errors = [];
  let c;
  try { c = await tg(); } catch (e) {
    if (now - warned > 30 * MIN) { warned = now; errors.push('Telegram: ' + e.message); }
    return { items, errors };
  }
  loadPool();
  // Channels are read 4 at a time, not one after another (the owner: news came in slowly; 20+ channels in a row
  // took many seconds every round).
  const readOne = async (ch) => {
    const k = ch.username.toLowerCase();
    if (!lastRead.has(k)) lastRead.set(k, now - Math.random() * every); // spread the first reads
    if (now - lastRead.get(k) < every) return;
    lastRead.set(k, now);
    try {
      const since = state.tgSince[k] || 0;
      if (!titles.has(k)) {
        const ent = await c.getEntity(ch.username);
        titles.set(k, (ent && ent.title) || '');
      }
      const msgs = await c.getMessages(ch.username, since ? { limit: 30, minId: since } : { limit: 10 });
      const title = titles.get(k);
      if (HOUTHI_RE.test(title)) { errors.push(`TG @${ch.username}: blocked (Houthi/Iran)`); return; }
      const top = Math.max(since, ...msgs.map((m) => m.id || 0));
      state.tgSince[k] = top;
      const known = new Set(pool.filter((p) => p.chan === ch.username).map((p) => p.id));
      for (const p of toPosts(msgs, ch, title)) {
        // Posts that carry Houthi, Iranian or Hezbollah media (Al-Masirah, Tasnim...): never, from any channel.
        if (ENEMY_MEDIA.test(p.text)) continue;
        if (ch.clips !== false && p.items.length && !known.has(p.id)) pool.push(p);
        // "visual" channels (biased wording, good footage): only their posts with a photo or video become stories.
        if (ch.visual && !p.items.length) continue;
        // First read: only remember where we are, old posts are not news.
        if (since && ch.news && p.text.trim() && !p.fwd) items.push(toItem(ch, p, now));
      }
    } catch (e) {
      errors.push(`TG @${ch.username}: ${e.message}`);
    }
  };
  const queue = list.slice();
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => { while (queue.length) await readOne(queue.shift()); }));
  savePool();
  return { items: items.filter(Boolean), errors };
}

const ENEMY_MEDIA = /المحور ?نيوز|masirah|al-?masira|قناة المسيرة|المسيرة نت|المسيرة الفضائية|@?almasirah|tasnim|تسنيم|fars ?news|وكالة فارس|press ?tv|برس ?تي|irna|إرنا|ارنا|irib|al-?alam|قناة العالم|mayadeen|الميادين|al-?manar|قناة المنار|saba ?news|وكالة سبأ|الإعلام الحربي|sepah|sepahnews|yahya saree|يحيى سريع/i;

// A channel post as a news item (same shape as X account items; never "official": the owner's X accounts are).
function toItem(ch, p, now = Date.now()) {
  const text = p.text.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    id: crypto.createHash('sha1').update('tg:' + p.chan + ':' + p.id).digest('hex').slice(0, 12),
    source: p.name, official: false, trusted: !!ch.trusted, strict: !!ch.strict, visual: !!ch.visual, mediaOk: !!ch.mediaOk, instant: !!ch.instant,
    title: text.slice(0, 400), summary: '', time: p.time || now, link: p.link, tg: true,
    media: ch.mediaOk ? p.items.find((m) => m.type === 'video') || p.items[0] || null : null,
    mediaAll: ch.mediaOk && p.items.length ? p.items : null,
  };
}

// ---- clip search in the pool (free) ----
const norm = (s) => String(s || '').toLowerCase().replace(/[#_]/g, ' ').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[\u064B-\u0652]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Channels write «رشقة صاروخية» where the query says «صواريخ», «غارات» for «قصف»: an event word matches any word of
// its family (the owner: missiles on Israel and Dubai all day and no clip came, the words never matched).
const FAMILIES = [
  ['صاروخ', 'صواريخ', 'صاروخي', 'صاروخيه', 'رشقه', 'رشقات', 'باليستي', 'كروز', 'missile', 'missiles', 'rocket', 'rockets'],
  ['قصف', 'غاره', 'غارات', 'ضربه', 'ضربات', 'استهداف', 'يستهدف', 'هجوم', 'strike', 'strikes', 'attack', 'airstrike'],
  ['انفجار', 'انفجارات', 'دوي', 'تفجير', 'explosion', 'explosions', 'blast'],
  ['اعتراض', 'اعترض', 'اعتراضات', 'الدفاعات', 'دفاعات', 'صافرات', 'intercept', 'interception', 'sirens'],
  ['مسيره', 'مسيرات', 'درون', 'drone', 'drones'],
  ['حريق', 'حرائق', 'نيران', 'دخان', 'fire', 'smoke'],
].map((f) => f.map(norm));
const FAM = new Map(); for (const f of FAMILIES) for (const w of f) FAM.set(w, f);
function wordIn(t, w) {
  const one = (x) => t.includes(' ' + x + ' ') || (x.length >= 4 && t.includes(x)) || t.includes(' ال' + x + ' ');
  return (FAM.get(w) || [w]).some(one);
}
function searchClips(query, { hours = 6, photos = false, max = 10 } = {}) {
  if (!enabled()) return [];
  const parts = String(query || '').replace(/\)\s*\(from:.*$/, '').split(/\s+OR\s+/i)
    .map((p) => norm(p.replace(/[()"]/g, ' ').replace(/-\S+/g, ''))).filter((p) => p.length >= 2 && !p.startsWith('from'));
  if (!parts.length) return [];
  const since = Date.now() - hours * 3600e3;
  const out = [];
  for (const p of loadPool()) {
    if (p.time < since) continue;
    const t = ' ' + norm(p.text) + ' ';
    const hit = parts.filter((q) => q.split(' ').every((w) => wordIn(t, w)));
    if (!hit.length) continue;
    const items = p.items.filter((m) => m.type === 'video' || photos);
    if (!items.length) continue;
    out.push({
      tweetId: null, tg: true, link: p.link, username: p.chan, name: p.name, text: p.text,
      created_at: new Date(p.time).toISOString(), score: hit.length * 1e6 + (p.views || 0),
      media: items.find((m) => m.type === 'video') || items[0], items,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

// ---- media download (tg://channel/id) ----
const isTg = (u) => String(u || '').startsWith('tg://');
async function download(url, file, maxBytes = 80e6) {
  const m = String(url).match(/^tg:\/\/([^/]+)\/(\d+)/);
  if (!m) throw new Error('bad tg url');
  fs.mkdirSync(MEDIA, { recursive: true });
  try { // old cache files
    for (const f of fs.readdirSync(MEDIA)) {
      const p = path.join(MEDIA, f);
      if (Date.now() - fs.statSync(p).mtimeMs > 24 * 3600e3) fs.rmSync(p, { force: true });
    }
  } catch {}
  const cache = path.join(MEDIA, `${m[1]}_${m[2]}`);
  if (!fs.existsSync(cache)) {
    const c = await tg();
    const [msg] = await c.getMessages(m[1], { ids: [Number(m[2])] });
    if (!msg || !msg.media) throw new Error('telegram post not found');
    const doc = msg.video || msg.gif || msg.document;
    if (doc && Number(doc.size || 0) > maxBytes) throw new Error('file too big');
    const buf = await c.downloadMedia(msg, {});
    if (!buf || !buf.length) throw new Error('telegram download failed');
    fs.writeFileSync(cache, buf);
  }
  if (file) fs.copyFileSync(cache, file);
  return file || cache;
}

// ---- requests from the command line tool (node src/tg.js), done by the running bot so one session is used ----
async function handleRequests() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(REQ, 'utf8')); } catch { return; }
  fs.rmSync(REQ, { force: true });
  if (!Array.isArray(list)) list = [list];
  for (const r of list) {
    let text;
    try { text = await answer(r); } catch (e) { text = '⚠️ ' + e.message; }
    let res = {};
    try { res = JSON.parse(fs.readFileSync(RES, 'utf8')); } catch {}
    res[r.id] = { text, at: Date.now() };
    for (const [k, v] of Object.entries(res)) if (Date.now() - v.at > 3600e3) delete res[k];
    fs.writeFileSync(RES, JSON.stringify(res));
  }
}

async function answer(r) {
  if (!enabled()) return '⚠️ تيليجرام مو مربوط: تأكد من TG_API_ID و TG_API_HASH في .env وسوّ تسجيل الدخول: node src/tg-login.js';
  const c = await tg();
  const { Api } = require('telegram');
  if (r.op === 'find') {
    const res = await c.invoke(new Api.contacts.Search({ q: r.q, limit: 15 }));
    // Adult/spam channels never shown (the owner saw them in a search). Groups too: only broadcast channels.
    const SPAM = /سكس|نيك|قحاب|مص |لحس|محن|اثارة|إثارة|إباحي|اباحي|عارية|متجوز|جنس|porn|sex|xxx|18\+|onlyfans/i;
    const chans = (res.chats || []).filter((x) => x.className === 'Channel' && x.username && x.broadcast && !SPAM.test(x.username + ' ' + x.title));
    if (!chans.length) return 'ما لقيت قنوات بهالاسم.';
    return chans.map((x) => `${HOUTHI_RE.test(x.username + ' ' + x.title) ? '⛔ ' : ''}@${x.username} | ${x.title}${x.participantsCount ? ' | ' + x.participantsCount.toLocaleString('en') + ' مشترك' : ''}${x.broadcast ? '' : ' (مجموعة)'}`).join('\n');
  }
  if (r.op === 'check') {
    const ent = await c.getEntity(r.username);
    if (!ent || ent.className !== 'Channel') return `⚠️ @${r.username} مو قناة.`;
    if (HOUTHI_RE.test(ent.username + ' ' + ent.title)) return `⛔ @${r.username} (${ent.title}) حوثية أو تابعة لإيران: ما تنضاف.`;
    const msgs = await c.getMessages(ent, { limit: 20 });
    const vids = msgs.filter((m) => m.video).length;
    const last = msgs[0] && msgs[0].date ? new Date(msgs[0].date * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' }) : '-';
    return `OK|${ent.title}|✅ @${ent.username}: ${ent.title}\nآخر منشور: ${last}\nمقاطع في آخر 20 منشور: ${vids}`;
  }
  return '⚠️ طلب غير معروف';
}

// The owner's request: a channel's newest post with a photo/video, as a news item with its media (for redo --latest).
// Read straight from Telegram (the pool may not have the channel yet, e.g. just added).
async function latest(chan) {
  const u = String(chan || '').replace(/^@/, '');
  const ch = channels().find((c) => c.username.toLowerCase() === u.toLowerCase()) || { username: u, name: u };
  let posts = [];
  try {
    const c = await tg();
    const ent = await c.getEntity(u);
    const title = (ent && ent.title) || '';
    if (HOUTHI_RE.test(title)) return { error: 'قناة حوثية أو إيرانية' };
    const msgs = await c.getMessages(u, { limit: 30 });
    posts = toPosts(msgs, ch, title);
  } catch (e) {
    console.warn('[tg] latest:', e.message);
    posts = loadPool().filter((q) => String(q.chan).toLowerCase() === u.toLowerCase());
    if (!posts.length) return { error: e.message };
  }
  const p = posts.filter((q) => q.items.length && q.text.trim() && !ENEMY_MEDIA.test(q.text)).sort((a, b) => b.time - a.time)[0];
  console.log(`[tg] latest @${u}: ${posts.length} post(s), ${p ? 'picked ' + p.link : 'none with media and text'}`);
  return p ? { item: toItem({ ...ch, mediaOk: true }, p) } : { error: `${posts.length} منشور، ولا واحد فيه مقطع أو صورة مع كلام` };
}

module.exports = { latest, enabled, readChannels, searchClips, isTg, download, handleRequests, channels, HOUTHI_RE, SESSION, CHANS, REQ, RES };
