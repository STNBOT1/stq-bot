// Phone notifications through the owner's own Telegram bot (free, no daily cap like ntfy.sh's).
// Keys live only in .env on the server: TG_BOT_TOKEN (from @BotFather) and TG_CHAT_ID (found by the setup).
// Setup, on the server:  node src/tg-bot.js   (asks for the token, then waits for you to press Start in the bot)
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ENV = path.join(__dirname, '..', '.env');
const OFFSET = path.join(__dirname, '..', 'data', 'tg-bot-offset.json');
const token = () => process.env.TG_BOT_TOKEN;
const chat = () => process.env.TG_CHAT_ID;
const enabled = () => !!(token() && chat());

async function api(method, body, timeoutMs = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: ctl.signal,
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`${method}: ${j.description || r.status}`);
    return j.result;
  } finally { clearTimeout(t); }
}

// One message: the title on top (unless it is plain "STQ"), the text, and buttons:
// "✅ ..." sends the approval id back to the bot; "🔗 فتح" opens the post or the clip.
async function send(message, { title = 'STQ', priority = 3, click, approveId, approveLabel = '✅' } = {}) {
  let text = (title && title !== 'STQ' ? `【${title}】\n` : '') + message;
  if (text.length > 4000) text = text.slice(0, 3990) + '…';
  const row = [];
  if (approveId) row.push({ text: approveLabel, callback_data: String(approveId).slice(0, 64) });
  if (click && /^https?:\/\//.test(click)) row.push({ text: '🔗 فتح', url: click });
  await api('sendMessage', {
    chat_id: chat(), text, disable_web_page_preview: !click,
    disable_notification: priority <= 2, // low-priority notes (cost report) arrive silently
    ...(row.length ? { reply_markup: { inline_keyboard: [row] } } : {}),
  });
}

// Approval ids the owner pressed since the last read. Only presses from the owner's own chat count.
async function readApprovals() {
  let offset = 0;
  try { offset = JSON.parse(fs.readFileSync(OFFSET, 'utf8')).offset || 0; } catch {}
  const ups = await api('getUpdates', { offset, timeout: 0, allowed_updates: ['callback_query'] });
  const ids = [];
  for (const u of ups) {
    offset = Math.max(offset, u.update_id + 1);
    const q = u.callback_query;
    if (!q || String((q.message && q.message.chat && q.message.chat.id) || '') !== String(chat())) continue;
    ids.push(String(q.data || '').trim());
    // Answer the press and take the button away, so it is not pressed twice.
    api('answerCallbackQuery', { callback_query_id: q.id, text: '✅ تم' }).catch(() => {});
    if (q.message) api('editMessageReplyMarkup', { chat_id: chat(), message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
  }
  if (ups.length) { fs.mkdirSync(path.dirname(OFFSET), { recursive: true }); fs.writeFileSync(OFFSET, JSON.stringify({ offset })); }
  return ids.filter(Boolean);
}

function setEnv(key, value) {
  let s = fs.existsSync(ENV) ? fs.readFileSync(ENV, 'utf8') : '';
  const line = `${key}=${value}`;
  s = new RegExp(`^${key}=.*$`, 'm').test(s) ? s.replace(new RegExp(`^${key}=.*$`, 'm'), line) : s.replace(/\n?$/, '\n') + line + '\n';
  fs.writeFileSync(ENV, s);
  process.env[key] = value;
}

async function setup() {
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((r) => rl.question(q, (a) => r(a.trim())));
  // Ctrl+C here is usually a "copy" pressed in the wrong window: do not quit (the paste would then land at the shell).
  let stops = 0;
  rl.on('SIGINT', () => {
    if (++stops >= 3) process.exit(1);
    console.log('\n(Do not press Ctrl+C here. Press Copy in Telegram, then right-click here and choose Paste. Ctrl+C 3 times quits.)');
    rl.prompt();
  });
  // A token pasted straight in (also at the "replace?" question) is taken as the new token.
  const isToken = (t) => /^\d+:[\w-]{30,}$/.test(t);
  let t = token() ? await ask('Paste the NEW bot token from @BotFather (or just press Enter to keep the saved one): ') : '';
  if (!token() || t) {
    // Drops stray paste characters (the terminal's paste markers ESC[200~ / ESC[201~ first, so their digits go too).
    const clean = (x) => x.replace(/(\x1b|\^\[)\[20[01]~/g, '').replace(/[^\w:-]/g, '');
    t = clean(t);
    // A paste that starts with an empty line (copied from Telegram) sends Enter first: ignore empty lines and
    // wrong lines and ask again, so the token never ends up typed at the shell.
    for (let tries = 0; !isToken(t) && tries < 5; tries++) {
      if (t) console.log('That does not look like a bot token (numbers, a colon, then about 35 letters). Paste it again.');
      t = clean(await ask('Paste the bot token from @BotFather (it stays on this server): '));
    }
    if (!isToken(t)) { console.log('No token pasted. Nothing saved.'); rl.close(); return; }
    setEnv('TG_BOT_TOKEN', t);
  }
  rl.close();
  const me = await api('getMe');
  console.log(`\nBot: @${me.username}\nOpen it in Telegram on your phone and press Start (or send it any message). Waiting up to 3 minutes...`);
  await api('deleteWebhook', {}).catch(() => {});
  let offset = 0;
  for (const end = Date.now() + 180e3; Date.now() < end;) {
    const ups = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, 35000);
    for (const u of ups) {
      offset = u.update_id + 1;
      const m = u.message;
      if (m && m.chat && m.chat.type === 'private') {
        setEnv('TG_CHAT_ID', String(m.chat.id));
        fs.mkdirSync(path.dirname(OFFSET), { recursive: true });
        fs.writeFileSync(OFFSET, JSON.stringify({ offset }));
        await send('✅ اشتغلت إشعارات البوت هنا. من الحين كل الإشعارات توصلك في هذي المحادثة.');
        console.log(`Done: notifications go to ${m.from && m.from.first_name ? m.from.first_name : 'you'}. Restart the bot (stq restart).`);
        return;
      }
    }
  }
  console.log('No message came in 3 minutes. Run this again and press Start in the bot.');
}

module.exports = { enabled, send, readApprovals };

if (require.main === module) setup().catch((e) => { console.error('Failed:', e.message); process.exit(1); });
