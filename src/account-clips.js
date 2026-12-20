// Go through an account's recent video posts and publish them in our frame (every rule still applies), e.g.:
//   node src/account-clips.js taha_saleh_taiz        (last 48 hours)
//   node src/account-clips.js taha_saleh_taiz 24
// The running bot picks it up within a minute and reports by notification.
const fs = require('fs');
const path = require('path');
const [user, hours] = process.argv.slice(2);
if (!user) { console.log('usage: node src/account-clips.js <username> [hours]'); process.exit(1); }
const dir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'acctclips.json');
let list = [];
try { const old = JSON.parse(fs.readFileSync(file, 'utf8')); list = Array.isArray(old) ? old : [old]; } catch {}
list.push({ username: user.replace(/^@/, ''), hours: Number(hours) || 48, at: Date.now() });
fs.writeFileSync(file, JSON.stringify(list));
console.log(`OK: البوت بيمر على مقاطع @${user.replace(/^@/, '')} خلال دقيقة. تابع الإشعارات.`);
