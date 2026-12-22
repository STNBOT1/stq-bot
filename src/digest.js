// The nightly "أبرز أخبار اليوم" video (the owner's request): at midnight Riyadh time the day's most important
// stories, each with its own picture or video from our posts, become one short video with our frame and ending.
// It is SENT TO THE OWNER (Telegram) with a ready text; "✅ انشره" posts it on X.
// By hand on the server:  node src/digest.js        (makes it now and sends it)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const config = require('./config');
const store = require('./store');
const { pickDigest } = require('./brain');
const { htmlShot, P, HANDLE, logoHtml, closeBrowser } = require('./render');
const { addOutro } = require('./outro');
const TGB = require('./tg-bot');
const { notify } = require('./notify');

const OUT = path.join(__dirname, '..', 'output');
const PENDING = path.join(store.DIR, 'digest.json');
const W = 1280, H = 720, FPS = 30;
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const run = (args) => execFileSync(ffmpeg, ['-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 300000 });
function hasAudio(f) {
  try { execFileSync(ffmpeg, ['-hide_banner', '-i', f], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { return /Audio:/.test(String(e.stderr || '')); }
  return false;
}

// The day the digest is about: midnight Riyadh closes the day before.
function dayLabel(at = Date.now() - 3600e3) {
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(at);
}
const riyadhDate = (at = Date.now()) => new Date(at + 3 * 3600e3).toISOString().slice(0, 10);

const SADU = `<svg width="1280" height="34"><defs><pattern id="sd" width="40" height="34" patternUnits="userSpaceOnUse"><rect width="40" height="34" fill="${P.ink}"/><rect width="40" height="4" fill="${P.c4}"/><rect y="30" width="40" height="4" fill="${P.c4}"/><path d="M20 8 L27 17 L20 26 L13 17Z" fill="${P.bg}"/><path d="M20 13 L23 17 L20 21 L17 17Z" fill="${P.acc}"/></pattern></defs><rect width="1280" height="34" fill="url(#sd)"/></svg>`;

async function titleCard(dir, label, count) {
  const css = `#c{background:${P.bg};color:${P.ink}}.t,.b{position:absolute;left:0;right:0;line-height:0}.t{top:0}.b{bottom:0}
.m{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}
.box{border:6px solid ${P.ink};padding:0 18px 8px;font-size:74px;font-weight:900;line-height:.95;direction:ltr}
h1{margin:26px 0 0;font-size:84px;font-weight:900}.d{font-size:36px;font-weight:700;color:${P.sub}}
.n{margin-top:8px;background:${P.acc};color:${P.bg};font-size:30px;font-weight:800;padding:2px 26px}.h{position:absolute;bottom:56px;left:0;right:0;text-align:center;font-size:26px;font-weight:700;direction:ltr}`;
  const body = `<div class="t">${SADU}</div><div class="m">${logoHtml(74)}<h1>أبرز أخبار اليوم</h1><div class="d">${esc(label)}</div><div class="n">${count} أخبار</div></div><div class="h">${esc(HANDLE)}</div><div class="b">${SADU}</div>`;
  return htmlShot(body, css, path.join(dir, 'title.png'), { transparent: false });
}

async function lineCard(dir, i, total, p) {
  const css = `.band{position:absolute;left:0;right:0;bottom:0;height:150px;background:linear-gradient(transparent,rgba(20,12,6,.92) 38%)}
.row{position:absolute;right:40px;left:40px;bottom:30px;display:flex;align-items:center;gap:20px;color:#fff}
.num{flex:none;width:74px;height:74px;border-radius:50%;background:${P.acc};color:#fff;font-size:40px;font-weight:900;display:flex;align-items:center;justify-content:center}
.tx{flex:1}.pl{display:inline-block;background:${P.bg};color:${P.ink};font-size:22px;font-weight:800;padding:0 12px;margin-bottom:4px}
.ln{font-size:40px;font-weight:800;line-height:1.25;text-shadow:0 2px 6px rgba(0,0,0,.7)}.of{flex:none;font-size:22px;font-weight:700;opacity:.8;direction:ltr}`;
  const body = `<div class="band"></div><div class="row"><div class="num">${i}</div><div class="tx">${p.place ? `<div class="pl">${esc(p.place)}</div>` : ''}<div class="ln">${esc(p.line)}</div></div><div class="of">${i}/${total}</div></div>`;
  return htmlShot(body, css, path.join(dir, `line${i}.png`));
}

// One part: the story's own picture or video (first seconds), our headline band on top, sound kept (silence for pictures).
function segment(src, overlay, out, { video, seconds }) {
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x140c06,setsar=1,fps=${FPS}`;
  const audio = video && hasAudio(src);
  const inputs = video ? ['-t', String(seconds), '-i', src] : ['-loop', '1', '-t', String(seconds), '-i', src];
  const zoom = video ? '' : `,zoompan=z='min(zoom+0.0009,1.06)':d=${Math.round(seconds * FPS)}:s=${W}x${H}:fps=${FPS}`;
  run([...inputs, '-loop', '1', '-t', String(seconds), '-i', overlay,
    ...(audio ? [] : ['-f', 'lavfi', '-t', String(seconds), '-i', 'anullsrc=r=44100:cl=stereo']),
    '-filter_complex', `[0:v]${fit}${zoom}[b];[1:v]scale=${W}:${H},format=rgba[o];[b][o]overlay=0:0,format=yuv420p[v]` +
      (audio ? `;[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${seconds}[a]` : ''),
    '-map', '[v]', '-map', audio ? '[a]' : '2:a', '-t', String(seconds),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-r', String(FPS), '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', out]);
  return out;
}

// Posts from before the bot kept a list of its media: find each post's folder in output/ by its time.
function fromOutput(state) {
  let dirs = [];
  try {
    dirs = fs.readdirSync(OUT).filter((d) => /^\d{4}-\d\d-\d\dT/.test(d))
      .map((d) => ({ d, t: Date.parse(d.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, 'T$1:$2:$3.$4Z')) })).filter((x) => x.t);
  } catch { return []; }
  const known = new Set((state.dayMedia || []).map((m) => m.url));
  const out = [];
  for (const p of state.published || []) {
    if (!p.url || p.skipped || known.has(p.url) || Date.now() - p.at > 24 * 3600e3) continue;
    const near = dirs.filter((x) => x.t <= p.at + 2 * 60e3 && x.t >= p.at - 20 * 60e3).sort((a, b) => b.t - a.t)[0];
    if (!near) continue;
    const dir = path.join(OUT, near.d);
    const files = fs.readdirSync(dir).filter((f) => !/source|overlay|place|anim|outro\.|\.html$/.test(f));
    const vid = files.filter((f) => f.endsWith('.mp4')).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
    const img = files.filter((f) => /\.(png|jpe?g)$/.test(f)).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
    const file = vid || img;
    if (!file) continue;
    const st = p.story || {};
    out.push({ at: p.at, summary: p.summary, headline: p.headline || p.summary, place: (st.card && (st.card.city || st.card.place)) || '', urgent: !!st.urgent, file, video: !!vid, url: p.url });
  }
  return out;
}

async function makeDigest(state, { force = false } = {}) {
  const dc = config.digest || {};
  const day = (state.dayMedia || []).concat(fromOutput(state));
  const list = day.filter((m) => Date.now() - m.at < 24 * 3600e3 && fs.existsSync(m.file));
  const seen = new Set();
  const uniq = list.filter((m) => { const k = m.summary; if (seen.has(k)) return false; seen.add(k); return true; });
  if (uniq.length < 3 && !force) { console.log('[digest] too few stories with media:', uniq.length); return null; }
  if (!uniq.length) throw new Error('ما فيه أخبار بصور أو مقاطع آخر 24 ساعة');
  const picks = await pickDigest(uniq, Math.min(dc.stories || 7, uniq.length));
  if (!picks.length) throw new Error('ما قدرت أختار الأخبار');
  const label = dayLabel();
  const dir = path.join(OUT, 'digest-' + riyadhDate(Date.now() - 3600e3));
  fs.mkdirSync(dir, { recursive: true });
  const parts = [];
  const title = await titleCard(dir, label, picks.length);
  parts.push(segment(title, title, path.join(dir, 's0.mp4'), { video: false, seconds: 3 }));
  for (const [k, p] of picks.entries()) {
    try {
      const ov = await lineCard(dir, k + 1, picks.length, p);
      parts.push(segment(p.file, ov, path.join(dir, `s${k + 1}.mp4`), { video: p.video, seconds: p.video ? 7 : 5.5 }));
    } catch (e) { console.warn('[digest] part failed:', p.summary, e.message); }
  }
  await closeBrowser().catch(() => {});
  const listFile = path.join(dir, 'parts.txt');
  fs.writeFileSync(listFile, parts.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  let video = path.join(dir, 'digest.mp4');
  run(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', video]);
  try { video = await addOutro(video); } catch (e) { console.warn('[digest] ending not added:', e.message); }
  const text = `🗞️ أبرز أخبار اليوم | ${label}\n\n${picks.map((p) => '▪️ ' + p.line).join('\n')}`;
  return { video, text, picks };
}

async function sendDigest(state, opts) {
  const d = await makeDigest(state, opts);
  if (!d) return null;
  const id = 'digest:' + Date.now().toString(36);
  fs.writeFileSync(PENDING, JSON.stringify({ id, video: d.video, text: d.text, at: Date.now() }));
  const mb = fs.statSync(d.video).size / 1e6;
  if (TGB.enabled() && mb < 49) {
    await TGB.sendVideo(d.video, `🎬 جاهز: أبرز أخبار اليوم\n\nالنص المقترح:\n${d.text}\n\nإذا تبيه ينزل اضغط ✅`, { approveId: id, approveLabel: '✅ انشره' });
  } else {
    await notify(`🎬 أبرز أخبار اليوم جاهز (${mb.toFixed(0)}MB):\n${d.video}\n\n${d.text}`, { title: 'STQ - ملخص اليوم', approveId: id, approveLabel: '✅ انشره' });
  }
  console.log('[digest] sent:', d.video);
  return d;
}

// "✅ انشره" pressed: post the video with its text.
async function publishDigest(id, { dryRun } = {}) {
  let d; try { d = JSON.parse(fs.readFileSync(PENDING, 'utf8')); } catch { d = null; }
  if (!d || d.id !== id || !fs.existsSync(d.video)) { await notify('⚠️ ملخص اليوم هذا ما عاد موجود.', { title: 'STQ' }); return; }
  if (d.posted) { await notify('ℹ️ ملخص اليوم نزل من قبل.', { title: 'STQ' }); return; }
  if (dryRun) { await notify('🧪 تجربة: ما نشرت ملخص اليوم.', { title: 'STQ' }); return; }
  const X = require('./x');
  const tid = await X.postWithVideo(d.text, d.video);
  d.posted = true; fs.writeFileSync(PENDING, JSON.stringify(d));
  const url = `https://x.com/${config.brand.handle.replace('@', '')}/status/${tid}`;
  await notify(`✅ نشرت أبرز أخبار اليوم\n${url}`, { title: 'STQ', click: url });
}

// Called every tick: once a night at the owner's hour (Riyadh), or now when asked by hand.
const NOW = path.join(store.DIR, 'digest-now.json');
async function maybeDigest(state) {
  const dc = config.digest || {};
  if (!dc.enabled) return;
  const asked = fs.existsSync(NOW);
  const hour = new Date(Date.now() + 3 * 3600e3).getUTCHours();
  const key = riyadhDate(Date.now() - 3600e3);
  if (!asked && (hour !== (dc.hourRiyadh || 0) || state.digestDay === key)) return;
  fs.rmSync(NOW, { force: true });
  if (!asked) state.digestDay = key; // a preview by hand does not take the place of tonight's
  try { await sendDigest(state, { force: asked }); } catch (e) {
    console.error('[digest]', e);
    await notify(`❌ ملخص اليوم ما اكتمل: ${e.message}`, { title: 'STQ - خطأ' });
  }
}

module.exports = { maybeDigest, publishDigest, makeDigest };

if (require.main === module) {
  fs.mkdirSync(store.DIR, { recursive: true });
  fs.writeFileSync(NOW, '{}');
  console.log('OK: البوت بيسوي "أبرز أخبار اليوم" الحين ويرسله لك في تيليجرام خلال دقايق.');
}
