// Telegram channels for the bot, on the server:
//   node src/tg.js find العربية            -> search channels by name (shows @username, title, subscribers)
//   node src/tg.js add AlArabiya_Brk news  -> add a channel: news | clips | both (default both); add "trusted" at the end
//                                             when one report from it is enough to publish, "strict" for a side of a war
//   node src/tg.js remove AlArabiya_Brk
//   node src/tg.js list
// find/add are done by the running bot (one Telegram session), the answer shows here within a minute.
const fs = require('fs');
const crypto = require('crypto');
const { CHANS, REQ, RES, HOUTHI_RE, channels } = require('./telegram');

const [cmd, ...args] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readMine = () => { try { return JSON.parse(fs.readFileSync(CHANS, 'utf8')); } catch { return []; } };

async function ask(req) {
  req.id = crypto.randomBytes(4).toString('hex');
  let list = [];
  try { list = JSON.parse(fs.readFileSync(REQ, 'utf8')); } catch {}
  list.push(req);
  fs.writeFileSync(REQ, JSON.stringify(list));
  process.stdout.write('...ينتظر البوت');
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    process.stdout.write('.');
    try {
      const r = JSON.parse(fs.readFileSync(RES, 'utf8'))[req.id];
      if (r) { console.log(''); return r.text; }
    } catch {}
  }
  console.log('');
  return '⚠️ البوت ما رد. تأكد إنه شغال: stq log';
}

(async () => {
  if (cmd === 'find' && args.length) {
    console.log(await ask({ op: 'find', q: args.join(' ') }));
  } else if (cmd === 'add' && args[0]) {
    const username = args[0].replace(/^@/, '').replace(/^https?:\/\/t\.me\//, '').replace(/\/.*$/, '');
    const kind = (args[1] || 'both').toLowerCase();
    if (!['news', 'clips', 'both', 'visual'].includes(kind)) return console.log('النوع: news أو clips أو both أو visual');
    if (HOUTHI_RE.test(username)) return console.log('⛔ قناة حوثية أو تابعة لإيران: ما تنضاف.');
    const r = await ask({ op: 'check', username });
    if (!r.startsWith('OK|')) return console.log(r);
    const [, title, msg] = r.split('|');
    const mine = readMine().filter((c) => c.username.toLowerCase() !== username.toLowerCase());
    // trusted: one report from this channel is enough to publish (like a trusted X account).
    // strict: a side of a war (an army's spokesman): its claims are always written as "says".
    // media: the channel's own photos/videos may go in our frame (checked first; never for Saudi stories).
    // visual: only its posts with a photo/video, rewritten fully in our words (biased wording).
    // instant: every post of it goes out at once (the owner's rule), never held back as a repeat.
    mine.push({ username, name: title, news: kind !== 'clips', clips: kind !== 'news', visual: kind === 'visual', trusted: args.includes('trusted'), strict: args.includes('strict'), mediaOk: args.includes('media'), instant: args.includes('instant') });
    fs.writeFileSync(CHANS, JSON.stringify(mine, null, 1));
    console.log(msg + `\n✅ انضافت (${kind === 'visual' ? 'مقاطع وصور مع صياغتنا' : kind === 'news' ? 'أخبار' : kind === 'clips' ? 'مقاطع' : 'أخبار ومقاطع'}). البوت يبدأ يقراها خلال دقيقة.`);
  } else if (cmd === 'remove' && args[0]) {
    const u = args[0].replace(/^@/, '').toLowerCase();
    const mine = readMine();
    const left = mine.filter((c) => c.username.toLowerCase() !== u);
    fs.writeFileSync(CHANS, JSON.stringify(left, null, 1));
    console.log(left.length < mine.length ? '✅ انحذفت.' : 'ما لقيتها في قائمتك.');
  } else if (cmd === 'list') {
    const all = channels();
    if (!all.length) return console.log('ما فيه قنوات للحين. أضف بـ: node src/tg.js add <username>');
    for (const c of all) console.log(`@${c.username} | ${c.name || ''} | ${[c.news && 'أخبار', c.clips !== false && 'مقاطع'].filter(Boolean).join(' + ')}${c.trusted ? ' | موثوق' : ''}${c.strict ? ' | طرف (ينقل بـ"يقول")' : ''}${c.mediaOk ? ' | صوره داخل إطارنا' : ''}${c.visual ? ' | مقاطع وصور بس' : ''}${c.instant ? ' | ينزل كل شي على طول' : ''}`);
  } else {
    console.log('node src/tg.js find <اسم>  |  add <username> [news|clips|both] [media] [trusted] [strict]  |  remove <username>  |  list');
  }
})();
