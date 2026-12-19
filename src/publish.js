// Renders a story and posts it: first the tweet with the image (fast), then a reply with the video.
const path = require('path');
const fs = require('fs');
const { renderImage, renderVideo, renderOverlay, composeMedia } = require('./render');
const X = require('./x');
const { notify } = require('./notify');
const { portraits } = require('./portraits');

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

async function download(u, file, maxBytes = 300 * 1024 * 1024) {
  const r = await fetch(u, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error('download ' + r.status);
  const n = Number(r.headers.get('content-length') || 0);
  if (n > maxBytes) throw new Error('file too big');
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

// A story whose official source posted a photo or video: put that media inside our frame
// and post it as the main tweet. Returns null if anything fails (the normal card is used instead).
async function publishWithMedia(story, dir, card, dryRun) {
  const m = story.media;
  fs.mkdirSync(dir, { recursive: true });
  const overlay = await renderOverlay(card, dir);
  if (m.type === 'photo') {
    const photo = await download(m.url + (m.url.includes('?') ? '' : '?name=large'), path.join(dir, 'source.jpg'));
    const image = composeMedia(overlay, photo, dir, { video: false });
    if (dryRun) return { image };
    return { tweetId: await X.postWithImage(story.tweet, image), image };
  }
  const src = await download(m.url, path.join(dir, 'source.mp4'));
  const video = composeMedia(overlay, src, dir, { video: true });
  if (dryRun) return { video };
  return { tweetId: await X.postWithVideo(story.tweet, video), video };
}

async function publishStory(story, { dryRun, makeVideo }) {
  cleanup();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(OUT, stamp);
  const card = { ...story.card, urgent: story.urgent };
  const firstLine = story.tweet.split('\n')[0];

  if (story.media) {
    try {
      const r = await publishWithMedia(story, dir, card, dryRun);
      if (dryRun) {
        await notify(`🧪 تجربة (ما نشرت) مع ${story.media.type === 'video' ? 'الفيديو' : 'الصورة'} داخل إطارنا: ${firstLine}\n\n${story.tweet}\n\nالملفات: ${dir}`, { title: 'STQ - تجربة' });
        return { tweetId: null, url: null, dir, ...r };
      }
      const url = `https://x.com/STQ_sa/status/${r.tweetId}`;
      await notify(`✅ نشرت خبر مع ${story.media.type === 'video' ? 'فيديو' : 'صورة'}: ${firstLine}\n${url}`, { title: story.urgent ? 'STQ - عاجل' : 'STQ', priority: story.urgent ? 4 : 3, click: url });
      if (story.reply) await X.replyText(story.reply, r.tweetId).catch(() => {});
      return { tweetId: r.tweetId, url, dir };
    } catch (e) {
      console.warn('[publish] media failed, using the normal card:', e.message);
    }
  }

  if (card.visual === 'people') {
    card.peopleImgs = await portraits(card.people).catch(() => []);
    if (!card.peopleImgs.length) card.visual = 'flag'; // no free photo: flag instead of a map
  }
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

// A video the owner picked from the suggestions: inside our frame, as a reply under our news post.
async function publishClip(story, media, replyTo, { dryRun }) {
  const dir = path.join(OUT, 'clip-' + new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const card = { ...story.card, urgent: story.urgent };
  const overlay = await renderOverlay(card, dir);
  const src = await download(media.url, path.join(dir, 'source.mp4'));
  const video = composeMedia(overlay, src, dir, { video: true });
  if (dryRun || !replyTo) {
    await notify(`🧪 تجربة: جهزت المقطع داخل إطارنا (ما نشرته)\n${story.summary}\nالملف: ${video}`, { title: 'STQ - تجربة' });
    return { video };
  }
  const id = await X.replyWithVideo('🎥 مشاهد من الموقع', video, replyTo);
  const url = `https://x.com/STQ_sa/status/${id}`;
  await notify(`✅ نشرت المقطع تحت الخبر: ${story.summary}\n${url}`, { title: 'STQ', click: url });
  return { video, url };
}

module.exports = { publishStory, publishClip };
