// Posting to X through the official API (pay-per-use), with OAuth 2.0 user tokens.
// Apps created from 1 Dec 2026 can no longer use OAuth 1.0a keys.
// One-time login: `node src/x-login.js` saves tokens to data/x-oauth2.json; they refresh automatically.
const fs = require('fs');
const path = require('path');
const { TwitterApi } = require('twitter-api-v2');
const cost = require('./cost');

const TOKEN_FILE = path.join(__dirname, '..', 'data', 'x-oauth2.json');
const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'];
const REDIRECT = () => (process.env.X_REDIRECT_URI || 'http://localhost:3000/callback').trim();

function appClient() {
  const X_CLIENT_ID = (process.env.X_CLIENT_ID || '').trim();
  const X_CLIENT_SECRET = (process.env.X_CLIENT_SECRET || '').trim();
  if (!X_CLIENT_ID || !X_CLIENT_SECRET) throw new Error('X_CLIENT_ID / X_CLIENT_SECRET are missing in .env');
  return new TwitterApi({ clientId: X_CLIENT_ID, clientSecret: X_CLIENT_SECRET });
}

function saveTokens({ accessToken, refreshToken, expiresIn }) {
  fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify({ accessToken, refreshToken, expiresAt: Date.now() + expiresIn * 1000 }, null, 1), { mode: 0o600 });
}

let refreshing = null;
async function x() {
  let t;
  try { t = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')); } catch {
    throw new Error('X is not connected yet: run "stq x-login" (or x-login.bat)');
  }
  if (Date.now() > t.expiresAt - 5 * 60 * 1000) {
    // Refresh tokens rotate: always save the new refresh token.
    refreshing = refreshing || appClient().refreshOAuth2Token(t.refreshToken).then((r) => { saveTokens(r); return r; }).finally(() => { refreshing = null; });
    const r = await refreshing;
    return r.client;
  }
  return new TwitterApi(t.accessToken);
}

// altText: the image description on X (also where the photo credits go).
// A post with no picture (when nothing real fits the story: the owner prefers words over a flag).
// The next post goes as a reply under this one of ours (a thread of updates on one event). Used once, then cleared.
let replyNext = null;
function threadUnder(id) { replyNext = id || null; }
function extra(quoteId) {
  const o = quoteId ? { quote_tweet_id: quoteId } : {};
  // The owner's choice: an update QUOTES the first post of the event (a full post in the timeline, more reach);
  // config threadMode "reply" puts it under it instead.
  if (replyNext) {
    if (require('./config').threadMode === 'reply') o.reply = { in_reply_to_tweet_id: replyNext };
    else if (!o.quote_tweet_id) o.quote_tweet_id = replyNext;
    replyNext = null;
  }
  return o;
}


// X answers 400 "Invalid Request" for a quote of a post that was deleted (the owner deletes repeats) or a text that
// is too long. Retry once without the quote/reply, then once with the text cut; the log says what X objected to.
async function tweetSafe(c, text, opts) {
  try { return await c.v2.tweet(text, opts); } catch (e) {
    if (e.code !== 400) throw e;
    console.warn('[x] 400:', JSON.stringify(e.data || e.errors || e.message).slice(0, 400));
    const { quote_tweet_id, reply, ...rest } = opts || {};
    if (quote_tweet_id || reply) {
      try { return await c.v2.tweet(text, rest); } catch (e2) { if (e2.code !== 400) throw e2; console.warn('[x] 400 again without quote:', JSON.stringify(e2.data || e2.message).slice(0, 300)); }
    }
    const short = text.length > 260 ? text.slice(0, 255).replace(/\s+\S*$/, '') + '…' : text;
    try { return await c.v2.tweet(short, rest); } catch (e3) {
      // Still refused with a picture or video: X did not take the media (a file it could not process). The news
      // goes out as text rather than not at all (the owner prefers words to nothing).
      if (e3.code !== 400 || !rest.media) throw e3;
      console.warn('[x] 400 with media, posting the text alone:', JSON.stringify(e3.data || e3.message).slice(0, 300));
      const { media, ...bare } = rest;
      return c.v2.tweet(short, bare);
    }
  }
}

async function postText(text) {
  const res = await tweetSafe(await x(), text, extra());
  cost.xPost();
  return res.data.id;
}

// A quote of another account's post with a short text (the news account quoting the football account's goals).
async function quoteText(text, quoteId) {
  const res = await tweetSafe(await x(), text, { quote_tweet_id: quoteId });
  cost.xPost();
  return res.data.id;
}

async function postWithImage(text, imagePath, altText, quoteId) {
  const c = await x();
  const mediaId = await c.v2.uploadMedia(imagePath, { media_type: 'image/png', media_category: 'tweet_image' });
  if (altText) await c.v2.createMediaMetadata(mediaId, { alt_text: { text: altText.slice(0, 1000) } }).catch((e) => console.warn('[x] alt text:', e.message));
  const res = await tweetSafe(c, text, { media: { media_ids: [mediaId] }, ...extra(quoteId) });
  cost.xPost();
  return res.data.id;
}

// Several photos/videos (up to 4) in one post. files: [{ path, type: 'photo'|'video' }].
async function postWithMedia(text, files, quoteId, replyTo) {
  const c = await x();
  const ids = [];
  for (const f of files.slice(0, 4)) {
    const id = await c.v2.uploadMedia(f.path, f.type === 'video'
      ? { media_type: 'video/mp4', media_category: 'tweet_video' }
      : { media_type: /\.jpe?g$/i.test(f.path) ? 'image/jpeg' : 'image/png', media_category: 'tweet_image' });
    if (f.alt) await c.v2.createMediaMetadata(id, { alt_text: { text: String(f.alt).slice(0, 1000) } }).catch((e) => console.warn('[x] alt text:', e.message));
    ids.push(id);
  }
  const res = replyTo
    ? await tweetSafe(c, text, { media: { media_ids: ids }, reply: { in_reply_to_tweet_id: replyTo } })
    : await tweetSafe(c, text, { media: { media_ids: ids }, ...extra(quoteId) });
  cost.xPost();
  return res.data.id;
}

// quoteId: post it as a quote of one of our posts (the clip under the original news).
async function postWithVideo(text, videoPath, quoteId, altText) {
  const c = await x();
  const mediaId = await c.v2.uploadMedia(videoPath, { media_type: 'video/mp4', media_category: 'tweet_video' });
  if (altText) await c.v2.createMediaMetadata(mediaId, { alt_text: { text: altText.slice(0, 1000) } }).catch((e) => console.warn('[x] video alt text:', e.message));
  const res = await tweetSafe(c, text, { media: { media_ids: [mediaId] }, ...extra(quoteId) });
  cost.xPost();
  return res.data.id;
}

async function replyWithVideo(text, videoPath, toTweetId) {
  const c = await x();
  const mediaId = await c.v2.uploadMedia(videoPath, { media_type: 'video/mp4', media_category: 'tweet_video' });
  const res = await c.v2.reply(text, toTweetId, { media: { media_ids: [mediaId] } });
  cost.xPost();
  return res.data.id;
}

async function replyText(text, toTweetId) {
  const res = await (await x()).v2.reply(text, toTweetId);
  cost.xPost();
  return res.data.id;
}

// The profile picture (logo) of an official account, large size.
const avatars = new Map();
async function avatar(username) {
  if (avatars.has(username)) return avatars.get(username);
  const u = await (await x()).v2.userByUsername(username, { 'user.fields': ['profile_image_url', 'name'] });
  cost.xLookup();
  const r = u.data && u.data.profile_image_url ? { url: u.data.profile_image_url.replace('_normal', '_400x400'), name: u.data.name } : null;
  avatars.set(username, r);
  return r;
}

// Who an account is (to check a username before using it): name, followers, badge.
async function userInfo(username) {
  const u = await (await x()).v2.userByUsername(username, { 'user.fields': ['name', 'public_metrics', 'verified_type', 'description'] });
  if (!u.data) return null;
  return { name: u.data.name, followers: (u.data.public_metrics || {}).followers_count || 0, verified: u.data.verified_type || 'none', bio: u.data.description || '' };
}

async function getTweet(id) {
  const r = await (await x()).v2.singleTweet(id, { 'tweet.fields': ['created_at', 'text'] });
  cost.xLookup();
  return r.data;
}

async function deleteTweet(id) {
  await (await x()).v2.deleteTweet(id);
}

// Read the newest posts of a public account (for official sources such as the coalition).
// Account ids are kept on disk: looking them up again after every restart is billed by X.
const USERS_FILE = path.join(__dirname, '..', 'data', 'x-users.json');
const userIds = new Map((() => { try { return Object.entries(JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'))); } catch { return []; } })());
const saveUserIds = () => { try { fs.writeFileSync(USERS_FILE, JSON.stringify(Object.fromEntries(userIds))); } catch {} };
async function accountPosts(username, sinceId, { max = 5, hours, media: withMedia = true, selfReplies = false } = {}) {
  const c = await x();
  let info = userIds.get(username);
  if (!info) {
    const u = await c.v2.userByUsername(username, { 'user.fields': ['verified_type'] });
    cost.xLookup();
    if (!u.data) throw new Error(`@${username} not found`);
    info = { id: u.data.id, verifiedType: u.data.verified_type || 'none' }; // 'government' = grey check
    userIds.set(username, info);
    saveUserIds();
  }
  const id = info.id;
  // X bills every media object it returns (a "Media" event, about as much as the post itself):
  // ask for pictures/videos only for accounts whose media the bot can use (media: false for noMedia accounts).
  // selfReplies: the account's own threads count (the coalition often posts a statement as a reply under its last one);
  // replies to other people are still dropped below.
  const excl = selfReplies ? ['retweets'] : ['retweets', 'replies'];
  const opts = withMedia ? {
    max_results: Math.max(5, Math.min(100, max)), exclude: excl, 'tweet.fields': ['created_at', 'attachments', 'in_reply_to_user_id'],
    expansions: ['attachments.media_keys'], 'media.fields': ['type', 'url', 'preview_image_url', 'variants', 'width', 'height'],
  } : { max_results: Math.max(5, Math.min(100, max)), exclude: excl, 'tweet.fields': ['created_at', 'in_reply_to_user_id'] };
  if (sinceId) opts.since_id = sinceId;
  if (hours) opts.start_time = new Date(Date.now() - hours * 3600e3).toISOString();
  const tl = await c.v2.userTimeline(id, opts);
  const posts = ((tl.data && tl.data.data) || []).filter((p) => !p.in_reply_to_user_id || p.in_reply_to_user_id === id);
  cost.xRead(posts.length, 'timeline');
  cost.xRead((((tl.data && tl.data.includes) || {}).media || []).length, 'extra');
  cost.account(username, posts.length + ((((tl.data && tl.data.includes) || {}).media || []).length));
  const media = new Map((((tl.data && tl.data.includes) || {}).media || []).map((m) => [m.media_key, m]));
  for (const p of posts) {
    const keys = (p.attachments && p.attachments.media_keys) || [];
    const all = keys.map((k) => media.get(k)).filter(Boolean);
    // Several pictures (e.g. the coalition: a logo cover + the statement page): take the tallest,
    // the statement page; a video comes first if there is one.
    const m = all.find((v) => v.type === 'video') || all.filter((v) => v.type === 'photo')
      .sort((a, b) => (b.height || 0) / (b.width || 1) - (a.height || 0) / (a.width || 1))[0] || all[0];
    if (!m) continue;
    // Every picture/video of the post, in order (to repost an official statement exactly as it was posted).
    p.mediaAll = all.map((v) => {
      if (v.type === 'photo' && v.url) return { type: 'photo', url: v.url };
      const b = (v.variants || []).filter((x) => x.content_type === 'video/mp4').sort((a, c) => (c.bit_rate || 0) - (a.bit_rate || 0))[0];
      return b ? { type: 'video', url: b.url, poster: v.preview_image_url } : null;
    }).filter(Boolean).slice(0, 4);
    if (m.type === 'photo' && m.url) p.media = { type: 'photo', url: m.url };
    else if ((m.type === 'video' || m.type === 'animated_gif') && m.variants) {
      const best = m.variants.filter((v) => v.content_type === 'video/mp4').sort((a, b) => (b.bit_rate || 0) - (a.bit_rate || 0))[0];
      if (best) p.media = { type: 'video', url: best.url, poster: m.preview_image_url };
    }
  }
  posts.verifiedType = info.verifiedType;
  return posts;
}

// Search recent posts with videos for a story (the owner picks one by hand; nothing is posted from here).
// X returns nothing (or almost nothing) when Arabic, Hebrew and English words are joined with OR in one query.
// So the parts are grouped by script and each group is searched on its own; a group that still returns
// nothing is searched part by part. Results are merged, best first.
const scriptOf = (t) => (/[\u0590-\u05FF]/.test(t) ? 'he' : /[\u0600-\u06FF]/.test(t) ? 'ar' : 'la');
async function searchClips(query, opts = {}) {
  const m = query.match(/^(.*)\) \((from:.*)$/); // "q) (from:a OR from:b" form used for picked accounts
  const base = m ? m[1] : query, tail = m ? `) (${m[2]}` : '';
  const parts = base.split(/\s+OR\s+/).map((t) => t.trim()).filter(Boolean);
  const groups = {};
  for (const p of parts) (groups[scriptOf(p)] = groups[scriptOf(p)] || []).push(p);
  const seen = new Set(), out = [];
  const add = (r) => { for (const c of r) if (!seen.has(c.tweetId)) { seen.add(c.tweetId); out.push(c); } };
  // Each search is billed per post, picture and user it returns: one search per script (Arabic, Latin),
  // no Hebrew and no part-by-part retries (they multiplied the bill for little).
  for (const [sc, ps] of Object.entries(groups)) {
    if (sc === 'he') continue;
    let r = [];
    try { r = await searchClipsOnce(ps.join(' OR ') + tail, opts); } catch (e) { console.warn('[clips] group failed:', sc, e.message); }
    console.log(`[clips] ${sc} "${ps.join(' OR ')}"${tail ? ' (picked)' : ''}: ${r.length}`);
    add(r);
  }
  return out.sort((x1, x2) => x2.score - x1.score).slice(0, opts.max || 3);
}

async function searchClipsOnce(query, { hours = 6, max = 3, photos = false } = {}) {
  const c = await x();
  const res = await c.v2.search(`(${query}) ${photos ? '(has:videos OR has:images)' : 'has:videos'} -is:retweet -is:reply`, {
    max_results: 10, sort_order: 'relevancy',
    start_time: new Date(Date.now() - hours * 3600 * 1000).toISOString(),
    'tweet.fields': ['created_at', 'public_metrics', 'attachments', 'author_id'],
    expansions: ['attachments.media_keys', 'author_id'],
    'media.fields': ['type', 'url', 'variants', 'preview_image_url', 'duration_ms'],
    'user.fields': ['username', 'name'],
  });
  const raw = res.data || {};
  cost.xRead((raw.data || []).length, 'search');
  // X also bills each media object and each user it returns (Media and User events).
  cost.xRead(((raw.includes || {}).media || []).length + ((raw.includes || {}).users || []).length, 'extra');
  const media = new Map(((raw.includes || {}).media || []).map((m) => [m.media_key, m]));
  const users = new Map(((raw.includes || {}).users || []).map((u) => [u.id, u]));
  const out = [];
  for (const t of raw.data || []) {
    const ms = ((t.attachments && t.attachments.media_keys) || []).map((k) => media.get(k)).filter(Boolean);
    // Every video and photo of the post (X allows 4 per post), in the order they appear.
    const items = [];
    for (const m of ms) {
      if (m.type === 'photo' && m.url && photos) items.push({ type: 'photo', url: m.url + '?name=large' });
      if ((m.type === 'video' || m.type === 'animated_gif') && m.variants) {
        const best = m.variants.filter((v) => v.content_type === 'video/mp4').sort((a, b) => (b.bit_rate || 0) - (a.bit_rate || 0))[0];
        if (best) items.push({ type: 'video', url: best.url, poster: m.preview_image_url, durationMs: m.duration_ms || 0 });
      }
    }
    if (!items.length) continue;
    const u = users.get(t.author_id) || {};
    const pm = t.public_metrics || {};
    out.push({
      tweetId: t.id, username: u.username || '', name: u.name || '', text: t.text || '', created_at: t.created_at,
      score: (pm.like_count || 0) + 3 * (pm.retweet_count || 0) + (pm.quote_count || 0),
      media: items.find((i) => i.type === 'video') || items[0], items: items.slice(0, 4),
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

async function whoAmI() {
  const me = await (await x()).v2.me();
  return me.data.username;
}

module.exports = { threadUnder, _client: x, postText, quoteText, userInfo, postWithMedia, avatar, deleteTweet, getTweet, searchClips, accountPosts, postWithImage, postWithVideo, replyWithVideo, replyText, whoAmI, appClient, saveTokens, SCOPES, REDIRECT, TOKEN_FILE };
