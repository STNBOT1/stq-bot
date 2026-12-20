// Checks X search by hand: node src/searchtest.js "France protest"
// Tries the bot's exact clip search, then the same search with one setting changed at a time,
// so the count shows which setting makes X return nothing.
const X = require('./x');
const q = process.argv.slice(2).join(' ') || 'مظاهرات فرنسا OR France protest OR manifestation';
const since = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const noMs = (s) => s.replace(/\.\d{3}Z$/, 'Z');
const full = {
  'tweet.fields': ['created_at', 'public_metrics', 'attachments', 'author_id'],
  expansions: ['attachments.media_keys', 'author_id'],
  'media.fields': ['type', 'url', 'variants', 'preview_image_url', 'duration_ms'],
  'user.fields': ['username', 'name'],
};
(async () => {
  const client = await X._client();
  const vq = `(${q}) has:videos -is:retweet -is:reply`;
  const tries = [
    ['1 bot as-is', vq, { max_results: 10, sort_order: 'relevancy', start_time: since(6), ...full }],
    ['2 no relevancy', vq, { max_results: 10, start_time: since(6), ...full }],
    ['3 time no ms', vq, { max_results: 10, sort_order: 'relevancy', start_time: noMs(since(6)), ...full }],
    ['4 no time', vq, { max_results: 10, sort_order: 'relevancy', ...full }],
    ['5 plain', vq, { max_results: 10, ...full }],
  ];
  for (const [label, query, opts] of tries) {
    try {
      const raw = (await client.v2.search(query, opts)).data || {};
      const n = (raw.data || []).length;
      const vids = ((raw.includes || {}).media || []).filter((m) => m.type === 'video').length;
      console.log(`${label}: ${n} post(s), ${vids} video(s)`, raw.errors ? 'errors: ' + JSON.stringify(raw.errors).slice(0, 200) : '');
    } catch (e) {
      console.log(`${label}: FAILED ${e.code || ''} ${e.message}`, e.data ? JSON.stringify(e.data).slice(0, 300) : '');
    }
  }
  console.log('\nthe bot itself:');
  try {
    const r = await X.searchClips(q, { hours: 6, max: 10 });
    console.log(`searchClips: ${r.length} clip(s)`); for (const c of r.slice(0, 3)) console.log('  @' + c.username, c.text.replace(/\s+/g, ' ').slice(0, 70));
  } catch (e) { console.log('searchClips FAILED', e.message); }
})();
