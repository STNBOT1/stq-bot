// A 3-second ending added after every clip: our logo is typed letter by letter (a key click each),
// then the dot drops into its place (a "bloop" and a soft chime), then the handle and slogan.
// Made once per account (colors and handle from config.brand) and kept in data/.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const ffmpeg = require('ffmpeg-static');
const config = require('./config');

const ROOT = path.join(__dirname, '..');
const FONT = pathToFileURL(path.join(ROOT, 'assets', 'Cairo.ttf')).href;
const VERSION = 2; // bump to rebuild the ending after a design change
const FPS = 30, DUR = 3, W = 1280, H = 720;
const T = { box: [0, 0.35], letters: [0.4, 0.62, 0.84], drop: [1.12, 1.45], bounce: 1.65, text: [1.7, 2.1] };

const brand = config.brand;
const C = { bg: '#ecdcc3', ink: '#3b2a1e', sub: '#6e5844', q: brand.accent || '#b3261e', c4: '#c8a06a' };
const slogan = brand.slogan || 'ما نجنبك شي.';
const file = () => path.join(ROOT, 'data', `outro-${brand.handle.replace('@', '')}-v${VERSION}.mp4`);

const html = `<html><head><meta charset="utf-8"><style>
@font-face{font-family:C;src:url(${FONT})}
*{margin:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;background:${C.bg};font-family:C;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;position:relative}
.sadu{position:absolute;left:0;right:0;height:26px;background:repeating-linear-gradient(90deg,${C.ink} 0 22px,${C.c4} 22px 26px,${C.ink} 26px 48px);opacity:.9}
.top{top:0}.bot{bottom:0}
.wrap{position:relative;padding:14px 46px 30px;direction:ltr}
svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.logo{position:relative;font-size:210px;font-weight:900;line-height:.9;color:${C.ink};white-space:nowrap;display:flex;align-items:flex-end}
.l{display:inline-block;opacity:0}
.q{color:${C.q}}
.caret{position:absolute;bottom:22px;width:10px;height:150px;background:${C.q}}
.under{margin-top:34px;text-align:center;opacity:0}
.h{font-size:46px;font-weight:800;color:${C.ink};direction:ltr}
.s{direction:rtl;font-size:38px;font-weight:700;color:${C.sub};margin-top:2px}
</style></head><body>
<div class="sadu top"></div><div class="sadu bot"></div>
<div class="wrap" id="wrap"><svg><rect id="r" x="5" y="5" fill="none" stroke="${C.ink}" stroke-width="14"/></svg>
<div class="logo"><span class="l" id="l0">S</span><span class="l" id="l1">T</span><span class="l q" id="l2">Q</span><span class="l q" id="dot">.</span><span class="caret" id="caret"></span></div></div>
<div class="under" id="under"><div class="h">${brand.handle}</div><div class="s">${slogan}</div></div>
<script>
const wrap=document.getElementById('wrap'),r=document.getElementById('r');
const bw=wrap.offsetWidth-10,bh=wrap.offsetHeight-10;r.setAttribute('width',bw);r.setAttribute('height',bh);
const per=2*(bw+bh);r.style.strokeDasharray=per;
const T=${JSON.stringify(T)};
const clamp=(x)=>Math.max(0,Math.min(1,x));
const ease=(x)=>1-Math.pow(1-x,3);
window.frame=(t)=>{
  r.style.strokeDashoffset=per*(1-ease(clamp((t-T.box[0])/(T.box[1]-T.box[0]))));
  T.letters.forEach((s,i)=>{const e=document.getElementById('l'+i);const k=clamp((t-s)/0.12);
    e.style.opacity=t>=s?1:0;e.style.transform='scale('+(1.3-0.3*ease(k))+')';});
  const d=document.getElementById('dot');
  if(t<T.drop[0]){d.style.opacity=0;}
  else{d.style.opacity=1;let y;
    if(t<T.drop[1]){const k=(t-T.drop[0])/(T.drop[1]-T.drop[0]);y=-620*(1-k*k);}
    else if(t<T.bounce){const k=(t-T.drop[1])/(T.bounce-T.drop[1]);y=-60*Math.sin(Math.PI*k);}
    else y=0;
    d.style.transform='translateY('+y+'px)';}
  const c=document.getElementById('caret');
  const last=T.letters.filter((s)=>t>=s).length;
  const nx=document.getElementById(last<3?'l'+last:'dot');c.style.left=(nx.offsetLeft+6)+'px';
  c.style.opacity=(t>=T.letters[0]-0.25&&t<T.drop[1]&&(last<3||Math.floor(t*4)%2===0))?1:0;
  const u=document.getElementById('under');const k=ease(clamp((t-T.text[0])/(T.text[1]-T.text[0])));
  u.style.opacity=k;u.style.transform='translateY('+(20*(1-k))+'px)';
};
</script></body></html>`;

// The sound, written as one expression for ffmpeg: a soft swish while the box draws, a key click per letter,
// a falling "bloop" with a chime when the dot lands, and a light tick on its bounce.
function soundExpr() {
  const parts = [];
  const win = (a, b) => `between(t,${a},${b})`;
  parts.push(`${win(T.box[0], T.box[1])}*(random(0)*2-1)*0.07*sin(PI*t/${T.box[1]})`);
  for (const s of T.letters) {
    parts.push(`${win(s, s + 0.06)}*((random(1)*2-1)*0.45+sin(2*PI*1900*(t-${s}))*0.35)*exp(-(t-${s})*90)`);
  }
  const L = T.drop[1];
  parts.push(`${win(L, L + 0.5)}*sin(2*PI*(180+520*exp(-(t-${L})*22))*(t-${L}))*exp(-(t-${L})*8)*0.8`);
  parts.push(`${win(L, L + 1.4)}*(sin(2*PI*1318.5*(t-${L}))+0.6*sin(2*PI*1975.5*(t-${L})))*exp(-(t-${L})*3.2)*0.16`);
  parts.push(`${win(T.bounce, T.bounce + 0.05)}*sin(2*PI*1400*(t-${T.bounce}))*exp(-(t-${T.bounce})*80)*0.25`);
  return parts.join('+').replace(/,/g, '\\,');
}

let making = null;
async function outroFile() {
  const out = file();
  if (fs.existsSync(out)) return out;
  if (making) return making;
  making = (async () => {
    const { chromium } = require('playwright');
    const opts = { args: ['--disable-dev-shm-usage', '--disable-gpu'] };
    if (process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'outro-'));
    const browser = await chromium.launch(opts);
    try {
      const page = await browser.newPage({ viewport: { width: W, height: H } });
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      for (let i = 0; i < FPS * DUR; i++) {
        await page.evaluate((t) => window.frame(t), i / FPS);
        await page.screenshot({ path: path.join(dir, `f${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 92 });
      }
    } finally { await browser.close(); }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const tmp = out + '.tmp.mp4';
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, 'f%03d.jpg'),
      '-f', 'lavfi', '-i', `aevalsrc=${soundExpr()}:s=44100:d=${DUR}`,
      '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-shortest', '-movflags', '+faststart', tmp]);
    fs.renameSync(tmp, out);
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('[outro] made', out);
    return out;
  })();
  try { return await making; } finally { making = null; }
}

// Length and whether the video has sound, read from ffmpeg's report.
function probe(f) {
  const err = spawnSync(ffmpeg, ['-hide_banner', '-i', f], { encoding: 'utf8' }).stderr || '';
  const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return { dur: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0, audio: /Stream #.*Audio:/.test(err) };
}

// Returns a new file: the clip (1280x720, as composeMedia makes it) followed by the ending.
async function addOutro(video) {
  if (config.outro === false) return video;
  const end = await outroFile();
  const { dur, audio } = probe(video);
  if (!dur) throw new Error('could not read the clip length');
  const out = video.replace(/\.mp4$/, '') + '-outro.mp4';
  const a0 = audio
    ? `[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${dur.toFixed(3)}[a0]`
    : `aevalsrc=0:s=44100:d=${dur.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo[a0]`;
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', video, '-i', end, '-filter_complex',
    `[0:v]scale=${W}:${H},fps=${FPS},format=yuv420p,setsar=1[v0];[1:v]setsar=1[v1];${a0};` +
    `[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out]);
  return out;
}

module.exports = { addOutro, outroFile };

if (require.main === module) {
  outroFile().then((f) => console.log(f)).catch((e) => { console.error(e); process.exit(1); });
}
