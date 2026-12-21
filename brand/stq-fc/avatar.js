const { chromium } = require('playwright');
const fs = require('fs');const {pathToFileURL}=require('url');
const R=__dirname+'/../../assets/';const FONT=pathToFileURL(R+'Cairo.ttf').href;const TEX=pathToFileURL(R+'ball-tex.png').href;
const C = { bg: '#ecdcc3', ink: '#3b2a1e', g: '#1f7a3a' };
const av=(bg,fg,dot,stroke)=>`<div style="width:1000px;height:1000px;background:${bg};display:flex;align-items:center;justify-content:center;font-family:C">
<div style="display:flex;flex-direction:column;align-items:center;font-weight:900;font-size:318px;line-height:.86;color:${fg};direction:ltr;margin-top:-20px"><span>S</span><span>T</span><span style="position:relative"><span style="background:#f6eee0 url(${TEX}) 50% 60%/.82em no-repeat;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:.03em ${stroke}">Q</span><span style="color:${dot};position:absolute;left:100%;bottom:0">.</span></span></div></div>`;
const V={brown:av(C.ink,C.bg,C.g,C.ink),green:av(C.g,C.bg,C.bg,C.ink),beige:av(C.bg,C.ink,C.g,C.ink),black:av('#111111',C.bg,C.g,'#111111')};
(async()=>{const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});const p=await b.newPage({viewport:{width:1000,height:1000}});
for(const [k,h] of Object.entries(V)){fs.writeFileSync(__dirname+'/t.html',`<html><head><style>@font-face{font-family:C;src:url(${FONT})}*{margin:0;box-sizing:border-box}</style></head><body>${h}</body></html>`);
 await p.goto(pathToFileURL(__dirname+'/t.html').href);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(150);await p.screenshot({path:__dirname+`/lt-${k}.png`});}
await b.close();})();
