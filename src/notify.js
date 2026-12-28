// Phone notifications: through the owner's Telegram bot when it is set up (src/tg-bot.js), otherwise
// (or if Telegram fails) through ntfy (free app: ntfy.sh). Never throws.
const TGB = require('./tg-bot');
// JSON publishing keeps Arabic titles and buttons intact.
const topic = () => process.env.NTFY_TOPIC;
const approveTopic = () => (topic() ? topic() + '-approve' : null);
const approveUrl = (id) => `https://ntfy.sh/${approveTopic()}/publish?message=${encodeURIComponent(id)}`;

let tgDownUntil = 0, tgFails = 0;
async function notify(message, { title = 'STQ', priority = 3, click, approveId, approveLabel = '✅', editId, files } = {}) {
  console.log(`[notify] ${message}`);
  // Test mode: the post as it would go out (its text as the caption, with the card, photo or video) on Telegram.
  if (files && files.length && TGB.enabled() && Date.now() > tgDownUntil) {
    const fs = require('fs');
    const list = files.filter((f) => f && fs.existsSync(f)).slice(0, 4);
    if (list.length) {
      let ok = 0;
      for (const [i, f] of list.entries()) {
        const cap = i === 0 ? `🧪 تجربة (ما نشرت)\n\n${message}` : '';
        try {
          if (/\.mp4$/i.test(f)) { if (fs.statSync(f).size < 49e6) { await TGB.sendVideo(f, cap); ok++; } }
          else { await TGB.sendPhoto(f, cap); ok++; }
        } catch (e) { console.error('[notify] telegram file failed:', e.message); }
      }
      if (ok) return;
    }
  }
  // Telegram down or slow: after a failure it is skipped for 3 minutes (straight to ntfy), so a hanging Telegram
  // never holds the news up (each try could wait 20 s).
  if (TGB.enabled() && Date.now() > tgDownUntil) {
    try { const r = await TGB.send(message, { title, priority, click, approveId, approveLabel, editId }); tgFails = 0; return r; } catch (e) {
      tgFails++; tgDownUntil = Date.now() + 3 * 60e3;
      console.error(`[notify] telegram failed (${tgFails} in a row), ntfy for 3 min:`, e.message);
    }
  }
  if (!topic()) return;
  const body = { topic: topic(), title, message, priority };
  if (click) body.click = click;
  if (approveId) {
    // One-tap "publish" button: sends the id to the approval topic, which the bot reads.
    // A "view" link to ntfy's GET publish: works on every phone (the app's background POST failed silently on iOS,
    // so the button neither published nor cleared). Tapping opens ntfy's short reply page; the bot picks the id up.
    // NTFY_APPROVE_ACTION=http goes back to the old background button.
    body.actions = process.env.NTFY_APPROVE_ACTION === 'http'
      ? [{ action: 'http', label: approveLabel, url: `https://ntfy.sh/${approveTopic()}`, method: 'POST', body: approveId, clear: true }]
      : [{ action: 'view', label: approveLabel, url: approveUrl(approveId), clear: true }];
  }
  try {
    const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    // ntfy.sh answers 429 when the server's free daily message allowance is used up: say so in the log.
    if (!r.ok) console.error(`[notify] ntfy refused (${r.status}): ${(await r.text().catch(() => '')).slice(0, 200)}`);
  } catch (e) {
    console.error('[notify] failed:', e.message);
  }
}

// Returns approval ids sent since `sinceSec` (unix seconds).
let tgReadUntil = 0;
let ntfyAt = 0;
async function readApprovals(sinceSec) {
  const ids = [];
  if (TGB.enabled() && Date.now() > tgReadUntil) { try { ids.push(...(await TGB.readApprovals())); } catch (e) { tgReadUntil = Date.now() + 2 * 60e3; console.warn('[approve] telegram read failed (skipped 2 min):', e.message); } }
  // ntfy.sh (the old fallback) at most every 30 s: Telegram is read every 3 s now, ntfy would rate-limit that.
  if (Date.now() - ntfyAt < 30e3) return ids;
  ntfyAt = Date.now();
  return ids.concat(await readNtfyApprovals(sinceSec).catch(() => []));
}

async function readNtfyApprovals(sinceSec) {
  if (!approveTopic()) return [];
  const res = await fetch(`https://ntfy.sh/${approveTopic()}/json?poll=1&since=${sinceSec}`);
  const text = await res.text();
  return text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((m) => m && m.event === 'message' && m.message).map((m) => m.message.trim());
}

module.exports = { notify, readApprovals };
