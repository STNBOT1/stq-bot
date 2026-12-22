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

async function lineCard(dir, i, total, e) {
  const css = `.band{position:absolute;left:0;right:0;bottom:0;height:170px;background:linear-gradient(transparent,rgba(20,12,6,.92) 40%)}
.row{position:absolute;right:40px;left:40px;bottom:30px;display:flex;align-items:center;gap:20px;color:#fff}
.num{flex:none;width:74px;height:74px;border-radius:50%;background:${P.acc};color:#fff;font-size:40px;font-weight:900;display:flex;align-items:center;justify-content:center}
.tx{flex:1}.pl{display:inline-block;background:${P.bg};color:${P.ink};font-size:22px;font-weight:800;padding:0 12px;margin-bottom:4px}
.ln{font-size:40px;font-weight:800;line-height:1.25;text-shadow:0 2px 6px rgba(0,0,0,.7)}.of{flex:none;font-size:22px;font-weight:700;opacity:.8;direction:ltr}
.bug{position:absolute;top:24px;left:24px;display:flex;align-items:center;gap:8px;direction:ltr;color:#fff;font-size:20px;font-weight:800;text-shadow:0 1px 4px rgba(0,0,0,.8)}
.bug .b{border:2px solid #fff;padding:0 5px 1px;font-weight:900}.bug .b i{font-style:normal;color:#e0574d}`;
  const body = `<div class="bug"><span class="b">ST<i>Q.</i></span><span>${esc(HANDLE)}</span></div><div class="band"></div><div class="row"><div class="num">${i}</div><div class="tx">${e.place ? `<div class="pl">${esc(e.place)}</div>` : ''}<div class="ln">${esc(e.line)}</div></div><div class="of">${i}/${total}</div></div>`;
  return htmlShot(body, css, path.join(dir, `line${i}.png`));
}

// ---- the voice: a Saudi Arabic voice reads each story (free Edge read-aloud voice); without it, music only.
async function speak(text, file) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 60000 });
  await tts.setMetadata((config.digest || {}).voiceName || 'ar-SA-HamedNeural', OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(esc(text), { rate: (config.digest || {}).voiceRate || '+8%' });
  await new Promise((ok, bad) => {
    const out = fs.createWriteStream(file);
    audioStream.on('error', bad); out.on('error', bad); out.on('finish', ok);
    audioStream.pipe(out);
  });
  try { tts.close(); } catch {}
  if (!fs.existsSync(file) || fs.statSync(file).size < 2000) throw new Error('no audio');
  return file;
}
function duration(f) {
  try { execFileSync(ffmpeg, ['-hide_banner', '-i', f], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) {
    const m = String(e.stderr || '').match(/Duration: (\d+):(\d+):([\d.]+)/);
    if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  }
  return 0;
}

// A soft news bed under the whole video (made here, no rights needed): a low pulse and a slow pad.
function musicBed(file, seconds) {
  const b = 0.6;
  const pad = [[110, 164.8, 220], [98, 146.8, 196], [87.3, 130.8, 174.6], [98, 146.8, 196]];
  const bar = 4 * b;
  const chord = (k) => pad[k].map((f) => `sin(2*PI*${f}*t)`).join('+');
  const sel = pad.map((_, k) => `between(mod(t\\,${(bar * 4).toFixed(3)})\\,${(bar * k).toFixed(3)}\\,${(bar * (k + 1)).toFixed(3)})*(${chord(k)})`).join('+');
  const kick = `0.9*sin(2*PI*(55+90*exp(-mod(t\\,${b})*30))*mod(t\\,${b}))*exp(-mod(t\\,${b})*9)`;
  const tick = `0.05*sin(2*PI*3000*t)*exp(-mod(t+${b / 2}\\,${b})*60)`;
  run(['-f', 'lavfi', '-i', `aevalsrc=0.10*(${sel})*(0.6+0.4*sin(2*PI*0.25*t))+0.35*${kick}+${tick}:s=44100:d=${seconds.toFixed(2)}`,
    '-af', `lowpass=f=4000,afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, seconds - 1.2).toFixed(2)}:d=1.2,aformat=channel_layouts=stereo`,
    '-c:a', 'aac', '-b:a', '128k', file]);
  return file;
}

const FIT = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}`;
// One shot, d seconds: a video (looped if short) or a picture with a slow push-in (direction varies).
function piece(src, video, d, out, k) {
  if (video) {
    run(['-stream_loop', '-1', '-t', d.toFixed(2), '-i', src, '-vf', `${FIT},format=yuv420p`, '-an', '-t', d.toFixed(2),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), out]);
  } else {
    const fr = Math.round(d * FPS);
    const pan = [`x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`, `x='(iw-iw/zoom)*on/${fr}':y='ih/2-(ih/zoom/2)'`, `x='(iw-iw/zoom)*(1-on/${fr})':y='ih/2-(ih/zoom/2)'`][k % 3];
    run(['-loop', '1', '-t', d.toFixed(2), '-i', src, '-vf', `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='1.04+0.08*on/${fr}':${pan}:d=${fr}:s=${W}x${H}:fps=${FPS},setsar=1,format=yuv420p`,
      '-t', d.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), out]);
  }
  return out;
}

// One event: its footage cut together (up to 3 shots, videos first), our band on top, the narrator's voice.
function segment(dir, k, e, overlay, voice) {
  const vd = voice ? duration(voice) : 0;
  const D = Math.min(16, Math.max(4.5, vd + 0.9));
  const media = [...new Map(e.posts.map((p) => [p.file, p])).values()].sort((a, b) => b.video - a.video).slice(0, D > 8 ? 3 : 2);
  const shot = D / media.length;
  const shots = media.map((m, j) => piece(m.file, m.video, shot + 0.05, path.join(dir, `p${k}-${j}.mp4`), k + j));
  const out = path.join(dir, `s${k}.mp4`);
  const vIn = shots.flatMap((f) => ['-i', f]);
  const cat = shots.map((_, j) => `[${j}:v]`).join('') + `concat=n=${shots.length}:v=1:a=0[b]`;
  const ov = shots.length;
  const aIn = voice ? ['-i', voice] : ['-f', 'lavfi', '-t', D.toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo'];
  run([...vIn, '-loop', '1', '-t', D.toFixed(2), '-i', overlay, ...aIn,
    '-filter_complex', `${cat};[${ov}:v]scale=${W}:${H},format=rgba[o];[b][o]overlay=0:0,format=yuv420p,trim=0:${D.toFixed(2)},setpts=PTS-STARTPTS[v];` +
      `[${ov + 1}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=350|350,apad,atrim=0:${D.toFixed(2)}[a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), '-c:a', 'aac', '-b:a', '128k', out]);
  return { file: out, d: D };
}

// The title: short (the owner wants a fast start), a quick pull-back and the narrator's opening.
function titleSegment(dir, png, voice) {
  const vd = voice ? duration(voice) : 0;
  const D = Math.max(1.8, Math.min(3, vd + 0.4));
  const fr = Math.round(D * FPS);
  const out = path.join(dir, 's0.mp4');
  const aIn = voice ? ['-i', voice] : ['-f', 'lavfi', '-t', D.toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo'];
  run(['-loop', '1', '-t', D.toFixed(2), '-i', png, ...aIn, '-filter_complex',
    `[0:v]scale=${W * 2}:${H * 2},zoompan=z='1.18-0.18*min(on/${Math.round(fr * 0.5)}\\,1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${fr}:s=${W}x${H}:fps=${FPS},setsar=1,format=yuv420p[v];` +
    `[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${D.toFixed(2)}[a]`,
    '-map', '[v]', '-map', '[a]', '-t', D.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), '-c:a', 'aac', out]);
  return { file: out, d: D };
}

// All parts joined with real transitions (slide, wipe, circle, fade) and the music bed under the voice.
const TRANS = ['slideleft', 'wipeleft', 'circleopen', 'slideup', 'fade', 'smoothleft', 'radial', 'wiperight'];
function join(parts, out, bed) {
  const T = 0.45;
  const ins = parts.flatMap((p) => ['-i', p.file]);
  let f = '', v = '[0:v]', a = '[0:a]', off = 0;
  for (let i = 1; i < parts.length; i++) {
    off += parts[i - 1].d - T;
    const vo = `[v${i}]`, ao = `[a${i}]`;
    f += `${v}[${i}:v]xfade=transition=${TRANS[(i - 1) % TRANS.length]}:duration=${T}:offset=${off.toFixed(3)}${vo};`;
    f += `${a}[${i}:a]acrossfade=d=${T}${ao};`;
    v = vo; a = ao;
  }
  const total = parts.reduce((n, p) => n + p.d, 0) - T * (parts.length - 1);
  musicBed(bed, total);
  f += `[${parts.length}:a]volume=${(config.digest || {}).musicVolume || 0.35}[m];${a}volume=1.6[vo];[vo][m]amix=inputs=2:duration=first:normalize=0[af]`;
  run([...ins, '-i', bed, '-filter_complex', f, '-map', v, '-map', '[af]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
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
    out.push({ at: p.at, summary: p.summary, headline: p.headline || p.summary, tweet: st.tweet, place: (st.card && (st.card.city || st.card.place)) || '', urgent: !!st.urgent, file, video: !!vid, url: p.url });
  }
  return out;
}

async function makeDigest(state, { force = false } = {}) {
  const dc = config.digest || {};
  const day = (state.dayMedia || []).concat(fromOutput(state));
  const list = day.filter((m) => Date.now() - m.at < 24 * 3600e3 && fs.existsSync(m.file));
  const seen = new Set();
  const uniq = list.filter((m) => { const k = m.summary; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.at - b.at);
  if (uniq.length < 3 && !force) { console.log('[digest] too few stories with media:', uniq.length); return null; }
  if (!uniq.length) throw new Error('ما فيه أخبار بصور أو مقاطع آخر 24 ساعة');
  // The editor groups and picks; if that fails, the day's most important posts by hand (urgent and videos first).
  let events = await pickDigest(uniq.slice(-80), Math.min(dc.stories || 6, uniq.length)).catch((e) => { console.warn('[digest] editor failed:', e.message); return []; });
  if (!events.length) {
    events = [...uniq].sort((a, b) => (b.urgent - a.urgent) || (b.video - a.video) || (b.at - a.at)).slice(0, dc.stories || 6)
      .map((p) => ({ place: p.place, line: String(p.headline || p.summary).slice(0, 70), say: String(p.summary || p.headline), posts: [p] }));
    console.log('[digest] picked by hand:', events.length);
  }
  if (!events.length) throw new Error('ما قدرت أختار الأخبار');
  const label = dayLabel();
  const dir = path.join(OUT, 'digest-' + riyadhDate(Date.now() - 3600e3));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  // The narrator: if the voice service fails, the video still goes out with music only.
  let voiceOk = dc.voice !== false;
  const say = async (t, f) => {
    if (!voiceOk) return null;
    try { return await speak(t, f); } catch (e) { console.warn('[digest] voice failed, music only:', e.message); voiceOk = false; return null; }
  };
  const parts = [];
  const title = await titleCard(dir, label, events.length);
  parts.push(titleSegment(dir, title, await say('أبرزُ أخبارِ اليوم', path.join(dir, 'v0.mp3'))));
  for (const [k, e] of events.entries()) {
    try {
      const ov = await lineCard(dir, k + 1, events.length, e);
      parts.push(segment(dir, k + 1, e, ov, await say(e.say, path.join(dir, `v${k + 1}.mp3`))));
    } catch (err) { console.warn('[digest] part failed:', e.line, err.message); }
  }
  await closeBrowser().catch(() => {});
  if (parts.length < 2) throw new Error('ما قدرت أركّب المقاطع');
  let video = join(parts, path.join(dir, 'digest.mp4'), path.join(dir, 'bed.m4a'));
  try { video = await addOutro(video); } catch (e) { console.warn('[digest] ending not added:', e.message); }
  const text = `🗞️ أبرز أخبار اليوم | ${label}\n\n${events.map((e) => '▪️ ' + e.line).join('\n')}`;
  return { video, text, events, voice: voiceOk };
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
