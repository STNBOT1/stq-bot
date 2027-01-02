// Najdi-heritage news card: PNG (fast) and 8-second MP4 with map zoom.
const fs = require('fs');

// Names under portraits (the owner's choice): the full name, never cut with "...", smaller or on two lines
// when long; a Saudi royal always with "الأمير" (the King with "الملك").
const ROYALS = /^(محمد بن سلمان|خالد بن سلمان|فيصل بن فرحان|عبد ?العزيز بن سلمان|عبد ?العزيز بن سعود|بدر بن عبد ?الله|عبد ?الله بن بندر|تركي بن محمد|عبد ?العزيز بن طلال|سعود بن نايف|فيصل بن سلمان|فيصل بن بندر)/;
// Oil and market prices (the owner's choice): a big green arrow up when the price rose, red down when it fell,
// with the figure when the story gives one.
function trendHtml(it) {
  if (it.trend !== 'up' && it.trend !== 'down') return '';
  const up = it.trend === 'up';
  const col = up ? '#1f9d55' : '#d0342c';
  const arrow = up ? 'M24 4 L44 28 H32 V44 H16 V28 H4 Z' : 'M24 44 L44 20 H32 V4 H16 V20 H4 Z';
  return `<div style="position:absolute;left:60px;top:128px;z-index:6;display:flex;align-items:center;gap:12px;background:rgba(255,255,255,.94);border:4px solid ${col};border-radius:14px;padding:8px 18px 8px 12px;box-shadow:0 8px 22px rgba(0,0,0,.35)"><svg width="64" height="64" viewBox="0 0 48 48"><path d="${arrow}" fill="${col}"/></svg>${it.trendText ? `<div style="font-size:40px;font-weight:900;color:${col};direction:ltr">${esc(it.trendText)}</div>` : ''}</div>`;
}
function capName(n) {
  n = String(n || '').trim();
  if (/^سلمان بن عبد ?العزيز/.test(n)) return 'الملك ' + n;
  return ROYALS.test(n) ? 'الأمير ' + n : n;
}
function capSize(n) {
  const L = n.length;
  return L <= 12 ? '' : ` style="font-size:${L <= 18 ? 25 : L <= 24 ? 21 : L <= 36 ? 19 : 17}px"`;
}
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ffmpeg = require('ffmpeg-static');

const ROOT = path.join(__dirname, '..');
const NM = path.join(ROOT, 'node_modules');
const FONT = path.join(ROOT, 'assets', 'Cairo.ttf');
const url = (p) => pathToFileURL(p).href;
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const config = require('./config');
const HANDLE = config.brand.handle;
// The news account's right band (the owner's choice, Jan 2027): the slogan, big, then the X logo and handle.
// The news band by kind of story (the owner's choice, Jan 2027): its colour and a big icon say what the story is
// about before a word is read; urgent news turns the whole band red with "عاجل" in big letters.
const KIND_BG = { military: '#6e1a1a', politics: '#1c2b4a', economy: '#1d5a3c', sea: '#10465c', sport: '#4a2377', viral: '#a4501a', other: '#3b2a1e' };
const KIND_ICON = (k, bg) => ({
  military: '<path fill="#fff" d="M12 1.5l1.6 6.3 7.4 4.3v2.2l-7.4-2.2-.5 5.3 2.6 2v1.6L12 19.9l-3.7 1.1v-1.6l2.6-2-.5-5.3L3 14.3v-2.2l7.4-4.3z"/>',
  politics: '<path fill="#fff" d="M12 2 2 7v2h20V7zM4 10h2.4v8H4zm4.5 0h2.4v8H8.5zm4.6 0h2.4v8h-2.4zm4.5 0H20v8h-2.4zM2 19h20v3H2z"/>',
  economy: `<rect x="5.5" y="2.5" width="13" height="19" rx="2.2" fill="#fff"/><rect x="5.5" y="7.6" width="13" height="1.7" fill="${bg}"/><rect x="5.5" y="15" width="13" height="1.7" fill="${bg}"/><path fill="${bg}" d="M12 10.3c-1.1 1.5-1.7 2.4-1.7 3.1a1.7 1.7 0 0 0 3.4 0c0-.7-.6-1.6-1.7-3.1z"/>`,
  sea: '<path fill="#fff" d="M2 15.5h20l-3 5H5zm3.2-1 1-5h11.6l1 5zM9 8.5V4.5h6v4z"/>',
  sport: '<circle cx="12" cy="12" r="9.5" fill="#fff"/><path fill="#333" d="M12 7.2l3.3 2.4-1.3 3.9h-4l-1.3-3.9zM12 2.6v3.1M21 9.4l-2.9 1M18 19.6l-1.9-2.5M6 19.6l1.9-2.5M3 9.4l2.9 1" stroke="#333" stroke-width="1.3"/>',
  viral: '<path fill="#fff" d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12z"/><circle cx="12" cy="12" r="4.3" fill="${bg}"/><circle cx="12" cy="12" r="2" fill="#fff"/>',
  other: '<circle cx="12" cy="12" r="9.2" fill="none" stroke="#fff" stroke-width="2"/><path fill="none" stroke="#fff" stroke-width="1.7" d="M3 12h18M12 2.8c3 3.3 3 15.1 0 18.4M12 2.8c-3 3.3-3 15.1 0 18.4"/>',
}[k] || '');
const riyadhTime = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const SLOGAN = config.brand.slogan === undefined ? 'ما نجنبك شي.' : config.brand.slogan;
const P = { bg: '#ecdcc3', ink: '#3b2a1e', acc: '#b3261e', sub: '#6e5844', c1: (config.brand && config.brand.c1) || '#9a3324', c4: '#c8a06a', sea: '#b8c3bd', land: '#cbb28c' };
P.q = config.brand.accent || P.acc; // the Q of the logo: red for @STQ_sa, green for the football account
P.qLight = config.brand.accentLight || '#ff6b5e';

// The football account (brand.theme "pitch"): the split logo (STQ. over FC and a ball, like its avatar)
// and faint pitch lines behind the card. The news account keeps its own look.
const PITCH = config.brand.theme === 'pitch';
const SERIF = path.join(ROOT, 'assets', 'DejaVuSerif-Bold.ttf');
// A classic black-and-white football (assets/ball-icon.png) next to FC.
const LOGO_CSS = !PITCH ? '' : `@font-face{font-family:STQSerif;src:url(${url(SERIF)});font-weight:700}
.fcl{display:inline-flex;flex-direction:column;border:.09em solid ${P.ink};background:${P.bg};color:${P.ink};font-family:STQSerif,serif;font-weight:700;line-height:1;direction:ltr;text-shadow:none;box-shadow:none;vertical-align:middle}
.fcl .t{padding:.08em .2em .02em;text-align:center;letter-spacing:-.02em}.fcl .t span{color:${P.q}}
.fcl .b{background:${P.q};color:${P.bg};border-top:.09em solid ${P.ink};display:flex;justify-content:center;align-items:center;gap:.16em;font-size:.6em;padding:.1em 0 .12em}
.fcl .ball{width:.82em;height:.82em}
.fcl .t span.tex{background:#f1e7d6 url(${url(path.join(ROOT, 'assets', 'ball-tex.png'))}) 50% 62%/.8em no-repeat;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:.022em ${P.ink}}`;
// The logo at a given size (px of "STQ."); cls/style are for the news box.
const logoHtml = (px, cls = 'box', style = '') => PITCH
  ? `<div class="fcl" style="font-size:${px}px"><div class="t">ST${px >= 60 ? `<span class="tex">Q</span><span>.</span>` : '<span>Q.</span>'}</div><div class="b">FC<img class="ball" src="${url(path.join(ROOT, 'assets', 'ball-icon.png'))}"></div></div>`
  : `<div class="${cls}"${style ? ` style="${style}"` : ''}>ST<span style="color:${P.q}">Q.</span></div>`;
// Pitch lines, centred in the part of the card that is not covered by the side band.
const pitchSvg = (w, h) => {
  const m = 40, cx = w / 2, cy = h / 2, pw = 160, ph = 380, gw = 56, gh = 170;
  const st = `fill="none" stroke="${P.ink}" stroke-width="4"`;
  return `<svg width="${w}" height="${h}" style="position:absolute;left:0;top:0;opacity:.1">
<rect x="${m}" y="${m}" width="${w - 2 * m}" height="${h - 2 * m}" ${st}/><line x1="${cx}" y1="${m}" x2="${cx}" y2="${h - m}" ${st}/>
<circle cx="${cx}" cy="${cy}" r="92" ${st}/><circle cx="${cx}" cy="${cy}" r="7" fill="${P.ink}"/>
<rect x="${m}" y="${cy - ph / 2}" width="${pw}" height="${ph}" ${st}/><rect x="${w - m - pw}" y="${cy - ph / 2}" width="${pw}" height="${ph}" ${st}/>
<rect x="${m}" y="${cy - gh / 2}" width="${gw}" height="${gh}" ${st}/><rect x="${w - m - gw}" y="${cy - gh / 2}" width="${gw}" height="${gh}" ${st}/>
<circle cx="${m + 110}" cy="${cy}" r="6" fill="${P.ink}"/><circle cx="${w - m - 110}" cy="${cy}" r="6" fill="${P.ink}"/>
<path d="M${m + pw} ${cy - 70} A92 92 0 0 1 ${m + pw} ${cy + 70}" ${st}/><path d="M${w - m - pw} ${cy - 70} A92 92 0 0 0 ${w - m - pw} ${cy + 70}" ${st}/>
<path d="M${m} ${m + 22} A22 22 0 0 0 ${m + 22} ${m}" ${st}/><path d="M${w - m - 22} ${m} A22 22 0 0 0 ${w - m} ${m + 22}" ${st}/>
<path d="M${m} ${h - m - 22} A22 22 0 0 1 ${m + 22} ${h - m}" ${st}/><path d="M${w - m - 22} ${h - m} A22 22 0 0 1 ${w - m} ${h - m - 22}" ${st}/></svg>`;
};

let TOPO_JSON = null;
const topo = () => TOPO_JSON || (TOPO_JSON = fs.readFileSync(path.join(NM, 'world-atlas', 'countries-50m.json'), 'utf8'));
const countries = require('i18n-iso-countries');

let browser = null;
async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    // --disable-dev-shm-usage: small servers have a tiny /dev/shm, which crashes Chromium on big pages.
    const opts = { args: ['--disable-dev-shm-usage', '--disable-gpu'] };
    if (process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
    browser = await chromium.launch(opts);
    browser.on('disconnected', () => { browser = null; });
  }
  return browser;
}

// If Chromium died mid-render, start a fresh one and try once more.
const retryOnCrash = (fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (e) {
    if (!/closed|crash|Target|disconnected/i.test(String(e && e.message))) throw e;
    console.warn('[render] browser crashed, restarting:', e.message);
    try { if (browser) await browser.close(); } catch {}
    browser = null;
    return fn(...args);
  }
};

function buildHtml(it) {
  const iso = (it.iso || '').toLowerCase();
  const num = iso ? countries.alpha2ToNumeric(iso.toUpperCase()) : null;
  const flagF = path.join(NM, 'flag-icons', 'flags', '4x3', iso + '.svg');
  const hasFlag = !!iso && fs.existsSync(flagF);
  const med = it.mediaFile && fs.existsSync(it.mediaFile) ? it.mediaFile : null; // photo or video poster
  const iso2 = (it.iso2 || '').toLowerCase();
  const flag2F = path.join(NM, 'flag-icons', 'flags', '4x3', iso2 + '.svg');
  const hasFlag2 = !!iso2 && iso2 !== iso && fs.existsSync(flag2F);
  // "image": the thing the story is about (a logo, a railway, a passport...), shown like a person's photo.
  const ppl = !med && (it.visual === 'people' || it.visual === 'image') ? (it.peopleImgs || []).filter((x) => x.file && fs.existsSync(x.file)).slice(0, 2) : [];
  // A map needs a country, or (for the sea, an ocean, a strait) just the coordinates of the spot.
  const atSea = !num && it.lat != null && it.lon != null;
  const vis = !config.noMap && (!!num || atSea) && !med && !ppl.length && (it.visual || 'map') === 'map';
  const flagBox = !med && !ppl.length && !vis && hasFlag;
  const box = vis || ppl.length > 0 || flagBox; // something drawn on the left
  const u = !!it.urgent;
  const KIND = KIND_BG[it.kind] ? it.kind : 'other';
  const BANDBG = u ? '#c0241b' : KIND_BG[KIND];
  const PH = { call: '<svg width="44" height="44" viewBox="0 0 24 24"><path fill="' + P.bg + '" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z"/></svg>',
    meeting: '<svg width="44" height="44" viewBox="0 0 24 24"><path fill="none" stroke="' + P.bg + '" stroke-width="2.4" stroke-linecap="round" d="M4 9h13l-3-3M20 15H7l3 3"/></svg>' };
  const wide = it.visual === 'image' && ppl.length === 1 && !ppl[0].logo; // a photo of a thing: landscape
  // The owner's choice: our handle, see-through, on every picture and map (not on logos).
  // Design picked in config "watermark": center | bug | pill.
  const WST = config.watermark || 'center';
  const BOX = PITCH ? `<span class="wbox fc">${logoHtml(WST === 'pill' ? 14 : 20)}</span>` : `<span class="wbox">ST<b>Q.</b></span>`;
  // The X logo before the handle (the owner's choice): "STQ. 𝕏 @STQ_sa", small and in one line.
  const XL = '<svg class="wx" viewBox="0 0 24 24"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  const WM = WST === 'center' ? `<div class="wm">${HANDLE}</div>`
    : `<div class="wm w${WST}">${BOX}${WST === 'bug' ? XL : ''}<span>${HANDLE}</span></div>`;
  const WMAP = WST === 'center' ? `<div class="wm wmap">${HANDLE}</div>` : WM;
  // The football account's picture posts (the owner's choice): the photo fills the whole picture, no small framed box.
  // A tall photo (a portrait) shows whole over a blurred, darkened copy of itself; a wide one fills edge to edge.
  // The news account too, when config "fullPhoto" is on (the owner's choice, Jan 2027: a big face stops the scroll).
  const full = (PITCH || config.fullPhoto) && it.layout === 'visual' && ppl.length && !ppl.some((x) => x.logo);
  const fullHtml = !full ? '' : `<div class="pf">${ppl.map((x) => `<figure><img class="bg" src="${url(x.file)}"><img class="fg" src="${url(x.file)}" onload="if(this.naturalHeight>this.naturalWidth*.9)this.parentNode.classList.add('tall')">${WM}${x.name ? `<figcaption>${esc(capName(x.name))}</figcaption>` : ''}</figure>`).join('')}</div>`;
  const peopleHtml = full ? fullHtml : !ppl.length ? '' : `<div class="ppl n${ppl.length}${wide ? ' wide' : ''}">${ppl.map((x) => `<figure><img src="${url(x.file)}"${x.logo ? ` style="object-fit:contain;background:${P.bg}"` : ""}>${x.logo ? "" : WM}<figcaption${capSize(capName(x.name))}>${esc(capName(x.name))}</figcaption></figure>`).join('')}${ppl.length === 2 && PH[it.link] ? `<div class="lnk">${PH[it.link]}</div>` : ''}</div>`;
  const hasPin = vis && it.lat != null && it.lon != null;
  const sadu = (w, h, id) => `<svg width="${w}" height="${h}"><defs><pattern id="${id}" width="46" height="46" patternUnits="userSpaceOnUse"><rect width="46" height="46" fill="${P.ink}"/><rect width="46" height="5" fill="${P.c4}"/><rect y="41" width="46" height="5" fill="${P.c4}"/><path d="M0 41 L11.5 23 L23 41Z M23 5 L34.5 23 L46 5Z" fill="${P.c1}"/><path d="M23 12 L30 23 L23 34 L16 23Z" fill="${P.bg}"/><path d="M23 18 L26 23 L23 28 L20 23Z" fill="${P.c1}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#${id})"/></svg>`;
  const najdi = (w) => `<svg width="${w}" height="26"><defs><pattern id="nj" width="36" height="26" patternUnits="userSpaceOnUse"><path d="M0 26 L18 4 L36 26Z" fill="${P.ink}" opacity=".85"/><rect x="15" y="14" width="6" height="7" fill="${P.bg}"/></pattern></defs><rect width="${w}" height="26" fill="url(#nj)"/></svg>`;
  // layout "visual": no words in the picture (they are all in the post text); the map, flag, photos or logo
  // fill the picture, with our side band (logo, ${HANDLE}, عاجل/خبر) on the right, like the clips.
  const V = it.layout === 'visual';
  const MW = V ? 1144 : 400, MH = V ? 720 : 400;
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<script src="${url(path.join(NM, 'd3-array', 'dist', 'd3-array.min.js'))}"></script>
<script src="${url(path.join(NM, 'd3-geo', 'dist', 'd3-geo.min.js'))}"></script>
<script src="${url(path.join(NM, 'topojson-client', 'dist', 'topojson-client.min.js'))}"></script>
<style>@font-face{font-family:Cairo;src:url(${url(FONT)});font-weight:200 1000}
${LOGO_CSS}
.wbox.fc{border:none;padding:0}
body{margin:0;font-family:Cairo}.c{--p:1;--b:1;--pin:1;width:1280px;height:720px;position:relative;overflow:hidden;direction:rtl;background:${P.bg};color:${P.ink}}
.pat{position:absolute;inset:-200px;display:flex;flex-wrap:wrap;gap:60px 110px;transform:rotate(-20deg);direction:ltr;align-content:flex-start}.pat span{font-weight:900;font-size:34px;color:${P.ink};opacity:.035;line-height:1}
.side{position:absolute;left:22px;top:50%;transform:translateY(-50%) rotate(-90deg);transform-origin:left center;font-size:18px;font-weight:700;letter-spacing:8px;color:${P.sub};opacity:.7;direction:ltr;white-space:nowrap;margin-left:10px}
.tag{position:absolute;top:84px;right:80px;padding:2px 26px;font-size:38px;font-weight:800;color:${P.bg};background:${u ? P.acc : P.ink};opacity:${u ? 'var(--b)' : 'var(--p)'};box-shadow:${u ? '0 0 calc(var(--b)*28px) rgba(179,38,30,.8)' : 'none'}}
.place{position:absolute;top:90px;right:250px;font-size:36px;font-weight:700;opacity:var(--p)}
.rule{position:absolute;top:164px;right:80px;left:80px;height:3px;background:${P.ink};transform-origin:right;transform:scaleX(var(--p))}
h1{margin:0;font-size:${med ? 46 : box ? 58 : 66}px;line-height:1.3;font-weight:900;opacity:var(--p);transform:translateY(calc((1 - var(--p))*30px))}
p{margin:18px 0 0;font-size:${med ? 30 : 38}px;line-height:1.45;font-weight:700;color:#4d3a2a;opacity:calc(var(--p)*1.4 - .4)}
.txt{position:absolute;top:190px;right:80px;left:${med ? 760 : box ? 540 : 80}px}
.ppl{position:absolute;left:80px;top:186px;width:400px;height:400px;direction:ltr;opacity:var(--p);transform:translateX(calc((var(--p) - 1)*60px))}
.ppl figure{position:absolute;top:0;margin:0;border:4px solid ${P.ink};background:${P.sea};overflow:hidden}
.ppl.n1 figure{left:0;width:392px;height:356px}.ppl.n2 figure{width:188px;height:356px}.ppl.n2 figure:first-child{right:0}.ppl.n2 figure:nth-child(2){left:0}
.ppl img{width:100%;height:100%;object-fit:cover;object-position:50% 18%;display:block}
.wm{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-14deg);font-size:46px;font-weight:900;color:#fff;opacity:.38;text-shadow:0 2px 6px rgba(0,0,0,.55);direction:ltr;white-space:nowrap;pointer-events:none;z-index:3;letter-spacing:1px}
.wm.wmap{left:auto;top:auto;right:auto;left:36px;bottom:30px;transform:none;font-size:40px;opacity:.45}
.wbox{display:inline-block;border:3px solid currentColor;padding:0 6px 2px;font-weight:900;line-height:.95;margin-right:10px}.wbox b{color:${P.acc}}
.wm.wbug{left:16px;top:auto;bottom:16px;transform:none;opacity:.85;font-size:19px;letter-spacing:0;display:flex;align-items:center;text-shadow:0 1px 4px rgba(0,0,0,.7)}.wm.wbug .wbox{font-size:18px;border-width:2px;padding:0 4px 1px;margin-right:8px}.wm.wbug .wbox b{color:${P.qLight}}
.wm .wx{width:.95em;height:.95em;margin-right:5px;filter:drop-shadow(0 1px 3px rgba(0,0,0,.7))}
.wm.wpill{left:16px;top:16px;bottom:auto;transform:none;opacity:.9;font-size:20px;display:flex;align-items:center;color:${P.ink};text-shadow:none;background:rgba(236,220,195,.82);padding:5px 14px 5px 8px;border-radius:999px;box-shadow:0 3px 10px rgba(0,0,0,.25)}.wm.wpill .wbox{font-size:18px;border-width:2px}
.ppl figure .wm.wbug{bottom:auto;top:10px}
.ppl figcaption{position:absolute;left:0;right:0;bottom:0;background:${P.ink};color:${P.bg};font-size:32px;font-weight:900;text-align:center;padding:4px 6px 6px;direction:rtl;line-height:1.2;white-space:normal;overflow-wrap:anywhere}
.ppl .lnk{position:absolute;left:50%;top:150px;transform:translateX(-50%);width:68px;height:68px;border-radius:50%;background:${P.acc};border:4px solid ${P.bg};display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.3)}
.ppl .cr{position:absolute;left:0;right:0;top:368px;font-size:12px;line-height:1.2;color:${P.sub};opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.flagbox{position:absolute;left:80px;top:226px;width:400px;height:300px;border:4px solid ${P.ink};overflow:hidden;opacity:var(--p);transform:translateX(calc((var(--p) - 1)*60px))}.flagbox img{width:100%;height:100%;object-fit:cover;display:block}
.pf{position:absolute;left:0;top:0;width:${MW}px;height:720px;display:flex;direction:ltr;z-index:1}
.pf figure{position:relative;flex:1;margin:0;overflow:hidden;background:#111}.pf figure+figure{border-left:6px solid ${P.bg}}
.pf .bg{position:absolute;left:-40px;top:-40px;width:calc(100% + 80px);height:calc(100% + 80px);object-fit:cover;filter:blur(26px) brightness(.5)}
.pf .fg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 30%}.pf figure.tall .fg{object-fit:contain;object-position:50% 100%}
.pf figcaption{position:absolute;right:22px;bottom:22px;background:${P.ink};color:${P.bg};font-size:34px;font-weight:900;padding:2px 20px 8px;direction:rtl;white-space:nowrap;z-index:4}
.ppl.wide figure{width:392px;height:290px;top:30px}.ppl.wide img{object-position:50% 50%}
.flags2{position:absolute;left:80px;top:250px;width:400px;display:flex;gap:20px;direction:ltr;opacity:var(--p)}.flags2 img{width:190px;height:142px;object-fit:cover;border:4px solid ${P.ink}}
.badges{position:absolute;left:28px;bottom:28px;display:flex;gap:14px;direction:ltr;z-index:4}.badges img{width:132px;height:99px;object-fit:cover;border:4px solid ${P.bg};box-shadow:0 6px 16px rgba(0,0,0,.35)}
.media{position:absolute;left:80px;top:186px;width:640px;height:360px;border:4px solid ${P.ink};background:#000;overflow:hidden;opacity:var(--p)}.media img{width:100%;height:100%;object-fit:contain;display:block}
.mapbox{position:absolute;left:80px;top:186px;width:${MW}px;height:${MH}px;border:4px solid ${P.ink};background:${P.sea};overflow:hidden;opacity:var(--p);transform:translateX(calc((var(--p) - 1)*60px));direction:ltr}
.flag{position:absolute;left:10px;bottom:10px;width:92px;border:3px solid ${P.bg};box-shadow:0 4px 10px rgba(0,0,0,.25)}
.pin{position:absolute;opacity:var(--pin);transform:translate(-50%,-100%) translateY(calc((1 - var(--pin))*-40px))}
.ring{position:absolute;width:20px;height:20px;border-radius:50%;border:3px solid ${P.acc};transform:translate(-50%,-50%) scale(var(--r,1));opacity:calc(var(--pin)*(1.6 - var(--r,1)*.5))}
.lbl{position:absolute;transform:translate(-50%,8px);background:${P.bg};color:${P.ink};border:3px solid ${P.acc};font-weight:900;font-size:32px;padding:0 14px;white-space:nowrap;opacity:var(--pin)}
.brand{position:absolute;bottom:72px;right:80px;display:flex;align-items:center;gap:16px;direction:ltr;flex-direction:row-reverse}.box{border:5px solid ${P.ink};padding:2px 12px 6px;font-size:50px;font-weight:900;line-height:.85}.h{font-size:32px;font-weight:800}
.date{position:absolute;bottom:76px;left:${box ? 520 : 80}px;font-size:32px;font-weight:700}.top{position:absolute;top:0;left:0;right:0;line-height:0}.bot{position:absolute;bottom:0;left:0;right:0;line-height:0}
.frame{position:absolute;inset:0;border:8px solid ${P.acc};z-index:6;pointer-events:none}${V ? `
.top,.bot,.tag,.place,.rule,.txt,.brand,.date,.side,.lbl,.flag{display:none!important}
.mapbox{left:0;top:0;width:${MW}px;height:${MH}px;border:none}
.flagbox{left:262px;top:120px;width:620px;height:465px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.ppl{left:372px;top:92px;transform:scale(1.52);transform-origin:center top}
.ppl figure .wm.wbug{font-size:12px;left:10px;bottom:auto;top:10px}.ppl figure .wm.wbug .wbox{font-size:11px;border-width:1.5px;margin-right:5px}.ppl figcaption{font-size:26px}
.ppl.n2 figure .wm.wbug{font-size:10px}.ppl.n2 figure .wm.wbug .wbox{font-size:9px}
.badges img{width:100px;height:75px}
.ppl.wide{left:52px;top:100px;width:1040px;height:590px;transform:none}.ppl.wide figure{width:1032px;height:582px;top:0;box-shadow:0 10px 30px rgba(0,0,0,.25)}.ppl.wide figcaption{font-size:38px}.ppl.wide figure .wm.wbug{font-size:24px;left:16px;bottom:100px}.ppl.wide figure .wm.wbug .wbox{font-size:22px;border-width:2px}
.flags2{left:80px;top:190px;width:auto;gap:60px}.flags2 img{width:460px;height:345px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.pin{transform:translate(-50%,-100%) translateY(calc((1 - var(--pin))*-80px)) scale(1.6);transform-origin:50% 100%}.ring{width:34px;height:34px;border-width:4px}
.vband{position:absolute;top:0;bottom:0;right:0;width:96px;background:${P.bg};display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:26px 0;box-sizing:border-box;direction:ltr;z-index:5}
.vsadu{position:absolute;top:0;right:96px;line-height:0;z-index:5}.vh{writing-mode:vertical-rl;transform:rotate(180deg);font-size:22px;font-weight:700}
${!PITCH ? '.frame{display:none}' : ''}.vband.nb{padding:22px 0 18px}.vband.nb .vbox{border-color:#fff;color:#fff}.vband.nb .vbox span{color:${u ? '#ffd7a8' : P.qLight}!important}.vic{width:56px;height:56px;flex:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))}.vband.nb .vsl b{color:#fff}.vband.nb .vurg{font-size:64px;letter-spacing:2px}.vband.nb .vdi{background:${u ? '#fff' : P.acc}}.vband.nb .vhx{color:rgba(255,255,255,.8)}.vtime{display:flex;flex-direction:column;align-items:center;gap:2px;color:#fff;direction:ltr}.vtime b{font-size:25px;font-weight:900;line-height:1}.vtime span{font-size:15px;font-weight:700;opacity:.85;direction:rtl}.vdot{width:12px;height:12px;border-radius:50%;background:${u ? '#fff' : '#ff3b30'};box-shadow:0 0 0 4px ${u ? 'rgba(255,255,255,.3)' : 'rgba(255,59,48,.3)'};margin-bottom:4px;animation:bl 1s steps(2) infinite}@keyframes bl{50%{opacity:.25}}
.vsl{display:flex;align-items:center;gap:16px;white-space:nowrap;direction:rtl}.vsl b{font-size:34px;font-weight:900;color:${P.ink};letter-spacing:.5px}.vdi{width:10px;height:10px;background:${P.acc};transform:rotate(45deg);display:inline-block}.vhx{font-size:19px;font-weight:700;color:${P.sub};display:flex;align-items:center;gap:6px;direction:ltr}.vhx .wx{width:17px;height:17px;transform:rotate(90deg)}
.vbox{border:3px solid ${P.ink};padding:0 6px 3px;font-size:26px;font-weight:900;line-height:.9}
.vtag{font-size:24px;font-weight:800;padding:4px 10px;color:${P.bg};background:${u ? P.acc : P.ink}}
${full && !PITCH ? `.frame{display:none}.pf figure .wm.wbug{top:18px;bottom:auto;font-size:22px}.pf figure .wm.wbug .wbox{font-size:20px}` : ''}
.vplace{position:absolute;top:34px;right:166px;padding:2px 22px;font-size:30px;font-weight:700;background:${P.bg};box-shadow:0 6px 18px rgba(0,0,0,.35);z-index:5}` : ''}</style></head><body><div class="c" id="c">${PITCH ? pitchSvg(V ? 1144 : 1280, 720) : `<div class="pat">${'<span>STQ.</span>'.repeat(220)}</div>`}<div class="side">STQ. · ${HANDLE} · STQ.</div>
<div class="top">${najdi(1280)}</div>${u ? '<div class="tag">عاجل</div>' : ''}${PITCH ? '' : `<div class="place">${esc(it.place)}</div>`}<div class="rule"></div><div class="txt"><h1>${esc(it.headline)}</h1><p>${esc(it.sub)}</p></div>
${med ? `<div class="media"><img src="${url(med)}">${WM}</div>` : ''}${peopleHtml}${trendHtml(it)}${flagBox && !hasFlag2 ? `<div class="flagbox"><img src="${url(flagF)}"></div>` : ''}${flagBox && hasFlag2 ? `<div class="flags2"><img src="${url(flagF)}"><img src="${url(flag2F)}"></div>` : ''}${!flagBox && hasFlag2 && V && hasFlag ? `<div class="badges"><img src="${url(flagF)}"><img src="${url(flag2F)}"></div>` : ''}${vis ? `<div class="mapbox"><svg id="m" width="${MW}" height="${MH}"></svg>${WMAP}${hasPin ? `<div class="ring" id="ring"></div><svg class="pin" id="pin" width="34" height="46" viewBox="0 0 34 46"><path d="M17 45 C17 45 2 27 2 17 A15 15 0 1 1 32 17 C32 27 17 45 17 45Z" fill="${P.acc}" stroke="${P.bg}" stroke-width="3"/><circle cx="17" cy="17" r="6" fill="${P.bg}"/></svg><div class="lbl" id="lbl">${esc(it.city)}</div>` : ''}${hasFlag ? `<img class="flag" src="${url(flagF)}">` : ''}</div>` : ''}
${V && !box ? `<div style="position:absolute;left:0;right:136px;top:0;bottom:0;display:flex;align-items:center;justify-content:center">${logoHtml(130, 'box', 'font-size:150px;border-width:12px;padding:6px 34px 18px;direction:ltr')}</div>` : ''}${V ? `<svg class="vsadu" width="40" height="720"><defs><pattern id="sv" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="${P.ink}"/><rect width="4" height="40" fill="${P.c4}"/><rect x="36" width="4" height="40" fill="${P.c4}"/><path d="M20 10 L27 20 L20 30 L13 20Z" fill="${P.bg}"/><path d="M20 15 L23 20 L20 25 L17 20Z" fill="${P.c1}"/></pattern></defs><rect width="40" height="720" fill="url(#sv)"/></svg>${PITCH ? `<div class="vband">${logoHtml(26, 'vbox')}<span class="vh">${HANDLE}</span>${u ? '<div class="vtag">عاجل</div>' : '<i></i>'}</div>` : `<div class="vband nb${u ? ' urg' : ''}" style="background:${BANDBG}">${logoHtml(26, 'vbox')}<svg class="vic" viewBox="0 0 24 24">${KIND_ICON(KIND, BANDBG)}</svg><span class="vh vsl">${u ? '<b class="vurg">عاجل</b>' : `<b>${esc(SLOGAN || '')}</b>`}<i class="vdi"></i><span class="vhx">${XL}${HANDLE}</span></span><div class="vtime"><i class="vdot"></i><b>${esc(it.time || riyadhTime())}</b></div></div>`}${it.place && !PITCH ? `<div class="vplace">${esc(it.place)}</div>` : ''}` : ''}
<div class="brand">${logoHtml(40)}<span class="h">${HANDLE}</span></div><div class="date"><bdi>${esc(it.date)}</bdi></div><div class="bot">${sadu(1280, 46, 'sd')}</div>${u ? '<div class="frame"></div>' : ''}</div>
<script>window.TOPO=${vis ? topo() : 'null'};
const W=${MW},H=${MH},NUM=${JSON.stringify(num)},LAT=${hasPin ? Number(it.lat) : 'null'},LON=${hasPin ? Number(it.lon) : 'null'};
let feats,target,s0,c0,s1;
if(TOPO){feats=topojson.feature(TOPO,TOPO.objects.countries).features;target=feats.find(f=>String(f.id)===String(NUM));
 if(!target&&LAT!=null){target=d3.geoCircle().center([LON,LAT]).radius(14)();var SEA=true;}
 if(!target){TOPO=null;}else{
 const pr=d3.geoMercator().fitExtent([[30,30],[W-30,H-30]],target);s0=pr.scale();c0=pr.invert([W/2,H/2]);
 s1=LAT!=null&&!SEA?${V ? "s0*1.3" : "Math.max(s0*2.2,(W/(7*Math.PI/180)))"}:s0;}}
window.draw=function(z){if(!TOPO)return;const e=z*z*(3-2*z);${V ? `
 // Camera from above: start over the whole region of the world, come straight down onto the spot.
 const SW=W/(2*Math.PI)*1.1;const s=SW*Math.pow(s1/SW,e);const cx=LAT!=null?[LON,LAT]:c0;` : `const s=s0*Math.pow(s1/s0,e);
 const cx=LAT!=null?[c0[0]+(LON-c0[0])*e,c0[1]+(LAT-c0[1])*e]:c0;`}
 const pr=d3.geoMercator().scale(s).center(cx).translate([W/2,H/2]);const g=d3.geoPath(pr);
 let h='';for(const f of feats){h+='<path d="'+g(f)+'" fill="'+(f===target?'${P.ink}':'${P.land}')+'" stroke="${P.bg}" stroke-width="1.2"/>';}
 document.getElementById('m').innerHTML=h;
 if(LAT!=null){const [x,y]=pr([LON,LAT]);for(const id of ['pin','ring','lbl']){const el=document.getElementById(id);el.style.left=x+'px';el.style.top=y+'px';}}};
</script></body></html>`;
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const arDate = (d = new Date()) => `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;

async function openCard(item, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const hf = path.join(outDir, 'card.html');
  fs.writeFileSync(hf, buildHtml({ date: arDate(), ...item }));
  const b = await getBrowser();
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await pg.goto(url(hf));
  await pg.evaluate(() => document.fonts.ready);
  fs.rmSync(hf, { force: true });
  // shrink the headline until it fits
  await pg.evaluate(() => {
    const h = document.querySelector('h1');
    let f = parseFloat(getComputedStyle(h).fontSize);
    while (h.getBoundingClientRect().height > f * 1.3 * 3.05 && f > 40) { f -= 3; h.style.fontSize = f + 'px'; }
    const t = document.querySelector('.txt');
    while (t.getBoundingClientRect().bottom > 580 && f > 40) { f -= 3; h.style.fontSize = f + 'px'; }
  });
  // Names under portraits: shrink each until it fits in at most 2 lines, never cut (the owner's choice).
  await pg.evaluate(() => {
    for (const c of document.querySelectorAll('.ppl figcaption')) {
      let fs = parseFloat(getComputedStyle(c).fontSize);
      const lh = () => parseFloat(getComputedStyle(c).lineHeight) || fs * 1.2;
      while (fs > 14 && (c.scrollHeight > lh() * 2 + 12 || c.scrollWidth > c.clientWidth + 1)) { fs -= 1; c.style.fontSize = fs + 'px'; }
    }
  }).catch(() => {});
  return pg;
}

// Fast: still image only (a second or two).
async function renderImage(item, outDir) {
  const pg = await openCard(item, outDir);
  try {
    await pg.evaluate(() => { draw(1); document.getElementById('c').style.setProperty('--r', 1); });
    const file = path.join(outDir, 'card.png');
    await (await pg.$('#c')).screenshot({ path: file });
    return file;
  } finally {
    await pg.close();
  }
}

// Slower: 8-second animated video (map zoom, pin drop, blinking urgent badge).
async function renderVideo(item, outDir) {
  const pg = await openCard(item, outDir);
  const fd = path.join(outDir, 'frames');
  fs.mkdirSync(fd, { recursive: true });
  try {
    const c = await pg.$('#c');
    if (item.layout === 'visual') {
      // 6 s: the camera comes down from above onto the place (3 s), the pin drops, its ring pulses.
      const N = 144; // 24 fps: smooth enough, and a third quicker to make
      for (let i = 0; i < N; i++) {
        const t = i / 24;
        const bl = Math.floor(t * 2) % 2 ? 0.15 : 1;
        // Frame 0 is the end state (zoomed in, pin down): X shows a video's first frame as its preview,
        // and a picture of the whole world says nothing. It lasts 1/24 s, so the zoom still plays as before.
        const z = i === 0 ? 1 : Math.min(Math.max((t - 0.3) / 3, 0), 1);
        const pin = i === 0 ? 1 : Math.min(Math.max((t - 3.3) / 0.5, 0), 1);
        const r = 1 + ((t - 3.8) > 0 ? ((t - 3.8) * 1.2) % 2.4 : 0);
        await pg.evaluate(([bl, z, pin, r]) => {
          draw(z);
          const e = document.getElementById('c');
          e.style.setProperty('--p', 1); e.style.setProperty('--b', bl); e.style.setProperty('--pin', pin); e.style.setProperty('--r', r);
        }, [bl, z, pin, r]);
        await c.screenshot({ path: path.join(fd, 'f' + String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 92 });
      }
    } else {
    const N = 240;
    for (let i = 0; i < N; i++) {
      const t = i / 30, x = Math.min(t / 1.2, 1), p = 1 - Math.pow(1 - x, 3);
      const bl = t < 1.2 ? p : (Math.floor((t - 1.2) * 3) % 2 ? 0.15 : 1);
      const z = Math.min(Math.max((t - 1.3) / 2.4, 0), 1);
      const pin = Math.min(Math.max((t - 3.7) / 0.5, 0), 1);
      const r = 1 + ((t - 4.2) > 0 ? ((t - 4.2) * 1.2) % 2.4 : 0);
      await pg.evaluate(([p, bl, z, pin, r]) => {
        draw(z);
        const e = document.getElementById('c');
        e.style.setProperty('--p', p); e.style.setProperty('--b', bl); e.style.setProperty('--pin', pin); e.style.setProperty('--r', r);
      }, [p, bl, z, pin, r]);
      await c.screenshot({ path: path.join(fd, 'f' + String(i).padStart(4, '0') + '.png') });
    }
    }
  } finally {
    await pg.close();
  }
  const file = path.join(outDir, 'card.mp4');
  const ext = item.layout === 'visual' ? 'jpg' : 'png';
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-framerate', item.layout === 'visual' ? '24' : '30', '-i', path.join(fd, 'f%04d.' + ext),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
  fs.rmSync(fd, { recursive: true, force: true });
  return file;
}

// Puts a source video inside the card's media box (same frame, text and brand around it).
// The card image must have been rendered with mediaFile = the video's poster.
const MEDIA_BOX = { x: 84, y: 190, w: 640, h: 360 };
function composeVideo(cardPng, sourceVideo, outDir, maxSeconds = 120) {
  const file = path.join(outDir, 'media.mp4');
  const { x, y, w, h } = MEDIA_BOX;
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-loop', '1', '-i', cardPng, '-i', sourceVideo,
    '-filter_complex', `[1:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1[v];[0:v][v]overlay=${x}:${y}:shortest=1,format=yuv420p[o]`,
    '-map', '[o]', '-map', '1:a?', '-t', String(maxSeconds), '-r', '30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file]);
  return file;
}

// ---- Full-frame media: the source photo/video fills the card, our frame sits on top of it ----


// A missile, drone or jet that flies up the sadu strip of a clip (the owner's choice, Jan 2027: the clock off the band,
// something moving by what the story is about). Pointing up; the trail below it.
const SPRITES = {
  missile: { w: 34, h: 130, svg: `<svg width="34" height="130" viewBox="0 0 34 130"><defs><linearGradient id="tr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6c2"/><stop offset=".4" stop-color="#ffb020"/><stop offset="1" stop-color="#ff3b00" stop-opacity="0"/></linearGradient></defs><path d="M12 78 L22 78 L26 130 L8 130Z" fill="url(#tr)"/><path d="M13 60 Q17 88 21 60Z" fill="url(#fl)"/><path d="M17 2 Q24 10 24 20 L24 56 L10 56 L10 20 Q10 10 17 2Z" fill="#f2f2f2" stroke="#1a1a1a" stroke-width="1.5"/><path d="M17 2 Q24 10 24 18 L10 18 Q10 10 17 2Z" fill="#d62d20"/><path d="M10 44 L3 58 L10 56Z M24 44 L31 58 L24 56Z" fill="#d62d20" stroke="#1a1a1a" stroke-width="1"/></svg>` },
  drone: { w: 48, h: 96, svg: `<svg width="48" height="96" viewBox="0 0 48 96"><defs><linearGradient id="tr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path d="M21 50 L27 50 L30 96 L18 96Z" fill="url(#tr)"/><path d="M24 2 L46 44 L30 40 L28 50 L20 50 L18 40 L2 44Z" fill="#cfd3d8" stroke="#1a1a1a" stroke-width="1.6" stroke-linejoin="round"/><path d="M24 2 L27 40 L21 40Z" fill="#9aa0a8"/><circle cx="24" cy="50" r="3.5" fill="#ff9a1f"/></svg>` },
  jet: { w: 46, h: 120, svg: `<svg width="46" height="120" viewBox="0 0 46 120"><defs><linearGradient id="tr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6c2"/><stop offset="1" stop-color="#ff7a00" stop-opacity="0"/></linearGradient></defs><path d="M19 66 L27 66 L31 120 L15 120Z" fill="url(#tr)"/><path d="M19 58 Q23 80 27 58Z" fill="url(#fl)"/><path d="M23 2 Q26 8 26 18 L26 26 L44 40 L44 45 L26 40 L26 50 L33 56 L33 59 L23 57 L13 59 L13 56 L20 50 L20 40 L2 45 L2 40 L20 26 L20 18 Q20 8 23 2Z" fill="#d8dce2" stroke="#1a1a1a" stroke-width="1.5" stroke-linejoin="round"/></svg>` },
};
// More of them (the owner: «كل شي، كورة، طائرات حربية وغيره»): one for every kind of story.
const TRG = '<linearGradient id="tr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>';
Object.assign(SPRITES, {
  ball: { w: 40, h: 40, spin: true, svg: `<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#fff" stroke="#111" stroke-width="2"/><path d="M20 11 L28 17 L25 27 L15 27 L12 17Z" fill="#111"/><path d="M20 11 L20 2 M28 17 L37 14 M25 27 L30 35 M15 27 L10 35 M12 17 L3 14" stroke="#111" stroke-width="2"/></svg>` },
  plane: { w: 46, h: 104, svg: `<svg width="46" height="104" viewBox="0 0 46 104"><defs>${TRG}</defs><path d="M20 62 L26 62 L29 104 L17 104Z" fill="url(#tr)"/><path d="M23 2 Q27 4 27 14 L27 30 L45 44 L45 49 L27 43 L27 55 L33 60 L33 63 L23 61 L13 63 L13 60 L19 55 L19 43 L1 49 L1 44 L19 30 L19 14 Q19 4 23 2Z" fill="#fff" stroke="#1a1a1a" stroke-width="1.4" stroke-linejoin="round"/><path d="M21 8 L25 8 L25 11 L21 11Z" fill="#4aa3df"/></svg>` },
  heli: { w: 48, h: 80, svg: `<svg width="48" height="80" viewBox="0 0 48 80"><defs>${TRG}</defs><path d="M21 60 L27 60 L29 80 L19 80Z" fill="url(#tr)"/><rect x="3" y="20" width="42" height="3" rx="1.5" fill="#1a1a1a" opacity=".75"/><ellipse cx="24" cy="26" rx="9" ry="13" fill="#5b6b4a" stroke="#1a1a1a" stroke-width="1.5"/><rect x="22.5" y="36" width="3" height="22" fill="#5b6b4a" stroke="#1a1a1a" stroke-width="1"/><rect x="18" y="55" width="12" height="3" fill="#1a1a1a"/><ellipse cx="24" cy="21" rx="5" ry="4" fill="#9fd3f0"/></svg>` },
  tank: { w: 40, h: 70, svg: `<svg width="40" height="70" viewBox="0 0 40 70"><rect x="2" y="24" width="8" height="40" rx="3" fill="#2d2d22" stroke="#111"/><rect x="30" y="24" width="8" height="40" rx="3" fill="#2d2d22" stroke="#111"/><rect x="8" y="26" width="24" height="36" rx="3" fill="#6b6b45" stroke="#111" stroke-width="1.5"/><circle cx="20" cy="44" r="8" fill="#56563a" stroke="#111" stroke-width="1.5"/><rect x="18.5" y="2" width="3" height="36" fill="#3d3d2a" stroke="#111"/></svg>` },
  ship: { w: 40, h: 110, svg: `<svg width="40" height="110" viewBox="0 0 40 110"><defs>${TRG}</defs><path d="M10 60 L30 60 L38 110 L2 110Z" fill="url(#tr)"/><path d="M20 2 Q32 16 32 30 L32 62 L8 62 L8 30 Q8 16 20 2Z" fill="#8a96a3" stroke="#111" stroke-width="1.6"/><rect x="14" y="30" width="12" height="16" fill="#cfd6dd" stroke="#111"/><rect x="18" y="22" width="4" height="8" fill="#111"/></svg>` },
  up: { w: 40, h: 60, svg: `<svg width="40" height="60" viewBox="0 0 40 60"><path d="M20 2 L38 26 L27 26 L27 58 L13 58 L13 26 L2 26Z" fill="#22c55e" stroke="#0b3d1d" stroke-width="2" stroke-linejoin="round"/></svg>` },
  down: { w: 40, h: 60, down: true, svg: `<svg width="40" height="60" viewBox="0 0 40 60"><path d="M20 58 L38 34 L27 34 L27 2 L13 2 L13 34 L2 34Z" fill="#ef4444" stroke="#4a0b0b" stroke-width="2" stroke-linejoin="round"/></svg>` },
  coin: { w: 40, h: 40, spin: true, svg: `<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#f5c400" stroke="#8a6a00" stroke-width="2.5"/><circle cx="20" cy="20" r="12" fill="none" stroke="#8a6a00" stroke-width="1.5"/><text x="20" y="27" font-size="18" font-weight="900" text-anchor="middle" fill="#8a6a00" font-family="Arial">$</text></svg>` },
  drop: { w: 30, h: 44, down: true, svg: `<svg width="30" height="44" viewBox="0 0 30 44"><path d="M15 2 Q28 22 28 29 A13 13 0 0 1 2 29 Q2 22 15 2Z" fill="#4aa3df" stroke="#0d3b5c" stroke-width="2"/><path d="M9 28 A6 6 0 0 0 14 35" stroke="#fff" stroke-width="2.5" fill="none" opacity=".8"/></svg>` },
  fire: { w: 36, h: 50, svg: `<svg width="36" height="50" viewBox="0 0 36 50"><path d="M18 2 Q30 16 30 30 A12 14 0 0 1 6 30 Q6 20 13 12 Q14 20 18 22 Q16 12 18 2Z" fill="#ff7a00" stroke="#7a2600" stroke-width="1.5"/><path d="M18 20 Q25 30 24 36 A6 7 0 0 1 12 36 Q12 30 18 20Z" fill="#ffd54a"/></svg>` },
  car: { w: 30, h: 56, svg: `<svg width="30" height="56" viewBox="0 0 30 56"><rect x="3" y="4" width="24" height="48" rx="8" fill="#e5e7eb" stroke="#111" stroke-width="1.6"/><rect x="6" y="12" width="18" height="9" rx="2" fill="#4aa3df"/><rect x="6" y="36" width="18" height="7" rx="2" fill="#4aa3df"/></svg>` },
});
// Which one, by the story's words first, then by its kind.
function motionOf(card, text) {
  const t = String(text || '');
  const k = (card && card.kind) || '';
  if (/مسي[ّ]?رة|مسي[ّ]?رات|درون|طائرة بدون|طائرات بدون|drone|شاهد/i.test(t)) return 'drone';
  if (/صاروخ|صواريخ|صاروخي|باليستي|كروز|رشقة|missile|rocket/i.test(t)) return 'missile';
  if (/مروحية|مروحيات|هليكوبتر|أباتشي|helicopter/i.test(t)) return 'heli';
  if (/غارة|غارات|مقاتل|حربية|ضربة جوية|ضربات جوية|قصف جوي|سلاح الجو|إف-|اف-|F-\d|airstrike|fighter/i.test(t)) return 'jet';
  if (/دبابة|دبابات|مدرعة|مدرعات|آليات عسكرية|اجتياح|توغل|tank/i.test(t)) return 'tank';
  if (/سفينة|سفن|بارجة|مدمرة|حاملة|ناقلة|زورق|زوارق|ميناء|البحرية|مضيق|ship|navy/i.test(t) || k === 'sea') return 'ship';
  if (/حريق|حرائق|نيران|يحترق|fire/i.test(t)) return 'fire';
  if (/أمطار|امطار|مطر|سيول|فيضان|فيضانات|rain|flood/i.test(t)) return 'drop';
  if (/رحلة|رحلات|طيران|مطار|المجال الجوي|الخطوط|طائرة ركاب|airport|flight|airline/i.test(t)) return 'plane';
  if (k === 'sport' || /مباراة|الدوري|هدف|كأس|منتخب|نادي|النصر|الهلال|الاتحاد|الأهلي|رونالدو|ميسي/.test(t)) return 'ball';
  if (/حادث|حوادث|مروري|سيارة|سيارات|car crash/i.test(t)) return 'car';
  if (k === 'economy') {
    if (/انخفاض|انخفض|تراجع|هبوط|يهبط|خسائر|أدنى/.test(t)) return 'down';
    if (/ارتفاع|ارتفع|صعود|مكاسب|قفز|أعلى/.test(t)) return 'up';
    return 'coin';
  }
  if (k === 'military') return 'missile';
  return null;
}
// Clip/photo frames. it.style picks the design (config clipStyle): a, b, c, d, e.
function overlayHtml(it) {
  const u = !!it.urgent;
  const st = it.style || 'a';
  const najdi = `<svg width="1280" height="26"><defs><pattern id="nj" width="36" height="26" patternUnits="userSpaceOnUse"><path d="M0 26 L18 4 L36 26Z" fill="${P.ink}" opacity=".9"/><rect x="15" y="14" width="6" height="7" fill="${P.bg}"/></pattern></defs><rect width="1280" height="26" fill="${P.bg}"/><rect width="1280" height="26" fill="url(#nj)"/></svg>`;
  const sadu = (w, h) => `<svg width="${w}" height="${h}"><defs><pattern id="sd" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="${P.ink}"/><rect width="40" height="4" fill="${P.c4}"/><rect y="36" width="40" height="4" fill="${P.c4}"/><path d="M20 10 L27 20 L20 30 L13 20Z" fill="${P.bg}"/><path d="M20 15 L23 20 L20 25 L17 20Z" fill="${P.c1}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#sd)"/></svg>`;
  const saduV = `<svg width="40" height="720"><defs><pattern id="sv" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="${P.ink}"/><rect width="4" height="40" fill="${P.c4}"/><rect x="36" width="4" height="40" fill="${P.c4}"/><path d="M20 10 L27 20 L20 30 L13 20Z" fill="${P.bg}"/><path d="M20 15 L23 20 L20 25 L17 20Z" fill="${P.c1}"/></pattern></defs><rect width="40" height="720" fill="url(#sv)"/></svg>`;
  // The football account: no "خبر" and no place name, only "عاجل" when urgent.
  const tag = PITCH ? (u ? '<div class="tag">عاجل</div>' : '')
    // The news account (the owner's choice): no "خبر" either, only "عاجل" when urgent, then the place.
    : `${u ? '<div class="tag">عاجل</div>' : ''}${it.place ? `<div class="place">${esc(it.place)}</div>` : ''}`;
  const logo = logoHtml(st === 'c' ? 26 : 28);
  const css = `@font-face{font-family:Cairo;src:url(${url(FONT)});font-weight:200 1000}${LOGO_CSS}
html,body{margin:0;background:transparent;font-family:Cairo}
.c{width:1280px;height:720px;position:relative;overflow:hidden;direction:rtl;color:${P.ink}}
.top{position:absolute;top:0;left:0;right:0;line-height:0}.bot{position:absolute;bottom:0;left:0;right:0;line-height:0}
.head{position:absolute;display:flex;align-items:stretch;box-shadow:0 6px 18px rgba(0,0,0,.35)}
.tag{padding:2px 24px;font-size:34px;font-weight:800;color:${P.bg};background:${u ? P.acc : P.ink}}
.place{padding:2px 22px;font-size:30px;font-weight:700;background:${P.bg};display:flex;align-items:center}
.brand{position:absolute;display:flex;align-items:center;gap:12px;direction:ltr;background:${P.bg};padding:8px 16px;box-shadow:0 6px 18px rgba(0,0,0,.35)}
.box{border:4px solid ${P.ink};padding:0 10px 4px;font-size:34px;font-weight:900;line-height:.9}.h{font-size:22px;font-weight:700}
.frame{position:absolute;inset:0;border:8px solid ${P.acc}}`;
  let extra = '', body = '';
  if (st === 'b') { // clean: thin beige frame, small badges, no strips
    extra = `.edge{position:absolute;inset:0;border:10px solid ${u ? P.acc : P.bg}}.head{top:34px;right:34px}.brand{left:34px;bottom:34px;padding:6px 12px}`;
    body = `<div class="edge"></div><div class="head">${tag}</div><div class="brand">${logo}<span class="h">${HANDLE}</span></div>`;
  } else if (st === 'c') { // side band: vertical sadu on the right, logo on it
    extra = `.side{position:absolute;top:0;bottom:0;right:0;width:96px;background:${P.bg};display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:26px 0;box-sizing:border-box;direction:ltr}
.sv{position:absolute;top:0;right:96px;line-height:0}.vh{writing-mode:vertical-rl;transform:rotate(180deg);font-size:22px;font-weight:700;direction:ltr}
.side .box{font-size:26px;padding:0 6px 3px;border-width:3px}.head{top:34px;right:136px}.tag{position:relative;z-index:2}
.side{justify-content:flex-start;gap:40px}`;
    // The owner's choice: "عاجل" (or "خبر") at the top right, the name comes out of it (animated in videos).
    body = `<div class="sv">${saduV}</div><div class="side">${logo}<span class="vh">${HANDLE}</span></div><div class="head">${tag}</div>`;
    // The news account: the same band as its cards (colour and icon by kind of story, red with «عاجل» when urgent,
    // the slogan and the time), so a photo or a video looks like every other post.
    if (!PITCH) {
      const K = KIND_BG[it.kind] ? it.kind : 'other', BG = u ? '#c0241b' : KIND_BG[K];
      const XL = '<svg class="wx" viewBox="0 0 24 24"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
      extra += `.side.nb{background:${BG};justify-content:space-between;gap:0;padding:22px 0 18px}.side.nb .box{border-color:#fff;color:#fff}.side.nb .box span{color:${u ? '#ffd7a8' : P.qLight}!important}
.vic{width:56px;height:56px;flex:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))}.vsl{writing-mode:vertical-rl;transform:rotate(180deg);direction:rtl;display:flex;align-items:center;gap:16px;white-space:nowrap;color:#fff}
.vsl b{font-size:34px;font-weight:900}.vsl .vurg{font-size:64px;letter-spacing:2px}.vdi{width:10px;height:10px;background:${u ? '#fff' : P.acc};transform:rotate(45deg);display:inline-block}
.vhx{font-size:19px;font-weight:700;color:rgba(255,255,255,.8);display:flex;align-items:center;gap:6px;direction:ltr}.vhx .wx{width:17px;height:17px;transform:rotate(90deg)}
.vtime{display:flex;flex-direction:column;align-items:center;color:#fff;direction:ltr}.vtime b{font-size:25px;font-weight:900;line-height:1}
.vdot{width:12px;height:12px;border-radius:50%;background:${u ? '#fff' : '#ff3b30'};box-shadow:0 0 0 4px ${u ? 'rgba(255,255,255,.3)' : 'rgba(255,59,48,.3)'};margin-bottom:6px}`;
      body = `<div class="sv">${saduV}</div><div class="side nb">${logo}<svg class="vic" viewBox="0 0 24 24">${KIND_ICON(K, BG)}</svg><span class="vsl">${u ? '<b class="vurg">عاجل</b>' : `<b>${esc(SLOGAN || '')}</b>`}<i class="vdi"></i><span class="vhx">${XL}${HANDLE}</span></span></div>${it.place ? `<div class="head"><div class="place">${esc(it.place)}</div></div>` : ''}`;
    }
  } else if (st === 'd') { // TV corner bug: logo top-left, label bottom-right, thin sadu at the bottom
    extra = `.head{bottom:70px;right:34px}.brand{top:30px;left:30px;background:rgba(236,220,195,.92);padding:6px 12px}`;
    body = `<div class="brand">${logo}<span class="h">${HANDLE}</span></div><div class="head">${tag}</div><div class="bot">${sadu(1280, 40)}</div>`;
  } else if (st === 'e') { // cinematic: dark fades top and bottom, light text, no beige boxes
    extra = `.fade{position:absolute;left:0;right:0;height:150px}.ft{top:0;background:linear-gradient(rgba(0,0,0,.6),transparent)}.fb{bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.6))}
.head{top:30px;right:34px;box-shadow:none}.place{background:transparent;color:#fff;font-size:32px}
.brand{left:34px;bottom:26px;background:transparent;box-shadow:none;padding:0;color:#fff}.brand .box{border-color:#fff;color:#fff}.brand .box span{color:${P.qLight}!important}
.line{position:absolute;left:34px;right:34px;bottom:96px;height:3px;background:${u ? P.acc : P.c4}}`;
    body = `<div class="fade ft"></div><div class="fade fb"></div><div class="head">${tag}</div><div class="line"></div><div class="brand">${logo}<span class="h">${HANDLE}</span></div>`;
  } else { // a: Najdi strip on top, Sadu at the bottom, small badges
    extra = `.head{top:44px;right:44px}.brand{left:36px;bottom:62px}`;
    body = `<div class="top">${najdi}</div><div class="head">${tag}</div><div class="brand">${logo}<span class="h">${HANDLE}</span></div><div class="bot">${sadu(1280, 40)}</div>`;
  }
  // Our mark on the picture itself too (the owner's choice), small in the bottom-left corner: "STQ. 𝕏 @STQ_sa".
  // It sits beside the source's own logo, never over it on purpose (their mark stays visible).
  if (st === 'c') {
    extra += `.vbug{position:absolute;left:18px;bottom:18px;display:flex;align-items:center;gap:6px;direction:ltr;color:#fff;opacity:.88;font-size:21px;font-weight:800;text-shadow:0 1px 4px rgba(0,0,0,.8);z-index:3}
.vbug .b{border:2px solid #fff;padding:0 5px 1px;font-weight:900;line-height:.95;font-size:19px}.vbug .b i{font-style:normal;color:${P.qLight}}.vbug svg{width:19px;height:19px;filter:drop-shadow(0 1px 3px rgba(0,0,0,.8))}`;
    body += `<div class="vbug"><span class="b">ST<i>Q.</i></span><svg viewBox="0 0 24 24"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg><span>${HANDLE}</span></div>`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}
${extra}</style></head><body><div class="c" id="c">${body}${u && st !== 'b' && (PITCH || st !== 'c') ? '<div class="frame"></div>' : ''}</div></body></html>`;
}

// Transparent PNG with our frame, to lay over a photo or video.
async function renderOverlay(item, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const hf = path.join(outDir, 'overlay.html');
  fs.writeFileSync(hf, overlayHtml({ date: arDate(), ...item }));
  const b = await getBrowser();
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await pg.goto(url(hf));
    await pg.evaluate(() => document.fonts.ready);
    // shrink the headline to at most two lines
    await pg.evaluate(() => {
      const h = document.querySelector('h1');
      if (!h) return;
      let f = 44;
      while (h.getBoundingClientRect().height > f * 1.25 * 2.1 && f > 26) { f -= 2; h.style.fontSize = f + 'px'; }
    });
    const file = path.join(outDir, 'overlay.png');
    await (await pg.$('#c')).screenshot({ path: file, omitBackground: true });
    // The moving sprite (news account, side band style): its own transparent PNG, moved by ffmpeg.
    fs.rmSync(path.join(outDir, 'sprite.json'), { force: true });
    const mo = !PITCH && (item.style || 'a') === 'c' && item.motion && SPRITES[item.motion];
    const real = mo && path.join(__dirname, '..', 'assets', 'sprites', item.motion + '.png');
    if (mo && fs.existsSync(real)) {
      // The owner asked for realistic ones: a photo-real cut-out kept in assets/sprites (made once, reused free).
      const sf = path.join(outDir, 'sprite.png');
      fs.copyFileSync(real, sf);
      const b = fs.readFileSync(sf); const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
      fs.writeFileSync(path.join(outDir, 'sprite.json'), JSON.stringify({ file: sf, w, h, spin: !!mo.spin, down: !!mo.down }));
    } else if (mo) {
      const sf = path.join(outDir, 'sprite.png');
      await pg.evaluate((html) => { const d = document.createElement('div'); d.id = 'spr'; d.style.cssText = 'position:absolute;left:0;top:0;line-height:0;z-index:99'; d.innerHTML = html; document.body.appendChild(d); }, mo.svg);
      await (await pg.$('#spr')).screenshot({ path: sf, omitBackground: true });
      await pg.evaluate(() => document.getElementById('spr').remove());
      fs.writeFileSync(path.join(outDir, 'sprite.json'), JSON.stringify({ file: sf, w: mo.w, h: mo.h, spin: !!mo.spin, down: !!mo.down }));
    }
    // For videos: the same frame without the name, plus the name alone, so it can slide out of the "عاجل" tag.
    const pos = await pg.evaluate(() => {
      const t = document.querySelector('.head .tag'), p = document.querySelector('.head .place');
      if (!t || !p) return null;
      const r = p.getBoundingClientRect(), tr = t.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), tagLeft: Math.round(tr.left) };
    });
    if (pos) {
      const placeFile = path.join(outDir, 'overlay-place.png');
      await (await pg.$('.head .place')).screenshot({ path: placeFile, omitBackground: true });
      await pg.evaluate(() => { document.querySelector('.head .place').style.visibility = 'hidden'; document.querySelector('.head').style.boxShadow = 'none'; document.querySelector('.head .tag').style.boxShadow = '0 6px 18px rgba(0,0,0,.35)'; });
      const anim = path.join(outDir, 'overlay-anim.png');
      await (await pg.$('#c')).screenshot({ path: anim, omitBackground: true });
      fs.writeFileSync(path.join(outDir, 'overlay.json'), JSON.stringify({ anim, placeFile, ...pos }));
    }
    return file;
  } finally {
    await pg.close();
    fs.rmSync(hf, { force: true });
  }
}

// Source fills 1280x720: a blurred copy as background (for vertical or odd sizes), the full picture on top, then our frame.
const FILL = '[1:v]split[a][b];[a]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,boxblur=20:2,eq=brightness=-0.08[bg];' +
  '[b]scale=1280:720:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[base]';

function composeMedia(overlayPng, source, outDir, { video, maxSeconds = 120 }) {
  if (!video) {
    const file = path.join(outDir, 'card.png');
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', overlayPng, '-i', source,
      '-filter_complex', `${FILL};[base][0:v]overlay=0:0[o]`, '-map', '[o]', '-frames:v', '1', file]);
    return file;
  }
  const file = path.join(outDir, 'media.mp4');
  // The sprite flies up the red band, over the slogan «ما نجنبك شي» (the owner asked), again every 2.6 s.
  let spr = null;
  try { spr = JSON.parse(fs.readFileSync(path.join(path.dirname(overlayPng), 'sprite.json'), 'utf8')); } catch {}
  if (spr && !fs.existsSync(spr.file)) spr = null;
  const sprIn = spr ? ['-loop', '1', '-i', spr.file] : [];
  const yUp = spr && `720-mod(t\\,2.6)/2.6*(720+${spr.h})`, yDown = spr && `mod(t\\,2.6)/2.6*(720+${spr.h})-${spr.h}`;
  const rot = spr && spr.spin ? `,rotate=t*4*(1-2*${spr.down ? 1 : 0}):c=none:ow='hypot(iw,ih)':oh='hypot(iw,ih)'` : '';
  const sprF = (last, n) => spr ? `;[${n}:v]format=rgba${rot}[spr];[${last}][spr]overlay=x=${1232 - Math.round((spr.spin ? Math.ceil(Math.hypot(spr.w, spr.h)) : spr.w) / 2)}:y='${spr.down ? yDown : yUp}':shortest=1[s]` : '';
  const out = (lbl) => spr ? 's' : lbl;
  // The name slides out of the "عاجل" tag (behind it), then stays.
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(path.join(path.dirname(overlayPng), 'overlay.json'), 'utf8')); } catch {}
  if (meta && fs.existsSync(meta.anim) && fs.existsSync(meta.placeFile)) {
    const D = 0.5, T = 0.7, x0 = meta.tagLeft, xf = meta.x;
    const xe = `if(lt(t\\,${D})\\,${x0}\\,if(lt(t\\,${D + T})\\,${x0}+(${xf - x0})*(1-pow(1-(t-${D})/${T}\\,3))\\,${xf}))`;
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-loop', '1', '-i', meta.anim, '-i', source, '-loop', '1', '-i', meta.placeFile, ...sprIn,
      '-filter_complex', `${FILL};[base][2:v]overlay=x='${xe}':y=${meta.y}:shortest=1[p];[p][0:v]overlay=0:0:shortest=1[o0]${sprF('o0', 3)};[${out('o0')}]format=yuv420p[o]`,
      '-map', '[o]', '-map', '1:a?', '-t', String(maxSeconds), '-r', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file]);
    return file;
  }
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-loop', '1', '-i', overlayPng, '-i', source, ...sprIn,
    '-filter_complex', `${FILL};[base][0:v]overlay=0:0:shortest=1[o0]${sprF('o0', 2)};[${out('o0')}]format=yuv420p[o]`,
    '-map', '[o]', '-map', '1:a?', '-t', String(maxSeconds), '-r', '30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file]);
  return file;
}

async function closeBrowser() {
  if (browser) await browser.close().catch(() => {});
  browser = null;
}

// Any page as a 1280x720 PNG (the nightly digest's title and headline overlays). Exposes our font, colours and logo.
// Our own oil-market picture (the owner's choice, no photo rights needed): black oil barrels in front of a
// glowing price chart, red when oil fell, green when it rose.
async function oilArt(trend, file) {
  const up = trend === 'up';
  const col = up ? '#22c55e' : trend === 'down' ? '#ef4444' : '#f59e0b';
  // A jagged market line that ends high (up) or low (down).
  const pts = [];
  const flat = trend !== 'up' && trend !== 'down';
  // A clear trend from start to end (high to low when it fell), with market wiggles on top.
  const y0 = up ? 600 : flat ? 330 : 130, y1 = up ? 130 : flat ? 330 : 560;
  let seed = 7, wob = 0;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let k = 0; k <= 64; k++) {
    const x = k * 20;
    wob = wob * 0.55 + (rnd() - 0.5) * 70;
    const y = Math.max(70, Math.min(650, y0 + (y1 - y0) * (k / 64) + wob));
    pts.push(`${x},${y.toFixed(0)}`);
  }
  const line = pts.join(' ');
  const barrel = (x, y, w, h, tilt = 0) => `<g transform="translate(${x},${y}) rotate(${tilt})">
<rect x="0" y="${h * 0.06}" width="${w}" height="${h * 0.88}" fill="url(#bod)"/>
${[0.3, 0.7].map((r) => `<ellipse cx="${w / 2}" cy="${h * r}" rx="${w / 2}" ry="${w * 0.09}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="7"/><ellipse cx="${w / 2}" cy="${h * r - 5}" rx="${w / 2}" ry="${w * 0.09}" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="3"/>`).join('')}
<ellipse cx="${w / 2}" cy="${h * 0.94}" rx="${w / 2}" ry="${w * 0.12}" fill="#050608"/>
<ellipse cx="${w / 2}" cy="${h * 0.06}" rx="${w / 2}" ry="${w * 0.12}" fill="url(#top)" stroke="#2a2f38" stroke-width="3"/>
<ellipse cx="${w * 0.68}" cy="${h * 0.05}" rx="${w * 0.07}" ry="${w * 0.03}" fill="#0b0d10"/>
</g>`;
  const body = `<svg width="1280" height="720" viewBox="0 0 1280 720">
<defs>
<radialGradient id="bg" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#1c2330"/><stop offset="1" stop-color="#07090d"/></radialGradient>
<linearGradient id="bod" x1="0" x2="1"><stop offset="0" stop-color="#05070a"/><stop offset=".22" stop-color="#2b323d"/><stop offset=".32" stop-color="#5b6573"/><stop offset=".42" stop-color="#20262f"/><stop offset=".8" stop-color="#0c0f14"/><stop offset="1" stop-color="#030405"/></linearGradient>
<linearGradient id="top" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#3a4250"/><stop offset="1" stop-color="#0e1116"/></linearGradient>
<filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="blur"><feGaussianBlur stdDeviation="2.5"/></filter>
</defs>
<rect width="1280" height="720" fill="url(#bg)"/>
${Array.from({ length: 13 }, (_, k) => `<line x1="${k * 100}" y1="0" x2="${k * 100}" y2="720" stroke="#fff" stroke-opacity=".05"/>`).join('')}
${Array.from({ length: 8 }, (_, k) => `<line x1="0" y1="${k * 100}" x2="1280" y2="${k * 100}" stroke="#fff" stroke-opacity=".05"/>`).join('')}
<g filter="url(#blur)" opacity=".95"><polyline points="${line}" fill="none" stroke="${col}" stroke-width="7" filter="url(#glow)" stroke-linejoin="round"/></g>
<polyline points="${line} 1300,720 0,720" fill="${col}" fill-opacity=".07"/>
<ellipse cx="660" cy="690" rx="420" ry="34" fill="#000" opacity=".7"/>
${barrel(800, 300, 230, 380, 0)}
${barrel(640, 250, 250, 430, 0)}
${barrel(400, 200, 300, 500, 0)}
<text x="550" y="520" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="92" fill="#f3f4f6" letter-spacing="6">OIL</text>
</svg>`;
  return htmlShot(body, '', file, { transparent: false });
}

async function htmlShot(body, css, file, { transparent = true, w = 1280, h = 720 } = {}) {
  const hf = file.replace(/\.png$/, '.html');
  fs.writeFileSync(hf, `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@font-face{font-family:Cairo;src:url(${url(FONT)});font-weight:200 1000}
html,body{margin:0;background:transparent;font-family:Cairo}#c{width:${w}px;height:${h}px;position:relative;overflow:hidden;direction:rtl}${css}</style></head><body><div id="c">${body}</div></body></html>`);
  const b = await getBrowser();
  const pg = await b.newPage({ viewport: { width: w, height: h } });
  try {
    await pg.goto(url(hf));
    await pg.evaluate(() => document.fonts.ready);
    await (await pg.$('#c')).screenshot({ path: file, omitBackground: transparent });
    return file;
  } finally { await pg.close(); fs.rmSync(hf, { force: true }); }
}

module.exports = { motionOf, oilArt: retryOnCrash(oilArt), htmlShot: retryOnCrash(htmlShot), P, HANDLE, logoHtml, LOGO_CSS, pitchSvg, renderImage: retryOnCrash(renderImage), renderVideo: retryOnCrash(renderVideo), composeVideo, renderOverlay: retryOnCrash(renderOverlay), composeMedia, closeBrowser };
