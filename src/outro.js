// A 4.8-second ending added after every clip: the sadu bands slide in, HUD brackets lock on, the box draws,
// S and T are typed (with a glitch), then the Q is born from a globe: a close look at Saudi Arabia (with a
// radar ping) zooms out to the whole Earth, lines fly from Riyadh to the world's capitals while it spins,
// it shrinks into the round of the Q and becomes the letter. The dot drops in (ripple, sparks, shake),
// the X logo pops with the handle typed out, the slogan is revealed, a shine crosses the logo.
// Colors and handle come from config.brand. Made once and kept in data/.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const ffmpeg = require('ffmpeg-static');
const config = require('./config');

const ROOT = path.join(__dirname, '..');
const FONT = pathToFileURL(path.join(ROOT, 'assets', 'Cairo.ttf')).href;
const VERSION = 7; // bump to rebuild the ending after a design change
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
// The football account (theme "pitch"): a spinning football gives birth to the Q instead of the globe.
const BALL = brand.theme === 'pitch';
const C = { bg: '#ecdcc3', ink: '#3b2a1e', sub: '#6e5844', q: brand.accent || '#b3261e', c4: '#c8a06a', c1: brand.c1 || '#9a3324' };
// The same sadu band as on the account's news cards (render.js), a little wider so it can scroll.
const SADU = (id) => `<svg width="${W + 92}" height="46"><defs><pattern id="${id}" width="46" height="46" patternUnits="userSpaceOnUse"><rect width="46" height="46" fill="${C.ink}"/><rect width="46" height="5" fill="${C.c4}"/><rect y="41" width="46" height="5" fill="${C.c4}"/><path d="M0 41 L11.5 23 L23 41Z M23 5 L34.5 23 L46 5Z" fill="${C.c1}"/><path d="M23 12 L30 23 L23 34 L16 23Z" fill="${C.bg}"/><path d="M23 18 L26 23 L23 28 L20 23Z" fill="${C.c1}"/></pattern></defs><rect width="${W + 92}" height="46" fill="url(#${id})"/></svg>`;
const slogan = brand.slogan || 'ما نجنبك شي.';
// The slogan's hash is in the name, so a new slogan builds a new outro.
const sloganTag = crypto.createHash('md5').update(slogan).digest('hex').slice(0, 6);
const file = (sound) => path.join(ROOT, 'data', `outro-${brand.handle.replace('@', '')}-${sound}-v${VERSION}-${sloganTag}.mp4`);
// Lines from Riyadh to these cities while the globe spins; each one pings when it arrives.
const CITIES = [[-0.13, 51.5], [139.7, 35.7], [-74, 40.7], [37.6, 55.8], [116.4, 39.9], [31.2, 30], [151.2, -33.9], [-46.6, -23.5], [28, -26.2], [77.2, 28.6], [2.35, 48.86], [-99.1, 19.4]];
T.arcs = CITIES.map((c, i) => ({ to: c, start: +(1.5 + i * 0.065).toFixed(3), dur: 0.32 }));

const X_LOGO = '<svg viewBox="0 0 24 24" width="40" height="40"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';

const NM = path.join(ROOT, 'node_modules');
const lib = (p) => `<script src="${pathToFileURL(path.join(NM, p)).href}"></script>`;
const html = () => `<html><head><meta charset="utf-8">
${lib('d3-array/dist/d3-array.min.js')}${lib('d3-geo/dist/d3-geo.min.js')}${lib('topojson-client/dist/topojson-client.min.js')}
<style>
@font-face{font-family:C;src:url(${FONT})}${BALL ? `@font-face{font-family:STQSerif;src:url(${pathToFileURL(path.join(ROOT, 'assets', 'DejaVuSerif-Bold.ttf')).href});font-weight:700}
.logo{font-family:STQSerif,serif;font-weight:700!important;letter-spacing:-.02em}` : ''}
*{margin:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;background:${C.bg};font-family:C;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;position:relative}
.sadu{position:absolute;left:-46px;width:${W + 92}px;height:46px;line-height:0}
.top{top:0}.bot{bottom:0}
.stage{display:flex;flex-direction:column;align-items:center}
.wrap{position:relative;padding:14px 46px 30px;direction:ltr}
svg.frame{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.logo{position:relative;font-size:210px;font-weight:900;line-height:.9;color:${C.ink};white-space:nowrap;display:flex;align-items:flex-end}
.l{display:inline-block;opacity:0}
.q{color:${C.q}}
.globe{position:absolute;z-index:5;pointer-events:none}
.br{position:absolute;width:64px;height:64px;border:0 solid ${C.q};opacity:0}
.br.a{left:-2px;top:-2px;border-left-width:14px;border-top-width:14px}.br.b{right:-2px;top:-2px;border-right-width:14px;border-top-width:14px}
.br.c{left:-2px;bottom:-2px;border-left-width:14px;border-bottom-width:14px}.br.d{right:-2px;bottom:-2px;border-right-width:14px;border-bottom-width:14px}
.spk{position:absolute;width:12px;height:12px;opacity:0;z-index:6}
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
<div class="sadu top" id="st">${SADU('pt')}</div><div class="sadu bot" id="sb">${SADU('pb')}</div>
<div class="stage" id="stage">
<div class="wrap" id="wrap"><svg class="frame"><rect id="r" x="5" y="5" fill="none" stroke="${C.ink}" stroke-width="14"/></svg>
<div class="logo"><span class="l" id="l0">S</span><span class="l" id="l1">T</span><span class="l q" id="l2"${BALL ? ` style="background:#f1e7d6 url(${pathToFileURL(path.join(ROOT, 'assets', 'ball-tex.png')).href}) 50% 62%/.8em no-repeat;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:.022em ${C.ink}"` : ''}>Q</span><span class="l q" id="dot">.</span><span class="caret" id="caret"></span><span class="ring" id="ring"></span></div>
<canvas class="globe" id="gl" width="560" height="560"></canvas>
<div class="shine"><i id="sh"></i></div><i class="br a"></i><i class="br b"></i><i class="br c"></i><i class="br d"></i></div>
<div class="under"><div class="hrow" id="hrow"><div class="xl" id="xl">${X_LOGO}</div><div class="h" id="hd"></div></div><div class="s" id="sl">${slogan}</div></div>
</div>
<script>
const TOPO=${fs.readFileSync(path.join(NM, 'world-atlas', 'countries-50m.json'), 'utf8')};
const $=(id)=>document.getElementById(id);
const feats=topojson.feature(TOPO,TOPO.objects.countries).features;
const ksa=feats.find((f)=>String(f.id)==='682');
const land=topojson.feature(TOPO,TOPO.objects.land);
const COL=${JSON.stringify({ sea: C.ink, land: C.c4, ksa: C.q, rim: C.q })};
const BALL=${BALL};
// The football: a truncated icosahedron. A dark pentagon on each of the 12 icosahedron points, the seams
// along the middle third of each of its 30 edges.
const ICO=(()=>{const a=Math.atan(0.5)*180/Math.PI,v=[[0,90],[0,-90]];for(let i=0;i<5;i++){v.push([i*72-180,a]);v.push([i*72-144,-a]);}return v;})();
const NB=ICO.map((p)=>ICO.filter((q)=>q!==p&&Math.abs(d3.geoDistance(p,q)-1.1071)<0.05));
const PENTS=ICO.map((p,i)=>{const pts=NB[i].map((q)=>d3.geoInterpolate(p,q)(1/3));
  const ang=(q)=>{const r=d3.geoRotation([-p[0],-p[1]])(q);return Math.atan2(r[1],r[0]);};pts.sort((x,y)=>ang(x)-ang(y));
  if(d3.geoArea({type:'Polygon',coordinates:[[...pts,pts[0]]]})>2*Math.PI)pts.reverse();return {type:'Polygon',coordinates:[[...pts,pts[0]]]};});
const SEAMS={type:'MultiLineString',coordinates:[]};ICO.forEach((p,i)=>NB[i].forEach((q)=>{if(ICO.indexOf(q)>i){const ip=d3.geoInterpolate(p,q);SEAMS.coordinates.push([ip(1/3),ip(0.5),ip(2/3)]);}}));
const wrap=$('wrap'),r=$('r');
const HANDLE=${JSON.stringify(brand.handle)};
const RIYADH=[46.7,24.7];
// Sparks for the dot's landing, fixed so every render is the same.
const SPK=Array.from({length:16},(_,i)=>{const a=-Math.PI*(0.08+0.84*i/15)+(i%2?0.12:-0.12);const v=260+((i*37)%5)*70;
  const e=document.createElement('i');e.className='spk';e.style.background=i%3?${JSON.stringify(C.q)}:${JSON.stringify(C.c4)};
  document.querySelector('.logo').appendChild(e);return {e,vx:Math.cos(a)*v,vy:Math.sin(a)*v,rot:(i*47)%360};});
// Sized on every frame: the font may load after this script runs and change the logo's width.
let per=0;
function sizeBox(){const bw=wrap.offsetWidth-10,bh=wrap.offsetHeight-10;r.setAttribute('width',bw);r.setAttribute('height',bh);
  per=2*(bw+bh);r.style.strokeDasharray=per;}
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
  const qp=k(t,T.q,T.q+0.18);qe.style.transform='scale('+(t>=T.q?1.25-0.25*ease(qp):1)+')';glitch(qe,t,T.q);
  if(t<T.globe[0]||t>=T.morph[1]){g.clearRect(0,0,GS,GS);G.style.opacity=0;return;}
  const RB=165, rq=q.offsetWidth*0.42;
  let R=RB*ease(k(t,T.globe[0],T.globe[1]));
  const mp=ease(k(t,T.morph[0],T.morph[1]));
  if(t>=T.morph[0])R=RB+(rq-RB)*mp;
  // Zoom: from Saudi Arabia filling the circle out to the whole Earth.
  const zp=k(t,T.zoom[0],T.zoom[1]);const z=zp*zp*(3-2*zp);
  const scale=t<T.zoom[0]?RB*5.5:(t<T.zoom[1]?RB*Math.pow(5.5,1-z):RB);
  const sp=k(t,T.spin[0],T.spin[1]);const spin=-360*(sp*sp*(3-2*sp));
  const pr=d3.geoOrthographic().scale(scale*R/RB).translate([GS/2,GS/2]).rotate(BALL?[30+spin*1.5,-20+18*sp,12]:[-45+spin,-24]).clipAngle(90);
  const path=d3.geoPath(pr,g);
  g.clearRect(0,0,GS,GS);G.style.opacity=1-k(t,T.morph[1]-0.12,T.morph[1]);
  g.save();g.beginPath();g.arc(GS/2,GS/2,Math.max(R,0.1),0,2*Math.PI);g.clip();
  if(BALL){
    // White leather with a soft shadow, dark pentagons, stitched seams.
    const sh=g.createRadialGradient(GS/2-R*0.35,GS/2-R*0.4,R*0.1,GS/2,GS/2,R*1.05);
    sh.addColorStop(0,'#ffffff');sh.addColorStop(0.65,'#f1e7d6');sh.addColorStop(1,'#bfae92');
    g.fillStyle=sh;g.fillRect(0,0,GS,GS);
    PENTS.forEach((pg)=>{g.beginPath();path(pg);g.fillStyle=COL.sea;g.fill();});
    g.beginPath();path(SEAMS);g.strokeStyle=COL.sea;g.lineWidth=Math.max(1.5,3*scale/RB/2);g.stroke();
  }else{
  g.fillStyle=COL.sea;g.fillRect(0,0,GS,GS);
  g.beginPath();path(land);g.fillStyle=COL.land;g.fill();
  g.beginPath();path(d3.geoGraticule10());g.strokeStyle='rgba(236,220,195,.12)';g.lineWidth=1;g.stroke();
  g.beginPath();path(ksa);g.fillStyle=COL.ksa;g.fill();g.strokeStyle='#ecdcc3';g.lineWidth=2;g.stroke();
  // Radar ping over Riyadh while we are close.
  const rp=pr(RIYADH);
  if(rp&&t<T.zoom[1]+0.1){for(let n=0;n<3;n++){const ph=((t-T.globe[0])/0.3-n/3)%1;if(ph<0)continue;
    g.beginPath();g.arc(rp[0],rp[1],4+ph*48*(R/RB),0,2*Math.PI);g.strokeStyle='rgba(236,220,195,'+(0.9*(1-ph))+')';g.lineWidth=3;g.stroke();}
    g.beginPath();g.arc(rp[0],rp[1],6*(R/RB),0,2*Math.PI);g.fillStyle='#ecdcc3';g.fill();}
  // Lines from Riyadh to the world, drawn as the globe turns, a ping where each one arrives.
  T.arcs.forEach((a)=>{const p=k(t,a.start,a.start+a.dur);if(p<=0)return;
    const ip=d3.geoInterpolate(RIYADH,a.to);const pts=d3.range(0,1.0001,0.04).filter((u)=>u<=p).map(ip);pts.push(ip(p));
    g.beginPath();path({type:'LineString',coordinates:pts});g.strokeStyle='rgba(236,220,195,.85)';g.lineWidth=2.5;g.stroke();
    const head=pr(ip(p));const vis=d3.geoDistance(ip(p),[45-spin,24])<Math.PI/2;
    if(head&&vis){const ph=k(t,a.start+a.dur,a.start+a.dur+0.3);
      g.beginPath();g.arc(head[0],head[1],p<1?4:4+ph*16,0,2*Math.PI);
      if(p<1){g.fillStyle='#fff';g.fill();}else{g.strokeStyle='rgba(255,255,255,'+(1-ph)+')';g.lineWidth=2;g.stroke();}}});
  }
  // While it turns into the letter, the red of the Q floods in.
  // (the football stays a football: the Q it becomes wears its pattern)
  if(mp>0&&!BALL){g.fillStyle=COL.rim;g.globalAlpha=mp;g.fillRect(0,0,GS,GS);g.globalAlpha=1;}
  g.restore();
  g.beginPath();g.arc(GS/2,GS/2,Math.max(R,0.1),0,2*Math.PI);g.strokeStyle=COL.rim;g.lineWidth=6;g.stroke();
}
// A short digital glitch when a letter arrives: split colors and a jump.
function glitch(e,t,a){const g=t-a;
  if(g>=0&&g<0.13){const dx=Math.round(10*Math.sin(g*170));e.style.textShadow=dx+'px 0 rgba(0,190,255,.75),'+(-dx)+'px 0 rgba(255,40,80,.75)';
    e.style.transform+=' translateX('+(Math.round(6*Math.sin(g*230)))+'px)';}
  else e.style.textShadow='none';}
window.frame=(t)=>{
  sizeBox();
  const s=ease(k(t,T.sadu[0],T.sadu[1]));
  const sc=(t*60)%46;
  $('st').style.transform='translateX('+(-${W}*(1-s)+sc)+'px)';$('sb').style.transform='translateX('+(${W}*(1-s)-sc)+'px)';
  // HUD brackets fly in to the corners, then fade as the box locks on.
  const bp=ease(k(t,0.05,0.35)),bo=t<0.05?0:1-k(t,0.55,0.75);
  document.querySelectorAll('.br').forEach((b,i)=>{const sx=i%2?1:-1,sy=i<2?-1:1;
    b.style.opacity=bo;b.style.transform='translate('+(sx*120*(1-bp))+'px,'+(sy*80*(1-bp))+'px)';});
  r.style.strokeDashoffset=per*(1-ease(k(t,T.box[0],T.box[1])));
  T.letters.forEach((a,i)=>{const e=$('l'+i);const p=k(t,a,a+0.16);
    e.style.opacity=t>=a?1:0;e.style.transform='translateY('+(-50*(1-ease(p)))+'px) scale('+(1.3-0.3*ease(p))+')';
    glitch(e,t,a);});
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
  // Sparks fly from where the dot lands and fall back.
  SPK.forEach((p)=>{const u=t-T.drop[1];if(u<0||u>0.7){p.e.style.opacity=0;return;}
    const x=d.offsetLeft+d.offsetWidth/2+p.vx*u,y=d.offsetTop+d.offsetHeight-40+p.vy*u+700*u*u;
    p.e.style.left=x+'px';p.e.style.top=y+'px';p.e.style.opacity=1-u/0.7;p.e.style.transform='rotate('+(p.rot+u*600)+'deg)';});
  const sp=t-T.drop[1];
  wrap.style.transform=(sp>0&&sp<0.3)?'translateX('+(9*Math.sin(sp*70)*Math.exp(-sp*14))+'px)':'none';
  const c=$('caret');const last=T.letters.filter((a)=>t>=a).length+(t>=T.q?1:0);
  const nx=$(last<3?'l'+last:'dot');c.style.left=(nx.offsetLeft+6)+'px';
  const onGlobe=t>=T.globe[0]-0.05&&t<T.q;
  c.style.opacity=(!onGlobe&&t>=T.letters[0]-0.3&&t<T.drop[1]&&(last<3||Math.floor(t*4)%2===0))?1:0;
  // X logo pops in turning, the handle slides up with it.
  const xp=k(t,T.xlogo[0],T.xlogo[1]);const hr=$('hrow');
  hr.style.opacity=clamp(xp*3);hr.style.transform='translateY('+(30*(1-ease(xp)))+'px)';
  const hn=Math.round(HANDLE.length*k(t,T.xlogo[0]+0.1,T.xlogo[1]+0.15));
  $('hd').innerHTML=HANDLE.slice(0,hn)+'<span style="opacity:0">'+HANDLE.slice(hn)+'</span>';
  $('xl').style.transform='scale('+(t<T.xlogo[0]?0:back(xp))+') rotate('+(-90*(1-ease(xp)))+'deg)';
  // The slogan is revealed from the right, as Arabic is read.
  const sl=ease(k(t,T.slogan[0],T.slogan[1]));$('sl').style.clipPath='inset(0 0 0 '+(100*(1-sl))+'%)';
  const shp=k(t,T.shine[0],T.shine[1]);$('sh').style.left=(-20+140*shp)+'%';$('sh').style.opacity=(shp>0&&shp<1)?1:0;
  // A slow push in on the finished logo.
  $('stage').style.transform='scale('+(1+0.05*ease(k(t,T.shine[0]-0.3,${DUR})))+')';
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

// S, T and the Q (when it takes the globe's place) each get a beep and a glitch zap.
const KEYS = [...T.letters, T.q];
const HANDLE_TICKS = Array.from({ length: brand.handle.length }, (_, i) => +(T.xlogo[0] + 0.1 + (i + 0.5) * (T.xlogo[1] + 0.05 - T.xlogo[0]) / brand.handle.length).toFixed(3));
// The sound: digital beeps, air while the globe zooms and spins, pings as the lines arrive, a riser,
// a deep drop with sparks when the dot lands, and a little arpeggio on the shine.
const tech = () => [
  `${at(0, 0.32)}*${fall(0, 1600, 300, 8)}*0.06`,
  `${at(0.3, 0.36)}*${sine(2400, 0.3)}*exp(-${tt(0.3)}*60)*0.12`,
  ...KEYS.map((s, i) => `${at(s, s + 0.1)}*${sine([880, 1175, 1568][i], s)}*exp(-${tt(s)}*30)*0.3`),
  ...KEYS.map((s) => `${at(s, s + 0.11)}*(${noise(8)}*0.12+0.1*sgn(sin(2*PI*180*${tt(s)})))*(0.5+0.5*sgn(sin(2*PI*40*${tt(s)})))`),
  `${at(T.globe[0], T.zoom[1])}*${noise(6)}*0.09*sin(PI*${tt(T.globe[0])}/${(T.zoom[1] - T.globe[0]).toFixed(2)})`,
  ...[0, 0.3, 0.6].map((o) => `${at(T.globe[0] + o, T.globe[0] + o + 0.2)}*${sine(1046, T.globe[0] + o)}*exp(-${tt(T.globe[0] + o)}*18)*0.12`),
  `${at(T.spin[0], T.spin[1])}*${noise(7)}*0.12*sin(PI*${tt(T.spin[0])}/${(T.spin[1] - T.spin[0]).toFixed(2)})*(0.6+0.4*sin(2*PI*9*${tt(T.spin[0])}))`,
  ...T.arcs.map((a, i) => { const e = +(a.start + a.dur).toFixed(3); return `${at(e, e + 0.12)}*${sine([1318, 1568, 1760, 2093, 2349, 2637][i % 6], e)}*exp(-${tt(e)}*35)*0.09`; }),
  `${at(T.drop[0], L)}*${noise(1)}*0.25*pow(${tt(T.drop[0])}/${(L - T.drop[0]).toFixed(2)},2)`,
  `${at(L, L + 0.9)}*${fall(L, 42, 160, 9)}*exp(-${tt(L)}*4)*0.95`,
  ...[0.02, 0.09, 0.17, 0.26].map((o, i) => `${at(L + o, L + o + 0.08)}*${sine([3136, 3520, 2794, 3951][i], L + o)}*exp(-${tt(L + o)}*45)*0.07`),
  `${at(T.xlogo[0], T.xlogo[0] + 0.12)}*${sine(2093, T.xlogo[0])}*exp(-${tt(T.xlogo[0])}*25)*0.22`,
  ...HANDLE_TICKS.map((h) => `${at(h, h + 0.025)}*${sine(3000, h)}*exp(-${tt(h)}*150)*0.08`),
  `${at(T.slogan[0], T.slogan[1])}*${noise(2)}*0.04*sin(PI*${tt(T.slogan[0])}/${(T.slogan[1] - T.slogan[0]).toFixed(2)})`,
  ...[0, 0.07, 0.14, 0.21].map((o, i) => `${at(T.shine[0] + o, T.shine[0] + o + 0.3)}*${sine([1568, 2093, 2637, 3136][i], T.shine[0] + o)}*exp(-${tt(T.shine[0] + o)}*14)*0.1`),
];
// STQ's own touches laid over a music file: the letter beeps and glitches, the city pings, the deep drop
// on the dot, the X beep, the handle ticks and the shine notes (no air or noise, which would muddy the music).
const stamp = () => [
  ...KEYS.map((s, i) => `${at(s, s + 0.1)}*${sine([880, 1175, 1568][i], s)}*exp(-${tt(s)}*30)*0.3`),
  ...KEYS.map((s) => `${at(s, s + 0.11)}*(${noise(8)}*0.12+0.1*sgn(sin(2*PI*180*${tt(s)})))*(0.5+0.5*sgn(sin(2*PI*40*${tt(s)})))`),
  ...(BALL ? [] : T.arcs).map((a, i) => { const e = +(a.start + a.dur).toFixed(3); return `${at(e, e + 0.12)}*${sine([1318, 1568, 1760, 2093, 2349, 2637][i % 6], e)}*exp(-${tt(e)}*35)*0.09`; }),
  `${at(L, L + 0.9)}*${fall(L, 42, 160, 9)}*exp(-${tt(L)}*4)*0.95`,
  ...[0.02, 0.09, 0.17, 0.26].map((o, i) => `${at(L + o, L + o + 0.08)}*${sine([3136, 3520, 2794, 3951][i], L + o)}*exp(-${tt(L + o)}*45)*0.07`),
  `${at(T.xlogo[0], T.xlogo[0] + 0.12)}*${sine(2093, T.xlogo[0])}*exp(-${tt(T.xlogo[0])}*25)*0.22`,
  ...HANDLE_TICKS.map((h) => `${at(h, h + 0.025)}*${sine(3000, h)}*exp(-${tt(h)}*150)*0.08`),
  ...[0, 0.07, 0.14, 0.21].map((o, i) => `${at(T.shine[0] + o, T.shine[0] + o + 0.3)}*${sine([1568, 2093, 2637, 3136][i], T.shine[0] + o)}*exp(-${tt(T.shine[0] + o)}*14)*0.1`),
];
// A plucked string (oud, harp, marimba): a few harmonics, the high ones dying first.
const pluck = (f, a, d = 6, v = 0.3) => `${at(a, a + 4 / d)}*(${sine(f, a)}+0.5*${sine(2 * f, a)}*exp(-${tt(a)}*${d * 2})+0.25*${sine(3 * f, a)}*exp(-${tt(a)}*${d * 3}))*exp(-${tt(a)}*${d})*${v}`;
// A brassy chord stab: each note with its first harmonics.
const stab = (fs, a, d = 7, v = 0.12) => fs.map((f) => `${at(a, a + 4 / d)}*(${sine(f, a)}+0.6*${sine(2 * f, a)}+0.35*${sine(3 * f, a)}+0.2*${sine(4 * f, a)})*exp(-${tt(a)}*${d})*${v}`).join('+');
// A short burst of noise (hi-hat, tak, jingle).
const hit = (a, v = 0.2, d = 80, i = 3) => `${at(a, a + 5 / d)}*${noise(i)}*exp(-${tt(a)}*${d})*${v}`;
const kick = (a, v = 0.8, d = 6, f0 = 48, f1 = 170) => `${at(a, a + 5 / d)}*${fall(a, f0, f1, 28)}*exp(-${tt(a)}*${d})*${v}`;
const grid = (a, b, step) => { const r = []; for (let x = a; x < b - 1e-6; x += step) r.push(+x.toFixed(3)); return r; };
const ARRIVE = T.arcs.map((a) => +(a.start + a.dur).toFixed(3));
const SOUNDS = {
  tech,
  // News intro: brass stabs on the letters, a timpani roll while the globe turns, an orchestra hit on the dot.
  news: () => [
    `${at(0, 0.35)}*${noise(0)}*0.1*pow(t/0.35,2)`,
    ...KEYS.map((a, i) => stab([[293.7, 370, 440], [329.6, 415.3, 493.9], [392, 493.9, 587.3]][i], a, 8)),
    ...grid(T.zoom[0], T.spin[1], 0.07).map((a, i, all) => kick(a, 0.12 + 0.35 * i / all.length, 14, 85, 130)),
    ...ARRIVE.filter((_, i) => i % 2 === 0).map((a, i) => pluck([1174.7, 1318.5, 1480, 1760, 1975.5, 2349.3][i % 6], a, 10, 0.08)),
    stab([73.4, 146.8, 220, 293.7, 370], L, 2.2, 0.16), kick(L, 1, 3.5, 40, 120), hit(L, 0.5, 25, 4),
    pluck(1760, T.xlogo[0], 8, 0.12),
    ...[0, 0.08, 0.16, 0.24].map((o, i) => pluck([1174.7, 1480, 1760, 2349.3][i], T.shine[0] + o, 6, 0.08)),
  ],
  // Deep 808 kicks, hi-hats rolling faster while the globe spins, a long 808 and a clap on the dot.
  bass: () => [
    `${at(0, 0.3)}*${fall(0, 200, 1200, 6)}*0.05`,
    ...KEYS.map((a) => kick(a, 0.75, 6) + '+' + hit(a, 0.15, 120, 5)),
    ...grid(T.zoom[0], T.spin[0], 0.12).map((a) => hit(a, 0.1, 140, 6)),
    ...grid(T.spin[0], T.spin[1], 0.06).map((a) => hit(a, 0.12, 160, 6)),
    ...grid(T.morph[0], T.drop[1], 0.03).map((a, i, all) => hit(a, 0.05 + 0.15 * i / all.length, 150, 7)),
    kick(L, 1, 1.8, 38, 150), hit(L, 0.45, 40, 8), hit(L + 0.012, 0.35, 40, 9), hit(L + 0.025, 0.3, 35, 8),
    hit(T.xlogo[0], 0.2, 60, 5),
    ...HANDLE_TICKS.map((h) => hit(h, 0.07, 180, 6)),
    kick(T.slogan[0] + 0.25, 0.4, 7),
  ],
  // Soft: marimba notes, a warm swell under the globe, bells as the lines arrive, a gentle pluck on the dot.
  soft: () => [
    ...KEYS.map((a, i) => pluck([523.3, 659.3, 784][i], a, 7, 0.3)),
    `${at(T.globe[0], T.morph[1])}*(${sine(261.6, T.globe[0])}+${sine(329.6, T.globe[0])}+${sine(392, T.globe[0])})*0.05*sin(PI*${tt(T.globe[0])}/${(T.morph[1] - T.globe[0]).toFixed(2)})`,
    ...ARRIVE.map((a, i) => pluck([1046.5, 1174.7, 1318.5, 1568, 1760][i % 5], a, 9, 0.07)),
    pluck(261.6, L, 3, 0.45), pluck(1046.5, L + 0.05, 4, 0.12), pluck(1568, L + 0.12, 4, 0.08),
    pluck(1318.5, T.xlogo[0], 8, 0.12),
    ...[0, 0.09, 0.18, 0.27].map((o, i) => pluck([1046.5, 1318.5, 1568, 2093][i], T.shine[0] + o, 5, 0.09)),
  ],
  // Arabic: oud notes in maqam hijaz on the letters, a darbuka rhythm while the globe turns, a big doum on the dot.
  arabic: () => [
    hit(0.05, 0.15, 30, 2),
    ...KEYS.map((a, i) => pluck([293.7, 311.1, 370][i], a, 5, 0.4)),
    // Maqsum: doum tak - tak doum - tak - (each step 0.1 s)
    ...[0, 1, 3, 4, 6].map((st, i) => { const a = +(T.zoom[0] + st * 0.1).toFixed(3); return [0, 4].includes(st) ? kick(a, 0.45, 9, 80, 140) : hit(a, 0.22, 70, 3) + '+' + `${at(a, a + 0.05)}*${sine(420, a)}*exp(-${tt(a)}*70)*0.15`; }),
    ...[0, 1, 3, 4, 6].map((st) => { const a = +(T.spin[0] + st * 0.085).toFixed(3); return [0, 4].includes(st) ? kick(a, 0.5, 9, 80, 140) : hit(a, 0.25, 70, 3) + '+' + `${at(a, a + 0.05)}*${sine(420, a)}*exp(-${tt(a)}*70)*0.15`; }),
    ...ARRIVE.filter((_, i) => i % 3 === 0).map((a) => hit(a, 0.08, 50, 5)),
    kick(L, 1, 3, 55, 130), pluck(146.8, L, 2.5, 0.35), pluck(220, L + 0.02, 3, 0.2),
    hit(T.xlogo[0], 0.22, 70, 3),
    ...[0, 0.12, 0.24, 0.36].map((o, i) => pluck([587.3, 466.2, 440, 370][i], T.slogan[0] + o, 5, 0.18)),
  ],
  // Sci-fi: laser zaps on the letters, a rising sweep while zooming out, a wobble while spinning, a sub drop.
  scifi: () => [
    `${at(0, 0.35)}*${fall(0, 2000, 200, 9)}*0.06`,
    ...KEYS.map((a) => `${at(a, a + 0.2)}*${fall(a, 300, 2600, 22)}*exp(-${tt(a)}*14)*0.22`),
    `${at(T.zoom[0], T.zoom[1])}*sin(2*PI*(120*${tt(T.zoom[0])}+500*pow(${tt(T.zoom[0])},2)))*0.08*sin(PI*${tt(T.zoom[0])}/${(T.zoom[1] - T.zoom[0]).toFixed(2)})`,
    `${at(T.spin[0], T.spin[1])}*${sine(70, T.spin[0])}*(0.5+0.5*sin(2*PI*10*${tt(T.spin[0])}))*0.3*sin(PI*${tt(T.spin[0])}/${(T.spin[1] - T.spin[0]).toFixed(2)})`,
    ...ARRIVE.map((a, i) => `${at(a, a + 0.06)}*${sine([2400, 3000, 2700, 3300][i % 4], a)}*exp(-${tt(a)}*60)*0.07`),
    `${at(T.drop[0] - 0.2, L)}*sin(2*PI*(300*${tt(T.drop[0] - 0.2)}+1500*pow(${tt(T.drop[0] - 0.2)},2)))*0.06`,
    `${at(L, L + 1.4)}*${fall(L, 30, 220, 5)}*exp(-${tt(L)}*2.4)*0.95`, hit(L, 0.3, 12, 4),
    `${at(T.xlogo[0], T.xlogo[0] + 0.25)}*${fall(T.xlogo[0], 600, 2400, 18)}*exp(-${tt(T.xlogo[0])}*12)*0.15`,
    ...[0, 0.06, 0.12, 0.18, 0.24].map((o, i) => `${at(T.shine[0] + o, T.shine[0] + o + 0.2)}*${sine([3136, 3520, 3951, 4186, 4699][i], T.shine[0] + o)}*exp(-${tt(T.shine[0] + o)}*20)*0.06`),
  ],
};
const ECHO = { news: 'aecho=0.8:0.6:70|140:0.3|0.2,', soft: 'aecho=0.8:0.5:90:0.25,', arabic: 'aecho=0.8:0.5:60:0.25,', bass: '', tech: '', scifi: 'aecho=0.8:0.5:110:0.2,' };
// --- Saudi sounds ---
// Tabl (the big ardah drum) and tar (frame drum).
const tabl = (a, v = 0.9) => `${kick(a, v, 4.5, 52, 115)}+${hit(a, v * 0.22, 45, 2)}`;
const tar = (a, v = 0.5) => `${kick(a, v, 13, 150, 230)}+${hit(a, v * 0.4, 60, 3)}`;
// A hand clap: three quick bursts.
const clap = (a, v = 0.35) => [0, 0.009, 0.018].map((o, i) => hit(+(a + o).toFixed(3), v * (1 - i * 0.2), 70, 4 + i)).join('+');
// Two swords touching: a metal ring with a sharp start.
const sword = (a, v = 0.16) => `${at(a, a + 1.6)}*(${[[1180, 2.2], [2970, 3], [4430, 4], [6120, 6], [1795, 2.6]].map(([f, d]) => `${sine(f, a)}*exp(-${tt(a)}*${d})`).join('+')})*${v}+${hit(a, 0.4, 90, 9)}`;
// A sword swung through the air.
const swish = (a, b) => `${at(a, b)}*${noise(5)}*0.18*pow(sin(PI*${tt(a)}/${(b - a).toFixed(2)}),3)`;
// The rababa, the Bedouin bowed string: slow bow attack, a little vibrato, rich harmonics.
const bow = (f, a, b, v = 0.1) => `${at(a, b)}*(${[1, 2, 3, 4, 5].map((h) => `sin(2*PI*${f * h}*${tt(a)}+${(0.33 * h).toFixed(2)}*sin(2*PI*5.5*${tt(a)}))/${h}`).join('+')})*(1-exp(-${tt(a)}*18))*min(1,(${b}-t)*12)*${v}`;
Object.assign(SOUNDS, {
  // Najdi ardah: tar on the letters, the heavy tabl rhythm while the globe turns, a sword swish and clash on the dot.
  ardah: () => [
    tabl(0.02, 0.6),
    ...KEYS.map((a) => tar(a, 0.55)),
    // dum - dum tak dum - tak tak, slow and heavy, twice
    ...[[0, 'D'], [2, 'D'], [3, 'T'], [4, 'D'], [6, 'T'], [7, 'T']].flatMap(([st, w]) => [T.zoom[0] - 0.2, T.spin[0] + 0.05].map((b) => { const a = +(b + st * 0.1).toFixed(3); return w === 'D' ? tabl(a, 0.75) : tar(a, 0.45); })),
    swish(T.drop[0] - 0.05, L), tabl(L, 1), sword(L + 0.01),
    tar(T.xlogo[0], 0.45), tabl(T.slogan[0] + 0.25, 0.7), tar(T.slogan[0] + 0.45, 0.4), tabl(T.shine[0] + 0.1, 0.8),
  ],
  // Samri: claps on the letters and the tar beating while the globe turns, a big tar and claps on the dot.
  samri: () => [
    ...KEYS.map((a) => clap(a, 0.4)),
    ...grid(T.zoom[0], T.morph[1], 0.12).map((a, i) => (i % 4 === 0 ? tabl(a, 0.55) : i % 2 ? clap(a, 0.28) : tar(a, 0.4))),
    tabl(L, 1), clap(L + 0.02, 0.45), clap(T.bounce, 0.3),
    clap(T.xlogo[0], 0.35), ...HANDLE_TICKS.filter((_, i) => i % 3 === 0).map((h) => tar(h, 0.2)),
    tar(T.slogan[0] + 0.2, 0.45), clap(T.slogan[0] + 0.4, 0.35), tabl(T.shine[0] + 0.1, 0.7), clap(T.shine[0] + 0.1, 0.4),
  ],
  // Rababa: short bowed notes on the letters, a Najdi phrase (maqam bayati) while the globe turns, the tabl on the dot.
  rababa: () => [
    ...KEYS.map((a, i) => bow([293.7, 349.2, 392][i], a, a + 0.18, 0.09)),
    bow(392, T.globe[0], T.globe[0] + 0.32), bow(349.2, T.globe[0] + 0.32, T.globe[0] + 0.62), bow(320.2, T.globe[0] + 0.62, T.spin[0] + 0.05),
    bow(293.7, T.spin[0] + 0.05, T.morph[1], 0.11), tar(T.spin[0] + 0.05, 0.35),
    tabl(L, 1), bow(146.8, L, L + 1.1, 0.08),
    tar(T.xlogo[0], 0.35), bow(440, T.slogan[0], T.slogan[0] + 0.25, 0.07), bow(392, T.slogan[0] + 0.25, T.slogan[1] + 0.2, 0.07),
    tabl(T.shine[0] + 0.2, 0.6),
  ],
});
Object.assign(ECHO, { ardah: 'aecho=0.8:0.6:80|160:0.3|0.2,', samri: 'aecho=0.8:0.5:60:0.25,', rababa: 'aecho=0.8:0.6:90:0.3,' });
// Music from a file in assets/ (already cut to the ending's length and levelled)
const FILE_SOUNDS = { sama: 'outro-sama.m4a', fc: 'outro-fc.m4a' };
const pick = (s) => (SOUNDS[s] || FILE_SOUNDS[s] ? s : 'tech');
const soundExpr = (name) => SOUNDS[name]().join('+').replace(/,/g, '\\,');
const stampExpr = () => stamp().join('+').replace(/,/g, '\\,');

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

function mux(dir, out, sound) {
  const tmp = out + '.tmp.mp4';
  const frames = ['-framerate', String(FPS), '-i', path.join(dir, 'f%03d.jpg')];
  const audio = FILE_SOUNDS[sound]
    // The music file (cut so its beats land on the letters, the Q and the dot) with STQ's touches over it.
    ? ['-i', path.join(__dirname, '..', 'assets', FILE_SOUNDS[sound]), '-f', 'lavfi', '-i', `aevalsrc=${stampExpr()}:s=44100:d=${DUR}`,
      '-filter_complex', `[1:a]aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${DUR},volume=0.8[m];` +
        `[2:a]aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.7[s];` +
        `[m][s]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5,aresample=44100,alimiter=limit=0.9[a]`,
      '-map', '0:v', '-map', '[a]']
    : ['-f', 'lavfi', '-i', `aevalsrc=${soundExpr(sound)}:s=44100:d=${DUR}`,
      '-map', '0:v', '-map', '1:a', '-af', `${ECHO[sound]}lowpass=f=12000,loudnorm=I=-16:TP=-1.5,aresample=44100,alimiter=limit=0.9`];
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', ...frames, ...audio,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', String(DUR), '-movflags', '+faststart', tmp]);
  fs.renameSync(tmp, out);
}

let making = null;
async function outroFile(sound = config.outroSound) {
  sound = pick(sound);
  const out = file(sound);
  if (fs.existsSync(out)) return out;
  if (making) return making;
  making = (async () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'outro-'));
    try {
      await renderFrames(dir);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      mux(dir, out, sound);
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

module.exports = { addOutro, outroFile, SOUNDS: Object.keys(SOUNDS) };

// node src/outro.js           -> makes the ending with the sound in config ("outroSound", default tech)
// node src/outro.js <file>    -> also copies it to <file> to watch
// node src/outro.js all <dir> -> one preview per sound in <dir>
if (require.main === module) {
  (async () => {
    if (process.argv[2] === 'all') {
      const outDir = process.argv[3] || path.join(ROOT, 'output');
      fs.mkdirSync(outDir, { recursive: true });
      const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'outro-'));
      await renderFrames(dir);
      for (const s of Object.keys(SOUNDS)) { const f = path.join(outDir, `outro-${s}.mp4`); mux(dir, f, s); console.log(f); }
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    const f = await outroFile();
    if (process.argv[2]) fs.copyFileSync(f, process.argv[2]);
    console.log(process.argv[2] || f);
  })().catch((e) => { console.error(e); process.exit(1); });
}
