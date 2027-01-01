// The news account quotes the football account's big moments (the owner's request, Jan 2027): a goal, a red card
// or the final score of a big club's match (the derby and the like), read from the football bot's state file on the
// same server, quoted with its first line and a pointer to the full coverage on the football account.
//
// config.mirror = {
//   state: "/opt/stq-sport/data/state.json"   the football bot's state
//   handle: "@STQ_fc"                          named in each quote
//   clubs: "النصر|الهلال|..."                  a post is quoted only when it names one of these
//   maxPerDay: 10
// }
const fs = require('fs');
const config = require('./config');
const X = require('./x');
const store = require('./store');

const BIG = /⚽|هدف|🟥|طرد|نهاية المباراة|⏱️/;

async function tick(state, { dryRun } = {}) {
  const cfg = config.mirror;
  if (!cfg || !cfg.state || !fs.existsSync(cfg.state)) return;
  let other;
  try { other = JSON.parse(fs.readFileSync(cfg.state, 'utf8')); } catch { return; }
  const clubs = new RegExp(cfg.clubs || 'النصر|الهلال');
  state.mirrored = state.mirrored || {};
  const day = store.today();
  state.mirrorDaily = state.mirrorDaily && state.mirrorDaily.day === day ? state.mirrorDaily : { day, n: 0 };
  const now = Date.now();
  for (const [id, t] of Object.entries(state.mirrored)) if (now - t > 3 * 24 * 3600e3) delete state.mirrored[id];
  for (const p of other.published || []) {
    if (state.mirrorDaily.n >= (cfg.maxPerDay || 10)) break;
    const m = /status\/(\d+)/.exec(p.url || '');
    if (!p.live || !m || state.mirrored[m[1]] || now - p.at > 20 * 60e3) continue;
    const text = String((p.story && p.story.tweet) || p.summary || '');
    if (!clubs.test(text) || !BIG.test(text)) continue;
    state.mirrored[m[1]] = now;
    const first = text.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '';
    const post = `${first}\n\nالتغطية الكاملة لحظة بلحظة على ${cfg.handle || '@STQ_fc'} 👇`;
    try {
      if (!dryRun) await X.quoteText(post, m[1]);
      state.mirrorDaily.n++;
      console.log('[mirror] quoted the football account:', first);
    } catch (e) { console.warn('[mirror]', e.message); }
    store.save(state);
  }
}

module.exports = { tick };
