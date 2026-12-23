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
<div class="band">${R.logoHtml(26)}<span class="h">${esc(R.HANDLE)}</span></div>`;
  const css = `${R.LOGO_CSS}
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
  return { tweet: w.tweet, file, summary: `توقعات مباراة ${w.home_ar} و${w.away_ar}` };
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

module.exports = { make, clipText, ownerPost, _client: client };
