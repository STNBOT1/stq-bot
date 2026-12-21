// STQ FC final identity: avatar (1000x1000) and banner (1500x500), design ح in green.
const { chromium } = require('/home/user/stq-bot/node_modules/playwright');
const fs = require('fs');
const FONT = 'file:///home/user/stq-bot/assets/Cairo.ttf';
const SLOGAN = process.env.SLOGAN || 'ما نجنبك هدف.';
const OUT = process.env.OUT || 'final';
const C = { bg: '#ecdcc3', ink: '#3b2a1e', g: '#1f7a3a', c4: '#c8a06a' };
const serif = "font-family:'DejaVu Serif',serif";
const ballPath = (col, sw = 6) => `<circle cx="50" cy="50" r="46" fill="none" stroke="${col}" stroke-width="${sw + 1}"/><path d="M50 30 L66 42 L60 61 L40 61 L34 42Z" fill="${col}"/><path d="M50 30 L50 6 M66 42 L88 34 M60 61 L74 82 M40 61 L26 82 M34 42 L12 34" stroke="${col}" stroke-width="${sw}"/>`;
const ball = (s, col) => `<svg width="${s}" height="${s}" viewBox="0 0 100 100">${ballPath(col)}</svg>`;
const sadu = (w, h, id) => `<svg width="${w}" height="${h}"><defs><pattern id="${id}" width="${h}" height="${h}" patternUnits="userSpaceOnUse"><rect width="${h}" height="${h}" fill="${C.ink}"/><rect width="${h}" height="4" fill="${C.c4}"/><rect y="${h - 4}" width="${h}" height="4" fill="${C.c4}"/><path d="M${h / 2} ${h * .22} L${h * .78} ${h / 2} L${h / 2} ${h * .78} L${h * .22} ${h / 2}Z" fill="${C.bg}"/><path d="M${h / 2} ${h * .36} L${h * .64} ${h / 2} L${h / 2} ${h * .64} L${h * .36} ${h / 2}Z" fill="${C.g}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#${id})"/></svg>`;
// The logo at scale s (1 = 600px-wide artwork).
const logo = (s) => `<div style="display:flex;flex-direction:column;border:${18 * s}px solid ${C.ink};direction:ltr">
  <div style="background:${C.bg};font-size:${168 * s}px;font-weight:900;line-height:.85;padding:${18 * s}px ${34 * s}px ${28 * s}px;color:${C.ink};${serif}">ST<span style="color:${C.g}">Q.</span></div>
  <div style="background:${C.g};display:flex;justify-content:center;align-items:center;gap:${22 * s}px;padding:${10 * s}px 0 ${18 * s}px;border-top:${14 * s}px solid ${C.ink}"><span style="font-size:${110 * s}px;font-weight:900;color:${C.bg};line-height:1;${serif}">FC</span>${ball(80 * s, C.bg)}</div></div>`;
const avatar = `<div style="width:1000px;height:1000px;background:${C.bg};display:flex;align-items:center;justify-content:center">${logo(1.33)}</div>`;
const banner = `<div style="width:1500px;height:500px;background:${C.bg};position:relative;overflow:hidden">
  <svg style="position:absolute;inset:0" width="1500" height="500"><g stroke="${C.c4}" stroke-width="4" fill="none" opacity=".5"><rect x="40" y="36" width="1420" height="384"/><line x1="750" y1="36" x2="750" y2="420"/><circle cx="750" cy="228" r="80"/><rect x="40" y="128" width="150" height="200"/><rect x="1310" y="128" width="150" height="200"/></g></svg>
  <div style="position:absolute;left:120px;top:92px">${logo(0.62)}</div>
  <div style="position:absolute;right:110px;top:98px;text-align:right;direction:rtl;font-family:C">
    <div style="font-size:124px;font-weight:900;line-height:1.05;color:${C.ink}">كورة العالم</div>
    <div style="font-size:64px;font-weight:800;color:${C.g};margin-top:14px">${SLOGAN}</div></div>
  <div style="position:absolute;bottom:0;left:0">${sadu(1500, 60, 'b')}</div></div>`;
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const p = await b.newPage();
  for (const [name, html, w, h] of [['avatar', avatar, 1000, 1000], ['banner', banner, 1500, 500]]) {
    await p.setViewportSize({ width: w, height: h });
    fs.writeFileSync(__dirname + '/t.html', `<html><head><style>@font-face{font-family:C;src:url(${FONT})}*{margin:0;box-sizing:border-box}</style></head><body>${html}</body></html>`);
    await p.goto('file://' + __dirname + '/t.html'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(200);
    await p.screenshot({ path: __dirname + `/${OUT}/STQ_FC-${name}.png` });
  }
  // Preview: the profile as X shows it (banner, round avatar over its bottom-right corner in Arabic).
  await p.setViewportSize({ width: 600, height: 330 });
  const a = 'data:image/png;base64,' + fs.readFileSync(__dirname + '/'+OUT+'/STQ_FC-avatar.png').toString('base64');
  const bn = 'data:image/png;base64,' + fs.readFileSync(__dirname + '/'+OUT+'/STQ_FC-banner.png').toString('base64');
  fs.writeFileSync(__dirname + '/t.html', `<html dir="rtl"><body style="margin:0;background:#000;color:#e7e9ea;font-family:'DejaVu Sans',sans-serif"><img src="${bn}" style="width:600px;height:200px;display:block">
    <img src="${a}" style="position:absolute;top:140px;right:16px;width:120px;height:120px;border-radius:50%;border:4px solid #000">
    <div style="padding:70px 16px 0"><div style="font-weight:800;font-size:20px">STQ FC</div><div style="color:#71767b">@STQ_fc</div><div style="margin-top:8px">${SLOGAN}</div></div></body></html>`);
  await p.goto('file://' + __dirname + '/t.html'); await p.waitForTimeout(200);
  await p.screenshot({ path: __dirname + '/'+OUT+'/preview.png' });
  await b.close();
})();
