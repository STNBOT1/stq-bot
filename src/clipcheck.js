// Looks at a candidate video before it reaches the owner: 4 frames go to Claude, which says whether it
// really shows this event, and whether it has a channel logo/watermark, is a compilation, or shows gore.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const Anthropic = require('@anthropic-ai/sdk');

const cost = require('./cost');
const client = new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });

const SCHEMA = {
  type: 'object',
  properties: {
    shows_event: { type: 'boolean' },
    logo_or_watermark: { type: 'boolean' },
    compilation: { type: 'boolean' },
    graphic: { type: 'boolean' },
    news_card: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['shows_event', 'logo_or_watermark', 'compilation', 'graphic', 'news_card', 'reason'],
  additionalProperties: false,
};

async function frames(url, durationMs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-'));
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('download ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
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
News story: "${story.summary}" (place: ${story.card && (story.card.city || story.card.place)}).
Answer strictly:
- shows_event: do the frames/photo plausibly show THIS event (the kind of scene described: e.g. strikes/fire/smoke at a port, a protest in a street)? Give the benefit of the doubt when the scene fits and the post text is about this event. false only if they clearly show something else (people talking, a studio, a map, a speech, unrelated scenes).
- logo_or_watermark: any TV channel or news outlet logo, watermark or on-screen branding (e.g. "إيجاز", "الجزيرة", "RT", any corner logo or ticker)?
- compilation: does it look like several different clips stitched together (different places, lighting or camera styles between frames, split screens, collage)?
- graphic: dead or badly wounded people visible?
- news_card: is it a designed news graphic rather than a real camera shot: a card with a headline written on a plain or patterned background, a flag, a map, an infographic, a breaking-news template, or a screenshot of a post? (Any such card, including one marked @STQ_sa or with a Najdi/sadu border, is true.)
- reason: one short Arabic line.` },
      ],
    }],
  });
  cost.claude(res.usage, 'clips');
  const j = JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  // The owner's choice (config clipAllowWatermark): a channel logo is allowed, it stays visible (we never hide it).
  const logoOk = !!require('../config.json').clipAllowWatermark;
  const ok = j.shows_event && (logoOk || !j.logo_or_watermark) && !j.compilation && !j.graphic && !j.news_card;
  return { ok, reason: j.reason, logo: j.logo_or_watermark, card: j.news_card };
}

module.exports = { checkClip };
