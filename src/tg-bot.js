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

async function api(method, body, timeoutMs = 10000) {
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
// editId adds "✏️ تعديل": the owner rewrites the text and the bot publishes his version.
async function send(message, { title = 'STQ', priority = 3, click, approveId, approveLabel = '✅', editId, forceReply } = {}) {
  let text = (title && title !== 'STQ' ? `【${title}】\n` : '') + message;
  if (text.length > 4000) text = text.slice(0, 3990) + '…';
  const row = [];
  if (approveId) row.push({ text: approveLabel, callback_data: String(approveId).slice(0, 64) });
  if (editId) row.push({ text: '✏️ تعديل', callback_data: ('edit:' + editId).slice(0, 64) });
  if (click && /^https?:\/\//.test(click)) row.push({ text: '🔗 فتح', url: click });
  await api('sendMessage', {
    chat_id: chat(), text, disable_web_page_preview: !click,
    disable_notification: priority <= 2, // low-priority notes (cost report) arrive silently
    ...(row.length ? { reply_markup: { inline_keyboard: [row] } } : forceReply ? { reply_markup: { force_reply: true, input_field_placeholder: 'النص المعدّل' } } : {}),
  });
}

// Approval ids the owner pressed since the last read. Only presses from the owner's own chat count.
async function readApprovals() {
  let offset = 0;
  try { offset = JSON.parse(fs.readFileSync(OFFSET, 'utf8')).offset || 0; } catch {}
  const ups = await api('getUpdates', { offset, timeout: 0, allowed_updates: ['callback_query', 'message'] });
  const ids = [];
  for (const u of ups) {
    offset = Math.max(offset, u.update_id + 1);
    // A text the owner wrote (his edited tweet): handed on as "msg:" + JSON, with the message it replies to.
    const m = u.message;
    // A voice note or audio from the owner (his narration of the nightly video): "voice:" + its file id.
    if (m && String(m.chat && m.chat.id) === String(chat()) && (m.voice || m.audio)) {
      ids.push('voice:' + (m.voice || m.audio).file_id);
      continue;
    }
    // A short video from the owner with "+ <what happened>" (football: posted with our text and ending).
    const vid = m && (m.video || (m.document && /^video\//.test(m.document.mime_type || '') ? m.document : null));
    if (m && String(m.chat && m.chat.id) === String(chat()) && vid) {
      ids.push('vid:' + JSON.stringify({ file_id: vid.file_id, size: vid.file_size || 0, text: m.caption || '' }));
      continue;
    }
    // A photo from the owner with "+ <the news>" (news account: posted in our frame).
    // A picture sent as a file (channels often post players' photos as .jpg files) counts as a photo too.
    const docPic = m && m.document && /^image\/(jpeg|png|webp)$/.test(m.document.mime_type || '') ? m.document : null;
    if (m && String(m.chat && m.chat.id) === String(chat()) && ((m.photo && m.photo.length) || docPic)) {
      const ph = docPic || m.photo[m.photo.length - 1];
      ids.push('pic:' + JSON.stringify({ file_id: ph.file_id, size: ph.file_size || 0, text: m.caption || '' }));
      continue;
    }
    if (m && String(m.chat && m.chat.id) === String(chat()) && m.text && !m.text.startsWith('/')) {
      ids.push('msg:' + JSON.stringify({ text: m.text, re: (m.reply_to_message && m.reply_to_message.text) || '' }));
      continue;
    }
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
  // Lines are queued: a paste that arrives as several lines at once (an empty line, then the token) keeps every line.
  const lines = [], waiting = [];
  rl.on('line', (l) => (waiting.length ? waiting.shift()(l.trim()) : lines.push(l.trim())));
  rl.on('close', () => { while (waiting.length) waiting.shift()(null); });
  const ask = (q) => { if (lines.length) return Promise.resolve(lines.shift()); rl.setPrompt(q); rl.prompt(); return new Promise((r) => waiting.push(r)); };
  // Ctrl+C here is usually a "copy" pressed in the wrong window: do not quit (the paste would then land at the shell).
  let stops = 0;
  rl.on('SIGINT', () => {
    if (++stops >= 3) process.exit(1);
    console.log('\n(Do not press Ctrl+C here. Press Copy in Telegram, then right-click here and choose Paste. Ctrl+C 3 times quits.)');
    rl.prompt();
  });
  // The saved token is checked first: if Telegram accepts it nothing is asked (node src/tg-bot.js new to replace it).
  // Otherwise the token is asked for until Telegram accepts one. Empty lines (a paste copied from Telegram starts
  // with one) and wrong lines are ignored, so a paste never ends up typed at the shell.
  const isToken = (t) => /^\d+:[\w-]{30,}$/.test(t);
  // Drops stray paste characters (the terminal's paste markers ESC[200~ / ESC[201~ first, so their digits go too).
  const clean = (x) => x.replace(/(\x1b|\^\[)\[20[01]~/g, '').replace(/[^\w:-]/g, '');
  const check = () => api('getMe').catch(() => null);
  let me = token() && process.argv[2] !== 'new' ? await check() : null;
  if (me) console.log(`The saved token works (@${me.username}).`);
  for (let tries = 0; !me && tries < 10; tries++) {
    const got = await ask('Paste the bot token from @BotFather (it stays on this server): ');
    if (got === null) break; // input closed
    const t = clean(got);
    if (!t) continue;
    if (!isToken(t)) { console.log('That does not look like a bot token (numbers, a colon, then about 35 letters). Paste it again.'); continue; }
    setEnv('TG_BOT_TOKEN', t);
    me = await check();
    if (!me) console.log('Telegram refused this token: it is an old one. In BotFather press Copy on the newest token and paste again.');
  }
  rl.close();
  if (!me) { console.log('No working token. Run this again.'); return; }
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

// A video file to the owner (the nightly digest), with its caption and a button. Telegram bots can send up to 50 MB.
async function sendVideo(file, caption, { approveId, approveLabel = '✅' } = {}) {
  const fd = new FormData();
  fd.append('chat_id', String(chat()));
  fd.append('caption', String(caption || '').slice(0, 1020));
  fd.append('supports_streaming', 'true');
  if (approveId) fd.append('reply_markup', JSON.stringify({ inline_keyboard: [[{ text: approveLabel, callback_data: String(approveId).slice(0, 64) }]] }));
  fd.append('video', new Blob([fs.readFileSync(file)], { type: 'video/mp4' }), path.basename(file));
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 300000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token()}/sendVideo`, { method: 'POST', body: fd, signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`sendVideo: ${j.description || r.status}`);
    return j.result;
  } finally { clearTimeout(t); }
}

// Download a file the owner sent (a voice note) to a local path. Bots can download up to 20 MB.
async function download(fileId, file) {
  const f = await api('getFile', { file_id: fileId });
  const r = await fetch(`https://api.telegram.org/file/bot${token()}/${f.file_path}`);
  if (!r.ok) throw new Error('download ' + r.status);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

// A picture to the owner (test-mode previews of the post's card or photo).
async function sendPhoto(file, caption) {
  const fd = new FormData();
  fd.append('chat_id', String(chat()));
  fd.append('caption', String(caption || '').slice(0, 1020));
  fd.append('photo', new Blob([fs.readFileSync(file)], { type: /\.png$/i.test(file) ? 'image/png' : 'image/jpeg' }), path.basename(file));
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 120000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token()}/sendPhoto`, { method: 'POST', body: fd, signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`sendPhoto: ${j.description || r.status}`);
    return j.result;
  } finally { clearTimeout(t); }
}

module.exports = { enabled, send, sendVideo, sendPhoto, download, readApprovals, setup };

if (require.main === module) setup().catch((e) => { console.error('Failed:', e.message); process.exit(1); });
