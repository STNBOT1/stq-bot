// Ask the running bot to (re)publish a story about these words, e.g.:
//   node src/redo.js "هرتسوغ"
//   node src/redo.js "رأس عيسى" --clips      (also look for videos of it)
// The bot picks it up within a minute; the Houthi rule and two-source check still apply.
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const clips = args.includes('--clips');
const query = args.filter((a) => a !== '--clips').join(' ').trim();
if (!query) { console.log('usage: node src/redo.js "كلمات الخبر" [--clips]'); process.exit(1); }
const dir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'redo.json'), JSON.stringify({ query, clips, at: Date.now() }));
console.log(`OK: البوت بيدور "${query}"${clips ? ' ويدور مقاطع' : ''} خلال دقيقة. تابع الإشعارات.`);
