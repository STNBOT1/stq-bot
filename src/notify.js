// Phone notifications through ntfy (free app: ntfy.sh). Never throws.
// JSON publishing keeps Arabic titles and buttons intact.
const topic = () => process.env.NTFY_TOPIC;
const approveTopic = () => (topic() ? topic() + '-approve' : null);

async function notify(message, { title = 'STQ', priority = 3, click, approveId, approveLabel = 'انشره' } = {}) {
  console.log(`[notify] ${message}`);
  if (!topic()) return;
  const body = { topic: topic(), title, message, priority };
  if (click) body.click = click;
  if (approveId) {
    // One-tap "publish" button: sends the id to the approval topic, which the bot reads.
    body.actions = [{ action: 'http', label: approveLabel, url: `https://ntfy.sh/${approveTopic()}`, method: 'POST', body: approveId, clear: true }];
  }
  try {
    await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (e) {
    console.error('[notify] failed:', e.message);
  }
}

// Returns approval ids sent since `sinceSec` (unix seconds).
async function readApprovals(sinceSec) {
  if (!approveTopic()) return [];
  const res = await fetch(`https://ntfy.sh/${approveTopic()}/json?poll=1&since=${sinceSec}`);
  const text = await res.text();
  return text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((m) => m && m.event === 'message' && m.message).map((m) => m.message.trim());
}

module.exports = { notify, readApprovals };
