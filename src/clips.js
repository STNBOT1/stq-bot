// Ask the running bot for videos/photos under one of our posts, e.g.:
//   node src/clips.js https://x.com/STQ_sa/status/123456 "تل أبيب مظاهرات OR #تل_أبيب OR Tel Aviv protest"
// It searches X, checks each one, and sends the clean ones to the phone; "استخدمه" posts it as a quote.
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const useX = args.includes('--x'); // X search costs money: only when asked
const [link, ...words] = args.filter((a) => a !== '--x');
const id = String(link || '').match(/(\d{8,})/);
const query = words.join(' ').trim();
if (!id || !query) { console.log('usage: node src/clips.js <رابط التغريدة> "كلمات البحث"'); process.exit(1); }
const dir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
// A queue: several requests in a row are all kept, the bot does them one by one.
const file = path.join(dir, 'clipreq.json');
let list = [];
try { const old = JSON.parse(fs.readFileSync(file, 'utf8')); list = Array.isArray(old) ? old : [old]; } catch {}
list.push({ tweetId: id[1], query, x: useX, at: Date.now() });
fs.writeFileSync(file, JSON.stringify(list));
console.log(`OK: البوت بيدوّر مقاطع وصور لـ "${query}" خلال دقيقة. تابع الإشعارات.`);
