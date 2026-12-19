// Renders a story and posts it: first the tweet with the image (fast), then a reply with the video.
const path = require('path');
const { renderImage, renderVideo } = require('./render');
const X = require('./x');
const { notify } = require('./notify');

const OUT = path.join(__dirname, '..', 'output');

// Keep the output folder small: delete renders older than 7 days.
function cleanup() {
  const fs = require('fs');
  try {
    for (const d of fs.readdirSync(OUT)) {
      const p = path.join(OUT, d);
      if (Date.now() - fs.statSync(p).mtimeMs > 7 * 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {}
}

async function publishStory(story, { dryRun, makeVideo }) {
  cleanup();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(OUT, stamp);
  const card = { ...story.card, urgent: story.urgent };
  const firstLine = story.tweet.split('\n')[0];

  const image = await renderImage(card, dir);

  if (dryRun) {
    let video = null;
    if (makeVideo) video = await renderVideo(card, dir);
    await notify(`🧪 تجربة (ما نشرت): ${firstLine}\n\n${story.tweet}\n\nالرد: ${story.reply}\n\nالملفات: ${dir}`, { title: 'STQ - تجربة' });
    return { tweetId: null, url: null, dir, image, video };
  }

  const tweetId = await X.postWithImage(story.tweet, image);
  const url = `https://x.com/STQ_sa/status/${tweetId}`;
  await notify(`✅ نشرت خبر: ${firstLine}\n${url}`, { title: story.urgent ? 'STQ - عاجل' : 'STQ', priority: story.urgent ? 4 : 3, click: url });

  // The follow-up with the video; a failure here does not undo the main tweet.
  try {
    if (makeVideo) {
      const video = await renderVideo(card, dir);
      await X.replyWithVideo(story.reply, video, tweetId);
    } else if (story.reply) {
      await X.replyText(story.reply, tweetId);
    }
  } catch (e) {
    await notify(`⚠️ الخبر نزل، بس الرد بالفيديو فشل: ${e.message}`);
  }
  return { tweetId, url, dir, image };
}

module.exports = { publishStory };
