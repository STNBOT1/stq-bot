// Ask the running bot to (re)publish a story about these words, e.g.:
//   node src/redo.js "هرتسوغ"
//   node src/redo.js "رأس عيسى" --clips      (also look for videos of it)
// The bot picks it up within a minute; the Houthi rule and two-source check still apply.
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const clips = args.includes('--clips');
// node src/redo.js --latest YemenAFMedia : the channel's newest post with a video/photo, published with it.
const li = args.indexOf('--latest');
if (li >= 0) {
  const chan = String(args[li + 1] || '').replace(/^@/, '');
  if (!chan) { console.log('usage: node src/redo.js --latest <channel>'); process.exit(1); }
  const f = path.join(__dirname, '..', 'data', 'redo.json');
  let l = [];
  try { const old = JSON.parse(fs.readFileSync(f, 'utf8')); l = Array.isArray(old) ? old : [old]; } catch {}
  l.push({ latest: chan, at: Date.now() });
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(l));
  console.log(`OK: البوت بينشر آخر مقطع/صورة من @${chan} خلال دقيقة. تابع الإشعارات.`);
  process.exit(0);
}
const query = args.filter((a) => a !== '--clips').join(' ').trim();
if (!query) { console.log('usage: node src/redo.js "كلمات الخبر" [--clips]'); process.exit(1); }
const dir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
// A queue: several requests in a row are all kept, the bot does them one by one.
const file = path.join(dir, 'redo.json');
let list = [];
try { const old = JSON.parse(fs.readFileSync(file, 'utf8')); list = Array.isArray(old) ? old : [old]; } catch {}
list.push({ query, clips, at: Date.now() });
fs.writeFileSync(file, JSON.stringify(list));
console.log(`OK: البوت بيدور "${query}"${clips ? ' ويدور مقاطع' : ''} خلال دقيقة. تابع الإشعارات.`);
