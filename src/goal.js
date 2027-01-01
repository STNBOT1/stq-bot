// «هدف» motion card for a match (the owner's request, Jan 2027): he types in Telegram
//   هدف النصر رونالدو 23 1-0
// and gets a 5-second 1080×1350 video to check; «✅ انزله» posts it on X.
// Drawn in code (no player photos, no club logos): team colours, the scorer's name, the minute, the score.
// Frames come from Playwright (CSS animations seeked frame by frame), joined by ffmpeg.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const config = require('./config');

const OUT = path.join(__dirname, '..', 'data', 'goal');
const FONT = 'file://' + path.join(__dirname, '..', 'assets', 'Cairo.ttf');
const FPS = 25, SECS = 5;

// Known teams; any other name gets neutral colours. The score is always written home first, as typed.
const TEAMS = {
  'النصر': { c: '#f5c400', d: '#123a8c', ink: '#0b1f4d' },
  'الهلال': { c: '#1656e0', d: '#ffffff', ink: '#ffffff' },
};
const OTHER = { c: '#ffffff', d: '#2a2a2a', ink: '#111111' };

// «هدف النصر رونالدو 23 1-0» → { team, scorer, minute, score }. Minute and score are optional.
function parse(cmd) {
  let s = cmd.replace(/^هدف\s*/, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
  const score = (s.match(/(\d+)\s*[-–:]\s*(\d+)/) || []);
  if (score[0]) s = s.replace(score[0], ' ');
  const minute = (s.match(/(\d+(?:\+\d+)?)\s*(?:د|'|’)?(?=\s|$)/) || [])[1];
  if (minute) s = s.replace(new RegExp(minute.replace('+', '\\+') + "\\s*(?:د|'|’)?"), ' ');
  const words = s.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  let team = words.shift();
  if (team === 'ال' && words.length) team += words.shift();
  return { team, scorer: words.join(' '), minute: minute || '', score: score[0] ? `${score[1]} - ${score[2]}` : '' };
}

// Player photos the owner saved with «صورة <اسم اللاعب>» (a photo with that caption): used behind his goals.
const PLAYERS = path.join(__dirname, '..', 'data', 'players');
const key = (n) => String(n || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
function playerPhoto(name) {
  if (!name || !fs.existsSync(PLAYERS)) return null;
  const k = key(name);
  const f = fs.readdirSync(PLAYERS).find((x) => key(x.replace(/\.jpg$/, '')) === k)
    || fs.readdirSync(PLAYERS).find((x) => { const n = key(x.replace(/\.jpg$/, '')); return n.length >= 3 && (k.includes(n) || n.includes(k)); });
  return f ? path.join(PLAYERS, f) : null;
}
function savePlayer(name, src) {
  fs.mkdirSync(PLAYERS, { recursive: true });
  const f = path.join(PLAYERS, key(name).replace(/[\/\\]/g, '') + '.jpg');
  fs.copyFileSync(src, f);
  return f;
}

function html(g) {
  const t = TEAMS[g.team] || OTHER;
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Cairo;src:url(${FONT});font-weight:200 1000}
*{box-sizing:border-box;margin:0}
html,body{width:1080px;height:1350px;overflow:hidden}body{position:relative;background:#05050a;font-family:Cairo,sans-serif;direction:ltr;color:#fff}
.team,.word,.name,.min,.score{direction:rtl;white-space:nowrap}
.a{animation-fill-mode:both;animation-play-state:paused}
.bg{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 38%,${t.c}cc,transparent 62%),linear-gradient(#05050a,#0b0b14 60%,#05050a);animation:bg 5s linear}
@keyframes bg{0%{transform:scale(1.25);opacity:0}12%{opacity:1}100%{transform:scale(1)}}
.grass{position:absolute;left:-10%;right:-10%;bottom:0;height:360px;background:repeating-linear-gradient(90deg,#0f5a2a 0 90px,#11682f 90px 180px);transform:perspective(500px) rotateX(48deg);transform-origin:bottom;opacity:.55;filter:brightness(.7)}
.beam{position:absolute;top:-200px;width:220px;height:1300px;background:linear-gradient(${t.c}55,transparent 75%);filter:blur(18px);transform-origin:top center;animation:sw 5s ease-in-out}
.b1{left:80px;transform:rotate(18deg)}.b2{right:80px;transform:rotate(-18deg)}
@keyframes sw{0%{opacity:0}15%{opacity:1}50%{opacity:.6}100%{opacity:1}}
.flash{position:absolute;inset:0;background:#fff;animation:fl 5s linear}
@keyframes fl{0%,9%{opacity:0}11%{opacity:.85}22%{opacity:0}100%{opacity:0}}
.ring{position:absolute;left:50%;top:560px;width:900px;height:900px;margin:-450px 0 0 -450px;border-radius:50%;border:10px solid ${t.c};animation:ring 5s ease-out}
@keyframes ring{0%,10%{transform:scale(.1);opacity:0}11%{opacity:1}35%{transform:scale(1.6);opacity:0}100%{opacity:0}}
.word{position:absolute;top:300px;left:0;right:0;text-align:center;font-size:330px;font-weight:1000;line-height:1;letter-spacing:-4px;color:${t.c};text-shadow:0 0 60px ${t.c}aa,0 20px 60px #000;animation:word 5s cubic-bezier(.2,1.4,.4,1)}
@keyframes word{0%,10%{transform:scale(3);opacity:0}20%{transform:scale(1);opacity:1}100%{transform:scale(1.06);opacity:1}}
.team{position:absolute;top:190px;left:0;right:0;text-align:center;animation:up 5s ease-out}
.team span{display:inline-block;font-size:52px;font-weight:900;padding:4px 40px 12px;background:${t.c};color:${t.ink};border-radius:60px;box-shadow:0 10px 40px #0009}
.name{position:absolute;top:720px;left:40px;right:40px;text-align:center;font-size:${g.scorer.length > 14 ? 96 : 124}px;font-weight:1000;line-height:1.1;text-shadow:0 10px 40px #000;animation:name 5s cubic-bezier(.2,1,.3,1)}
@keyframes name{0%,24%{transform:translateX(-160px);opacity:0}34%{transform:none;opacity:1}100%{opacity:1}}
.min{position:absolute;top:880px;left:0;right:0;text-align:center;font-size:58px;font-weight:800;opacity:.9;animation:up2 5s ease-out}
@keyframes up{0%,14%{transform:translateY(-40px);opacity:0}24%{transform:none;opacity:1}}
@keyframes up2{0%,32%{transform:translateY(30px);opacity:0}42%{transform:none;opacity:.9}}
.score{position:absolute;top:1010px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:34px;direction:rtl;animation:sc 5s cubic-bezier(.2,1.3,.4,1)}
@keyframes sc{0%,40%{transform:translateX(-50%) scale(.3);opacity:0}52%{transform:translateX(-50%) scale(1);opacity:1}}
.score b{font-size:44px;font-weight:900}.score i{font-style:normal;direction:rtl;white-space:nowrap;font-family:Inter,sans-serif;font-size:120px;font-weight:900;background:#000a;padding:0 36px;border-radius:24px;border:3px solid #fff3}
.ph{position:absolute;left:0;right:0;top:0;height:1350px;background-size:cover;background-position:center 18%;animation:ph 5s ease-out}
@keyframes ph{0%{transform:scale(1.3);opacity:0}10%{opacity:1}100%{transform:scale(1.05)}}
.phx{position:absolute;inset:0;background:linear-gradient(#05050a66,transparent 22%,transparent 38%,#05050ad9 58%,#05050a 78%),linear-gradient(90deg,${t.c}33,transparent 40%,transparent 60%,${t.c}33)}
body.p .word{top:640px;font-size:250px}body.p .team{top:40px}body.p .name{top:900px}body.p .min{top:1045px;font-size:50px}body.p .score{top:1125px}body.p .score i{font-size:96px}body.p .ring{top:760px}body.p .grass,body.p .beam{display:none}
.bug{position:absolute;bottom:34px;left:36px;direction:ltr;font-family:Inter,sans-serif;font-size:28px;font-weight:800;display:flex;gap:10px;align-items:center;animation:up2 5s ease-out}
.bx{border:3px solid #fff;padding:0 7px 3px;font-weight:900;line-height:.95}.bx b{color:#ff6b5e}
</style></head><body class="${g.photo ? 'p' : ''}">
<div class="bg a"></div>${g.photo ? `<div class="ph a" style="background-image:url('file://${encodeURI(g.photo)}')"></div><div class="phx"></div>` : ''}<div class="grass"></div><div class="beam b1 a"></div><div class="beam b2 a"></div>
<div class="ring a"></div>
<div class="team a"><span>${esc(g.team)}</span></div>
<div class="word a">هدف</div>
${g.scorer ? `<div class="name a">${esc(g.scorer)}</div>` : ''}
${g.minute ? `<div class="min a">الدقيقة <bdi dir="ltr">${esc(g.minute)}</bdi></div>` : ''}
${g.score ? `<div class="score a"><b>النصر</b><i>${esc(g.score)}</i><b>الهلال</b></div>` : ''}
<div class="bug a"><span class="bx">ST<b>Q.</b></span> ${esc(config.brand.handle || '@STQ_sa')}</div>
<div class="flash a"></div>
</body></html>`;
}

async function render(g, file) {
  const { chromium } = require('playwright');
  const dir = file.replace(/\.mp4$/, '_frames');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const page0 = file.replace(/\.mp4$/, '.html');
  fs.writeFileSync(page0, html(g));
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });
    await p.goto('file://' + page0); await p.evaluate(() => document.fonts.ready);
    for (let i = 0; i < FPS * SECS; i++) {
      await p.evaluate((ms) => document.getAnimations().forEach((a) => { a.currentTime = ms; }), (i * 1000) / FPS);
      await p.screenshot({ path: path.join(dir, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 92 });
    }
  } finally { await b.close(); }
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, '%04d.jpg'),
    '-f', 'lavfi', '-t', String(SECS), '-i', 'anullsrc=r=44100:cl=stereo',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { timeout: 300000 });
  fs.rmSync(dir, { recursive: true, force: true });
  return file;
}

function tweetText(g) {
  const tag = (x) => '#' + x.replace(/\s+/g, '_');
  const who = g.scorer ? ` ${g.scorer}` : '';
  const min = g.minute ? ` في الدقيقة ${g.minute}` : '';
  const sc = g.score ? `\n\n${tag('النصر')} ${g.score} ${tag('الهلال')}` : `\n\n${tag(g.team)}`;
  return `⚽️ هدف ${g.team}!${who}${min}${sc} | ${tag('ديربي_الرياض')}`;
}

// Telegram «هدف …»: render, send the video to the owner, wait for «✅ انزله».
async function preview(state, cmd, photo) {
  const { notify } = require('./notify');
  const g = parse(cmd);
  if (!g) { await notify('⚽️ اكتبها كذا: هدف النصر رونالدو 23 1-0', { title: 'STQ' }); return null; }
  g.photo = photo || playerPhoto(g.scorer);
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `goal-${Date.now()}.mp4`);
  await notify((`⏳ أسوي فيديو الهدف: ${g.team} ${g.scorer} ${g.minute} ${g.score}`.trim() + (g.photo ? ' (مع الصورة)' : '')), { title: 'STQ' });
  await render(g, file);
  const text = tweetText(g);
  state.goalPending = { at: Date.now(), file, text };
  await notify(`⚽️ جاهز:\n\n${text}\n\nأنزله؟`, { title: 'STQ', files: [file], approveId: 'goal:ok', approveLabel: '✅ انزله' });
  return file;
}

async function onPress(state, id, { dryRun } = {}) {
  const { notify } = require('./notify');
  const g = state.goalPending;
  if (!g || Date.now() - g.at > 3 * 3600e3 || !fs.existsSync(g.file)) { await notify('⚽️ انتهى الفيديو. أرسل «هدف …» مرة ثانية.', { title: 'STQ' }); return; }
  if (dryRun) { await notify('🧪 (تجربة) ما نشرت الهدف.', { title: 'STQ' }); return; }
  const X = require('./x');
  const res = await X.postWithVideo(g.text, g.file, null, `فيديو: ${g.text.split('\n')[0]}`);
  const tid = res;
  state.goalPending = null;
  const url = `https://x.com/${String(config.brand.handle || '@STQ_sa').replace('@', '')}/status/${tid}`;
  await notify(`✅ نزل الهدف\n${url}`, { title: 'STQ', click: url, approveId: 'del:' + tid, approveLabel: '🗑️ احذف' });
}

module.exports = { parse, html, render, tweetText, preview, onPress, savePlayer, playerPhoto };

if (require.main === module) {
  // Local check: node src/goal.js "هدف النصر رونالدو 23 1-0" out.mp4
  const g = parse(process.argv[2] || 'هدف النصر رونالدو 23 1-0');
  g.photo = process.argv[4] ? path.resolve(process.argv[4]) : playerPhoto(g.scorer);
  console.log(g, '\n' + tweetText(g));
  render(g, path.resolve(process.argv[3] || 'goal-test.mp4')).then((f) => console.log('ok', f)).catch((e) => { console.error(e); process.exit(1); });
}
