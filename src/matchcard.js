// The football account's "who wins?" card before a big match (the owner's request): both clubs' badges on our
// pitch, the competition and the kick-off time, and a post in the account's voice asking the fans for their pick.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const Anthropic = require('@anthropic-ai/sdk');
const config = require('./config');
const cost = require('./cost');
const R = require('./render');

const client = new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });
const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The news account (no pitch theme): its purple sport band (logo, ball, slogan, handle), like its other cards.
const NEWS = config.brand.theme !== 'pitch';
const BAND = () => NEWS
  ? `<div class="band nb"><div class="nbox">ST<span>Q.</span></div><svg width="58" height="58" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#fff"/><path fill="#333" d="M12 7.2l3.3 2.4-1.3 3.9h-4l-1.3-3.9zM12 2.6v3.1M21 9.4l-2.9 1M18 19.6l-1.9-2.5M6 19.6l1.9-2.5M3 9.4l2.9 1" stroke="#333" stroke-width="1.3"/></svg><span class="nsl"><b>ما نجنبك شي.</b><i></i><span>${esc(R.HANDLE)}</span></span></div>`
  : `<div class="band">${R.logoHtml(26)}<span class="h">${esc(R.HANDLE)}</span></div>`;
const NEWS_CSS = `.band.nb{background:#4a2377!important;border-left:8px solid #2b1446!important;gap:34px!important}.nbox{border:3px solid #fff;color:#fff;padding:0 6px 3px;font-size:30px;font-weight:900;line-height:.9;direction:ltr}.nbox span{color:#ff6b5e}
.nsl{writing-mode:vertical-rl;transform:rotate(180deg);direction:rtl;display:flex;align-items:center;gap:16px;white-space:nowrap;color:#fff}.nsl b{font-size:38px;font-weight:900}.nsl i{width:10px;height:10px;background:#ff6b5e;transform:rotate(45deg)}.nsl span{font-size:20px;font-weight:700;opacity:.8;direction:ltr}`;

async function grab(u, dir, name) {
  if (!u) return '';
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return '';
    const f = path.join(dir, name + (/\.svg/i.test(u) ? '.svg' : '.png'));
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    return pathToFileURL(f).href;
  } catch { return ''; }
}

const SCHEMA = {
  type: 'object',
  properties: { tweet: { type: 'string' }, home_ar: { type: 'string' }, away_ar: { type: 'string' }, comp_ar: { type: 'string' }, tag: { type: 'string' } },
  required: ['tweet', 'home_ar', 'away_ar', 'comp_ar', 'tag'], additionalProperties: false,
};
const WRITER = `You write the pre-match post of "STQ FC", a Saudi Arabic football account on X, from facts given as JSON. Never add a fact (no form, injuries, stats or history that are not given).
home_ar / away_ar: the clubs as Saudi fans write them (الهلال، النصر، الأهلي، الاتحاد، ريال مدريد...). comp_ar: the competition in Arabic (Saudi Super Cup -> كأس السوبر السعودي, Saudi Pro League -> دوري روشن السعودي). tag: 2-4 Arabic words for the card's ribbon, e.g. "نهائي الليلة" for a final, "قمة الجولة" for two big clubs, else "مباراة اليوم".
tweet (under 250 characters), the account's lively Saudi fan voice:
- line 1: "🔥 | <comp_ar>" (or "🏆 | نهائي <comp_ar>" for a final)
- line 2: "<home_ar> 🆚 <away_ar>"
- line 3: "⏰ <kick-off time as given> بتوقيت السعودية"
- then ONE short line asking the fans who wins, varied, e.g. "مين بياخذها الليلة؟ توقعك بالنتيجة في الردود 👇" or "حط توقعك… واللي يصيب له الفخر 😄"; sometimes (about one in three) add a short football proverb that fits ("الكورة ما تعترف بالأسماء.", "العبرة بالخواتيم.").
- last line: 1-2 hashtags of the clubs or the competition. Never #السعودية. Neutral between the clubs.`;

async function write(m) {
  const res = await client.messages.create({
    model: config.model, max_tokens: 800,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: WRITER, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify({ competition: m.comp, home: m.home, away: m.away, kickoff_riyadh: m.timeText, final: /final|super cup/i.test(m.comp + ' ' + (m.round || '')) }) }],
  });
  cost.claude(res.usage, 'live');
  return JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

// m = { home, away, homeLogo, awayLogo, comp, round, timeText } -> { tweet, file }
async function make(m, outDir) {
  const dir = outDir || fs.mkdtempSync(path.join(os.tmpdir(), 'mc-'));
  const w = await write(m);
  const [hl, al] = [await grab(m.homeLogo, dir, 'home'), await grab(m.awayLogo, dir, 'away')];
  const P = R.P;
  const side = (logo, name) => `<div class="side">${logo ? `<img src="${logo}">` : `<div class="nologo">${esc(name.replace(/^ال/, '').slice(0, 1))}</div>`}<div class="nm">${esc(name)}</div></div>`;
  const body = `<div class="pitch">${R.pitchSvg(1144, 720)}</div>
<div class="tag">${esc(w.tag)}</div><div class="comp">${esc(w.comp_ar)}</div>
<div class="row">${side(hl, w.home_ar)}<div class="vs">VS</div>${side(al, w.away_ar)}</div>
<div class="q">مين بياخذها؟</div><div class="time">⏰ ${esc(m.timeText)} بتوقيت السعودية</div>
${BAND()}`;
  const css = `${R.LOGO_CSS}${NEWS ? NEWS_CSS : ''}
#c{background:#2f6b34}.pitch{position:absolute;left:0;top:0;width:1144px;height:720px;background:repeating-linear-gradient(90deg,#2f6b34 0 143px,#357a3a 143px 286px)}
.pitch svg{opacity:.35!important}.pitch svg *{stroke:#f3ead8!important}
.band{position:absolute;right:0;top:0;width:136px;height:720px;background:${P.bg};border-left:8px solid ${P.ink};display:flex;flex-direction:column;align-items:center;padding-top:24px;gap:30px;box-sizing:border-box}
.band .h{writing-mode:vertical-rl;font-size:26px;font-weight:800;color:${P.ink};direction:ltr;margin-top:160px}
.tag{position:absolute;left:0;right:136px;top:34px;margin:auto;width:max-content;background:${P.q};color:#fff;font-size:30px;font-weight:900;padding:2px 26px 8px;border:4px solid ${P.ink}}
.comp{position:absolute;left:0;right:136px;top:96px;text-align:center;color:#fff;font-size:44px;font-weight:900;text-shadow:0 3px 0 rgba(0,0,0,.35)}
.row{position:absolute;left:0;right:136px;top:180px;display:flex;justify-content:center;align-items:center;gap:60px;direction:rtl}
.side{width:330px;display:flex;flex-direction:column;align-items:center;gap:14px}
.side img{width:230px;height:230px;object-fit:contain;filter:drop-shadow(0 8px 10px rgba(0,0,0,.45));background:rgba(243,234,216,.92);border-radius:50%;padding:22px;border:6px solid ${P.ink}}
.nologo{width:230px;height:230px;border-radius:50%;background:${P.bg};border:6px solid ${P.ink};display:flex;align-items:center;justify-content:center;font-size:90px;font-weight:900;color:${P.ink}}
.nm{background:${P.ink};color:${P.bg};font-size:40px;font-weight:900;padding:0 24px 8px;direction:rtl;white-space:nowrap}
.vs{font-family:STQSerif,serif;font-size:96px;color:${P.bg};text-shadow:0 5px 0 ${P.ink}}
.q{position:absolute;left:0;right:136px;top:560px;text-align:center;color:#fff;font-size:58px;font-weight:900;text-shadow:0 4px 0 rgba(0,0,0,.4)}
.time{position:absolute;left:0;right:136px;top:648px;text-align:center;color:${P.bg};font-size:30px;font-weight:800}`;
  const file = path.join(dir, 'match.png');
  await R.htmlShot(body, css, file, { transparent: false });
  return { tweet: require('./publish').tagsLast(w.tweet), file, summary: `توقعات مباراة ${w.home_ar} و${w.away_ar}` };
}

// The text of a football clip post (the owner's request): what the video itself shows, in our voice, not the
// news story's text again. Facts only from the story, what was seen in the video, and the source posts' own words
// (a crowd figure only when one of them gives it).
const CLIP = `You write the text of a video post for "STQ FC", a Saudi Arabic football account on X. Given: the news story it belongs to, what was seen in the video (checked frames), and the text of the posts the video came from.
Write ONE post (under 220 characters) that tells the viewer what this video shows: who (fans of which club, which player), where (the stadium, the stands), when (before kick-off, after the goal, the celebration). A number (attendance, crowd size, minute) ONLY if one of the given texts states it; never guess one. Describe only what is plainly seen or stated: never feelings or details you cannot be sure of (tears, anger, what a player thinks). For bad news (an injury, a player leaving the pitch hurt, a defeat, a red card) write ONLY the calm fact line: NO closing line, NO wishes or support (no "الدعم كله معك", "سلامات", "يا بطل"), no proverb. Otherwise a lively Saudi fan voice, e.g. "| جماهير النصر تشعل مدرجات الملعب قبل صافرة النهائي 💛🔥" or "| لحظة هدف كريستيانو رونالدو من المدرج… وش هالأجواء؟ 🔥". Sometimes (about one in three) end with a short fitting proverb. Start the text with "| " (the 🎥 is added before it). Last line: 1-2 hashtags of the club or the competition, never #السعودية. Neutral, never mock a club. Output only the post text.`;
async function clipText(story, clips) {
  const res = await client.messages.create({
    model: config.model, max_tokens: 600, output_config: { effort: 'low' },
    system: [{ type: 'text', text: CLIP, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify({ story: story.tweet, seen_in_video: clips.map((c) => c.why || '').filter(Boolean), source_posts: clips.map((c) => (c.text || '').replace(/https?:\/\/\S+/g, '').slice(0, 300)) }) }],
  });
  cost.claude(res.usage, 'clips');
  const t = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  return t.length > 10 ? t.replace(/^🎥\s*/, '').slice(0, 270) : '';
}

// The owner's own update from the match he is watching ("+ إصابة أنجيلو"): written in our voice from his note
// alone (and our recent posts for the teams and the score), nothing added.
const OWNER = `You write a live post for "STQ FC", a Saudi Arabic football account on X. The account owner is watching the match and sends a short note of what just happened. Our recent posts are given for context (teams, competition, score). Write ONE post (under 240 characters): a first line starting with a fitting emoji and " | " (🚑 injury, 🔄 substitution, 🟨/🟥 card, ⚽ goal, ❌ missed chance, 🧤 save, 📺 VAR, ⏸️ half-time), the event in clear Arabic using ONLY the note's facts (add the score line «<home> <h> - <a> <away>» only if the note or our posts give it for now), an optional short line in light Saudi dialect for exciting moments (NONE for injuries or bad news), and last 1-2 hashtags of the clubs or competition. Never add facts. Fix spelling of names the way Saudi fans write them. summary: one short Arabic line. clip_query: Telegram search words for a video of this moment (player's Arabic name OR the club), or "".`;
const OWNER_SCHEMA = { type: 'object', properties: { tweet: { type: 'string' }, summary: { type: 'string' }, clip_query: { type: 'string' } }, required: ['tweet', 'summary', 'clip_query'], additionalProperties: false };
async function ownerPost(note, recent) {
  const res = await client.messages.create({
    model: config.model, max_tokens: 700,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: OWNER_SCHEMA } },
    system: [{ type: 'text', text: OWNER, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify({ note, our_recent_posts: recent }) }],
  });
  cost.claude(res.usage, 'live');
  return JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

// Half-time / full-time card (the owner's request): both badges, the score, and each side's scorers.
// d = { label, comp_ar, home_ar, away_ar, hs, as, homeLogo, awayLogo, scorers_home, scorers_away, pens }
async function scoreCard(d, outDir) {
  const dir = outDir || fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'));
  const [hl, al] = [await grab(d.homeLogo, dir, 'home'), await grab(d.awayLogo, dir, 'away')];
  const P = R.P;
  const side = (logo, name, sc) => `<div class="side">${logo ? `<img src="${logo}">` : `<div class="nologo">${esc(String(name).replace(/^ال/, '').slice(0, 1))}</div>`}<div class="nm">${esc(name)}</div><div class="sc">${esc(sc || '')}</div></div>`;
  const body = `<div class="pitch">${R.pitchSvg(1144, 720)}</div>
<div class="tag">${esc(d.label)}</div><div class="comp">${esc(d.comp_ar)}</div>
<div class="row">${side(hl, d.home_ar, d.scorers_home)}<div class="mid"><div class="score"><span>${d.hs}</span><i>-</i><span>${d.as}</span></div>${d.pens ? `<div class="pens">ركلات الترجيح ${d.pens.home} - ${d.pens.away}</div>` : ''}</div>${side(al, d.away_ar, d.scorers_away)}</div>
${BAND()}`;
  const css = `${R.LOGO_CSS}${NEWS ? NEWS_CSS : ''}
#c{background:#2f6b34}.pitch{position:absolute;left:0;top:0;width:1144px;height:720px;background:repeating-linear-gradient(90deg,#2f6b34 0 143px,#357a3a 143px 286px)}
.pitch svg{opacity:.35!important}.pitch svg *{stroke:#f3ead8!important}
.band{position:absolute;right:0;top:0;width:136px;height:720px;background:${P.bg};border-left:8px solid ${P.ink};display:flex;flex-direction:column;align-items:center;padding-top:24px;gap:30px;box-sizing:border-box}
.band .h{writing-mode:vertical-rl;font-size:26px;font-weight:800;color:${P.ink};direction:ltr;margin-top:160px}
.tag{position:absolute;left:0;right:136px;top:34px;margin:auto;width:max-content;background:${P.q};color:#fff;font-size:32px;font-weight:900;padding:2px 28px 8px;border:4px solid ${P.ink}}
.comp{position:absolute;left:0;right:136px;top:98px;text-align:center;color:#fff;font-size:40px;font-weight:900;text-shadow:0 3px 0 rgba(0,0,0,.35)}
.row{position:absolute;left:0;right:136px;top:170px;display:flex;justify-content:center;align-items:flex-start;gap:40px;direction:rtl}
.side{width:340px;display:flex;flex-direction:column;align-items:center;gap:12px}
.side img{width:200px;height:200px;object-fit:contain;filter:drop-shadow(0 8px 10px rgba(0,0,0,.45));background:rgba(243,234,216,.92);border-radius:50%;padding:20px;border:6px solid ${P.ink}}
.nologo{width:200px;height:200px;border-radius:50%;background:${P.bg};border:6px solid ${P.ink};display:flex;align-items:center;justify-content:center;font-size:84px;font-weight:900;color:${P.ink}}
.nm{background:${P.ink};color:${P.bg};font-size:38px;font-weight:900;padding:0 22px 8px;white-space:nowrap}
.sc{color:#fff;font-size:28px;font-weight:800;text-align:center;line-height:1.5;text-shadow:0 2px 0 rgba(0,0,0,.4);white-space:pre-line}
.mid{margin-top:46px;width:330px;display:flex;flex-direction:column;align-items:center}.score{display:flex;align-items:center;gap:16px;direction:rtl;flex-wrap:nowrap}
.score span{background:${P.bg};color:${P.ink};font-family:STQSerif,serif;font-size:104px;line-height:1;padding:10px 26px 14px;border:6px solid ${P.ink}}
.score i{font-style:normal;color:#fff;font-size:80px;font-weight:900}
.pens{width:100%;text-align:center;color:#fff;font-size:28px;font-weight:900;direction:rtl;margin-top:8px}`;
  const file = path.join(dir, 'score.png');
  await R.htmlShot(body, css, file, { transparent: false });
  return file;
}

module.exports = { make, clipText, ownerPost, scoreCard, _client: client };
