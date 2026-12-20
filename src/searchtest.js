// Checks X search by hand: node src/searchtest.js
// Tries pieces of a mixed query, to see which piece makes X return nothing.
const X = require('./x');
const full = { 'tweet.fields': ['created_at'], expansions: ['attachments.media_keys'], 'media.fields': ['type'] };
const qs = process.argv.length > 2 ? [process.argv.slice(2).join(' ')] : [
  'France protest',
  '(France protest)',
  '(France protest OR manifestation)',
  '(مظاهرات فرنسا)',
  '(مظاهرات فرنسا OR France protest)',
  '(مظاهرات فرنسا OR France protest OR manifestation)',
];
(async () => {
  const client = await X._client();
  for (const q of qs) {
    try {
      const raw = (await client.v2.search(`${q} has:videos -is:retweet -is:reply`, { max_results: 10, ...full })).data || {};
      console.log(`${(raw.data || []).length} post(s)  <=  ${q}`, raw.errors ? 'errors: ' + JSON.stringify(raw.errors).slice(0, 200) : '');
    } catch (e) {
      console.log(`FAILED ${e.code || ''} ${e.message}  <=  ${q}`, e.data ? JSON.stringify(e.data).slice(0, 300) : '');
    }
  }
  const r = await X.searchClips('مظاهرات فرنسا OR France protest OR manifestation', { hours: 6, max: 10 });
  console.log(`\nthe bot now: ${r.length} clip(s)`);
})();
