// Live match updates for the football account (config "live"): goals, red cards, yellow cards and the final
// score, read from ESPN's free public scoreboard (no key, no cost). Each event becomes one post, written by
// Claude in the account's voice from the facts ESPN gives (never more), with the scorer's free photo when
// there is one; the bot then looks for the goal's video on Telegram like for any story.
//
// config.live = {
//   leagues: ["ksa.1", "eng.1", ...]        ESPN league codes to watch
//   allMatches: ["ksa.1"]                   leagues where every match is covered; elsewhere only bigClubs
//   bigClubs: ["Real Madrid", ...]          ESPN team names (part of the name is enough)
//   cards: ["ksa.1"]                        leagues where yellow cards are posted (red cards: everywhere covered)
//   maxPerDay: 120                          live posts a day (separate from the news limit)
// }
const Anthropic = require('@anthropic-ai/sdk');
const config = require('./config');
const cost = require('./cost');

const client = new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });
// The same scoreboard is served from several ESPN hosts; some refuse servers' addresses (403), so each is tried
// in turn with a browser's headers, and the one that worked is used first next time.
const HOSTS = ['https://site.api.espn.com', 'https://site.web.api.espn.com', 'http://site.api.espn.com'];
let hostFirst = 0;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9',
  Origin: 'https://www.espn.com', Referer: 'https://www.espn.com/',
};
const MIN = 60e3;

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

async function getBoard(league, day) {
  const errs = [];
  for (let k = 0; k < HOSTS.length; k++) {
    const i = (hostFirst + k) % HOSTS.length;
    try {
      const r = await fetch(`${HOSTS[i]}/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${day}`, { signal: AbortSignal.timeout(20000), headers: HEADERS });
      if (r.ok) { hostFirst = i; return r.json(); }
      errs.push(`${HOSTS[i].replace(/^https?:\/\//, '')} ${r.status}`);
    } catch (e) { errs.push(`${HOSTS[i].replace(/^https?:\/\//, '')} ${e.message}`); }
  }
  throw new Error(`ESPN ${league}: ${errs.join(', ')}`);
}

async function scoreboard(league) {
  const now = new Date();
  // Late kick-offs run past midnight UTC: early in the UTC day, yesterday's list too.
  const days = [ymd(now)];
  if (now.getUTCHours() < 6) days.push(ymd(new Date(now - 24 * 3600e3)));
  const out = [];
  for (const d of days) {
    const j = await getBoard(league, d);
    out.push(...(j.events || []).map((e) => ({ ...e, league, leagueName: (j.leagues && j.leagues[0] && j.leagues[0].name) || league })));
  }
  return out;
}

// One ESPN event -> the facts we use.
function readMatch(e) {
  const c = (e.competitions || [])[0] || {};
  const side = (h) => (c.competitors || []).find((x) => x.homeAway === h) || {};
  const H = side('home'), A = side('away');
  const st = (c.status || e.status || {}).type || {};
  const teams = { [H.id]: (H.team || {}).displayName, [A.id]: (A.team || {}).displayName };
  const byTeamId = (id) => teams[id] || '';
  return {
    id: String(e.id), league: e.league, leagueName: e.leagueName,
    home: (H.team || {}).displayName || '', away: (A.team || {}).displayName || '',
    homeLogo: (H.team || {}).logo || '', awayLogo: (A.team || {}).logo || '',
    hs: Number(H.score || 0), as: Number(A.score || 0),
    state: st.state, completed: !!st.completed, statusText: st.shortDetail || st.detail || '',
    half: st.name === 'STATUS_HALFTIME' || /^HT$|half/i.test(st.shortDetail || ''),
    details: (c.details || []).map((d, i) => ({
      key: `${(d.type || {}).id || ''}:${(d.clock || {}).value || ''}:${((d.athletesInvolved || [])[0] || {}).id || i}`,
      type: (d.type || {}).text || '', minute: (d.clock || {}).displayValue || '',
      team: byTeamId((d.team || {}).id), player: ((d.athletesInvolved || [])[0] || {}).displayName || '',
      goal: !!d.scoringPlay, own: !!d.ownGoal, pen: !!d.penaltyKick, shootout: !!d.shootout,
      red: !!d.redCard, yellow: !!d.yellowCard,
    })),
  };
}

const L = () => config.live || {};
function covered(m) {
  const cfg = L();
  if ((cfg.allMatches || []).includes(m.league)) return true;
  // Whole words only ("Napoli" must not match "Anapolina").
  const big = (cfg.bigClubs || []).map((b) => new RegExp(`(^|[^\\p{L}])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu'));
  return [m.home, m.away].some((t) => big.some((re) => re.test(t)));
}

// What happened since we last looked: new goals/cards and the final whistle.
function newEvents(m, seen) {
  const out = [];
  const cards = (L().cards || []).includes(m.league);
  for (const d of m.details) {
    if (seen.keys.includes(d.key) || d.shootout) continue;
    seen.keys.push(d.key);
    if (d.goal) out.push({ kind: 'goal', d });
    else if (d.red) out.push({ kind: 'red', d });
    else if (d.yellow && cards) out.push({ kind: 'yellow', d });
  }
  // The team whose score went up (an own goal is listed under the player, of the other team): from the
  // score change when exactly one goal is new, else the team ESPN lists.
  const goals = out.filter((e) => e.kind === 'goal');
  if (goals.length === 1 && seen.hs != null) {
    if (m.hs > seen.hs && m.as === seen.as) goals[0].scoring = m.home;
    else if (m.as > seen.as && m.hs === seen.hs) goals[0].scoring = m.away;
  }
  for (const g of goals) if (!g.scoring) g.scoring = g.d.own ? (g.d.team === m.home ? m.away : m.home) : g.d.team;
  seen.hs = m.hs; seen.as = m.as;
  if (m.half && !seen.half && !m.completed) { seen.half = true; out.push({ kind: 'half' }); }
  if (m.completed && !seen.final) { seen.final = true; out.push({ kind: 'final' }); }
  return out;
}

const SCHEMA = {
  type: 'object',
  properties: {
    tweet: { type: 'string' }, summary: { type: 'string' }, headline: { type: 'string' },
    player_wiki: { type: 'string' }, player_ar: { type: 'string' }, clip_query: { type: 'string' }, hashtags_ok: { type: 'boolean' },
    crowd_query: { type: 'string' }, crowd_tweet: { type: 'string' },
    home_ar: { type: 'string' }, away_ar: { type: 'string' }, comp_ar: { type: 'string' }, scorers_home: { type: 'string' }, scorers_away: { type: 'string' },
  },
  required: ['tweet', 'summary', 'headline', 'player_wiki', 'player_ar', 'clip_query', 'hashtags_ok', 'crowd_query', 'crowd_tweet', 'home_ar', 'away_ar', 'comp_ar', 'scorers_home', 'scorers_away'],
  additionalProperties: false,
};
const WRITER = `You write live match updates for "STQ FC", a Saudi Arabic football account on X, from facts given as JSON (from a live scoreboard). The facts are all you know: never add a fact, a quote, an assist, a record or a stat that is not given.
Names the way Saudi fans write them: الهلال، النصر، الاتحاد، الأهلي، الشباب، الاتفاق، القادسية، التعاون، ريال مدريد، برشلونة، مانشستر سيتي، ليفربول، أرسنال، تشيلسي، مانشستر يونايتد، بايرن ميونخ، باريس سان جيرمان، يوفنتوس، إنتر ميلان، ميلان. Players in their usual Arabic spelling (Cristiano Ronaldo -> كريستيانو رونالدو). Competition in Arabic (Saudi Pro League -> دوري روشن السعودي, Saudi Super Cup -> كأس السوبر السعودي, King's Cup -> كأس الملك).
tweet (under 240 characters):
- goal: first line "⚽ هدف <scoring team>!" (excitement welcome, e.g. "⚽ هدددف للهلال 🔥"; never use "!"), then a line "<player> <minute>" (add "(ركلة جزاء)" for a penalty; for an own goal write "(بالخطأ في مرماه)"); the team in the first line is always scoring_team), then the score line.
- red: first line "🟥 طرد | <player> (<player_team>) <minute>", then the score line.
- yellow: first line "🟨 إنذار | <player> (<player_team>) <minute>", then the score line. Calm, no excitement line.
- half: first line "⏸️ نهاية الشوط الأول", then the score line, then, if there were goals, "الأهداف: <player minute، ...>" (only from the facts). No closing line unless the half was exciting.
- final: first line "⏱️ نهاية المباراة", then the score line (if penalty_shootout is given, add a line "بركلات الترجيح <home> - <away>" and the winner), then, if there were goals, "الأهداف: <player minute، ...>" for each team (only from the facts).
- The score line is always «<home team> <home score> - <away score> <away team>» in that order (home first), with the numbers exactly as given.
- After that, for a goal, a red card or a final with a winner, you may add ONE short line in light Saudi dialect with the feeling of the stands (vary it, e.g. "المدرج ولّع 🔥", "ريمونتادا في الطريق؟", "ثلاث نقاط ذهبية 💪"); never mock a club or a player. Sometimes (not every post, about one in three, when it fits) that closing line is a short wise saying or football proverb that fits the moment instead, in Arabic or light Saudi dialect (e.g. "الكورة تعطي اللي يعطيها.", "اللي ما يسجّل، يتسجّل عليه.", "المباراة ما تنتهي إلا بصافرة الحكم.", "العبرة بالخواتيم."); vary it and never invent a quote attributed to a real person.
- No closing line or proverb for a red card, a yellow card or an own goal against a team (calm).
- Last line, always the very last, nothing after it: 1-2 hashtags: the clubs (#الهلال #النصر) or the competition (#دوري_روشن). Never #السعودية.
summary: one short Arabic line of the event (for duplicate checks). headline: the event in a few Arabic words.
player_wiki: the exact English Wikipedia title of the player (e.g. "Aleksandar Mitrović"), "" for the final or half-time or if unsure. player_ar: the player's Arabic name, "" for the final or half-time.
clip_query: for a goal, words to find its video in Telegram posts: the scorer's Arabic name OR his common short name OR the two clubs, separated by " OR " (e.g. "ميتروفيتش OR هدف الهلال"); "" otherwise.
crowd_query: for a goal or a final, words to find videos of the celebrating fans in the stands in Telegram posts: for the scoring team (for a final, the winner; "" for a draw) "جمهور <club>" OR "مدرج <club>" OR "<club fans' Arabic nickname if well known, e.g. الأهلاوية، النصراوية، الهلالية، الاتحادية>" OR "تيفو <club>", separated by " OR "; "" for a red or yellow card.
home_ar / away_ar / comp_ar: the two clubs and the competition in Arabic (for every event).
scorers_home / scorers_away: for half and final only, each team's goals from the facts, one per line as "<player Arabic short name> <minute>" (an own goal goes to the team it counted for, with "(ع.م)"), "" for none or other events.
crowd_tweet: with crowd_query, a short Arabic post for those fan videos (under 140 characters), lively Saudi fan voice, starting "🎥 | " (e.g. "🎥 | المدرج الأهلاوي بعد الهدف… ولّعت 🔥" or "🎥 | احتفالات الجماهير النصراوية بالتتويج 💛"), then 1-2 hashtags of the club; "" when crowd_query is "".`;

async function write(m, ev) {
  const facts = {
    event: ev.kind, competition: m.leagueName, ...(m.pens ? { penalty_shootout: m.pens } : {}), home: m.home, away: m.away, home_score: m.hs, away_score: m.as,
    ...(ev.d ? { player: ev.d.player, player_team: ev.d.team, minute: ev.d.minute, penalty: ev.d.pen, own_goal: ev.d.own, ...(ev.scoring ? { scoring_team: ev.scoring } : {}) } : {}),
    ...(ev.kind === 'final' || ev.kind === 'half' ? { goals: m.details.filter((d) => d.goal && !d.shootout).map((d) => ({ player: d.player, team: d.team, minute: d.minute, penalty: d.pen, own_goal: d.own })) } : {}),
  };
  const res = await client.messages.create({
    model: config.model, max_tokens: 1500,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: WRITER, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(facts) }],
  });
  cost.claude(res.usage, 'live');
  if (res.stop_reason !== 'end_turn') throw new Error('writer stopped: ' + res.stop_reason);
  return JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

let busy = false;
let nextAt = 0;

// One covered match: post what is new since the last look. Returns true while the match is being played.
async function handle(state, post, m) {
  const cfg = L();
  if (m.state === 'pre') return false;
  let seen = state.live[m.id];
  if (!seen) {
    // First look at a match already going (or over) when the bot starts: remember what is there,
    // post only what happens from now on.
    state.live[m.id] = { at: Date.now(), keys: m.details.map((d) => d.key), final: m.completed, half: m.half, hs: m.hs, as: m.as };
    return m.state === 'in';
  }
  seen.at = Date.now();
  for (const ev of newEvents(m, seen)) {
    const day = new Date().toISOString().slice(0, 10);
    state.liveDaily = state.liveDaily || {};
    if ((state.liveDaily[day] || 0) >= (cfg.maxPerDay || 120)) { console.log('[live] daily limit reached'); break; }
    try {
      const w = await write(m, ev);
      w.tweet = require('./publish').tagsLast(w.tweet);
      if (w.crowd_tweet) w.crowd_tweet = require('./publish').tagsLast(w.crowd_tweet);
      const people = w.player_wiki && !['final', 'half'].includes(ev.kind) ? [{ name: w.player_ar || ev.d.player, wiki: w.player_wiki, role: '', role_iso: '' }] : [];
      const story = {
        live: true, tweet: w.tweet, summary: w.summary, urgent: false, speaker: 'media_report', reply: '',
        clip_query: ev.kind === 'goal' ? w.clip_query : '',
        card: { kind: 'sport', place: '', iso: '', iso2: '', city: '', lat: null, lon: null, headline: w.headline, sub: '', link: '',
          visual: people.length ? 'people' : 'flag', people, image: { wiki: '', query: '', logo: false, label: '' } },
      };
      // Only fresh footage: posted after this moment, and showing this match (checked on the frames).
      story.since = Date.now() - 3 * MIN;
      story.clipNote = `The video must be from today's match ${m.home} vs ${m.away} (${m.leagueName}), score now ${m.hs}-${m.as}${ev.d ? `, the ${ev.kind} at ${ev.d.minute} by ${ev.d.player}` : ''}.`;
      // Fans in the stands: at most 2 searches a match (the first goals or the final), posted as their own clip post.
      if (w.crowd_query && w.crowd_tweet && (ev.kind === 'goal' || ev.kind === 'final') && (seen.crowd || 0) < 2) {
        seen.crowd = (seen.crowd || 0) + 1;
        story.crowd = { live: true, tweet: w.crowd_tweet, summary: `فيديو جماهير ${ev.scoring || m.home + ' و' + m.away} يحتفلون في المدرج (${m.home} - ${m.away})`,
          clip_query: w.crowd_query, since: story.since, clipNote: `The video must show fans in the stands at today's match ${m.home} vs ${m.away}, not another day or stadium.`, urgent: false, speaker: 'media_report', reply: '', card: { ...story.card, people: [], visual: 'flag' } };
      }
      // Half-time and full-time: our score card (badges, score, scorers) with the post, not a plain text.
      if (ev.kind === 'half' || ev.kind === 'final') {
        const file = await require('./matchcard').scoreCard({ label: ev.kind === 'half' ? 'نهاية الشوط الأول' : 'نهاية المباراة', comp_ar: w.comp_ar, home_ar: w.home_ar || m.home, away_ar: w.away_ar || m.away,
          hs: m.hs, as: m.as, homeLogo: m.homeLogo, awayLogo: m.awayLogo, scorers_home: w.scorers_home, scorers_away: w.scorers_away, pens: m.pens });
        console.log(`[live] ${m.home} ${m.hs}-${m.as} ${m.away}: ${ev.kind} (card)`);
        if (DRY) await require('./notify').notify(w.tweet, { title: 'STQ FC - نتيجة', files: [file] });
        else await require('./x').postWithImage(w.tweet, file, `${m.home} ${m.hs}-${m.as} ${m.away}`);
        state.published = state.published || [];
        state.published.push({ at: Date.now(), summary: w.summary, headline: w.headline, live: true, story: { summary: w.summary, tweet: w.tweet, card: story.card, urgent: false } });
        state.liveDaily[day] = (state.liveDaily[day] || 0) + 1;
        continue;
      }
      console.log(`[live] ${m.home} ${m.hs}-${m.as} ${m.away}: ${ev.kind}`, ev.d ? `${ev.d.player} ${ev.d.minute}` : '');
      await post(story);
      state.liveDaily[day] = (state.liveDaily[day] || 0) + 1;
    } catch (err) { console.warn('[live] post failed:', err.message); }
  }
  return m.state === 'in';
}

// ---- "Who wins?" card, once a match, 15-70 minutes before kick-off: for matches with a big club, and cup finals.
const DRY = String(process.env.DRY_RUN || 'true').toLowerCase() !== 'false';
const riyadhTime = (t) => new Date(t).toLocaleTimeString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit' });
async function maybePreview(state, x, force) {
  const cfg = L();
  if (cfg.previews === false) return;
  state.previews = state.previews || {};
  if (state.previews[x.key]) return;
  const left = x.t - Date.now();
  if (!force && (x.done || left > 70 * MIN || left < 15 * MIN)) return;
  const big = (cfg.bigClubs || []).map((b) => new RegExp(`(^|[^\\p{L}])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu'));
  const isBig = [x.home, x.away].some((t) => big.some((re) => re.test(t))) || /super cup|final/i.test(`${x.comp} ${x.round || ''}`);
  if (!force && !isBig) return;
  const day = new Date().toISOString().slice(0, 10);
  state.previewDaily = state.previewDaily && state.previewDaily.day === day ? state.previewDaily : { day, n: 0 };
  if (!force && state.previewDaily.n >= (cfg.maxPreviews || 6)) return;
  state.previews[x.key] = Date.now();
  state.previewDaily.n++;
  for (const [k, v] of Object.entries(state.previews)) if (Date.now() - v > 3 * 86400e3) delete state.previews[k];
  try {
    const r = await require('./matchcard').make({ ...x, timeText: riyadhTime(x.t) });
    console.log(`[live] preview: ${x.home} - ${x.away}`);
    if (DRY) await require('./notify').notify(r.tweet, { title: 'STQ FC - بطاقة مباراة', files: [r.file] });
    else await require('./x').postWithImage(r.tweet, r.file, `${x.home} - ${x.away}`);
  } catch (e) { console.warn('[live] preview failed:', e.message); }
}

// ---- API-Football (free plan: 100 requests a day; key APIFOOTBALL_KEY in .env) ----
// The day's Saudi fixtures are read every 3 hours; while a covered match is on (5 minutes before kick-off
// until it ends), one request reads all of them with their events, as often as the day's budget allows.
const APIF = 'https://v3.football.api-sports.io/';
let apifNext = 0, apifSched = { at: 0, list: [] };
async function apifGet(state, q) {
  const r = await fetch(APIF + q, { headers: { 'x-apisports-key': process.env.APIFOOTBALL_KEY }, signal: AbortSignal.timeout(20000) });
  const day = new Date().toISOString().slice(0, 10);
  const b = state.apif = state.apif && state.apif.day === day ? state.apif : { day, used: 0 };
  b.used++;
  const left = Number(r.headers.get('x-ratelimit-requests-remaining'));
  if (Number.isFinite(left)) b.left = left;
  const j = await r.json();
  const err = j.errors && (Array.isArray(j.errors) ? j.errors.join(' ') : Object.values(j.errors).join(' '));
  if (!r.ok || err) throw new Error(`${r.status} ${err || ''}`);
  return j.response || [];
}
const SAUDI_CLUB = /^al[- ]?(hilal|nassr|ittihad|ahli|shabab|ettifaq|qadsiah|qadisiyah|taawoun)/i;
const apifCovered = (f) => (/saudi/i.test(f.league.country || '') && /pro league|super cup|king/i.test(f.league.name || '')
  && !/division|youth|u\d|women/i.test(f.league.name || ''))
  // Saudi clubs abroad: AFC Champions League and other club cups.
  || (/afc|champions|club world|arab/i.test(f.league.name || '') && (SAUDI_CLUB.test(f.teams.home.name) || SAUDI_CLUB.test(f.teams.away.name)));
const AR_LEAGUE = (n) => /afc|champions|world|arab/i.test(n) ? n : /super cup/i.test(n) ? 'Saudi Super Cup' : /king/i.test(n) ? "King's Cup" : 'Saudi Pro League';
function apifMatch(f) {
  const st = f.fixture.status.short;
  const done = ['FT', 'AET', 'PEN'].includes(st);
  const pre = ['TBD', 'NS', 'PST', 'CANC', 'ABD', 'AWD', 'WO'].includes(st);
  const teamName = (id) => (id === f.teams.home.id ? f.teams.home.name : f.teams.away.name);
  const pens = f.score && f.score.penalty && f.score.penalty.home != null ? f.score.penalty : null;
  return {
    id: 'apif:' + f.fixture.id, league: /pro league/i.test(f.league.name) ? 'ksa.1' : 'ksa.cup', leagueName: AR_LEAGUE(f.league.name),
    home: f.teams.home.name, away: f.teams.away.name, homeLogo: f.teams.home.logo || '', awayLogo: f.teams.away.logo || '', hs: Number(f.goals.home || 0), as: Number(f.goals.away || 0),
    state: pre ? 'pre' : done ? 'post' : 'in', completed: done, statusText: st, half: st === 'HT', pens: st === 'PEN' && pens ? pens : null,
    details: (f.events || []).map((e, i) => {
      const goal = e.type === 'Goal' && !/missed/i.test(e.detail || '');
      const minute = `${e.time.elapsed}${e.time.extra ? '+' + e.time.extra : ''}'`;
      return {
        key: `${e.type}:${e.detail}:${e.time.elapsed}:${e.time.extra || 0}:${(e.player && (e.player.id || e.player.name)) || i}`,
        type: e.detail || e.type, minute, team: teamName(e.team && e.team.id), player: (e.player && e.player.name) || '',
        goal, own: /own goal/i.test(e.detail || ''), pen: /penalty/i.test(e.detail || ''), shootout: /shootout/i.test(e.comments || ''),
        red: e.type === 'Card' && /red|second yellow/i.test(e.detail || ''), yellow: e.type === 'Card' && /^yellow/i.test(e.detail || ''),
      };
    }),
  };
}
async function apifTick(state, post) {
  if (!process.env.APIFOOTBALL_KEY || Date.now() < apifNext) return;
  const now = Date.now();
  if (now - apifSched.at > 3 * 3600e3 || new Date(apifSched.at).getUTCDate() !== new Date(now).getUTCDate()) {
    const d = new Date(now).toISOString().slice(0, 10);
    apifSched = { at: now, list: (await apifGet(state, `fixtures?date=${d}`)).filter(apifCovered)
      .map((f) => ({ id: f.fixture.id, t: f.fixture.timestamp * 1000, done: ['FT', 'AET', 'PEN', 'CANC', 'PST', 'ABD'].includes(f.fixture.status.short),
        home: f.teams.home.name, away: f.teams.away.name, homeLogo: f.teams.home.logo, awayLogo: f.teams.away.logo, comp: AR_LEAGUE(f.league.name), round: f.league.round || '' }))
      // config live.saudiBigOnly (the news account): only the big clubs' Saudi matches, not the whole league.
      .filter((x) => !L().saudiBigOnly || covered({ league: 'apif', home: x.home.replace(/-/g, ' '), away: x.away.replace(/-/g, ' ') })) };
    console.log(`[live] API-Football: ${apifSched.list.length} Saudi matches today`);
    for (const x of apifSched.list) console.log(`[live]   ${x.home} - ${x.away} ${new Date(x.t).toISOString().slice(11, 16)} UTC`);
  }
  for (const x of apifSched.list) await maybePreview(state, { ...x, key: 'apif:' + x.id });
  const active = apifSched.list.filter((x) => !x.done && now > x.t - 5 * MIN && now < x.t + 200 * MIN);
  if (!active.length) {
    const next = apifSched.list.filter((x) => !x.done && x.t - 5 * MIN > now).map((x) => x.t - 5 * MIN);
    apifNext = Math.min(next.length ? Math.min(...next) : Infinity, apifSched.at + 3 * 3600e3);
    return;
  }
  // The free plan refuses "ids" (several at once): one request per match ("id" returns its events too).
  const fx = [];
  for (const x of active) fx.push(...await apifGet(state, `fixtures?id=${x.id}`));
  for (const f of fx) {
    const m = apifMatch(f);
    await handle(state, post, m);
    if (m.completed) { const x = apifSched.list.find((y) => y.id === f.fixture.id); if (x) x.done = true; }
  }
  // Spread what is left of the day's requests over what is left of today's match time.
  const end = Math.max(...apifSched.list.filter((x) => !x.done).map((x) => x.t + 150 * MIN), now);
  const left = Math.max(1, (state.apif.left ?? (100 - state.apif.used)) - 8);
  const every = Math.min(15, Math.max(1.5, (end - now) / MIN / (left / active.length)));
  apifNext = now + every * MIN;
}
// post(story) is the bot's own posting (publish, remember, look for the video). Returns nothing.
async function tick(state, post) {
  const cfg = L();
  if (busy) return;
  busy = true;
  try {
    state.live = state.live || {};
    // Saudi matches: API-Football (ESPN has no Saudi competitions), on its own budget-aware clock.
    try { await apifTick(state, post); } catch (e) { console.warn('[live] API-Football:', e.message); apifNext = Date.now() + 5 * MIN; }
    if (!cfg.leagues || !cfg.leagues.length || Date.now() < nextAt) return;
    let playing = false;
    const failed = [];
    for (const lg of cfg.leagues) {
      let events = [];
      try { events = await scoreboard(lg); } catch (e) { failed.push(e.message); continue; }
      for (const e of events) {
        const m = readMatch(e);
        if (!covered(m)) continue;
        if (m.state === 'pre') {
          const c = (e.competitions || [])[0] || {};
          const logo = (h) => (((c.competitors || []).find((x) => x.homeAway === h) || {}).team || {}).logo || '';
          await maybePreview(state, { key: m.id, t: Date.parse(e.date), home: m.home, away: m.away, homeLogo: logo('home'), awayLogo: logo('away'), comp: m.leagueName });
        }
        if (await handle(state, post, m)) playing = true;
      }
    }
    if (failed.length) console.warn(`[live] ${failed.length}/${cfg.leagues.length} leagues not read: ${failed[0]}`);
    // Forget matches older than 2 days.
    for (const [id, s] of Object.entries(state.live)) if (Date.now() - s.at > 48 * 3600e3) delete state.live[id];
    // Every minute while a covered match is on, every 5 minutes otherwise.
    nextAt = Date.now() + (playing ? 1 : 5) * MIN;
  } finally { busy = false; }
}

module.exports = { tick, readMatch, newEvents, covered, apifMatch };

// Check from the server: node src/live.js            -> what ESPN answers for each watched league (today)
//                         node src/live.js 20261226   -> another day
//                         node src/live.js ksa.super_cup ita.super_cup 20261222  -> other league codes
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    // node src/live.js apif [YYYY-MM-DD]: does the API-Football key work, and which Saudi matches it has that day.
    // The key is APIFOOTBALL_KEY in .env (the owner types it there; it is never written in the chat).
    if (args[0] === 'apif') {
      const key = process.env.APIFOOTBALL_KEY;
      if (!key) return console.log('❌ ما فيه APIFOOTBALL_KEY في ملف .env');
      const get = async (q) => {
        const r = await fetch(`https://v3.football.api-sports.io/${q}`, { headers: { 'x-apisports-key': key }, signal: AbortSignal.timeout(20000) });
        const j = await r.json();
        const err = j.errors && Object.values(j.errors).join(' ');
        if (!r.ok || err) throw new Error(`${r.status} ${err || ''}`);
        return j;
      };
      try {
        const st = (await get('status')).response || {};
        const rq = st.requests || {};
        console.log(`✅ المفتاح شغال: الخطة ${(st.subscription || {}).plan || '?'}، الطلبات اليوم ${rq.current ?? '?'}/${rq.limit_day ?? '?'}`);
        const d = args[1] || new Date().toISOString().slice(0, 10);
        const fx = ((await get(`fixtures?date=${d}&timezone=Asia/Riyadh`)).response || [])
          .filter((f) => /saudi/i.test(f.league.country || '') || /^Al[- ]/.test(f.teams.home.name + ' ' + f.teams.away.name) && /saudi/i.test(f.league.name));
        console.log(`   مباريات سعودية في ${d}: ${fx.length}` + fx.slice(0, 10).map((f) => `\n   ${f.teams.home.name} ${f.goals.home ?? ''}-${f.goals.away ?? ''} ${f.teams.away.name} [${f.league.name} #${f.league.id}] ${f.fixture.status.short} ${f.fixture.date.slice(11, 16)}`).join(''));
      } catch (e) { console.log(`❌ API-Football ${e.message}`); }
      return;
    }
    // node src/live.js preview: the "who wins?" card of the next Saudi match today, sent now (a test; not posted to X).
    if (args[0] === 'preview') {
      process.env.DRY_RUN = 'true';
      const state = {};
      const d = new Date().toISOString().slice(0, 10);
      const list = (await apifGet(state, `fixtures?date=${d}`)).filter(apifCovered).filter((f) => f.fixture.status.short === 'NS' || true);
      const f = list.find((x) => x.fixture.status.short === 'NS') || list[0];
      if (!f) return console.log('ما فيه مباراة سعودية اليوم');
      await maybePreview(state, { key: 't', t: f.fixture.timestamp * 1000, home: f.teams.home.name, away: f.teams.away.name, homeLogo: f.teams.home.logo, awayLogo: f.teams.away.logo, comp: AR_LEAGUE(f.league.name), round: f.league.round || '' }, true);
      await require('./render').closeBrowser();
      return console.log('✅ أرسلتها لك على تيليجرام');
    }
    // node src/live.js sofa [YYYY-MM-DD]: does SofaScore answer this server? (a possible second source)
    if (args[0] === 'sofa') {
      const d = args[1] || new Date().toISOString().slice(0, 10);
      try {
        const r = await fetch(`https://api.sofascore.com/api/v1/sport/football/scheduled-events/${d}`, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
        if (!r.ok) return console.log(`❌ SofaScore ${r.status}`);
        const ev = (await r.json()).events || [];
        const sa = ev.filter((e) => /saudi/i.test(((e.tournament || {}).category || {}).name || '') || /al[- ](hilal|nassr|ittihad|ahli)/i.test(`${e.homeTeam && e.homeTeam.name} ${e.awayTeam && e.awayTeam.name}`));
        console.log(`✅ SofaScore: ${ev.length} مباراة في ${d}، منها سعودية ${sa.length}` + sa.slice(0, 8).map((e) => `\n   ${e.homeTeam.name} ${(e.homeScore || {}).current ?? ''}-${(e.awayScore || {}).current ?? ''} ${e.awayTeam.name} [${(e.tournament || {}).name}] ${(e.status || {}).description || ''}`).join(''));
      } catch (e) { console.log(`❌ SofaScore ${e.message}`); }
      return;
    }
    const day = args.find((a) => /^\d{8}$/.test(a));
    const codes = args.filter((a) => !/^\d{8}$/.test(a));
    for (const lg of codes.length ? codes : L().leagues || []) {
      try {
        const j = await getBoard(lg, day || ymd(new Date()));
        const ms = (j.events || []).map((e) => readMatch({ ...e, league: lg }));
        const yes = ms.filter(covered), no = ms.filter((m) => !covered(m));
        const line = (m) => `\n   ${m.home} ${m.hs}-${m.as} ${m.away} [${m.statusText}]`;
        console.log(`✅ ${lg}: ${ms.length} مباراة${day ? ' في ' + day : ' اليوم'}، نغطي منها ${yes.length}` + yes.map(line).join('')
          + (no.length ? `\n   (وما نغطيها: ${no.slice(0, 3).map((m) => m.home + ' - ' + m.away).join('، ')}${no.length > 3 ? '…' : ''})` : ''));
      } catch (e) { console.log(`❌ ${e.message}`); }
    }
  })();
}
