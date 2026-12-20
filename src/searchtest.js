// Checks X search by hand: node src/searchtest.js "France protest"
// Prints what X returns (count, errors) before any of our filters.
const X = require('./x');
const q = process.argv.slice(2).join(' ') || 'France protest';
(async () => {
  const client = await X._client() // the same login as the bot;
  for (const [label, query] of [['videos', `(${q}) has:videos -is:retweet -is:reply`], ['any', `${q} -is:retweet`]]) {
    try {
      const res = await client.v2.search(query, { max_results: 10, 'tweet.fields': ['created_at'], expansions: ['attachments.media_keys'] });
      const raw = res.data || {};
      console.log(`${label}: ${(raw.meta || {}).result_count ?? (raw.data || []).length} post(s)`, raw.errors ? 'errors: ' + JSON.stringify(raw.errors).slice(0, 300) : '');
      for (const t of (raw.data || []).slice(0, 3)) console.log('  ', t.created_at, t.text.replace(/\s+/g, ' ').slice(0, 80));
    } catch (e) {
      console.log(`${label}: FAILED ${e.code || ''} ${e.message}`, e.data ? JSON.stringify(e.data).slice(0, 400) : '');
    }
  }
})();
