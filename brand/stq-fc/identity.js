const { chromium } = require('/home/user/stq-bot/node_modules/playwright');
const fs = require('fs');const {pathToFileURL}=require('url');
const R='/home/user/stq-bot/assets/';const FONT=pathToFileURL(R+'Cairo.ttf').href;const TEX=pathToFileURL(R+'ball-tex.png').href;
const C = { bg: '#ecdcc3', ink: '#3b2a1e', g: '#1f7a3a', c4: '#c8a06a', sub:'#6e5844' };
const Q=(extra='')=>`<span style="background:#f1e7d6 url(${TEX}) 50% 60%/.82em no-repeat;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:.024em ${C.ink};${extra}">Q</span>`;
const sadu = (w, h, id) => `<svg width="${w}" height="${h}" style="display:block"><defs><pattern id="${id}" width="${h}" height="${h}" patternUnits="userSpaceOnUse"><rect width="${h}" height="${h}" fill="${C.ink}"/><rect width="${h}" height="${h*.09}" fill="${C.c4}"/><rect y="${h*.91}" width="${h}" height="${h*.09}" fill="${C.c4}"/><path d="M0 ${h*.91} L${h/4} ${h/2} L${h/2} ${h*.91}Z M${h/2} ${h*.09} L${h*.75} ${h/2} L${h} ${h*.09}Z" fill="${C.g}"/><path d="M${h/2} ${h*.26} L${h*.74} ${h/2} L${h/2} ${h*.74} L${h*.26} ${h/2}Z" fill="${C.bg}"/><path d="M${h/2} ${h*.38} L${h*.62} ${h/2} L${h/2} ${h*.62} L${h*.38} ${h/2}Z" fill="${C.g}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#${id})"/></svg>`;
const pat=(n,fs,gap)=>`<div style="position:absolute;inset:-300px;display:flex;flex-wrap:wrap;gap:${gap};transform:rotate(-20deg);direction:ltr;align-content:flex-start">${`<span style="font-weight:900;font-size:${fs}px;color:${C.ink};opacity:.045;line-height:1">STQ.</span>`.repeat(n)}</div>`;
const avatar=(fc)=>`<div style="width:1000px;height:1000px;background:${C.bg};position:relative;overflow:hidden;font-family:C">${pat(160,56,'80px 140px')}
 <div style="position:absolute;left:50%;top:${fc?44:47}%;transform:translate(-50%,-50%);border:22px solid ${C.ink};padding:${fc?'26px 60px 30px':'34px 70px 40px'};display:flex;flex-direction:column;align-items:center;font-weight:900;font-size:${fc?190:215}px;line-height:.98;color:${C.ink};direction:ltr">
  <span>S</span><span>T</span><span style="position:relative">${Q()}<span style="color:${C.g};position:absolute;left:100%;bottom:0">.</span></span>
  ${fc?`<span style="margin-top:14px;background:${C.g};color:${C.bg};font-size:96px;line-height:1;padding:6px 26px 14px;letter-spacing:4px">FC</span>`:''}</div>
 <div style="position:absolute;left:0;bottom:0">${sadu(1000,74,'a')}</div></div>`;
const banner=`<div style="width:1500px;height:500px;background:${C.bg};position:relative;overflow:hidden;font-family:C">${pat(260,40,'60px 110px')}
 <div style="position:absolute;right:230px;top:40px;direction:rtl;text-align:right">
  <div style="direction:ltr;font-size:175px;font-weight:900;line-height:.95;color:${C.ink};display:flex;justify-content:flex-end;align-items:flex-end">ST${Q()}<span style="color:${C.g}">.</span><span style="font-size:.42em;line-height:1;background:${C.g};color:${C.bg};padding:.04em .22em .14em;margin-left:.14em;margin-bottom:.12em;letter-spacing:.04em">FC</span></div>
  <div style="font-size:54px;font-weight:900;color:${C.ink};margin-top:0;line-height:1.3">ما نجنبك <span style="color:${C.g}">هدف.</span></div></div>
 <div style="position:absolute;left:745px;top:70px;width:4px;height:260px;background:${C.sub};opacity:.45"></div>
 <div style="position:absolute;right:835px;top:105px;direction:rtl;text-align:right">
  <div style="font-size:90px;font-weight:900;color:${C.ink};line-height:1.1;border-bottom:7px solid ${C.g};padding-bottom:6px">كورة العالم</div>
  <div style="font-size:34px;font-weight:800;color:${C.ink};margin-top:18px">أول بأول</div></div>
 <div style="position:absolute;left:0;bottom:0">${sadu(1500,60,'b')}</div></div>`;
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const p = await b.newPage();
  const shot=async(name,html,w,h)=>{await p.setViewportSize({width:w,height:h});fs.writeFileSync(__dirname+'/t.html',`<html><head><style>@font-face{font-family:C;src:url(${FONT})}*{margin:0;box-sizing:border-box}</style></head><body>${html}</body></html>`);
    await p.goto(pathToFileURL(__dirname+'/t.html').href);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(200);await p.screenshot({path:__dirname+'/'+name});};
  await shot('avatar.png',avatar(false),1000,1000);await shot('avatar-fc.png',avatar(true),1000,1000);await shot('banner.png',banner,1500,500);
  const d=(f)=>'data:image/png;base64,'+fs.readFileSync(__dirname+'/'+f).toString('base64');
  const prof=(av)=>`<div style="position:relative;width:600px;height:330px;background:#000"><img src="${d('banner.png')}" style="width:600px;height:200px;display:block">
    <img src="${d(av)}" style="position:absolute;top:140px;right:16px;width:120px;height:120px;border-radius:50%;border:4px solid #000">
    <div dir="rtl" style="padding:70px 16px 0;color:#e7e9ea;font-family:'DejaVu Sans',sans-serif"><div style="font-weight:800;font-size:20px">STQ FC</div><div style="color:#71767b">@STQ_fc</div></div></div>`;
  await shot('preview.png',`<div style="display:flex;gap:20px;background:#222;padding:20px">${prof('avatar.png')}</div>`,640,370);
  await b.close();
})();
