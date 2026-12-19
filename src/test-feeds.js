// Checks each news feed and the X / Claude keys.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const config = require('../config.json');
const { readFeed } = require('./feeds');

(async () => {
  console.log('== News feeds ==');
  for (const f of config.feeds) {
    try {
      const items = await readFeed(f);
      const latest = items.filter((i) => i.time).sort((a, b) => b.time - a.time)[0];
      console.log(`OK   ${f.name}: ${items.length} items${latest ? ', latest ' + new Date(latest.time).toLocaleString() : ''}`);
    } catch (e) {
      console.log(`FAIL ${f.name}: ${e.message}`);
    }
  }
  console.log('\n== Leader photos (Wikipedia) ==');
  try {
    const m = await require('./portraits').portrait('Isaac Herzog');
    console.log(m ? 'OK   photo found (' + m.credit + ')' : 'FAIL no free photo found');
  } catch (e) {
    console.log('FAIL ' + e.message);
  }
  console.log('\n== X account ==');
  try {
    console.log('OK   logged in as @' + (await require('./x').whoAmI()));
  } catch (e) {
    console.log('FAIL ' + e.message);
  }
  if ((config.xAccounts || []).length) {
    console.log('\n== Official X accounts ==');
    for (const a of config.xAccounts) {
      try {
        const posts = await require('./x').accountPosts(a.username);
        const p = posts[0];
        const badge = posts.verifiedType === 'government' ? 'GOV✔' : 'NO-GOV-BADGE(' + posts.verifiedType + ')';
        console.log(`${badge === 'GOV✔' || a.anyBadge ? 'OK  ' : 'WARN'} @${a.username} ${badge}: ${p ? new Date(p.created_at).toLocaleString() : 'no posts'}`);
      } catch (e) {
        console.log(`FAIL @${a.username}: ${e.message}`);
      }
    }
  }
  console.log('\n== Claude ==');
  try {
    const Anthropic = require('@anthropic-ai/sdk');
    const r = await new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() }).messages.create({ model: config.model, max_tokens: 2000, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Reply with: OK' }] });
    console.log('OK   ' + r.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  } catch (e) {
    console.log('FAIL ' + e.message);
  }
  console.log('\n== Done ==');
  process.exit(0); // do not wait for open connections
})();
