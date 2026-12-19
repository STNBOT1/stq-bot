// Posting to X through the official API (pay-per-use), with OAuth 2.0 user tokens.
// Apps created from 1 Dec 2026 can no longer use OAuth 1.0a keys.
// One-time login: `node src/x-login.js` saves tokens to data/x-oauth2.json; they refresh automatically.
const fs = require('fs');
const path = require('path');
const { TwitterApi } = require('twitter-api-v2');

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

async function postWithImage(text, imagePath) {
  const c = await x();
  const mediaId = await c.v2.uploadMedia(imagePath, { media_type: 'image/png', media_category: 'tweet_image' });
  const res = await c.v2.tweet(text, { media: { media_ids: [mediaId] } });
  return res.data.id;
}

async function replyWithVideo(text, videoPath, toTweetId) {
  const c = await x();
  const mediaId = await c.v2.uploadMedia(videoPath, { media_type: 'video/mp4', media_category: 'tweet_video' });
  const res = await c.v2.reply(text, toTweetId, { media: { media_ids: [mediaId] } });
  return res.data.id;
}

async function replyText(text, toTweetId) {
  const res = await (await x()).v2.reply(text, toTweetId);
  return res.data.id;
}

// Read the newest posts of a public account (for official sources such as the coalition).
const userIds = new Map();
async function accountPosts(username, sinceId) {
  const c = await x();
  let id = userIds.get(username);
  if (!id) {
    const u = await c.v2.userByUsername(username);
    if (!u.data) throw new Error(`@${username} not found`);
    id = u.data.id;
    userIds.set(username, id);
  }
  const opts = { max_results: 5, exclude: ['retweets', 'replies'], 'tweet.fields': ['created_at'] };
  if (sinceId) opts.since_id = sinceId;
  const tl = await c.v2.userTimeline(id, opts);
  return (tl.data && tl.data.data) || [];
}

async function whoAmI() {
  const me = await (await x()).v2.me();
  return me.data.username;
}

module.exports = { accountPosts, postWithImage, replyWithVideo, replyText, whoAmI, appClient, saveTokens, SCOPES, REDIRECT, TOKEN_FILE };
