// Renders a story and posts it: first the tweet with the image (fast), then a reply with the video.
const path = require('path');
const fs = require('fs');
const { renderImage, renderVideo, composeVideo } = require('./render');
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
  let file;
  if (m.type === 'photo') {
    const photo = await download(m.url + (m.url.includes('?') ? '' : '?name=large'), path.join(dir, 'source.jpg'));
    const image = await renderImage({ ...card, mediaFile: photo }, dir);
    if (dryRun) return { image };
    file = image;
    return { tweetId: await X.postWithImage(story.tweet, file), image };
  }
  const src = await download(m.url, path.join(dir, 'source.mp4'));
  const poster = m.poster ? await download(m.poster, path.join(dir, 'poster.jpg')) : null;
  const frame = await renderImage({ ...card, mediaFile: poster || undefined }, dir);
  const video = composeVideo(frame, src, dir);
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
