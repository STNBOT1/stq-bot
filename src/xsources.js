// Official X accounts as news sources (read through the X API, billed per post read).
// config.xAccounts: [{ "username": "...", "name": "...", "official": true }]
const crypto = require('crypto');
const X = require('./x');

let lastRun = 0;
// The post's own text with its line breaks, links dropped.
const rawText = (t) => String(t || '').replace(/https?:\/\/\S+/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// One post of an account as a news item (also used to go through an account's recent videos on request).
function toItem(acc, p, now = Date.now()) {
  const text = String(p.text || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    id: crypto.createHash('sha1').update('x:' + p.id).digest('hex').slice(0, 12),
    source: acc.name || '@' + acc.username, official: !!acc.official, trusted: !!acc.trusted, strict: !!acc.strict,
    username: acc.username, mediaOk: !!acc.mediaOk, houthiOk: !!acc.houthiOk, title: text.slice(0, 400), summary: '', text: rawText(p.text),
    time: Date.parse(p.created_at) || now, tweetId: p.id,
    mediaAll: acc.noMedia ? null : p.mediaAll || null, media: acc.noMedia ? null : p.media || null,
  };
}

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
      const posts = await X.accountPosts(acc.username, state.xSince[acc.username], { media: !acc.noMedia, selfReplies: !!acc.official });
      // The owner's choice: an account is official by its exact username in config (no badge check).
      const official = !!acc.official;
      for (const p of posts) {
        const text = String(p.text || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        items.push({
          id: crypto.createHash('sha1').update('x:' + p.id).digest('hex').slice(0, 12),
          source: acc.name || '@' + acc.username,
          official,
          trusted: !!acc.trusted, // a news account the owner trusts: one report is enough to publish
          strict: !!acc.strict, // busy accounts: only major news
          username: acc.username,
          mediaOk: !!acc.mediaOk, // the owner approved this account's own videos/photos inside our frame
          houthiOk: !!acc.houthiOk, // the owner allowed this account's posts about the Houthis to publish directly
          title: text.slice(0, 400),
          summary: '',
          text: rawText(p.text), // the post as written (lines kept), for posting the coalition's own words
          time: Date.parse(p.created_at) || now,
          mediaAll: acc.noMedia ? null : p.mediaAll || null,
          media: acc.noMedia ? null : p.media || null, // noMedia: the account's pictures carry its own logo (SPA) // the account's own photo/video, used inside our frame
        });
      }
      if (posts.length) state.xSince[acc.username] = posts[0].id; // newest first
    } catch (e) {
      errors.push(`@${acc.username}: ${e.message}`);
    }
  }
  return { items, errors };
}

module.exports = { readXAccounts, toItem };
