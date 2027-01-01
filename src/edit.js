// «إديت» of a match from clips the owner sends (the owner's request, Jan 2027):
//   a video to the Telegram bot with the caption «إديت» (or the video, then «إديت») is kept for the edit;
//   «سو الإديت» joins them in the order sent: a title card, each clip with a quick flash between them,
//   our mark in a corner (their own marks stay as they are), their own sound, and our ending.
// The owner checks it and «✅ انزله» posts it. «امسح الإديت» starts over.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const config = require('./config');

const DIR = path.join(__dirname, '..', 'data', 'edit');
const FONT = 'file://' + path.join(__dirname, '..', 'assets', 'Cairo.ttf');
// Vertical 4:5: most clips people share from a match are vertical; wide ones sit on a blurred copy of themselves.
const W = 1080, H = 1350, FPS = 30;
const MAX_SECS = 135; // X takes up to 140 s a video

const run = (args) => execFileSync(ffmpeg, ['-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 600000 });
function probe(f) {
  let err = ''; try { execFileSync(ffmpeg, ['-i', f], { stdio: 'pipe' }); } catch (e) { err = String(e.stderr); }
  const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return { audio: /Audio:/.test(err), dur: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0 };
}
const list = () => (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /^clip-\d+\.mp4$/.test(f)).sort().map((f) => path.join(DIR, f)) : []);

function add(src) {
  fs.mkdirSync(DIR, { recursive: true });
  const f = path.join(DIR, `clip-${Date.now()}.mp4`);
  fs.copyFileSync(src, f);
  return list().length;
}
function clear() { fs.rmSync(DIR, { recursive: true, force: true }); }

// The title card: «ديربي الرياض» with the two clubs' colours, 2.5 s, drawn frame by frame.
async function titleCard(file, title, sub) {
  const { chromium } = require('playwright');
  const frames = file + '_f'; fs.rmSync(frames, { recursive: true, force: true }); fs.mkdirSync(frames, { recursive: true });
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Cairo;src:url(${FONT});font-weight:200 1000}
*{margin:0}html,body{width:${W}px;height:${H}px;overflow:hidden;background:#05050a;font-family:Cairo,sans-serif;color:#fff}
.a{animation-fill-mode:both;animation-play-state:paused}
.y,.b{position:absolute;top:0;bottom:0;width:50%}
.y{right:0;background:linear-gradient(90deg,transparent,#f5c400cc);animation:r 2.5s cubic-bezier(.2,1,.3,1)}
.b{left:0;background:linear-gradient(270deg,transparent,#1656e0cc);animation:l 2.5s cubic-bezier(.2,1,.3,1)}
@keyframes r{0%{transform:translateX(100%)}30%{transform:none}}@keyframes l{0%{transform:translateX(-100%)}30%{transform:none}}
.t{position:absolute;top:36%;left:0;right:0;text-align:center;direction:rtl;font-size:150px;font-weight:1000;text-shadow:0 10px 50px #000;animation:t 2.5s cubic-bezier(.2,1.4,.4,1)}
@keyframes t{0%,20%{transform:scale(2.4);opacity:0}40%{transform:none;opacity:1}100%{transform:scale(1.05)}}
.s{position:absolute;top:55%;left:0;right:0;text-align:center;direction:rtl;font-size:52px;font-weight:800;opacity:.95;animation:s 2.5s ease-out}
@keyframes s{0%,40%{transform:translateY(30px);opacity:0}55%{transform:none;opacity:.95}}
.f{position:absolute;inset:0;background:#fff;animation:f 2.5s linear}@keyframes f{0%,33%{opacity:0}36%{opacity:.8}50%,100%{opacity:0}}
.bug{position:absolute;bottom:26px;left:30px;font-family:Inter,sans-serif;font-size:24px;font-weight:800;display:flex;gap:8px;align-items:center}
.bx{border:3px solid #fff;padding:0 6px 2px;font-weight:900;line-height:.95}.bx b{color:#ff6b5e}
</style></head><body><div class="b a"></div><div class="y a"></div><div class="t a">${esc(title)}</div><div class="s a">${esc(sub)}</div>
<div class="bug"><span class="bx">ST<b>Q.</b></span> ${esc(config.brand.handle || '@STQ_sa')}</div><div class="f a"></div></body></html>`;
  const page0 = file + '.html'; fs.writeFileSync(page0, html);
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const p = await b.newPage({ viewport: { width: W, height: H } });
    await p.goto('file://' + page0); await p.evaluate(() => document.fonts.ready);
    for (let i = 0; i < FPS * 2.5; i++) {
      await p.evaluate((ms) => document.getAnimations().forEach((a) => { a.currentTime = ms; }), (i * 1000) / FPS);
      await p.screenshot({ path: path.join(frames, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 92 });
    }
  } finally { await b.close(); }
  run(['-framerate', String(FPS), '-i', path.join(frames, '%04d.jpg'), '-f', 'lavfi', '-t', '2.5', '-i', 'anullsrc=r=44100:cl=stereo',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'aac', '-shortest', file]);
  fs.rmSync(frames, { recursive: true, force: true }); fs.rmSync(page0, { force: true });
  return file;
}

// One clip in the edit's frame: fitted whole (nothing cut off, so the source's mark stays), a blurred copy behind,
// a short white flash at its start, our mark in the top-left corner, stereo sound at 44.1 kHz.
// Our mark as a small transparent picture (this ffmpeg build has no text filter).
async function bugPng(file) {
  const { chromium } = require('playwright');
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const p = await b.newPage({ viewport: { width: 240, height: 60 } });
    await p.setContent(`<html><body style="margin:0;background:transparent"><div style="display:inline-flex;gap:8px;align-items:center;padding:6px 10px;background:#0006;border-radius:8px;font:800 22px Inter,sans-serif;color:#fff"><span style="border:3px solid #fff;padding:0 6px 2px;font-weight:900;line-height:.95">ST<b style="color:#ff6b5e">Q.</b></span>${String(config.brand.handle || '@STQ_sa').replace(/</g, '')}</div></body></html>`);
    await (await p.$('div')).screenshot({ path: file, omitBackground: true });
  } finally { await b.close(); }
  return file;
}

function prep(src, out, secs, bug) {
  const info = probe(src);
  const flash = `drawbox=c=white@1:t=fill:enable='lt(t,0.12)',drawbox=c=white@0.5:t=fill:enable='between(t,0.12,0.2)'`;
  const v = `[0:v]split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2,eq=brightness=-0.15[bg];` +
    `[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${FPS},` +
    `${flash}[m];[1:v]format=rgba[bug];[m][bug]overlay=20:18:shortest=1[v]`;
  const args = ['-i', src, '-loop', '1', '-i', bug];
  if (!info.audio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
  args.push('-filter_complex', v, '-map', '[v]', '-map', info.audio ? '0:a:0' : '2:a', '-t', String(Math.min(secs, info.dur || secs)),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'veryfast', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-shortest', out);
  run(args);
  return out;
}

async function build({ title = 'ديربي الرياض', sub = 'النصر × الهلال' } = {}) {
  const clips = list();
  if (!clips.length) throw new Error('ما عندي مقاطع. أرسل المقاطع بوصف «إديت».');
  const work = path.join(DIR, 'work'); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
  const parts = [await titleCard(path.join(work, '000.mp4'), title, sub)];
  const bug = await bugPng(path.join(work, 'bug.png'));
  let left = MAX_SECS - 2.5 - 5;
  for (const [i, c] of clips.entries()) {
    if (left < 2) break;
    const d = Math.min(probe(c).dur || 10, left);
    parts.push(prep(c, path.join(work, String(i + 1).padStart(3, '0') + '.mp4'), d, bug));
    left -= d;
  }
  try { parts.push(await require('./outro').outroFile()); } catch (e) { console.warn('[edit] no ending:', e.message); }
  const out = path.join(DIR, `edit-${Date.now()}.mp4`);
  const inputs = []; parts.forEach((p) => inputs.push('-i', p));
  const norm = parts.map((_, i) => `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}[v${i}];[${i}:a]aresample=44100,aformat=channel_layouts=stereo[a${i}];`).join('');
  run([...inputs, '-filter_complex', norm + parts.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${parts.length}:v=1:a=1[v][a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart', out]);
  fs.rmSync(work, { recursive: true, force: true });
  return { file: out, clips: parts.length - 2 };
}

// Telegram commands.
async function onClip(state, file) {
  const { notify } = require('./notify');
  const n = add(file);
  await notify(`🎬 حفظت المقطع للإديت (${n} ${n === 1 ? 'مقطع' : 'مقاطع'}). أرسل الباقي، ولما تخلص اكتب «سو الإديت».`, { title: 'STQ' });
}

async function preview(state, cmd) {
  const { notify } = require('./notify');
  const n = list().length;
  if (!n) { await notify('🎬 ما عندي مقاطع. أرسل كل مقطع بوصف «إديت»، وبعدها «سو الإديت».', { title: 'STQ' }); return; }
  await notify(`⏳ أسوي الإديت من ${n} مقاطع...`, { title: 'STQ' });
  // «سو الإديت <عنوان>» changes the title card.
  const t = cmd.replace(/^(سو|سوي|اصنع)\s+(ال)?(إ|ا)ديت\s*/, '').trim();
  const r = await build(t ? { title: t, sub: 'النصر × الهلال' } : {});
  const size = fs.statSync(r.file).size;
  state.editPending = { at: Date.now(), file: r.file, text: `🎬 ${t || 'ديربي الرياض'} | #النصر_الهلال` };
  await notify(`🎬 الإديت جاهز (${r.clips} مقاطع، ${Math.round(probe(r.file).dur)} ثانية).\n\n${state.editPending.text}\n\nأنزله؟`,
    { title: 'STQ', files: size < 49e6 ? [r.file] : [], approveId: 'edit:ok', approveLabel: '✅ انزله' });
  if (size >= 49e6) await notify(`⚠️ الإديت أكبر من حد تيليجرام (${Math.round(size / 1e6)} ميقا)، ما قدرت أرسله لك للمراجعة. مكانه على السيرفر: ${r.file}`, { title: 'STQ' });
}

async function onPress(state, id, { dryRun } = {}) {
  const { notify } = require('./notify');
  const e = state.editPending;
  if (!e || Date.now() - e.at > 6 * 3600e3 || !fs.existsSync(e.file)) { await notify('🎬 انتهى الإديت. اكتب «سو الإديت» مرة ثانية.', { title: 'STQ' }); return; }
  if (dryRun) { await notify('🧪 (تجربة) ما نشرت الإديت.', { title: 'STQ' }); return; }
  const tid = await require('./x').postWithVideo(e.text, e.file, null, 'إديت لقطات ديربي الرياض');
  state.editPending = null;
  const url = `https://x.com/${String(config.brand.handle || '@STQ_sa').replace('@', '')}/status/${tid}`;
  await notify(`✅ نزل الإديت\n${url}`, { title: 'STQ', click: url, approveId: 'del:' + tid, approveLabel: '🗑️ احذف' });
}

module.exports = { add, clear, list, build, titleCard, bugPng, prep, onClip, preview, onPress };

if (require.main === module) {
  // Local check: node src/edit.js clip1.mp4 clip2.mp4 …  (adds them, builds, prints the file)
  for (const f of process.argv.slice(2)) add(path.resolve(f));
  build().then((r) => console.log('ok', r)).catch((e) => { console.error(e); process.exit(1); });
}
