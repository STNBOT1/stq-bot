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

// ---- the voice: a Saudi Arabic narrator (free Edge read-aloud voice), used when the owner asks for it.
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
function probeText(f, extra = []) {
  return String(require('child_process').spawnSync(ffmpeg, ['-hide_banner', '-i', f, ...extra], { encoding: 'utf8', timeout: 120000 }).stderr || '');
}
function duration(f) {
  const m = probeText(f).match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

const FIT = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}`;
// One shot, d seconds: a video (looped if short) or a still picture (the owner's choice: no camera moves).
function piece(src, video, d, out) {
  const inp = video ? ['-stream_loop', '-1', '-t', d.toFixed(2), '-i', src] : ['-loop', '1', '-t', d.toFixed(2), '-i', src];
  run([...inp, '-vf', `${FIT},format=yuv420p`, '-an', '-t', d.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), out]);
  return out;
}

// One event: its footage cut together (up to 3 shots, videos first), our band on top, its part of the narration.
function segment(dir, k, e, overlay, voice, { own } = {}) {
  const vd = voice ? duration(voice) : 0;
  const D = own ? Math.max(3, vd + 0.2) : Math.min(16, Math.max(4.5, vd + 0.9));
  const media = [...new Map(e.posts.map((p) => [p.file, p])).values()].sort((a, b) => b.video - a.video).slice(0, D > 8 ? 3 : 2);
  const shot = D / media.length;
  const shots = media.map((m, j) => piece(m.file, m.video, shot + 0.05, path.join(dir, `p${k}-${j}.mp4`)));
  const out = path.join(dir, `s${k}.mp4`);
  const cat = shots.map((_, j) => `[${j}:v]`).join('') + `concat=n=${shots.length}:v=1:a=0[b]`;
  const ov = shots.length;
  const aIn = voice ? ['-i', voice] : ['-f', 'lavfi', '-t', D.toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo'];
  const delay = voice && !own ? 'adelay=350|350,' : '';
  run([...shots.flatMap((f) => ['-i', f]), '-loop', '1', '-t', D.toFixed(2), '-i', overlay, ...aIn,
    '-filter_complex', `${cat};[${ov}:v]scale=${W}:${H},format=rgba[o];[b][o]overlay=0:0,format=yuv420p,trim=0:${D.toFixed(2)},setpts=PTS-STARTPTS[v];` +
      `[${ov + 1}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,${delay}apad,atrim=0:${D.toFixed(2)}[a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), '-c:a', 'aac', '-b:a', '128k', out]);
  return { file: out, d: D };
}

// The title: short and still (the owner wants a fast start), with its part of the narration if any.
function titleSegment(dir, png, voice, { own } = {}) {
  const vd = voice ? duration(voice) : 0;
  const D = own ? Math.max(1.5, vd + 0.1) : Math.max(1.8, Math.min(3, vd + 0.4));
  const out = path.join(dir, 's0.mp4');
  const aIn = voice ? ['-i', voice] : ['-f', 'lavfi', '-t', D.toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo'];
  run(['-loop', '1', '-t', D.toFixed(2), '-i', png, ...aIn, '-filter_complex',
    `[0:v]${FIT},format=yuv420p[v];[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${D.toFixed(2)}[a]`,
    '-map', '[v]', '-map', '[a]', '-t', D.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-r', String(FPS), '-c:a', 'aac', out]);
  return { file: out, d: D };
}

// All parts joined with real transitions (slide, wipe, circle, fade). Music only if the owner gives a file
// (config digest.music); by default none.
const TRANS = ['slideleft', 'wipeleft', 'circleopen', 'slideup', 'fade', 'smoothleft', 'radial', 'wiperight'];
function join(parts, out) {
  const T = 0.45;
  const ins = parts.flatMap((p) => ['-i', p.file]);
  let f = '', v = '[0:v]', a = '[0:a]', off = 0;
  for (let i = 1; i < parts.length; i++) {
    off += parts[i - 1].d - T;
    f += `${v}[${i}:v]xfade=transition=${TRANS[(i - 1) % TRANS.length]}:duration=${T}:offset=${off.toFixed(3)}[v${i}];`;
    f += `${a}[${i}:a]acrossfade=d=${T}[a${i}];`;
    v = `[v${i}]`; a = `[a${i}]`;
  }
  const music = (config.digest || {}).music && path.resolve(__dirname, '..', config.digest.music);
  const withMusic = music && fs.existsSync(music);
  if (withMusic) f += `[${parts.length}:a]volume=${(config.digest || {}).musicVolume || 0.25}[m];${a}[m]amix=inputs=2:duration=first:normalize=0[af]`;
  else f += `${a}anull[af]`;
  run([...ins, ...(withMusic ? ['-stream_loop', '-1', '-i', music] : []), '-filter_complex', f, '-map', v, '-map', '[af]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', String(FPS), '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
  return out;
}

// ---- the owner's own voice: one voice note for the whole script, cut where he pauses between stories.
const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length || 1;
function splitVoice(dir, src, texts) {
  const clean = path.join(dir, 'owner.wav');
  // Silence at the start and end trimmed, level evened out.
  run(['-i', src, '-af', 'aresample=44100,silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_threshold=-42dB,areverse,loudnorm=I=-16:TP=-1.5,aresample=44100',
    '-ac', '2', clean]);
  const total = duration(clean);
  const err = probeText(clean, ['-af', 'silencedetect=noise=-34dB:d=0.45', '-f', 'null', '-']);
  const sil = [];
  const re = /silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g;
  let m; while ((m = re.exec(err))) sil.push((+m[1] + +m[2]) / 2);
  const all = texts.reduce((n, t) => n + words(t), 0);
  const cuts = [0];
  let acc = 0;
  for (let k = 0; k < texts.length - 1; k++) {
    acc += words(texts[k]);
    const want = total * acc / all;
    const near = sil.filter((x) => x > cuts[cuts.length - 1] + 1 && Math.abs(x - want) < 3.5).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
    cuts.push(near != null ? near : want);
  }
  cuts.push(total);
  return texts.map((_, k) => {
    const f = path.join(dir, `own${k}.wav`);
    run(['-i', clean, '-ss', cuts[k].toFixed(3), '-to', cuts[k + 1].toFixed(3), '-af', 'afade=t=in:d=0.05', f]);
    return f;
  });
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

// Step 1: pick the day's events and write the script.
async function prepare(state, { force = false } = {}) {
  const dc = config.digest || {};
  const day = (state.dayMedia || []).concat(fromOutput(state));
  const list = day.filter((m) => Date.now() - m.at < 24 * 3600e3 && fs.existsSync(m.file));
  const seen = new Set();
  const uniq = list.filter((m) => { const k = m.summary; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.at - b.at);
  if (uniq.length < 3 && !force) { console.log('[digest] too few stories with media:', uniq.length); return null; }
  if (!uniq.length) throw new Error('ما فيه أخبار بصور أو مقاطع آخر 24 ساعة');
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
  return { events, label, dir };
}

// Step 2: the video. voice: 'owner' (his voice note, file given), 'ai' (the Arabic narrator) or 'none'.
async function render(prep, { voice = 'none', ownFile } = {}) {
  const { events, label, dir } = prep;
  const own = voice === 'owner';
  let voices = [];
  if (own) voices = splitVoice(dir, ownFile, [OPENING, ...events.map((e) => e.say)]);
  else if (voice === 'ai') {
    let ok = true;
    for (const [k, t] of [OPENING, ...events.map((e) => e.say)].entries()) {
      if (!ok) { voices.push(null); continue; }
      try { voices.push(await speak(t, path.join(dir, `v${k}.mp3`))); } catch (e) { console.warn('[digest] voice failed:', e.message); ok = false; voices.push(null); }
    }
  }
  const parts = [];
  const title = await titleCard(dir, label, events.length);
  parts.push(titleSegment(dir, title, voices[0], { own }));
  for (const [k, e] of events.entries()) {
    try {
      const ov = await lineCard(dir, k + 1, events.length, e);
      parts.push(segment(dir, k + 1, e, ov, voices[k + 1], { own }));
    } catch (err) { console.warn('[digest] part failed:', e.line, err.message); }
  }
  await closeBrowser().catch(() => {});
  if (parts.length < 2) throw new Error('ما قدرت أركّب المقاطع');
  let video = join(parts, path.join(dir, 'digest.mp4'));
  try { video = await addOutro(video); } catch (e) { console.warn('[digest] ending not added:', e.message); }
  return video;
}
const OPENING = 'أبرز أخبار اليوم.';
const tweetText = (prep) => `🗞️ أبرز أخبار اليوم | ${prep.label}\n\n${prep.events.map((e) => '▪️ ' + e.line).join('\n')}`;
const load = () => { try { return JSON.parse(fs.readFileSync(PENDING, 'utf8')); } catch { return null; } };
const save = (d) => fs.writeFileSync(PENDING, JSON.stringify(d));

async function sendVideo(d) {
  const mb = fs.statSync(d.video).size / 1e6;
  if (TGB.enabled() && mb < 49) {
    await TGB.sendVideo(d.video, `🎬 جاهز: أبرز أخبار اليوم\n\nالنص المقترح:\n${d.text}\n\nإذا تبيه ينزل اضغط ✅`, { approveId: d.id, approveLabel: '✅ انشره' });
  } else {
    await notify(`🎬 أبرز أخبار اليوم جاهز (${mb.toFixed(0)}MB):\n${d.video}\n\n${d.text}`, { title: 'STQ - ملخص اليوم', approveId: d.id, approveLabel: '✅ انشره' });
  }
  console.log('[digest] sent:', d.video);
}

// Nightly: with the owner's voice (default) the script goes to him first; he answers with a voice note.
async function sendDigest(state, opts) {
  const prep = await prepare(state, opts);
  if (!prep) return null;
  const id = 'digest:' + Date.now().toString(36);
  const mode = (config.digest || {}).voice || 'owner';
  const d = { id, at: Date.now(), events: prep.events, label: prep.label, dir: prep.dir, text: tweetText(prep) };
  if (mode === 'owner') {
    d.stage = 'voice'; save(d);
    const script = [OPENING, ...prep.events.map((e, k) => `${k + 1}. ${e.say}`)].join('\n\n');
    await notify(`🎙️ أبرز أخبار اليوم: سجّل بصوتك\n\nأرسل رسالة صوتية وحدة هنا تقرا فيها النص هذا، ووقّف ثانيتين بين كل خبر:\n\n${script}\n\n(أو اضغط الزر يطلع بصوت المذيع)`,
      { title: 'STQ - ملخص اليوم', approveId: 'digestai:' + id.slice(7), approveLabel: '🤖 بصوت المذيع' });
    return d;
  }
  d.video = await render(prep, { voice: mode });
  d.stage = 'ready'; save(d);
  await sendVideo(d);
  return d;
}

// The owner's voice note arrived (or "بصوت المذيع" pressed): make the video and send it.
async function onVoice(fileId, { ai } = {}) {
  const d = load();
  if (!d || d.stage !== 'voice' || Date.now() - d.at > 12 * 3600e3) return false;
  d.stage = 'rendering'; save(d);
  await notify('⏳ وصل، أركّب المقطع الحين (دقايق).', { title: 'STQ', priority: 2 });
  try {
    const prep = { events: d.events, label: d.label, dir: d.dir };
    let ownFile = null;
    if (!ai) ownFile = await TGB.download(fileId, path.join(d.dir, 'owner-voice.ogg'));
    d.video = await render(prep, ai ? { voice: 'ai' } : { voice: 'owner', ownFile });
    d.stage = 'ready'; save(d);
    await sendVideo(d);
  } catch (e) {
    d.stage = 'voice'; save(d);
    console.error('[digest]', e);
    await notify(`❌ ما قدرت أركّب المقطع: ${e.message}\nأرسل الرسالة الصوتية مرة ثانية.`, { title: 'STQ - خطأ' });
  }
  return true;
}

// "✅ انشره" pressed: post the video with its text.
async function publishDigest(id, { dryRun } = {}) {
  const d = load();
  if (!d || d.id !== id || !d.video || !fs.existsSync(d.video)) { await notify('⚠️ ملخص اليوم هذا ما عاد موجود.', { title: 'STQ' }); return; }
  if (d.posted) { await notify('ℹ️ ملخص اليوم نزل من قبل.', { title: 'STQ' }); return; }
  if (dryRun) { await notify('🧪 تجربة: ما نشرت ملخص اليوم.', { title: 'STQ' }); return; }
  const X = require('./x');
  const tid = await X.postWithVideo(d.text, d.video);
  d.posted = true; save(d);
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

module.exports = { maybeDigest, publishDigest, onVoice, prepare, render };

if (require.main === module) {
  fs.mkdirSync(store.DIR, { recursive: true });
  fs.writeFileSync(NOW, '{}');
  console.log('OK: البوت بيجهز "أبرز أخبار اليوم" ويرسل لك النص في تيليجرام خلال دقايق. سجّله بصوتك وأرسله رسالة صوتية.');
}
