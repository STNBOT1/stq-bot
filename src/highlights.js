// The match summary video (the owner's request): every football clip the bot posted in the last hours (each already
// in our frame with its own text), joined in order, with our animated ending once at the end. Sent to the owner on
// Telegram; he posts it himself (or forwards it to the alerts bot with "+ ملخص ..." to post it in our voice).
//   node src/highlights.js [hours=3] [words to keep, e.g. "النصر الأهلي"]
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');

const OUT = path.join(__dirname, '..', 'output');

function clips(hours, words) {
  const since = Date.now() - hours * 3600e3;
  const out = [];
  for (const d of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) {
    if (!d.startsWith('clip-')) continue;
    const dir = path.join(OUT, d);
    if (fs.statSync(dir).mtimeMs < since) continue;
    let text = '';
    try { text = fs.readFileSync(path.join(dir, 'text.txt'), 'utf8'); } catch {}
    if (words.length && text && !words.some((w) => text.includes(w))) continue;
    for (const sub of fs.readdirSync(dir).sort()) {
      const f = path.join(dir, sub, 'media.mp4');
      if (fs.existsSync(f)) out.push({ f, t: fs.statSync(f).mtimeMs });
    }
  }
  return out.sort((a, b) => a.t - b.t).map((x) => x.f);
}

async function build(hours = 3, words = []) {
  const list = clips(hours, words);
  if (!list.length) throw new Error(`ما لقيت مقاطع نزلت في آخر ${hours} ساعات`);
  const file = path.join(OUT, `highlights-${new Date().toISOString().replace(/[:.]/g, '-')}.mp4`);
  const args = [];
  for (const f of list) args.push('-i', f);
  // Each clip's length and whether it has sound (a silent clip gets silence of its own length, so the join stays in sync).
  const probe = (f) => { let err = ''; try { execFileSync(ffmpeg, ['-i', f], { stdio: 'pipe' }); } catch (e) { err = String(e.stderr); }
    const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/); return { audio: /Audio:/.test(err), dur: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 10 }; };
  const info = list.map(probe);
  const filt = list.map((f, i) => `[${i}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}];`
    + (info[i].audio ? `[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}];` : `anullsrc=r=44100:cl=stereo,atrim=0:${info[i].dur.toFixed(2)},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}];`)).join('');
  const cat = list.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${list.length}:v=1:a=1[v][a]`;
  execFileSync(ffmpeg, ['-y', ...args, '-filter_complex', filt + cat, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file], { stdio: 'pipe' });
  let made = file;
  try { made = await require('./outro').addOutro(file); } catch (e) { console.warn('[highlights] ending not added:', e.message); }
  return { file: made, count: list.length };
}

module.exports = { build };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2);
    const hours = Number(a[0]) || 3;
    const words = a.slice(Number(a[0]) ? 1 : 0);
    try {
      const r = await build(hours, words);
      const mb = fs.statSync(r.file).size / 1e6;
      console.log(`✅ الملخص جاهز: ${r.count} مقطع، ${mb.toFixed(1)} ميقا\n${r.file}`);
      const TGB = require('./tg-bot');
      if (TGB.enabled() && mb < 49) { await TGB.sendVideo(r.file, `🎬 ملخص (${r.count} مقطع). انشره بنفسك، أو حوّله لهالمحادثة مع + ووصف قصير ينزل بأسلوبنا.`); console.log('📩 أرسلته لك على تيليجرام'); }
      else console.log('ما أرسلته على تيليجرام (أكبر من 49 ميقا). تلقاه في المسار اللي فوق.');
    } catch (e) { console.log('❌ ' + e.message); }
    process.exit(0);
  })();
}
