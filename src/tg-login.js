// One-time Telegram login on the server: node src/tg-login.js
// Asks for the phone number, the code Telegram sends inside the app, and the 2-step password if there is one.
// Saves data/tg.session (never leaves the server).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const readline = require('readline');
const { execSync } = require('child_process');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { SESSION } = require('./telegram');

const id = Number((process.env.TG_API_ID || '').trim());
const hash = (process.env.TG_API_HASH || '').trim();
if (!id || !hash) {
  console.log(`⚠️ ما لقيت TG_API_ID و TG_API_HASH في ملف .env. اكتب: nano ${require('path').join(__dirname, '..', '.env')} وأضفهم.`);
  process.exit(1);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, (a) => r(a.trim())));
// The 2-step password is not shown on the screen while typing.
const askHidden = (q) => new Promise((r) => {
  let muted = false;
  const orig = rl._writeToOutput;
  rl._writeToOutput = (str) => { if (!muted) orig.call(rl, str); };
  rl.question(q, (a) => { muted = false; rl._writeToOutput = orig; process.stdout.write('\n'); r(a.trim()); });
  muted = true;
});

(async () => {
  const c = new TelegramClient(new StringSession(''), id, hash, { connectionRetries: 5 });
  c.setLogLevel('error');
  await c.start({
    phoneNumber: () => ask('رقم حساب تيليجرام مع +966 (مثل +9665xxxxxxxx): '),
    phoneCode: () => ask('الكود اللي وصلك داخل تيليجرام: '),
    password: () => askHidden('كلمة التحقق بخطوتين (إذا ما عندك اضغط Enter): '),
    onError: (e) => console.log('⚠️', e.message),
  });
  fs.mkdirSync(require('path').dirname(SESSION), { recursive: true });
  fs.writeFileSync(SESSION, c.session.save(), { mode: 0o600 });
  const me = await c.getMe();
  console.log(`✅ تم تسجيل الدخول: ${me.firstName || ''} ${me.username ? '@' + me.username : ''}`);
  await c.disconnect();
  rl.close();
  try { execSync('systemctl restart ' + (process.env.STQ_SERVICE || 'stq-bot'), { stdio: 'ignore' }); console.log('✅ أعدت تشغيل البوت.'); }
  catch { console.log('اكتب: stq restart'); }
  process.exit(0);
})().catch((e) => { console.log('⚠️ فشل الدخول:', e.message); process.exit(1); });
