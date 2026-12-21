const { chromium } = require('/home/user/stq-bot/node_modules/playwright');
const fs = require('fs');const {pathToFileURL}=require('url');
const R='/home/user/stq-bot/assets/';const FONT=pathToFileURL(R+'Cairo.ttf').href;const TEX=pathToFileURL(R+'ball-tex.png').href;
const C = { bg: '#ecdcc3', ink: '#3b2a1e', g: '#1f7a3a', c4: '#c8a06a' };
const Q=`<span style="background:#f6eee0 url(${TEX}) 50% 60%/.82em no-repeat;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:.03em ${C.ink}">Q</span>`;
const pat=`<div style="position:absolute;inset:-300px;display:flex;flex-wrap:wrap;gap:80px 140px;transform:rotate(-20deg);direction:ltr;align-content:flex-start">${`<span style="font-weight:900;font-size:56px;color:${C.ink};opacity:.045;line-height:1">STQ.</span>`.repeat(160)}</div>`;
const sadu=(w,h)=>`<svg width="${w}" height="${h}" style="display:block"><defs><pattern id="s" width="${h}" height="${h}" patternUnits="userSpaceOnUse"><rect width="${h}" height="${h}" fill="${C.ink}"/><rect width="${h}" height="${h*.09}" fill="${C.c4}"/><path d="M0 ${h*.91} L${h/4} ${h/2} L${h/2} ${h*.91}Z M${h/2} ${h*.09} L${h*.75} ${h/2} L${h} ${h*.09}Z" fill="${C.g}"/><path d="M${h/2} ${h*.26} L${h*.74} ${h/2} L${h/2} ${h*.74} L${h*.26} ${h/2}Z" fill="${C.bg}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#s)"/></svg>`;
const av=(withPat)=>`<div style="width:1000px;height:1000px;background:${C.bg};position:relative;overflow:hidden;font-family:C;display:flex;align-items:center;justify-content:center">${withPat?pat:''}
<div style="position:relative;border:34px solid ${C.ink};width:450px;height:880px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:900;font-size:272px;line-height:.9;color:${C.ink};direction:ltr;padding-bottom:20px"><span>S</span><span>T</span><span style="position:relative">${Q}<span style="color:${C.g};position:absolute;left:100%;bottom:0">.</span></span></div>
<div style="position:absolute;left:0;bottom:0">${sadu(1000,50)}</div></div>`;
(async()=>{const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});const p=await b.newPage({viewport:{width:1000,height:1000}});
for(const [k,h] of [['big-pat',av(true)],['big',av(false)]]){fs.writeFileSync(__dirname+'/t.html',`<html><head><style>@font-face{font-family:C;src:url(${FONT})}*{margin:0;box-sizing:border-box}</style></head><body>${h}</body></html>`);
 await p.goto(pathToFileURL(__dirname+'/t.html').href);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(150);await p.screenshot({path:__dirname+`/${k}.png`});}
await b.close();})();
