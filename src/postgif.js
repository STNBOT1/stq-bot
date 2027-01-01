// Post a GIF (e.g. the «توقّع النتيجة» derby card) from the server, once, on the owner's request:
//   node src/postgif.js assets/derby.gif "نص التغريدة"
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const X = require('./x');
const cost = require('./cost');
const config = require('./config');

(async () => {
  const [file, text] = process.argv.slice(2);
  if (!file || !text) { console.log('usage: node src/postgif.js <file.gif> "<text>"'); process.exit(1); }
  const c = await X._client();
  const id = await c.v2.uploadMedia(file, { media_type: 'image/gif', media_category: 'tweet_gif' });
  const res = await c.v2.tweet(text, { media: { media_ids: [id] } });
  cost.xPost();
  console.log('✅ نزلت:', `https://x.com/${config.brand.handle.replace('@', '')}/status/${res.data.id}`);
  process.exit(0);
})().catch((e) => { console.error('❌', e.message); process.exit(1); });
