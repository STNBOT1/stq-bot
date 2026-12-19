// Posting to X through the official API (pay-per-use).
const { TwitterApi } = require('twitter-api-v2');

let client = null;
function x() {
  if (!client) {
    const { X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET } = process.env;
    if (!X_API_KEY || !X_API_SECRET || !X_ACCESS_TOKEN || !X_ACCESS_SECRET) {
      throw new Error('X API keys are missing in .env');
    }
    client = new TwitterApi({ appKey: X_API_KEY, appSecret: X_API_SECRET, accessToken: X_ACCESS_TOKEN, accessSecret: X_ACCESS_SECRET });
  }
  return client.readWrite;
}

async function postWithImage(text, imagePath) {
  const mediaId = await x().v2.uploadMedia(imagePath, { media_type: 'image/png', media_category: 'tweet_image' });
  const res = await x().v2.tweet(text, { media: { media_ids: [mediaId] } });
  return res.data.id;
}

async function replyWithVideo(text, videoPath, toTweetId) {
  const mediaId = await x().v2.uploadMedia(videoPath, { media_type: 'video/mp4', media_category: 'tweet_video' });
  const res = await x().v2.reply(text, toTweetId, { media: { media_ids: [mediaId] } });
  return res.data.id;
}

async function replyText(text, toTweetId) {
  const res = await x().v2.reply(text, toTweetId);
  return res.data.id;
}

async function whoAmI() {
  const me = await x().v2.me();
  return me.data.username;
}

module.exports = { postWithImage, replyWithVideo, replyText, whoAmI };
