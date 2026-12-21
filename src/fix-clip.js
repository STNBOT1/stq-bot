// Repost a clip post with only some of its clips (one was wrong), then delete the old post.
//   node src/fix-clip.js <tweet id or link>          list the clips we made for that post
//   node src/fix-clip.js <tweet id or link> 1        repost with clip 1 only (1 = the first one shown on X)
//   node src/fix-clip.js <tweet id or link> 1 3      clips 1 and 3
// The same text is kept; the new post goes out first, then the old one is deleted.
require('./config');
const fs = require('fs');
const path = require('path');
const X = require('./x');

const OUT = path.join(__dirname, '..', 'output');
const arg = String(process.argv[2] || '');
const id = (arg.match(/status\/(\d+)/) || arg.match(/^(\d{8,})$/) || [])[1];
const keep = process.argv.slice(3).map(Number).filter((n) => n >= 1);
if (!id) { console.log('usage: node src/fix-clip.js <رابط التغريدة أو رقمها> [أرقام المقاطع اللي تبقى]'); process.exit(1); }

// The finished file in one clip folder: the video with our ending, else the framed video/photo.
function made(sub) {
  const f = fs.readdirSync(sub).filter((n) => !/^source\./.test(n) && /\.(mp4|jpg|jpeg|png)$/i.test(n));
  const pick = f.find((n) => /-outro\.mp4$/.test(n)) || f.find((n) => /\.mp4$/i.test(n)) || f.find((n) => /\.(jpg|jpeg)$/i.test(n) && !/overlay|card/i.test(n));
  return pick ? path.join(sub, pick) : null;
}

(async () => {
  const t = await X.getTweet(id);
  if (!t) throw new Error('ما لقيت التغريدة');
  const at = Date.parse(t.created_at);
  // The clip folder made just before the post went out.
  const dirs = fs.readdirSync(OUT).filter((n) => n.startsWith('clip-')).map((n) => {
    const iso = n.slice(5).replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, '$1T$2:$3:$4.$5Z');
    return { dir: path.join(OUT, n), time: Date.parse(iso) };
  }).filter((d) => d.time <= at + 5000 && at - d.time < 30 * 60e3).sort((a, b) => b.time - a.time);
  if (!dirs.length) throw new Error('ما لقيت ملفات المقاطع لهالتغريدة على السيرفر');
  const dir = dirs[0].dir;
  const subs = fs.readdirSync(dir).filter((n) => /^\d+$/.test(n)).sort((a, b) => a - b);
  const files = subs.map((n) => made(path.join(dir, n))).filter(Boolean)
    .map((p) => ({ path: p, type: /\.mp4$/i.test(p) ? 'video' : 'photo' }));
  console.log('التغريدة:\n' + t.text + '\n');
  files.forEach((f, i) => console.log(`${i + 1}) ${f.type === 'video' ? 'مقطع' : 'صورة'}: ${f.path}`));
  if (!keep.length) { console.log('\nاكتب نفس الأمر وبعده أرقام اللي تبيها تبقى، مثلا: 1'); return; }
  const chosen = keep.map((n) => files[n - 1]).filter(Boolean);
  if (!chosen.length) throw new Error('الأرقام غلط');
  const text = t.text.replace(/\s*https:\/\/t\.co\/\S+\s*$/, '').trim();
  const newId = await X.postWithMedia(text, chosen);
  console.log(`\n✅ نزلت من جديد: https://x.com/i/status/${newId}`);
  await X.deleteTweet(id);
  console.log('✅ انحذفت القديمة');
})().catch((e) => { console.log('❌', e.message); process.exit(1); });
