// One-time X login (OAuth 2.0). Opens nothing by itself: prints a link, you approve as @STQ_sa,
// then paste back the address the browser lands on (it will show an error page - that is expected).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const readline = require('readline');
const { appClient, saveTokens, SCOPES, REDIRECT } = require('./x');

(async () => {
  const client = appClient();
  const { url, codeVerifier, state } = client.generateOAuth2AuthLink(REDIRECT(), { scope: SCOPES });
  console.log('\n1) Open this link in a browser where you are logged in to X as the account this bot posts to:\n');
  console.log(url + '\n');
  console.log('2) Press "Authorize app". The browser will then show an error page (this is normal).');
  console.log('3) Copy the FULL address from the browser address bar and paste it here QUICKLY (within 30 seconds).\n');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl+C here is usually a "copy" pressed in the wrong window: do not quit, say how to paste.
  let stops = 0;
  rl.on('SIGINT', () => {
    if (++stops >= 3) process.exit(1);
    console.log('\n(Ctrl+C does not copy here. Copy the address in the browser, then right-click here and choose Paste. Ctrl+C 3 times quits.)');
    rl.prompt();
  });
  // Web consoles (DigitalOcean) wrap a paste in hidden markers (ESC[200~ ... ESC[201~) or split it:
  // take the code and state from wherever they are in what was pasted, and ask again on an empty line.
  let code, gotState;
  for (let tries = 0; tries < 3 && !code; tries++) {
    const pasted = String(await new Promise((r) => rl.question(tries ? 'Paste the address again: ' : 'Paste the address: ', r)))
      .replace(/(\x1b|\^\[)\[20[01]~/g, '').trim();
    if (!pasted) { console.log('(nothing was pasted)'); continue; }
    const get = (k) => { const m = pasted.match(new RegExp(`[?&]${k}=([^&\\s#]+)`)); return m ? decodeURIComponent(m[1]) : null; };
    code = get('code'); gotState = get('state');
    if (!code) console.log('That has no code in it. Copy the address of the error page (it starts with http://localhost) and paste it.');
  }
  rl.close();
  if (!code || gotState !== state) {
    console.log('\nThat address does not contain a valid code. Run this again and paste the full address.');
    process.exit(1);
  }
  const r = await client.loginWithOAuth2({ code, codeVerifier, redirectUri: REDIRECT() });
  const me = await r.client.v2.me();
  // Each copy of the bot posts to ONE account (config brand.handle): never save the wrong account's login.
  const want = require('./config').brand.handle.replace('@', '').toLowerCase();
  if (me.data.username.toLowerCase() !== want) {
    console.log(`\n⚠️ You approved as @${me.data.username}, but this bot posts to @${want}.`);
    console.log(`   In the browser switch to @${want} (or log out of @${me.data.username}), then run the login again. Nothing was saved.`);
    process.exit(1);
  }
  saveTokens(r);
  console.log(`\nDone. Connected as @${me.data.username}`);
})().catch((e) => {
  console.error('Login failed:', e.message);
  if (e.data) console.error('X says:', JSON.stringify(e.data));
  const why = JSON.stringify(e.data || '');
  if (/invalid_client|unauthorized_client/.test(why)) console.error('-> Client ID or Client Secret in .env is wrong. Fix with: stq keys');
  else if (/invalid_request|invalid_grant/.test(why)) console.error('-> The code expired (X gives you about 30 seconds). Run stq x-login again and paste quickly.');
  process.exit(1);
});
