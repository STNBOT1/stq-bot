// Running cost estimate: counts what the bot uses (Claude tokens, X posts read and created)
// and turns it into dollars with the prices in config.json ("prices"). Kept in data/cost.json.
// Once a day the bot sends yesterday's total by ntfy. `node src/cost.js` prints the last days.
// It is an estimate: the real bill is on the X Developer Console and the Anthropic Console.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'cost.json');

// Default prices in dollars (Dec 2026). Change them in config.json "prices" if they change.
const DEFAULTS = {
  claudeIn: 0.10,        // per 1M input tokens (Haiku 5.5)
  claudeCacheRead: 0.01, // per 1M cached input tokens read
  claudeCacheWrite: 0.125, // per 1M input tokens written to the cache
  claudeOut: 0.50,       // per 1M output tokens
  xRead: 0.005,          // per post read (timelines, searches)
  xPost: 0.015,          // per post created
  xLookup: 0.010,        // per account or single-post lookup (estimate)
  serverMonthly: 6,      // DigitalOcean droplet, per month
};

function prices() {
  let cfg = {};
  try { cfg = require('./config').prices || {}; } catch {}
  return { ...DEFAULTS, ...cfg };
}

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { days: {}, reported: '' }; }
}
function save(db) {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(FILE + '.tmp', FILE);
  } catch (e) { console.warn('[cost] save:', e.message); }
}

function add(fields) {
  const db = load();
  const d = (db.days[dayKey()] = db.days[dayKey()] || {});
  for (const [k, v] of Object.entries(fields)) if (v) d[k] = (d[k] || 0) + v;
  // X credit left (set by the owner after a top-up: node src/cost.js credit 25): goes down with every X call.
  if (db.credit) {
    const p = prices();
    db.credit.left -= (fields.xRead || 0) * p.xRead + (fields.xPost || 0) * p.xPost + (fields.xLookup || 0) * p.xLookup;
  }
  // keep 120 days
  const keys = Object.keys(db.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete db.days[k];
  save(db);
}

// usage: the "usage" object of a Claude response. what: 'brain' or 'clips'.
function claude(usage, what = 'brain') {
  if (!usage) return;
  add({
    claudeCalls: 1, [`calls_${what}`]: 1,
    claudeIn: usage.input_tokens || 0,
    claudeCacheRead: usage.cache_read_input_tokens || 0,
    claudeCacheWrite: usage.cache_creation_input_tokens || 0,
    claudeOut: usage.output_tokens || 0,
  });
}
const xRead = (n, what = 'timeline') => n && add({ xRead: n, [`read_${what}`]: n });
const xPost = (n = 1) => add({ xPost: n });
// Posts + pictures read from each X account, to see which account costs the most.
const account = (user, n) => n && add({ [`acct_${user}`]: n });
const xLookup = (n = 1) => add({ xLookup: n });

function dollars(d, p = prices()) {
  const M = 1e6;
  const claudeUsd = ((d.claudeIn || 0) * p.claudeIn + (d.claudeCacheRead || 0) * p.claudeCacheRead
    + (d.claudeCacheWrite || 0) * p.claudeCacheWrite + (d.claudeOut || 0) * p.claudeOut) / M;
  const xUsd = (d.xRead || 0) * p.xRead + (d.xPost || 0) * p.xPost + (d.xLookup || 0) * p.xLookup;
  const serverUsd = p.serverMonthly / 30;
  return { claudeUsd, xUsd, serverUsd, total: claudeUsd + xUsd + serverUsd };
}

const f = (n) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

function report(key) {
  const d = load().days[key] || {};
  const c = dollars(d);
  return [
    `💰 تكلفة ${key} (تقريبية): ${f(c.total)}`,
    `• X: ${f(c.xUsd)} — قراءة ${d.xRead || 0} تغريدة (حسابات ${d.read_timeline || 0}، بحث مقاطع ${d.read_search || 0}، صور ومستخدمين ${d.read_extra || 0})، نشر ${d.xPost || 0}`,
    ...(() => { const p = prices(); const top = Object.entries(d).filter(([k]) => k.startsWith('acct_')).sort((a, b) => b[1] - a[1]);
      return top.length ? [`• حسابات X الأغلى: ${top.map(([k, v]) => `@${k.slice(5)} ${v} (${f(v * p.xRead)})`).join('، ')}`] : []; })(),
    `• Claude: ${f(c.claudeUsd)} — ${d.claudeCalls || 0} استدعاء (أخبار ${d.calls_brain || 0}، فحص مقاطع ${d.calls_clips || 0})`,
    `• السيرفر: ${f(c.serverUsd)}`,
    `• هذا الشهر حتى الآن: ${f(monthTotal(key.slice(0, 7)))}`,
  ].join('\n');
}

function monthTotal(month) {
  const p = prices();
  return Object.entries(load().days).filter(([k]) => k.startsWith(month)).reduce((s, [, d]) => s + dollars(d, p).total, 0);
}

// Called from the bot loop: once a day, sends yesterday's total.
async function dailyReport(notify) {
  const y = new Date(); y.setDate(y.getDate() - 1);
  const key = dayKey(y);
  const db = load();
  if (db.reported === key || !db.days[key]) return;
  db.reported = key;
  save(db);
  await notify(report(key), { title: 'STQ - التكلفة', priority: 2 });
}

// Warns by ntfy before the X credit runs out: at $10, $5, $2 and $0.5 left, with the days it still lasts.
const STEPS = [10, 5, 2, 0.5];
function xPerDay() {
  const db = load();
  const p = prices();
  const last = Object.keys(db.days).sort().filter((k) => k !== dayKey()).slice(-3);
  if (!last.length) return 0;
  return last.reduce((s, k) => s + dollars(db.days[k], p).xUsd, 0) / last.length;
}
async function creditCheck(notify) {
  const db = load();
  if (!db.credit) return;
  const left = db.credit.left;
  const step = STEPS.find((v) => left <= v && !(db.credit.warned || []).includes(v));
  if (step === undefined) return;
  db.credit.warned = STEPS.filter((v) => left <= v);
  save(db);
  const per = xPerDay();
  const days = per > 0 ? Math.max(0, left / per) : null;
  await notify(`⚠️ رصيد X قرب يخلص: باقي تقريباً $${Math.max(0, left).toFixed(2)}${days !== null ? ` (يكفي تقريباً ${days < 1 ? Math.round(days * 24) + ' ساعة' : days.toFixed(1) + ' يوم'})` : ''}.\nاشحن من console.x.com وبعدها اكتب في السيرفر: node src/cost.js credit <المبلغ>`,
    { title: 'STQ - الرصيد', priority: left <= 2 ? 5 : 4 });
}
function setCredit(amount) {
  const db = load();
  db.credit = { left: amount, at: Date.now(), warned: STEPS.filter((v) => amount <= v) };
  save(db);
}

module.exports = { account, claude, xRead, xPost, xLookup, dailyReport, report, dayKey, creditCheck };

if (require.main === module && process.argv[2] === 'credit') {
  const a = Number(process.argv[3]);
  if (!(a > 0)) { const c = load().credit; console.log(c ? `باقي رصيد X تقريباً: $${c.left.toFixed(2)}` : 'اكتب: node src/cost.js credit 25'); process.exit(0); }
  setCredit(a);
  const per = xPerDay();
  console.log(`✅ رصيد X: $${a}. بنبهك لما يوصل $10 و$5 و$2.${per ? ` (يكفي تقريباً ${(a / per).toFixed(0)} يوم على صرف آخر الأيام)` : ''}`);
} else if (require.main === module) {
  const c = load().credit;
  if (c) console.log(`💳 باقي رصيد X تقريباً: $${c.left.toFixed(2)}\n`);
  const days = Object.keys(load().days).sort().slice(-7);
  if (!days.length) console.log('ما فيه بيانات تكلفة بعد.');
  for (const k of days) console.log(report(k) + '\n');
}
