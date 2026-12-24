// Looks at a candidate video before it reaches the owner: 4 frames go to Claude, which says whether it
// really shows this event, and whether it has a channel logo/watermark, is a compilation, or shows gore.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const Anthropic = require('@anthropic-ai/sdk');

const cost = require('./cost');
const TG = require('./telegram');
const client = new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });

const SCHEMA = {
  type: 'object',
  properties: {
    shows_event: { type: 'boolean' },
    logo_or_watermark: { type: 'boolean' },
    compilation: { type: 'boolean' },
    graphic: { type: 'boolean' },
    news_card: { type: 'boolean' },
    enemy_media: { type: 'boolean' },
    big_logo: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['shows_event', 'logo_or_watermark', 'compilation', 'graphic', 'news_card', 'enemy_media', 'big_logo', 'reason'],
  additionalProperties: false,
};

async function frames(url, durationMs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-'));
  try {
    let buf;
    if (TG.isTg(url)) buf = fs.readFileSync(await TG.download(url.replace(/\?.*$/, '')));
    else {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('download ' + r.status);
      buf = Buffer.from(await r.arrayBuffer());
    }
    if (buf.length > 80e6) throw new Error('too big');
    const src = path.join(dir, 'v.mp4');
    fs.writeFileSync(src, buf);
    const out = [];
    if (durationMs === -1) { // a photo: one frame, resized
      const jpg = path.join(dir, 'p.jpg');
      execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', src, '-vf', 'scale=900:-2', '-q:v', '4', jpg]);
      return [fs.readFileSync(jpg).toString('base64')];
    }
    const d = Math.max(2, (durationMs || 20000) / 1000);
    for (const [i, f] of [0.08, 0.35, 0.65, 0.92].entries()) {
      const jpg = path.join(dir, `f${i}.jpg`);
      execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-ss', String((d * f).toFixed(2)), '-i', src, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '5', jpg]);
      if (fs.existsSync(jpg)) out.push(fs.readFileSync(jpg).toString('base64'));
    }
    return out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Returns { ok, reason }.
async function checkClip(story, clip, model) {
  const photo = clip.media.type === 'photo';
  const imgs = await frames(clip.media.url, photo ? -1 : clip.media.durationMs);
  if (!imgs.length) return { ok: false, reason: 'no frames' };
  const res = await client.messages.create({
    model,
    max_tokens: 2000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        ...imgs.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
        { type: 'text', text: `${photo ? 'This is a photo' : 'These are 4 frames from a video'} posted on X by @${clip.username}, with the text: "${clip.text.slice(0, 300)}".
News story: "${story.summary}" (place: ${story.card && (story.card.city || story.card.place)}).${story.clipNote ? `
FRESHNESS RULE (football, live): ${story.clipNote} shows_event is false when it looks like ANOTHER or an OLDER match: other teams or kits, an on-screen score or minute that does not fit, a different competition or season graphic, archive or old highlights, training, a press conference or a compilation of past goals.` : ''}${require('./config').editor === 'sport' ? `
STREAMER RULE (football): shows_event is false when the video is a re-stream or reaction video: a streamer's face-cam / webcam box over the match, a live viewer counter, chat on screen, or someone filming a TV or a phone screen.` : ''}
Answer strictly:
- shows_event: do the frames/photo plausibly show THIS event (the kind of scene described: e.g. strikes/fire/smoke at a port, a protest in a street)? Give the benefit of the doubt when the scene fits and the post text is about this event. false only if they clearly show something else (people talking, a studio, a map, a speech, unrelated scenes).
- logo_or_watermark: any TV channel or news outlet logo, watermark or on-screen branding (e.g. "إيجاز", "الجزيرة", "RT", any corner logo or ticker)?
- compilation: does it look like several different clips stitched together (different places, lighting or camera styles between frames, split screens, collage)?
- graphic: dead or badly wounded people visible?
- news_card: is it a designed news graphic rather than a real camera shot: a card with a headline written on a plain or patterned background, a flag, a map, an infographic, a breaking-news template, or a screenshot of a post? (Any such card, including one marked @STQ_sa or with a Najdi/sadu border, is true.)
- big_logo: is a channel or outlet logo/watermark LARGE or in the MIDDLE of the picture (e.g. a big "الجديد" across the centre)? A small logo in a corner is false.
- enemy_media: any logo, watermark or on-screen name of Houthi, Iranian or Hezbollah media (Tasnim / تسنيم, Fars / فارس, IRNA, Press TV, IRIB, Al-Alam / العالم, Al-Mayadeen / الميادين, Al-Masirah / المسيرة, Saba / سبأ, Al-Manar / المنار, the Houthi "military media" / الإعلام الحربي, IRGC / Sepah News, "المحور" / Al-Mehwar / Axis media)?
- reason: one short Arabic line${story.clipNote || story.live || require('./config').editor === 'sport' ? ' that DESCRIBES what the video shows: who (fans of which club, which player), where (stands, pitch, stadium), what moment (before kick-off, a goal, a celebration), and any number written on screen' : ''}.` },
      ],
    }],
  });
  cost.claude(res.usage, 'clips');
  const j = JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  // The owner's choice (config clipAllowWatermark): a channel logo is allowed, it stays visible (we never hide it).
  const logoOk = !!require('./config').clipAllowWatermark;
  // Houthi, Iranian or Hezbollah media: never (the owner's rule), even when channel logos are allowed.
  // A big logo across the middle (the owner's choice): skipped, a cleaner clip or the photo goes out instead.
  const ok = j.shows_event && !j.enemy_media && !j.big_logo && (logoOk || !j.logo_or_watermark) && !j.compilation && !j.graphic && !j.news_card;
  // A trusted side's OWN video (e.g. the Yemeni army's media centre): its logo, title cards and edited cuts are
  // expected; only the right event, no gore, no enemy media.
  const ownOk = j.shows_event && !j.graphic && !j.enemy_media;
  return { ok, ownOk, reason: j.reason, logo: j.logo_or_watermark, card: j.news_card };
}

// A topic picture from Commons (local file) for a news card: does it really show the story's subject?
// A city skyline for an oil story, a random street for a police story → no. Returns { ok, reason }.
const PIC_SCHEMA = {
  type: 'object',
  properties: { fits: { type: 'boolean' }, shows: { type: 'string' }, reason: { type: 'string' } },
  required: ['fits', 'shows', 'reason'],
  additionalProperties: false,
};
async function checkPicture(file, { subject, story, name, place }, model) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pic-'));
  let data;
  try {
    const jpg = path.join(dir, 'p.jpg');
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', file, '-vf', 'scale=640:-2', '-frames:v', '1', '-q:v', '5', jpg]);
    data = fs.readFileSync(jpg).toString('base64');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const res = await client.messages.create({
    model,
    max_tokens: 1000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: PIC_SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
        { type: 'text', text: `This photo (Wikimedia Commons file "${name}") would illustrate a news post.
News story: "${String(story || '').slice(0, 400)}"
The picture is meant to show: "${subject}".${place ? `
The story is about: ${place}.` : ''}
- shows: what the photo actually shows, in a few English words.
- fits: true only if a reader would see at once that the photo shows the story's subject (e.g. oil story → oil field, refinery, pumps, tanker; police story → police officers or cars; a named building → that building). false if it shows something else or something generic: a city skyline or landscape for an oil/economy/politics story, a sign or text that names another place, an unrelated object, a map, a chart, a document scan, a poster, people unrelated to the subject. Also false when the photo clearly comes from another country or region than the story (e.g. a Saudi story with African or Indian camels, herders or villages; a Gulf story with a European street), or, for an oil story, when no oil is visible (no pumpjack, barrels, tanks, refinery or tanker).
- reason: one short Arabic line.` },
      ],
    }],
  });
  cost.claude(res.usage, 'pictures');
  const j = JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  return { ok: !!j.fits, reason: j.reason, shows: j.shows };
}

module.exports = { checkClip, checkPicture };
