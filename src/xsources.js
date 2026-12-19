// Official X accounts as news sources (read through the X API, billed per post read).
// config.xAccounts: [{ "username": "...", "name": "...", "official": true }]
const crypto = require('crypto');
const X = require('./x');

let lastRun = 0;
const warned = new Set();

async function readXAccounts(accounts, state, everySeconds = 60) {
  if (!accounts || !accounts.length) return { items: [], errors: [] };
  const now = Date.now();
  if (now - lastRun < everySeconds * 1000) return { items: [], errors: [] };
  lastRun = now;
  state.xSince = state.xSince || {};
  const items = [];
  const errors = [];
  for (const acc of accounts) {
    try {
      const posts = await X.accountPosts(acc.username, state.xSince[acc.username]);
      // An "official" account must carry X's grey government check, or it is treated as an ordinary source
      // (protects against look-alike accounts). acc.anyBadge skips this for official bodies X labels differently.
      const official = !!acc.official && (acc.anyBadge || posts.verifiedType === 'government');
      if (acc.official && !official && !warned.has(acc.username)) {
        warned.add(acc.username);
        console.warn(`[x] @${acc.username} has no government badge (${posts.verifiedType}): not treated as official`);
      }
      for (const p of posts) {
        const text = String(p.text || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        items.push({
          id: crypto.createHash('sha1').update('x:' + p.id).digest('hex').slice(0, 12),
          source: acc.name || '@' + acc.username,
          official,
          strict: !!acc.strict, // busy accounts: only major news
          username: acc.username,
          houthiOk: !!acc.houthiOk, // the owner allowed this account's posts about the Houthis to publish directly
          title: text.slice(0, 400),
          summary: '',
          time: Date.parse(p.created_at) || now,
          media: p.media || null, // the account's own photo/video, used inside our frame
        });
      }
      if (posts.length) state.xSince[acc.username] = posts[0].id; // newest first
    } catch (e) {
      errors.push(`@${acc.username}: ${e.message}`);
    }
  }
  return { items, errors };
}

module.exports = { readXAccounts };
