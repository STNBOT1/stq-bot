// A 3.6-second ending added after every clip: the sadu bands slide in, the box draws itself, our logo is
// typed letter by letter, the dot drops into its place (a ripple and a small shake), then the X logo with
// the handle and the slogan, and a shine across the logo. Colors and handle come from config.brand;
// the sound from config.outroSound (keys | type | tech | daf | cinema). Made once and kept in data/.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const ffmpeg = require('ffmpeg-static');
const config = require('./config');

const ROOT = path.join(__dirname, '..');
const FONT = pathToFileURL(path.join(ROOT, 'assets', 'Cairo.ttf')).href;
const VERSION = 4; // bump to rebuild the ending after a design change
const FPS = 30, DUR = 4.8, W = 1280, H = 720;
// S and T are typed; then the Q is born from a globe: a close look at Saudi Arabia zooms out to the whole
// Earth, it spins once, shrinks into the round of the Q and becomes the letter.
const T = {
  sadu: [0, 0.3], box: [0.2, 0.55], letters: [0.6, 0.8],
  globe: [1.0, 1.25], zoom: [1.25, 1.8], spin: [1.8, 2.4], morph: [2.4, 2.65],
  drop: [2.75, 3.05], bounce: 3.25, xlogo: [3.35, 3.7], slogan: [3.6, 4.1], shine: [4.1, 4.5],
};
T.q = T.morph[1] - 0.08; // the moment the letter Q takes the globe's place
const brand = config.brand;
const C = { bg: '#ecdcc3', ink: '#3b2a1e', sub: '#6e5844', q: brand.accent || '#b3261e', c4: '#c8a06a' };
const slogan = brand.slogan || 'ما نجنبك شي.';
const SOUNDS = ['keys', 'type', 'tech', 'daf', 'cinema'];
const soundName = (s) => (SOUNDS.includes(s) ? s : 'keys');
const file = (sound) => path.join(ROOT, 'data', `outro-${brand.handle.replace('@', '')}-${soundName(sound)}-v${VERSION}.mp4`);

const X_LOGO = '<svg viewBox="0 0 24 24" width="40" height="40"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';

const NM = path.join(ROOT, 'node_modules');
const lib = (p) => `<script src="${pathToFileURL(path.join(NM, p)).href}"></script>`;
const html = () => `<html><head><meta charset="utf-8">
${lib('d3-array/dist/d3-array.min.js')}${lib('d3-geo/dist/d3-geo.min.js')}${lib('topojson-client/dist/topojson-client.min.js')}
<style>
@font-face{font-family:C;src:url(${FONT})}
*{margin:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;background:${C.bg};font-family:C;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;position:relative}
.sadu{position:absolute;left:0;width:100%;height:26px;background:repeating-linear-gradient(90deg,${C.ink} 0 22px,${C.c4} 22px 26px,${C.ink} 26px 48px)}
.top{top:0}.bot{bottom:0}
.stage{display:flex;flex-direction:column;align-items:center}
.wrap{position:relative;padding:14px 46px 30px;direction:ltr}
svg.frame{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.logo{position:relative;font-size:210px;font-weight:900;line-height:.9;color:${C.ink};white-space:nowrap;display:flex;align-items:flex-end}
.l{display:inline-block;opacity:0}
.q{color:${C.q}}
.globe{position:absolute;z-index:5;pointer-events:none}
.caret{position:absolute;bottom:22px;width:10px;height:150px;background:${C.q}}
.ring{position:absolute;width:60px;height:60px;border:6px solid ${C.q};border-radius:50%;opacity:0}
.shine{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.shine i{position:absolute;top:-40%;width:90px;height:180%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.75),transparent);transform:skewX(-20deg)}
.under{margin-top:34px;display:flex;flex-direction:column;align-items:center}
.hrow{display:flex;align-items:center;gap:14px;direction:ltr;opacity:0}
.xl{width:64px;height:64px;border-radius:14px;background:${C.ink};color:${C.bg};display:flex;align-items:center;justify-content:center}
.h{font-size:48px;font-weight:800;color:${C.ink}}
.s{direction:rtl;font-size:38px;font-weight:700;color:${C.sub};margin-top:4px;clip-path:inset(0 0 0 100%)}
</style></head><body>
<div class="sadu top" id="st"></div><div class="sadu bot" id="sb"></div>
<div class="stage">
<div class="wrap" id="wrap"><svg class="frame"><rect id="r" x="5" y="5" fill="none" stroke="${C.ink}" stroke-width="14"/></svg>
<div class="logo"><span class="l" id="l0">S</span><span class="l" id="l1">T</span><span class="l q" id="l2">Q</span><span class="l q" id="dot">.</span><span class="caret" id="caret"></span><span class="ring" id="ring"></span></div>
<canvas class="globe" id="gl" width="560" height="560"></canvas>
<div class="shine"><i id="sh"></i></div></div>
<div class="under"><div class="hrow" id="hrow"><div class="xl" id="xl">${X_LOGO}</div><div class="h">${brand.handle}</div></div><div class="s" id="sl">${slogan}</div></div>
</div>
<script>
const TOPO=${fs.readFileSync(path.join(NM, 'world-atlas', 'countries-50m.json'), 'utf8')};
const $=(id)=>document.getElementById(id);
const feats=topojson.feature(TOPO,TOPO.objects.countries).features;
const ksa=feats.find((f)=>String(f.id)==='682');
const land=topojson.feature(TOPO,TOPO.objects.land);
const COL=${JSON.stringify({ sea: C.ink, land: C.c4, ksa: C.q, rim: C.q })};
const wrap=$('wrap'),r=$('r');
const bw=wrap.offsetWidth-10,bh=wrap.offsetHeight-10;r.setAttribute('width',bw);r.setAttribute('height',bh);
const per=2*(bw+bh);r.style.strokeDasharray=per;
const T=${JSON.stringify(T)};
const clamp=(x)=>Math.max(0,Math.min(1,x));
const ease=(x)=>1-Math.pow(1-x,3);
const back=(x)=>{const c=1.7;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2);};
const k=(t,a,b)=>clamp((t-a)/(b-a));
// The globe sits on the round of the Q.
const G=$('gl'),g=G.getContext('2d'),GS=560;
function globe(t){
  const q=$('l2');
  const cx=q.offsetLeft+q.offsetWidth*0.5, cy=q.offsetTop+q.offsetHeight*0.5;
  G.style.left=(q.offsetParent===$('wrap')?0:0)+(q.offsetLeft+q.offsetWidth/2-GS/2+parseFloat(getComputedStyle($('wrap')).paddingLeft))+'px';
  G.style.top=(cy-GS/2+parseFloat(getComputedStyle($('wrap')).paddingTop))+'px';
  const qe=$('l2');
  qe.style.opacity=t>=T.q?1:0;
  const qp=k(t,T.q,T.q+0.18);qe.style.transform='scale('+(t>=T.q?1.25-0.25*ease(qp):1)+')';
  if(t<T.globe[0]||t>=T.morph[1]){g.clearRect(0,0,GS,GS);G.style.opacity=0;return;}
  const RB=165, rq=q.offsetWidth*0.42;
  let R=RB*ease(k(t,T.globe[0],T.globe[1]));
  const mp=ease(k(t,T.morph[0],T.morph[1]));
  if(t>=T.morph[0])R=RB+(rq-RB)*mp;
  // Zoom: from Saudi Arabia filling the circle out to the whole Earth.
  const zp=k(t,T.zoom[0],T.zoom[1]);const z=zp*zp*(3-2*zp);
  const scale=t<T.zoom[0]?RB*5.5:(t<T.zoom[1]?RB*Math.pow(5.5,1-z):RB);
  const sp=k(t,T.spin[0],T.spin[1]);const spin=-360*(sp*sp*(3-2*sp));
  const pr=d3.geoOrthographic().scale(scale*R/RB).translate([GS/2,GS/2]).rotate([-45+spin,-24]).clipAngle(90);
  const path=d3.geoPath(pr,g);
  g.clearRect(0,0,GS,GS);G.style.opacity=1-k(t,T.morph[1]-0.12,T.morph[1]);
  g.save();g.beginPath();g.arc(GS/2,GS/2,Math.max(R,0.1),0,2*Math.PI);g.clip();
  g.fillStyle=COL.sea;g.fillRect(0,0,GS,GS);
  g.beginPath();path(land);g.fillStyle=COL.land;g.fill();
  g.beginPath();path(d3.geoGraticule10());g.strokeStyle='rgba(236,220,195,.12)';g.lineWidth=1;g.stroke();
  g.beginPath();path(ksa);g.fillStyle=COL.ksa;g.fill();g.strokeStyle='#ecdcc3';g.lineWidth=2;g.stroke();
  // While it turns into the letter, the red of the Q floods in.
  if(mp>0){g.fillStyle=COL.rim;g.globalAlpha=mp;g.fillRect(0,0,GS,GS);g.globalAlpha=1;}
  g.restore();
  g.beginPath();g.arc(GS/2,GS/2,Math.max(R,0.1),0,2*Math.PI);g.strokeStyle=COL.rim;g.lineWidth=6;g.stroke();
}
window.frame=(t)=>{
  const s=ease(k(t,T.sadu[0],T.sadu[1]));
  $('st').style.transform='translateX('+(-100*(1-s))+'%)';$('sb').style.transform='translateX('+(100*(1-s))+'%)';
  r.style.strokeDashoffset=per*(1-ease(k(t,T.box[0],T.box[1])));
  T.letters.forEach((a,i)=>{const e=$('l'+i);const p=k(t,a,a+0.16);
    e.style.opacity=t>=a?1:0;e.style.transform='translateY('+(-50*(1-ease(p)))+'px) scale('+(1.3-0.3*ease(p))+')';});
  globe(t);
  const d=$('dot');
  if(t<T.drop[0]){d.style.opacity=0;}
  else{d.style.opacity=1;let y;
    if(t<T.drop[1]){const p=k(t,T.drop[0],T.drop[1]);y=-620*(1-p*p);}
    else if(t<T.bounce){y=-60*Math.sin(Math.PI*k(t,T.drop[1],T.bounce));}
    else y=0;
    d.style.transform='translateY('+y+'px)';}
  // Impact: a ripple from the dot and a short shake of the whole logo.
  const ring=$('ring');const rp=k(t,T.drop[1],T.drop[1]+0.5);
  ring.style.left=(d.offsetLeft+d.offsetWidth/2-30)+'px';ring.style.top=(d.offsetTop+d.offsetHeight-75)+'px';
  ring.style.opacity=t>=T.drop[1]?(1-rp):0;ring.style.transform='scale('+(0.3+3.2*ease(rp))+')';
  const sp=t-T.drop[1];
  wrap.style.transform=(sp>0&&sp<0.3)?'translateX('+(9*Math.sin(sp*70)*Math.exp(-sp*14))+'px)':'none';
  const c=$('caret');const last=T.letters.filter((a)=>t>=a).length+(t>=T.q?1:0);
  const nx=$(last<3?'l'+last:'dot');c.style.left=(nx.offsetLeft+6)+'px';
  const onGlobe=t>=T.globe[0]-0.05&&t<T.q;
  c.style.opacity=(!onGlobe&&t>=T.letters[0]-0.3&&t<T.drop[1]&&(last<3||Math.floor(t*4)%2===0))?1:0;
  // X logo pops in turning, the handle slides up with it.
  const xp=k(t,T.xlogo[0],T.xlogo[1]);const hr=$('hrow');
  hr.style.opacity=clamp(xp*3);hr.style.transform='translateY('+(30*(1-ease(xp)))+'px)';
  $('xl').style.transform='scale('+(t<T.xlogo[0]?0:back(xp))+') rotate('+(-90*(1-ease(xp)))+'deg)';
  // The slogan is revealed from the right, as Arabic is read.
  const sl=ease(k(t,T.slogan[0],T.slogan[1]));$('sl').style.clipPath='inset(0 0 0 '+(100*(1-sl))+'%)';
  const shp=k(t,T.shine[0],T.shine[1]);$('sh').style.left=(-20+140*shp)+'%';$('sh').style.opacity=(shp>0&&shp<1)?1:0;
};
</script></body></html>`;

// --- Sounds -------------------------------------------------------------------------------------
// Each sound is one ffmpeg expression (sum of short events) plus an optional filter (echo, softening).
const at = (a, b) => `between(t,${a},${b})`;
const tt = (a) => `(t-${a})`;
const noise = (i) => `(random(${i})*2-1)`;
const sine = (f, a) => `sin(2*PI*${f}*${tt(a)})`;
const L = T.drop[1];
// A tone whose pitch falls from f1 to f0 (a drum, a bloop).
const fall = (a, f0, f1, speed) => `sin(2*PI*(${f0}*${tt(a)}+${f1 - f0}/${speed}*(1-exp(-${speed}*${tt(a)}))))`;

// S, T and the Q (when it takes the globe's place) each get the letter sound.
const KEYS = [...T.letters, T.q];
// Under every sound: air while the globe zooms out and while it spins.
const GLOBE = () => [
  `${at(T.globe[0], T.zoom[1])}*${noise(6)}*0.09*sin(PI*${tt(T.globe[0])}/${(T.zoom[1] - T.globe[0]).toFixed(2)})`,
  `${at(T.spin[0], T.spin[1])}*${noise(7)}*0.12*sin(PI*${tt(T.spin[0])}/${(T.spin[1] - T.spin[0]).toFixed(2)})*(0.6+0.4*sin(2*PI*9*${tt(T.spin[0])}))`,
];
const SOUND = {
  // Soft keyboard clicks, a "bloop" and a chime when the dot lands.
  keys: () => [
    `${at(0, 0.3)}*${noise(0)}*0.06*sin(PI*t/0.3)`,
    ...KEYS.map((s) => `${at(s, s + 0.06)}*(${noise(1)}*0.45+${sine(1900, s)}*0.35)*exp(-${tt(s)}*90)`),
    `${at(L, L + 0.5)}*${fall(L, 180, 700, 22)}*exp(-${tt(L)}*8)*0.8`,
    `${at(L, L + 1.4)}*(${sine(1318.5, L)}+0.6*${sine(1975.5, L)})*exp(-${tt(L)}*3.2)*0.16`,
    `${at(T.bounce, T.bounce + 0.05)}*${sine(1400, T.bounce)}*exp(-${tt(T.bounce)}*80)*0.25`,
    `${at(T.xlogo[0], T.xlogo[0] + 0.12)}*${fall(T.xlogo[0], 500, 1200, 30)}*exp(-${tt(T.xlogo[0])}*30)*0.3`,
    `${at(T.slogan[0], T.slogan[1])}*${noise(2)}*0.05*sin(PI*${tt(T.slogan[0])}/0.5)`,
    `${at(T.shine[0], T.shine[0] + 0.9)}*(${sine(2637, T.shine[0])}+${sine(3520, T.shine[0] + 0.08)})*exp(-${tt(T.shine[0])}*5)*0.06`,
  ],
  // An old typewriter: heavy clacks, and its bell when the dot lands.
  type: () => [
    ...KEYS.map((s) => `${at(s, s + 0.09)}*(${noise(1)}*0.55*exp(-${tt(s)}*60)+${fall(s, 120, 300, 60)}*0.5*exp(-${tt(s)}*45))`),
    `${at(L, L + 0.09)}*${noise(3)}*0.5*exp(-${tt(L)}*55)`,
    `${at(L, L + 2)}*(${sine(2400, L)}+0.5*${sine(5600, L)}+0.3*${sine(3800, L)})*exp(-${tt(L)}*2.6)*0.22`,
    `${at(T.xlogo[0], T.xlogo[0] + 0.08)}*${noise(4)}*0.35*exp(-${tt(T.xlogo[0])}*60)`,
    `${at(T.slogan[0], T.slogan[0] + 0.45)}*${noise(5)}*0.12*exp(-${tt(T.slogan[0])}*6)`,
  ],
  // Digital: rising beeps, a riser and a deep drop when the dot lands.
  tech: () => [
    ...KEYS.map((s, i) => `${at(s, s + 0.1)}*${sine([880, 1175, 1568][i], s)}*exp(-${tt(s)}*30)*0.3`),
    `${at(T.drop[0], L)}*${noise(1)}*0.25*pow(${tt(T.drop[0])}/${(L - T.drop[0]).toFixed(2)},2)`,
    `${at(L, L + 0.9)}*${fall(L, 42, 160, 9)}*exp(-${tt(L)}*4)*0.95`,
    `${at(T.xlogo[0], T.xlogo[0] + 0.12)}*${sine(2093, T.xlogo[0])}*exp(-${tt(T.xlogo[0])}*25)*0.22`,
    ...[0, 0.07, 0.14, 0.21].map((o, i) => `${at(T.shine[0] + o, T.shine[0] + o + 0.3)}*${sine([1568, 2093, 2637, 3136][i], T.shine[0] + o)}*exp(-${tt(T.shine[0] + o)}*14)*0.1`),
  ],
  // Najdi daf: a beat for each letter and a deep "dum" with a "tak" when the dot lands.
  daf: () => [
    ...KEYS.map((s, i) => `${at(s, s + 0.25)}*(${fall(s, i === 1 ? 180 : 95, 260, 25)}*0.7*exp(-${tt(s)}*16)+${noise(1)}*0.18*exp(-${tt(s)}*70))`),
    `${at(L, L + 0.8)}*${fall(L, 62, 150, 12)}*exp(-${tt(L)}*5)*1`,
    `${at(L, L + 0.08)}*${noise(2)}*0.35*exp(-${tt(L)}*60)`,
    `${at(T.bounce, T.bounce + 0.15)}*(${fall(T.bounce, 210, 320, 30)}*0.4+${noise(3)}*0.2)*exp(-${tt(T.bounce)}*35)`,
    `${at(T.xlogo[0], T.xlogo[0] + 0.15)}*(${fall(T.xlogo[0], 210, 320, 30)}*0.35+${noise(4)}*0.15)*exp(-${tt(T.xlogo[0])}*35)`,
    `${at(T.slogan[0] + 0.3, T.slogan[0] + 0.55)}*${fall(T.slogan[0] + 0.3, 95, 260, 25)}*0.6*exp(-${tt(T.slogan[0] + 0.3)}*16)`,
  ],
  // Film trailer: deep thumps, a long whoosh and a big boom with a long tail.
  cinema: () => [
    ...KEYS.map((s) => `${at(s, s + 0.35)}*${fall(s, 55, 140, 18)}*exp(-${tt(s)}*11)*0.75`),
    `${at(T.drop[0] - 0.5, L)}*${noise(1)}*0.22*pow(${tt(T.drop[0] - 0.5)}/${(L - T.drop[0] + 0.5).toFixed(2)},3)`,
    `${at(L, L + 2)}*(${fall(L, 38, 120, 6)}*0.95+${noise(2)}*0.25*exp(-${tt(L)}*10))*exp(-${tt(L)}*2.2)`,
    `${at(T.shine[0], T.shine[0] + 1)}*(${sine(1760, T.shine[0])}+${sine(2217, T.shine[0])})*exp(-${tt(T.shine[0])}*3.5)*0.05`,
  ],
};
const FILTER = { keys: 'lowpass=f=9000', type: 'aecho=0.8:0.5:35:0.2,volume=6dB', tech: 'lowpass=f=12000', daf: 'aecho=0.8:0.4:70:0.25,lowpass=f=7000,volume=7dB', cinema: 'aecho=0.8:0.6:90|180:0.35|0.2,lowpass=f=8000,volume=3dB' };
const soundExpr = (name) => [...GLOBE(), ...SOUND[name]()].join('+').replace(/,/g, '\\,');

// --- Making the ending --------------------------------------------------------------------------
async function renderFrames(dir) {
  const { chromium } = require('playwright');
  const opts = { args: ['--disable-dev-shm-usage', '--disable-gpu'] };
  if (process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(opts);
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    const hf = path.join(dir, 'outro.html');
    fs.writeFileSync(hf, html());
    await page.goto(pathToFileURL(hf).href);
    await page.evaluate(() => document.fonts.ready);
    for (let i = 0; i < Math.round(FPS * DUR); i++) {
      await page.evaluate((t) => window.frame(t), i / FPS);
      await page.screenshot({ path: path.join(dir, `f${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
  } finally { await browser.close(); }
}

function mux(dir, sound, out) {
  const tmp = out + '.tmp.mp4';
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, 'f%03d.jpg'),
    '-f', 'lavfi', '-i', `aevalsrc=${soundExpr(sound)}:s=44100:d=${DUR}`,
    '-map', '0:v', '-map', '1:a', '-af', `${FILTER[sound]},alimiter=limit=0.9`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', String(DUR), '-movflags', '+faststart', tmp]);
  fs.renameSync(tmp, out);
}

let making = null;
async function outroFile(sound = config.outroSound) {
  sound = soundName(sound);
  const out = file(sound);
  if (fs.existsSync(out)) return out;
  if (making) return making;
  making = (async () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'outro-'));
    try {
      await renderFrames(dir);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      mux(dir, sound, out);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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

module.exports = { addOutro, outroFile, SOUNDS };

// node src/outro.js            -> the ending with the sound in config
// node src/outro.js all <dir>  -> one preview per sound in <dir>
if (require.main === module) {
  (async () => {
    if (process.argv[2] === 'all') {
      const outDir = process.argv[3] || path.join(ROOT, 'output');
      fs.mkdirSync(outDir, { recursive: true });
      const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'outro-'));
      await renderFrames(dir);
      for (const s of SOUNDS) { mux(dir, s, path.join(outDir, `outro-${s}.mp4`)); console.log(path.join(outDir, `outro-${s}.mp4`)); }
      fs.rmSync(dir, { recursive: true, force: true });
    } else console.log(await outroFile());
  })().catch((e) => { console.error(e); process.exit(1); });
}
