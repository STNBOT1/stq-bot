// Checks each news feed and the X / Claude keys.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const config = require('./config');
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
  console.log('\n== Telegram ==');
  try {
    const TG = require('./telegram');
    if (!(process.env.TG_API_ID || '').trim() || !(process.env.TG_API_HASH || '').trim()) console.log('--   مو مربوط (TG_API_ID / TG_API_HASH مو موجودة في .env)');
    else if (!TG.enabled() && !(((require('./config').telegram || {}).channels || []).length)) console.log('--   مو مستخدم في هذا الحساب (ما فيه قنوات)');
    else if (!TG.enabled()) console.log('FAIL المفاتيح موجودة بس ما سويت تسجيل الدخول: node src/tg-login.js');
    else {
      const ch = TG.channels();
      console.log(`OK   مربوط، ${ch.length} قناة` + (ch.length ? ': ' + ch.map((c) => '@' + c.username).join(' ') : ' (أضف بـ node src/tg.js add <username>)'));
    }
  } catch (e) { console.log('FAIL Telegram:', e.message); }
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
  if ((config.clipAccounts || []).length) {
    console.log('\n== Clip source accounts (X) ==');
    for (const raw of config.clipAccounts) {
      const u = String(raw).split(':')[0]; // "name:ye" = only for Yemen stories
      try {
        const i = await require('./x').userInfo(u);
        console.log(i ? `OK   @${u}: ${i.name}, ${i.followers.toLocaleString()} followers, badge ${i.verified}` : `FAIL @${u}: not found`);
      } catch (e) { console.log(`FAIL @${u}: ${e.message}`); }
    }
  }
  if ((config.xAccounts || []).length) {
    console.log('\n== Official X accounts ==');
    for (const a of config.xAccounts) {
      try {
        const posts = await require('./x').accountPosts(a.username);
        const p = posts[0];
        // Trusted news accounts: show who they really are (name, followers), so a wrong handle is caught.
        let who = '';
        if (a.trusted) { const u = await require('./x').userInfo(a.username).catch(() => null); if (u) who = ` = ${u.name} (${Number(u.followers || 0).toLocaleString()} followers)`; }
        console.log(`OK   @${a.username}${a.official ? ' (official)' : a.trusted ? ' (trusted)' : ''}${who}: ${p ? 'last post ' + new Date(p.created_at).toLocaleString() : 'no posts'}`);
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
