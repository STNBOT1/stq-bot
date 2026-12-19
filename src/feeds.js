// Reads all RSS feeds and returns normalized items.
const Parser = require('rss-parser');
const crypto = require('crypto');

const parser = new Parser({
  timeout: 15000,
  headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8' },
});

const clean = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

async function readFeed(feed) {
  const out = await parser.parseURL(feed.url);
  return (out.items || []).map((it) => {
    const title = clean(it.title);
    const when = Date.parse(it.isoDate || it.pubDate || '') || null;
    const key = it.guid || it.link || title;
    return {
      id: crypto.createHash('sha1').update(feed.url + '|' + key).digest('hex').slice(0, 12),
      source: feed.name,
      official: !!feed.official,
      title,
      summary: clean(it.contentSnippet || it.summary || it.content).slice(0, 280),
      time: when,
    };
  }).filter((x) => x.title);
}

async function readAll(feeds) {
  const results = await Promise.allSettled(feeds.map(readFeed));
  const items = [];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') items.push(...r.value);
    else errors.push(`${feeds[i].name}: ${r.reason && r.reason.message}`);
  });
  return { items, errors };
}

module.exports = { readAll, readFeed };
