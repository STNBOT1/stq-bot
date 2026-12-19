// Publish a held (Houthi-claim) story after the owner approves it: approve.bat <id>
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const config = require('../config.json');
const store = require('./store');
const { publishStory } = require('./publish');
const { closeBrowser } = require('./render');

(async () => {
  const id = process.argv[2];
  const state = store.load();
  if (!id) {
    console.log('Held stories:');
    for (const h of state.held) console.log(`  ${h.id}  ${new Date(h.at).toLocaleString()}  ${h.story.summary}`);
    return;
  }
  const h = state.held.find((x) => x.id === id);
  if (!h) { console.log('Not found:', id); return; }
  console.log('Tweet:\n' + h.story.tweet + '\n');
  const dry = String(process.env.DRY_RUN || 'true').toLowerCase() !== 'false';
  const r = await publishStory(h.story, { dryRun: dry, makeVideo: config.makeVideo });
  state.held = state.held.filter((x) => x.id !== id);
  state.published.push({ at: Date.now(), summary: h.story.summary, url: r.url });
  store.save(state);
  console.log(r.url ? 'Published: ' + r.url : 'Dry run done: ' + r.dir);
  await closeBrowser();
})();
