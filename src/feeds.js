// Reads all RSS feeds and returns normalized items.
const Parser = require('rss-parser');
const crypto = require('crypto');

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8' };
const parser = new Parser({
  timeout: 15000,
  headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8' },
});

const clean = (s) => String(s || '').replace(/&nbsp;/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// Blocked publishers (the owner's list).
const BLOCKED = () => ['الوقائع الإخبارية', 'الوقائع الاخبارية', 'زاد الأردن', 'زاد الاردن', 'الكويت بوست', 'مصادر نت', 'مصادر أونلاين', ...((require('./config').blockedSources) || [])];

// Google News feeds end every title with " - <publisher>". Use that publisher as the source,
// so one outlet seen through two feeds still counts as ONE source when verifying.
const OFFICIAL_PUBLISHERS = /واس|وكالة الأنباء السعودية|Saudi Press Agency|SPA/i;
function splitGoogle(title) {
  const i = title.lastIndexOf(' - ');
  if (i < 1) return { title, publisher: null };
  return { title: title.slice(0, i).trim(), publisher: title.slice(i + 3).trim() };
}

async function readFeed(feed) {
  const r = await fetch(feed.url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!r.ok) { const e = new Error('Status code ' + r.status); e.status = r.status; throw e; }
  // Some feeds (Sky News Arabia) carry a bare "&" or HTML entities that break XML: repair before parsing.
  const xml = (await r.text()).replace(/&(?!(?:#\d+|#x[0-9a-fA-F]+|amp|lt|gt|quot|apos);)/g, '&amp;');
  const out = await parser.parseString(xml);
  return (out.items || []).map((it) => {
    let title = clean(it.title);
    let source = feed.name;
    let official = !!feed.official;
    if (feed.google) {
      const g = splitGoogle(title);
      title = g.title;
      if (g.publisher) source = g.publisher;
      official = official || (g.publisher ? OFFICIAL_PUBLISHERS.test(g.publisher) : false);
      if (feed.officialOnly && !official) return null;
      // Sites the owner blocked (they relay Houthi claims): config blockedSources, plus the ones below.
      if (g.publisher && BLOCKED().some((b) => g.publisher.includes(b))) return null;
    }
    const when = Date.parse(it.isoDate || it.pubDate || '') || null;
    const key = it.guid || it.link || title;
    return {
      id: crypto.createHash('sha1').update(feed.url + '|' + key).digest('hex').slice(0, 12),
      source,
      official,
      title,
      summary: clean(it.contentSnippet || it.summary || it.content).slice(0, 280),
      time: when,
    };
  }).filter((x) => x && x.title);
}

// Each feed can set everySeconds; Google News feeds default to 300 s (Google answers 429 when read more often), others to every check.
const lastRead = new Map();
const strikes = new Map();
function due(feed, now) {
  const every = feed.everySeconds || (feed.google ? 300 : 0);
  // First time: spread Google feeds over the interval instead of all at once.
  if (!lastRead.has(feed.url)) lastRead.set(feed.url, every ? now - Math.random() * every * 1000 : 0);
  const last = lastRead.get(feed.url);
  return now - last >= every * 1000;
}

async function readAll(feeds, { all = false } = {}) {
  const now = Date.now();
  feeds = all ? feeds : feeds.filter((f) => due(f, now));
  feeds.forEach((f) => lastRead.set(f.url, now));
  const results = await Promise.allSettled(feeds.map(readFeed));
  const items = [];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') { items.push(...r.value); strikes.delete(feeds[i].url); }
    else {
      // Google says "too many requests": leave that feed alone for 10 minutes.
      // Each time again in a row it waits longer (10, 20, 40 min, at most an hour).
      if (r.reason && r.reason.status === 429) {
        const n = (strikes.get(feeds[i].url) || 0) + 1; strikes.set(feeds[i].url, n);
        lastRead.set(feeds[i].url, now + Math.min(60, 10 * 2 ** (n - 1)) * 60 * 1000);
      }
      errors.push(`${feeds[i].name}: ${r.reason && r.reason.message}`);
    }
  });
  return { items, errors };
}

module.exports = { readAll, readFeed };
