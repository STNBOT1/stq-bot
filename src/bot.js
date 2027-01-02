// STQ news bot - main loop.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const crypto = require('crypto');
const config = require('./config');
// Saudi official accounts (config xAccounts): their own statements are never held by the Saudi or Houthi rules.
const SAUDI_ACCOUNTS = /^(SPAregions|spagov|KSAMOFA|modgovksa|SaudiDCD|MoEnergy_Saudi|CJFCSpox)$/i;

// Yemeni cities/governorates (and Gaza): a story about one gets its hashtag (the owner's choice), coalition posts too.
// [hashtag, words that name it in the text]. Ambiguous names (البيضاء, الجوف, إب) only with "محافظة".
const YEMEN_PLACES = [
  ['#تعز', ['تعز']], ['#الحديدة', ['الحديدة', 'رأس عيسى', 'راس عيسى', 'الصليف', 'الخوخة', 'الدريهمي', 'زبيد']],
  ['#مأرب', ['مأرب', 'مارب']], ['#صنعاء', ['صنعاء']], ['#عدن', ['عدن']], ['#حضرموت', ['حضرموت', 'المكلا', 'سيئون']],
  ['#شبوة', ['شبوة', 'عتق']], ['#صعدة', ['صعدة']], ['#حجة', ['حجة', 'ميدي', 'حرض']], ['#الضالع', ['الضالع']],
  ['#لحج', ['لحج']], ['#أبين', ['أبين', 'ابين']], ['#ذمار', ['ذمار']], ['#عمران', ['عمران']], ['#المهرة', ['المهرة']],
  ['#سقطرى', ['سقطرى']], ['#المخا', ['المخا']], ['#البيضاء', ['محافظة البيضاء']], ['#الجوف', ['محافظة الجوف']], ['#إب', ['محافظة إب']],
  // Not Yemen, the owner asked for it too: any Gaza story.
  ['#غزة', ['غزة', 'خان يونس', 'خانيونس', 'دير البلح', 'جباليا', 'النصيرات', 'بيت لاهيا', 'بيت حانون', 'رفح الفلسطينية']],
];
const YEMEN_TAGS = new Set(YEMEN_PLACES.map(([t]) => t));
// The owner's choice: hashtags sit INSIDE the text, once: the first time a Yemeni place (or Gaza) is named,
// it gets its tag in place ("في الحديدة" -> "في #الحديدة"). A tag line the editor still wrote at the end is folded
// in the same way; a tag whose word is not in the text stays at the end (never written twice).
// Saudi royals (the owner's choice): always "الأمير" before the name, the name tagged once (#خالد_بن_سلمان),
// and when he is the one acting, the label is his post ("وزير الدفاع | الأمير #خالد_بن_سلمان يبحث…"),
// never the foreign city he is in.
const SAUDI_ROYALS = [
  ['محمد بن سلمان', 'ولي العهد'], ['خالد بن سلمان', 'وزير الدفاع'], ['فيصل بن فرحان', 'وزير الخارجية'],
  ['عبدالعزيز بن سلمان', 'وزير الطاقة'], ['عبد العزيز بن سلمان', 'وزير الطاقة'], ['عبدالعزيز بن سعود', 'وزير الداخلية'],
  ['عبد العزيز بن سعود', 'وزير الداخلية'], ['بدر بن عبدالله', 'وزير الثقافة'], ['عبدالله بن بندر', 'وزير الحرس الوطني'],
  ['عبد الله بن بندر', 'وزير الحرس الوطني'], ['سلمان بن عبدالعزيز', 'خادم الحرمين الشريفين'], ['سلمان بن عبد العزيز', 'خادم الحرمين الشريفين'],
];
function saudiPeople(tweet) {
  let t = tweet;
  // "أثينا | وزير الدفاع السعودي يصل…" -> "وزير الدفاع | الأمير خالد بن سلمان يصل…" (the person, by name).
  for (const [name, role] of SAUDI_ROYALS) {
    if (/^(ولي العهد|خادم)/.test(role) || t.includes(name)) continue;
    const re = new RegExp(`^(🔴\\s*[^\\n|]+?\\s*\\|\\s*)${role}\\s+السعودي\\s`, 'u');
    if (re.test(t)) { t = t.replace(re, (m, head) => `${head}${name} `); break; }
  }
  // The title alone ("ولي العهد | يستقبل…", "…وصل ولي العهد…") gets the name too (the owner's order: our own touch,
  // not SPA's words): "ولي العهد | الأمير #محمد_بن_سلمان يستقبل…".
  for (const [title, name] of [['ولي العهد', 'محمد بن سلمان'], ['خادم الحرمين الشريفين', 'سلمان بن عبدالعزيز']]) {
    if (t.includes(name) || t.includes(name.replace('عبدالعزيز', 'عبد العزيز')) || !t.includes(title)) continue;
    const sep = t.indexOf('|');
    const label = sep > 0 ? t.slice(0, sep) : '';
    let body = sep > 0 ? t.slice(sep + 1) : t;
    const who = (title === 'ولي العهد' ? 'الأمير ' : 'الملك ') + name;
    if (label.includes(title) && !body.includes(title)) body = body.replace(/^(\s*)/, `$1${who} `);
    else body = body.replace(new RegExp(`${title}(?:\\s+السعودي)?(?!\\s+(?:الأمير|الملك))`, 'u'), `${title} ${who}`);
    t = sep > 0 ? label + '|' + body : body;
  }
  const urgent = /^🚨/.test(t);
  for (const [name, role] of SAUDI_ROYALS) {
    const at = t.indexOf(name);
    if (at < 0) continue;
    const tag = '#' + name.replace(/\s+/g, '_');
    const king = /^سلمان بن/.test(name);
    // "الأمير" (the King: "الملك") before the first mention, then the tag on that mention.
    if (!t.includes(tag)) {
      const title = king ? 'الملك' : 'الأمير';
      const before = t.slice(Math.max(0, at - 12), at);
      const pre = before.includes(title) ? '' : title + ' ';
      t = t.slice(0, at) + pre + tag + t.slice(at + name.length);
    }
    // He is the subject (named at the start of the sentence) and the label is a place: the label becomes his post.
    if (!urgent && !king) {
      t = t.replace(/^(🔴\s*)([^\n|]+?)(\s*\|\s*)(?=(?:الأمير\s+)?#)/u, (m, a, label, sep) => (label.trim() === role ? m : `${a}${role}${sep}`));
    }
    break; // one person tagged: the main one
  }
  return t;
}

function addYemenTags(tweet) {
  const lines = tweet.split('\n');
  const tagLine = /^\s*(#\S+\s*)+$/.test(lines[lines.length - 1] || '') ? lines.pop() : '';
  let text = lines.join('\n');
  const saudiOnly = /السعودية|المملكة|سعودي/.test(text.split('\n')[0] || '') && !/اليمن|يمني/.test(text);
  const left = [];
  const inline = (tag) => {
    if (text.includes(tag)) return true;
    const word = tag.slice(1).replace(/_/g, ' ');
    const w = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const end = '(?=$|[\\s،,.:|)»"])';
    // A tag needs a space or a mark before it on X: "في الحديدة" -> "في #الحديدة"; "والضالع" -> "و #الضالع".
    const free = new RegExp(`(^|[\\s،,.:|(«"])(${w})${end}`, 'u');
    if (free.test(text)) { text = text.replace(free, (m, pre) => `${pre}${tag}`); return true; }
    const glued = new RegExp(`(^|[\\s،,.:|(«"])([وبل]|لل)(${w})${end}`, 'u');
    if (glued.test(text)) { text = text.replace(glued, (m, pre, pfx) => `${pre}${pfx} ${tag}`); return true; }
    return false;
  };
  for (const t of tagLine.split(/\s+/).filter(Boolean)) if (!inline(t)) left.push(t);
  if (!saudiOnly) {
    let n = (text.match(/#\S+/g) || []).length;
    for (const [tag, names] of YEMEN_PLACES) {
      if (n >= 3 || text.includes(tag)) continue;
      if (inline(tag)) { n++; continue; }
      // Named another way (a district or port of that governorate): the tag at the end, once.
      const re = new RegExp(`(^|[\\s،,.:|(«"])(?:[وبل]|لل|في\\s)?(?:${names.join('|')})(?=$|[\\s،,.:|)»"])`, 'u');
      if (re.test(text) && !left.includes(tag)) { left.push(tag); n++; }
    }
  }
  return left.length ? `${text}\n${left.join(' ')}` : text;
}
const store = require('./store');
const { readAll, readFeed } = require('./feeds');
const { readXAccounts } = require('./xsources');
const TG = require('./telegram');
// Where a clip came from: a Telegram post or an X post.
const srcLink = (c) => c.link || `https://x.com/${c.username || 'i'}/status/${c.tweetId || ''}`;
const { decide, isRepeat, newFact, auditPost } = require('./brain');
const TGB = require('./tg-bot');
const { publishStory, publishClip } = require('./publish');
const { checkClip } = require('./clipcheck');
const X = require('./x');
const { notify, readApprovals } = require('./notify');
const cost = require('./cost');
const { isHouthiClaim, isVerified, isSaudiSensitive, SAUDI_WORD, isAgainstHouthi } = require('./rules');
const { closeBrowser } = require('./render');

const DRY = String(process.env.DRY_RUN || 'true').toLowerCase() !== 'false';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60 * 1000;

// Publish held (Houthi) stories the owner approved from the phone notification.
async function handleApprovals(state) {
  const since = Math.floor((state.approveCheck || Date.now()) / 1000);
  const checkedAt = Date.now();
  let ids = [];
  try { ids = await readApprovals(since); } catch (e) { console.warn('[approve] read failed:', e.message); return; }
  state.approveCheck = checkedAt;
  for (const id of ids) {
    // The owner's voice note for the nightly video, or "🤖 بصوت المذيع": made on the side (minutes), news goes on.
    if (id.startsWith('voice:') || id.startsWith('digestai:')) {
      const ai = id.startsWith('digestai:');
      require('./digest').onVoice(ai ? null : id.slice(6), { ai }).then((used) => {
        if (!used && !ai) notify('ℹ️ وصلتني رسالة صوتية، بس ما فيه ملخص ينتظر صوتك الحين.', { title: 'STQ', priority: 2 }).catch(() => {});
      }).catch((e) => console.error('[digest] voice', e));
      continue;
    }
    // "✅ انشره" on the nightly "أبرز أخبار اليوم" video.
    if (id.startsWith('digest:')) {
      try { await require('./digest').publishDigest(id, { dryRun: DRY }); } catch (e) { await notify(`❌ فشل نشر ملخص اليوم: ${e.message}`, { title: 'STQ - خطأ' }); }
      continue;
    }
    // "✏️ تعديل" pressed on a held story: send its text to copy, and wait for the owner's version.
    if (id.startsWith('edit:')) {
      const hid = id.slice(5);
      const h = state.held.find((x) => x.id === hid);
      if (!h) { await notify('⚠️ هالخبر ما عاد موجود (نزل أو انتهى).', { title: 'STQ' }); continue; }
      state.editWait = hid; state.editAt = Date.now();
      await notify(`✏️ انسخ النص اللي تحت، عدّله، وأرسله هنا. أول ما يوصلني أنشره بنصّك.\n(رقم التعديل ${hid})`, { title: 'STQ - تعديل' });
      await TGB.send(h.story.tweet, { title: 'STQ', forceReply: true }).catch(() => {});
      continue;
    }
    // The owner's edited text: for the story he pressed "تعديل" on (or the one named in the message he replied to).
    // Football: the owner's own short video (a goal, a red card...) with "+ <what happened>" as its caption.
    if (id.startsWith('vid:') && config.editor === 'sport') {
      let v; try { v = JSON.parse(id.slice(4)); } catch { continue; }
      const note = String(v.text || '').replace(/^\s*[+＋]\s*/, '').trim();
      if (!note) { await notify('⚠️ اكتب مع المقطع وش صار، مثل: + هدف رونالدو', { title: 'STQ FC' }); continue; }
      if (v.size > 20e6) { await notify('⚠️ المقطع أكبر من 20 ميقا (حد بوتات تيليجرام). قصّه أقصر وأرسله مرة ثانية.', { title: 'STQ FC' }); continue; }
      try {
        const f = require('path').join(require('os').tmpdir(), `owner-${Date.now()}.mp4`);
        await TGB.download(v.file_id, f);
        const recent = state.published.filter((p) => p.live || Date.now() - p.at < 3 * 3600e3).slice(-6).map((p) => p.story && p.story.tweet).filter(Boolean);
        const w = await require('./matchcard').ownerPost(note, recent);
        const story = { live: true, tweet: w.tweet.replace(/^\s*\S+\s*\|\s*/, '| '), summary: w.summary || note, urgent: false, speaker: 'media_report', reply: '', clip_query: '',
          card: { place: '', iso: '', iso2: '', city: '', lat: null, lon: null, headline: note.slice(0, 60), sub: '', link: '', visual: 'flag', people: [], image: { wiki: '', query: '', logo: false, label: '' } } };
        const rc = await publishClip(story, [{ type: 'video', url: 'file:' + f }], null, { dryRun: DRY, source: 'مقطعك' });
        if (rc && rc.tweetId) state.published.push({ at: Date.now(), summary: story.summary, headline: note.slice(0, 60), live: true, story: { summary: story.summary, tweet: story.tweet, card: story.card, urgent: false } });
        if (!DRY) await notify(`✅ نزل المقطع: ${story.tweet}`, { title: 'STQ FC' });
      } catch (e) { await notify(`❌ ما نزل المقطع: ${e.message}`, { title: 'STQ FC - خطأ', priority: 4 }); }
      continue;
    }
    // A video with the caption «إديت»: kept for the match edit (src/edit.js).
    if (id.startsWith('vid:')) {
      let v; try { v = JSON.parse(id.slice(4)); } catch { v = null; }
      if (v && /^(إ|ا)ديت/.test(String(v.text || '').trim())) {
        if (v.size > 20e6) { await notify('⚠️ المقطع أكبر من 20 ميقا (حد بوتات تيليجرام). قصّه وأرسله مرة ثانية.', { title: 'STQ' }); continue; }
        try { const f = require('path').join(require('os').tmpdir(), `edit-${Date.now()}.mp4`); await TGB.download(v.file_id, f); await require('./edit').onClip(state, f); } catch (e) { await notify(`❌ مقطع الإديت: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
        continue;
      }
    }
    // A photo with «هدف …» (the goal video with the photo behind) or «صورة <اسم اللاعب>» (kept for his goals): src/goal.js.
    if (id.startsWith('pic:')) {
      let v; try { v = JSON.parse(id.slice(4)); } catch { v = null; }
      const cap = v ? String(v.text || '').trim() : '';
      if (v && /^(هدف|صورة|صوره)(\s|$)/.test(cap)) {
        try {
          const f = require('path').join(require('os').tmpdir(), `player-${Date.now()}.jpg`);
          await TGB.download(v.file_id, f);
          const G = require('./goal');
          if (/^هدف/.test(cap)) await G.preview(state, cap, f);
          else {
            const name = cap.replace(/^(صورة|صوره)\s*/, '').trim();
            if (!name) await notify('📸 اكتب اسم اللاعب مع الصورة، مثل: صورة رونالدو', { title: 'STQ' });
            else { G.savePlayer(name, f); await notify(`📸 حفظت صورة ${name}. أي «هدف» له تطلع صورته وراه.`, { title: 'STQ' }); }
          }
        } catch (e) { await notify(`❌ صورة اللاعب: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
        continue;
      }
    }
    // News account: the owner's own video or photo with "+ <the news>": our text, in our frame.
    if ((id.startsWith('vid:') || id.startsWith('pic:')) && config.editor !== 'sport') {
      let v; try { v = JSON.parse(id.slice(4)); } catch { continue; }
      const pic = id.startsWith('pic:');
      if (v.size > 20e6) { await notify('⚠️ الملف أكبر من 20 ميقا (حد بوتات تيليجرام). قصّه وأرسله مرة ثانية.', { title: 'STQ' }); continue; }
      // Without "+ <the news>" (a forwarded clip keeps the channel's caption): kept, and the owner is asked for the news;
      // his next message becomes it. A channel's own caption is never published.
      // A forwarded clip's own caption, when it is a real news text (8+ words), is used as the news: rewritten in our style
      // like a pasted text (never copied). A short caption or none: the owner is asked.
      const cap = String(v.text || '').trim();
      const capWords = cap.replace(/https?:\/\/\S+/g, '').split(/\s+/).filter(Boolean).length;
      const note = /^\s*[+＋]/.test(cap) ? cap.replace(/^\s*[+＋]\s*/, '').trim() : capWords >= 8 ? cap : '';
      if (note.length < 5) {
        state.pendingMedia = { pic, file_id: v.file_id, at: Date.now() };
        await notify(`✅ وصلني ${pic ? 'الصورة' : 'المقطع'}. وش الخبر؟ اكتب وش صار ووين بسطر واحد (مثل: انفجار وحريق في مبنى سكني في بيروت) وأنشره على طول.` + (pic ? '\n\nوإذا هي صورة لاعب اكتب «صورة <اسمه>» وأحفظها لأهدافه.' : ''), { title: 'STQ' });
        continue;
      }
      try {
        const f = require('path').join(require('os').tmpdir(), `owner-${Date.now()}.${pic ? 'jpg' : 'mp4'}`);
        await TGB.download(v.file_id, f);
        await ownerNews(state, note, { type: pic ? 'photo' : 'video', url: 'file:' + f });
      } catch (e) { await notify(`❌ ما نزل: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
      continue;
    }
    // The daily photos post: «✅ انشر» / «🔄 صور ثانية» under its preview (src/gallery.js).
    // «✅ انزله» under a goal video (src/goal.js).
    if (id === 'edit:ok') {
      try { await require('./edit').onPress(state, id, { dryRun: DRY }); } catch (e) { await notify(`❌ الإديت: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
      continue;
    }
    if (id === 'goal:ok') {
      try { await require('./goal').onPress(state, id, { dryRun: DRY }); } catch (e) { await notify(`❌ فيديو الهدف: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
      continue;
    }
    if (id === 'gal:ok' || id === 'gal:new') {
      try { await require('./gallery').onPress(state, id, { dryRun: DRY }); } catch (e) { await notify(`❌ منشور الصور: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
      continue;
    }
    // "🗑️ احذف" under a publish notification: the tweet is deleted from X at once.
    if (id.startsWith('del:')) {
      const tid = id.slice(4);
      try {
        await X.deleteTweet(tid);
        state.deleted = [...(state.deleted || []), tid].slice(-200);
        for (const p of state.published) if (p.url && p.url.endsWith('/' + tid)) p.deleted = true;
        await notify('🗑️ انحذفت التغريدة.', { title: 'STQ' });
      } catch (e) { await notify(`❌ ما قدرت أحذفها: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
      continue;
    }
    if (id.startsWith('msg:')) {
      let m; try { m = JSON.parse(id.slice(4)); } catch { continue; }
      // Owner's commands by message: "وقف" stops publishing, "مراجعة" holds every story for approval, "شغل" back to normal.
      const cmd = String(m.text || '').trim();
      if (/^(وقف|اوقف|أوقف|stop)$/i.test(cmd)) { state.paused = true; await notify('⏸️ وقفت النشر. أرسل «شغل» إذا تبيني أرجع.', { title: 'STQ' }); continue; }
      if (/^(مراجعة|مراجعه|راجع)$/i.test(cmd)) { state.paused = false; state.review = true; await notify('👀 وضع المراجعة: كل خبر يجيك هنا وما ينزل إلا إذا ضغطت ✅. أرسل «شغل» للنشر العادي.', { title: 'STQ' }); continue; }
      if (/^(شغل|تشغيل|كمل|start)$/i.test(cmd)) { state.paused = false; state.review = false; await notify('▶️ رجع النشر العادي.', { title: 'STQ' }); continue; }
      if (/^(رسمي فقط|رسمي|الرسمي فقط)$/i.test(cmd)) { state.officialOnly = true; await notify('🏛️ رسمي فقط: البوت ينشر لحاله بيانات الجهات الرسمية بس (التحالف، واس، الوزارات، الجيش اليمني). الباقي أرسله أنت هنا بـ «+». أرسل «كل الأخبار» للرجوع.', { title: 'STQ' }); continue; }
      if (/^(كل الأخبار|كل الاخبار|الكل)$/i.test(cmd)) { state.officialOnly = false; await notify('🌍 رجع البوت ينشر كل الأخبار.', { title: 'STQ' }); continue; }
      // The match edit: «إديت» after a clip sent without a caption, «سو الإديت [عنوان]», «امسح الإديت».
      if (/^(سو|سوي|اصنع)\s+(ال)?(إ|ا)ديت/.test(cmd)) { try { await require('./edit').preview(state, cmd); } catch (e) { await notify(`❌ الإديت: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); } continue; }
      if (/^(امسح|مسح|الغ)\s+(ال)?(إ|ا)ديت/.test(cmd)) { require('./edit').clear(); await notify('🎬 مسحت مقاطع الإديت. ابدأ من جديد.', { title: 'STQ' }); continue; }
      if (/^(إ|ا)ديت$/.test(cmd) && state.pendingMedia && !state.pendingMedia.pic && Date.now() - state.pendingMedia.at < 15 * MIN) {
        const pm = state.pendingMedia; state.pendingMedia = null;
        try { const f = require('path').join(require('os').tmpdir(), `edit-${Date.now()}.mp4`); await TGB.download(pm.file_id, f); await require('./edit').onClip(state, f); } catch (e) { await notify(`❌ مقطع الإديت: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
        continue;
      }
      // «صورة <اسم اللاعب>» or «هدف …» right after a photo without a caption (a forwarded one): that photo is used.
      const lastPic = state.pendingMedia && state.pendingMedia.pic && Date.now() - state.pendingMedia.at < 15 * MIN ? state.pendingMedia : null;
      if (/^(صورة|صوره)\s+\S/.test(cmd)) {
        if (!lastPic) { await notify('📸 أرسل صورة اللاعب واكتب في وصفها «صورة <اسمه>»، أو أرسل الصورة ثم اكتب «صورة <اسمه>».', { title: 'STQ' }); continue; }
        state.pendingMedia = null;
        try {
          const f = require('path').join(require('os').tmpdir(), `player-${Date.now()}.jpg`);
          await TGB.download(lastPic.file_id, f);
          const name = cmd.replace(/^(صورة|صوره)\s*/, '').trim();
          require('./goal').savePlayer(name, f);
          await notify(`📸 حفظت صورة ${name}. أي «هدف» له تطلع صورته وراه.`, { title: 'STQ' });
        } catch (e) { await notify(`❌ صورة اللاعب: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
        continue;
      }
      if (/^هدف(\s|$)/.test(cmd) && lastPic) {
        state.pendingMedia = null;
        try { const f = require('path').join(require('os').tmpdir(), `player-${Date.now()}.jpg`); await TGB.download(lastPic.file_id, f); await require('./goal').preview(state, cmd, f); } catch (e) { await notify(`❌ فيديو الهدف: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
        continue;
      }
      if (/^هدف(\s|$)/.test(cmd)) { try { await require('./goal').preview(state, cmd); } catch (e) { await notify(`❌ فيديو الهدف: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); } continue; }
      if (/^(معرض|صور|المعرض)(\s|$)/i.test(cmd)) { try { await require('./gallery').preview(state, cmd.replace(/^(معرض|صور|المعرض)\s*/i, '').trim()); } catch (e) { await notify(`❌ منشور الصور: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); } continue; }
      if (/^(حالة|الحالة|status)$/i.test(cmd)) { await notify((state.paused ? '⏸️ النشر واقف.' : state.review ? '👀 وضع المراجعة شغال.' : '▶️ النشر عادي.') + (offOnly(state) ? '\n🏛️ رسمي فقط.' : '\n🌍 كل الأخبار.'), { title: 'STQ' }); continue; }
      // The news for the clip or photo the owner just sent without it (within 15 minutes).
      if (config.editor !== 'sport' && state.pendingMedia && Date.now() - state.pendingMedia.at < 15 * MIN) {
        const pm = state.pendingMedia; state.pendingMedia = null;
        const note = String(m.text || '').replace(/^\s*[+＋]\s*/, '').trim();
        if (note.length < 12 || note.split(/\s+/).length < 3) { state.pendingMedia = { ...pm, at: Date.now() }; await notify('⚠️ الخبر قصير. اكتب وش صار ووين بجملة كاملة، مثل: انفجار وحريق في مبنى سكني في بيروت\n(المقطع محفوظ عندي)', { title: 'STQ' }); continue; }
        try {
          const f = require('path').join(require('os').tmpdir(), `owner-${Date.now()}.${pm.pic ? 'jpg' : 'mp4'}`);
          await TGB.download(pm.file_id, f);
          // Not understood: the clip stays, the owner only rewrites the news.
          if ((await ownerNews(state, note, { type: pm.pic ? 'photo' : 'video', url: 'file:' + f })) === false) state.pendingMedia = { ...pm, at: Date.now() };
        } catch (e) { await notify(`❌ ما نزل: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); }
        continue;
      }
      // News account: the owner sends "+ <the news>" and it goes up at once as a card (map, flag or photo), written by our rules.
      if (config.editor !== 'sport' && /^\s*[+＋]/.test(m.text || '')) {
        const note = m.text.replace(/^\s*[+＋]\s*/, '').trim();
        if (note.length >= 5) await ownerNews(state, note, null);
        continue;
      }
      // Football: the owner watching a match sends "+ <what happened>" and it goes up at once, written in our voice.
      if (config.editor === 'sport' && /^\s*[+＋]/.test(m.text || '')) {
        const note = m.text.replace(/^\s*[+＋]\s*/, '').trim();
        if (note.length < 3) continue;
        try {
          const recent = state.published.filter((p) => p.live || Date.now() - p.at < 3 * 3600e3).slice(-6).map((p) => p.story && p.story.tweet).filter(Boolean);
          const w = await require('./matchcard').ownerPost(note, recent);
          await postLive(state, { live: true, tweet: w.tweet, summary: w.summary || note, urgent: false, speaker: 'media_report', reply: '', clip_query: w.clip_query || '',
            card: { place: '', iso: '', iso2: '', city: '', lat: null, lon: null, headline: note.slice(0, 60), sub: '', link: '', visual: 'flag', people: [], image: { wiki: '', query: '', logo: false, label: '' } } });
          await notify(`✅ نزل: ${w.tweet}`, { title: 'STQ FC' });
        } catch (e) { await notify(`❌ ما نزل: ${e.message}`, { title: 'STQ FC - خطأ', priority: 4 }); }
        continue;
      }
      // Without a reply, only within 15 minutes of pressing "تعديل", so a chat message never gets published by mistake.
      const hid = (m.re.match(/رقم التعديل (\w+)/) || [])[1] || (Date.now() - (state.editAt || 0) < 15 * MIN ? state.editWait : null);
      const h = hid && state.held.find((x) => x.id === hid);
      // News account: a news text the owner pasted (copied from anywhere, no "+" needed): rewritten in our style and
      // published. Only a real news text (at least 8 words), so a short chat message never goes out.
      if (!h) {
        const txt = String(m.text || '').trim();
        if (config.editor !== 'sport' && txt.replace(/https?:\/\/\S+/g, '').split(/\s+/).filter(Boolean).length >= 8) await ownerNews(state, txt, null);
        continue;
      }
      const text = m.text.trim();
      if (text.length < 10) { await notify('⚠️ النص قصير، أرسل التغريدة كاملة.', { title: 'STQ' }); continue; }
      state.held = state.held.filter((x) => x.id !== hid);
      state.editWait = null;
      h.story.tweet = text;
      try {
        const r = await publishStory(h.story, { dryRun: DRY, makeVideo: config.makeVideo });
        state.published.push({ at: Date.now(), summary: h.story.summary, headline: (h.story.card || {}).headline, url: r.url, media: !!h.story.media, story: { summary: h.story.summary, tweet: h.story.tweet, card: h.story.card, urgent: h.story.urgent } });
        if (!h.story.media && r.tweetId) await suggestClips(state, h.story, r.tweetId, h.clipHours || 6);
      } catch (e) {
        await notify(`❌ فشل نشر النص المعدّل: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
      }
      continue;
    }
    if (id.startsWith('clip:')) {
      const c = (state.clips || []).find((x) => x.id === id);
      if (!c) continue;
      state.clips = state.clips.filter((x) => x.replyTo !== c.replyTo); // one video per story: drop the other suggestions
      try {
        await publishClip(c.story, c.items || c.media, c.replyTo, { dryRun: DRY });
      } catch (e) {
        await notify(`❌ فشل نشر المقطع: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
      }
      continue;
    }
    const h = state.held.find((x) => x.id === id);
    if (!h) continue;
    state.held = state.held.filter((x) => x.id !== id);
    try {
      const r = await publishStory(h.story, { dryRun: DRY, makeVideo: config.makeVideo });
      state.published.push({ at: Date.now(), summary: h.story.summary, headline: (h.story.card || {}).headline, url: r.url, media: !!h.story.media, story: { summary: h.story.summary, tweet: h.story.tweet, card: h.story.card, urgent: h.story.urgent } });
      if (!h.story.media && r.tweetId) await suggestClips(state, h.story, r.tweetId, h.clipHours || 6);
    } catch (e) {
      await notify(`❌ فشل نشر الخبر اللي وافقت عليه: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
    }
  }
}

// After a news post: look for eyewitness videos on X and send the best few to the phone.
// Nothing is posted until the owner taps "استخدمه" on one of them.
// Houthi media and outlets aligned with them never; TV channels and agencies own their footage, so not theirs either.
// Houthi media and outlets aligned with them: never, whatever the settings.
const HOUTHI_MEDIA = [
  'houthi', 'ansar', 'masirah', 'الحوثي', 'أنصار الله', 'انصار الله', 'المسيرة', 'سبأ',
  'mayadeen', 'الميادين', 'almanar', 'المنار', 'press ?tv', 'alalam', 'قناة العالم', 'tasnim', 'تسنيم', 'farsnews', 'وكالة فارس', 'saba',
];
// TV channels and agencies: only when the owner allows clips with a channel logo (config clipAllowWatermark).
const TV = ['aljazeera', 'الجزيرة', 'alarabiya', 'العربية', 'alhadath', 'الحدث', 'skynews', 'سكاي نيوز', 'bbc', 'cnn', 'reuters', 'رويترز', 'afp', 'france ?24', 'rt_arabic', 'rtarabic', 'asharq', 'الشرق'];
const BAD_SOURCE = new RegExp((config.clipAllowWatermark ? HOUTHI_MEDIA : HOUTHI_MEDIA.concat(TV)).join('|'), 'i');
// Eyewitness videos for a story, safest first: not ours, not Houthi or TV/agency accounts, no Houthi claim.
async function findClips(story, hours) {
  // Telegram channels first: free. X search (paid) only when Telegram has nothing,
  // and then only as config.telegram.xFallback says: "always", "urgent" (default: urgent stories, first try) or "never".
  if (TG.enabled()) {
    let tgFound = TG.searchClips(story.clip_query, { hours, max: 10, photos: !!story.photos });
    // Live match posts: only footage posted after the moment itself (an older post is an older match).
    if (story.since) tgFound = tgFound.filter((c) => Date.parse(c.created_at) >= story.since);
    // Clips of the channels the owner must approve for anything Saudi: a clip whose post touches Saudi Arabia never
    // goes out on its own.
    const holdCh = (config.saudiHoldChannels || []).map((c) => c.toLowerCase());
    tgFound = tgFound.filter((c) => !(holdCh.includes(String(c.username || '').toLowerCase())
      && /(السعودية|السعودي|المملكة|الرياض|جدة|الدمام|الخبر|الظهران|جازان|جيزان|نجران|أبها|ابها|أرامكو|ارامكو|saudi|riyadh|jeddah|aramco)/i.test(c.text || '')));
    console.log(`[clips] telegram "${story.clip_query}": ${tgFound.length}`);
    const good = await lookAt(story, tgFound);
    if (good.length) return good;
    const fb = (config.telegram || {}).xFallback || 'urgent';
    if (!story.forceX && (fb === 'never' || (fb === 'urgent' && (!story.urgent || story._clipTries)))) {
      console.log('[clips] nothing on Telegram, X search skipped (saves money)');
      return [];
    }
  }
  let found = [];
  const max = 10;
  try { found = await X.searchClips(story.clip_query, { hours, max, photos: !!story.photos }); } catch (e) { console.warn('[clips] search failed:', e.message); return []; }
  const good = await lookAt(story, found);
  if (good.length) return good;
  // Accounts the owner picked as clip sources (never news sources): a second paid search, only when the
  // first found nothing usable. "user:ye" = only for stories in that country.
  const iso = ((story.card && story.card.iso) || '').toLowerCase();
  const picks = (config.clipAccounts || []).filter(Boolean)
    .filter((u) => !u.includes(':') || u.split(':')[1].split(',').includes(iso)).map((u) => u.split(':')[0]);
  if (!picks.length) return [];
  try {
    const from = picks.map((u) => 'from:' + u).join(' OR ');
    const extra = await X.searchClips(`${story.clip_query}) (${from}`, { hours, max, photos: !!story.photos });
    return lookAt(story, extra.map((c) => ({ ...c, picked: true })));
  } catch (e) { console.warn('[clips] picked accounts search failed:', e.message); return []; }
}

// Filters and Claude's look over candidate posts (X or Telegram), best first.
async function lookAt(story, found) {
  const all = found.length;
  // Short clips only (long ones are usually compilations), never ours, never Houthi or TV/agency accounts.
  const me = config.brand.handle.replace('@', '').toLowerCase();
  // Why each candidate was dropped, in the log (the owner asked why no clips came for two days).
  for (const c of found) {
    const why = BAD_SOURCE.test(c.username + ' ' + c.name) ? 'TV/Houthi source' : isHouthiClaim(c.text) ? 'Houthi claim in text'
      : (story._since && Date.parse(c.created_at) < story._since - 30 * MIN) ? 'older than the event' : '';
    if (why) console.log(`[clips] @${c.username} dropped: ${why}`);
  }
  found = found.filter((c) => c.username.toLowerCase() !== 'stq_sa' && c.username.toLowerCase() !== me && !/stq_sa/i.test(c.text) && !c.text.toLowerCase().includes(me) && !BAD_SOURCE.test(c.username + ' ' + c.name) && !isHouthiClaim(c.text)
    // Posted after the first report of the event (minus 30 min): older posts are about something else.
    && (!story._since || Date.parse(c.created_at) >= story._since - 30 * MIN));
  // Short clips only (long ones are usually compilations).
  for (const c of found) c.items = (c.items || [c.media]).filter((m) => m.type === 'photo' || !m.durationMs || m.durationMs <= 90000);
  found = found.filter((c) => c.items.length);
  // Then Claude looks at every video/photo of the best few posts: right event, no channel logo, not a compilation, no gore.
  const good = [];
  let checks = 0;
  for (const c of found.slice(0, 8)) {
    if (good.length >= 3 || checks >= 16) break;
    const ok = [];
    const why = [];
    for (const m of c.items) {
      if (checks++ >= 16) break;
      try {
        const v = await checkClip(story, { ...c, media: m }, config.model);
        console.log(`[clips] @${c.username} ${m.type}: ${v.ok ? 'OK' : 'rejected'} - ${v.reason}`);
        if (v.ok) { ok.push(m); why.push(v.reason + (v.logo ? ' 🏷️ عليه شعار' : '')); }
      } catch (e) {
        console.warn('[clips] check failed:', e.message);
      }
    }
    if (ok.length) good.push({ ...c, media: ok[0], items: ok, why: why[0] });
  }
  console.log(`[clips] "${story.clip_query}": ${all} video(s), ${found.length} passed filters, ${good.length} passed the look`);
  return good;
}

// Today's posts with their picture/video files, for the nightly "أبرز أخبار اليوم" video.
function dayMedia(state, story, r) {
  const file = r.video || (r.files && (r.files.find((f) => f.type === 'video') || r.files[0]) || {}).path || r.image;
  if (!file) return;
  state.dayMedia = (state.dayMedia || []).filter((m) => Date.now() - m.at < 30 * 3600e3)
    .concat({ at: Date.now(), summary: story.summary, headline: (story.card && story.card.headline) || story.summary, tweet: story.tweet, place: (story.card && (story.card.city || story.card.place)) || '', urgent: !!story.urgent, file, video: /\.mp4$/.test(file), url: r.url });
}

function scheduleClipRetry(state, story, replyTo, hours) {
  // Videos often appear a little later: look again after 15 and 45 minutes.
  const tries = (story._clipTries || 0) + 1;
  if (tries > (config.clipRetries ?? 3)) return;
  // A live goal: its video is on the Telegram channels within minutes, so look again soon.
  const waits = story.live ? [3, 7, 15] : [15, 30, 75];
  state.clipRetry = (state.clipRetry || []).concat({ at: Date.now() + waits[tries - 1] * MIN, story: { ...story, _clipTries: tries }, replyTo, hours });
}

// What the editor compares new items with: everything of the last 2 days (a story repeated the next day
// is still a repeat), with the time so it can tell yesterday's from an hour ago.
function recentPublished(state) {
  const now = Date.now();
  return state.published.filter((p) => now - p.at < 48 * 3600e3).slice(-(config.publishedMax || 150))
    // The time it went out, as a fixed stamp (UTC; the editor compares it with "Time now"). Not "[3h ago]": that text
    // changed every few minutes for one post or another, so the cached block was written again on almost every round
    // (cache writes cost more than plain input) instead of being read from the cache.
    .map((p) => ({ ...p, summary: `[${new Date(p.at).toISOString().slice(0, 16).replace('T', ' ')}Z] ${p.summary}` }));
}

async function suggestClips(state, story, replyTo, hours = 6) {
  if (!config.clipSearch) return;
  if (!story.clip_query) { console.log('[clips] no clip search for:', story.summary); return; }
  // Saving X credit (the owner's order, Jan 2027): every clip search is billed per post, picture and user it returns
  // (about $0.15 a search), and a story with no clip was searched up to 4 times. Automatic searches now only for
  // urgent news; the owner's own requests (_manual) always search.
  if (config.clipUrgentOnly && !story.urgent && !story._manual && !story.live && config.editor !== 'sport') {
    console.log('[clips] not urgent, no search (saving X credit):', story.summary);
    return;
  }
  // Attacks on or interceptions over Saudi Arabia: no clip search at all (old or enemy footage is too risky here).
  if (config.editor !== 'sport' && ((story.card && story.card.iso) === 'sa' || /السعودية|الرياض|جدة|أرامكو|ارامكو|aramco|saudi/i.test(story.tweet + ' ' + story.clip_query))) {
    console.log('[clips] Saudi story, no clips:', story.summary);
    return;
  }
  const found = await findClips(story, hours);
  if (!found.length) return scheduleClipRetry(state, story, replyTo, hours);
  // The owner's choice: post the best video straight away (quoting our news post), no approval.
  if (config.autoClips) {
    // Every checked video/photo of the best posts (up to 4) in ONE standalone post.
    const all = found.flatMap((c) => c.items || [c.media]).slice(0, 4);
    const srcs = found.filter((c) => (c.items || [c.media]).some((m) => all.includes(m)));
    try {
      // The source goes in the same notification as the post (one message, not two: ntfy's daily allowance).
      // Found later (a retry or the owner's request): the owner's choice, a quote of our news post. Its text is only
      // "🎥 مشاهد من …" unless the footage's own post adds a new fact to what we wrote.
      const late = !!(story._clipTries || story._late) && replyTo;
      let extra = '';
      if (late) extra = await newFact(story, srcs.map((c) => c.text || '')).catch(() => '');
      // Football: the post says what this video shows (not the story's text again).
      let clipStory = story;
      if (config.editor === 'sport') {
        const t = await require('./matchcard').clipText(story, srcs).catch((e) => { console.warn('[clips] text:', e.message); return ''; });
        if (t) clipStory = { ...story, tweet: t };
      }
      const rc = await publishClip(clipStory, all, replyTo, { dryRun: DRY, source: srcs.map((c) => `@${c.username} ${srcLink(c)}`).join('\n'), quote: late, extra });
      if (rc && rc.tweetId) dayMedia(state, story, rc);
    } catch (e) {
      await notify(`❌ فشل نشر المقطع: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
    }
    return;
  }
  state.clips = (state.clips || []).filter((c) => Date.now() - c.at < 12 * 3600 * 1000);
  for (const [i, c] of found.entries()) {
    const id = 'clip:' + crypto.randomBytes(3).toString('hex');
    state.clips.push({ id, at: Date.now(), story, media: c.media, items: c.items, replyTo, src: c.tweetId });
    const link = srcLink(c);
    const nv = c.items.filter((m) => m.type === 'video').length, np = c.items.length - nv;
    const what = [nv ? `${nv} مقطع` : '', np ? `${np} صورة` : ''].filter(Boolean).join(' و');
    await notify(`${nv ? '🎥' : '📸'} مقترح ${i + 1}/${found.length} (${what} سليمة، تنزل كلها في تغريدة وحدة) لخبر: ${story.summary}\nمن @${c.username} (${c.name})${c.picked ? ' ⭐ من حساباتك' : ''}\n👁️ ${c.why || ''}\n${c.text.replace(/https?:\/\/\S+/g, '').slice(0, 160)}\n\nاضغط الإشعار تشوف المقطع. تأكد إنه جديد ومن المكان، وإن ناشره ما يمانع. إذا ضغطت استخدمه: ينزل المقطع داخل إطارنا مقتبس للخبر (رتويت مع تعليق "مشاهد من...").`,
      { title: 'STQ - مقطع مقترح', click: link, approveId: id, approveLabel: '✅ استخدمه', priority: 4 });
  }
  // Several posts found: one more choice that puts them all (up to 4 videos/photos) in ONE standalone post.
  const all = found.flatMap((c) => c.items || [c.media]).slice(0, 4);
  if (found.length > 1 && all.length > 1) {
    const id = 'clip:' + crypto.randomBytes(3).toString('hex');
    state.clips.push({ id, at: Date.now(), story, media: all[0], items: all, replyTo, src: found.map((c) => c.tweetId).join(',') });
    const nv = all.filter((m) => m.type === 'video').length, np = all.length - nv;
    const what = [nv ? `${nv} مقطع` : '', np ? `${np} صورة` : ''].filter(Boolean).join(' و');
    await notify(`📦 كلها مع بعض: ${what} من ${found.length} حسابات، في تغريدة وحدة مستقلة: ${story.summary}\n\nشف المقترحات اللي فوق أول. إذا كلها سليمة اضغط "انشرها كلها".`,
      { title: 'STQ - كل المقاطع', approveId: id, approveLabel: '✅ انشرها كلها', priority: 4 });
  }
  state.clips = state.clips.slice(-30);
}

// Rough "same story" test: share of meaningful Arabic/English words two texts have in common.
const STOP = new Set(['في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'بعد', 'قبل', 'التي', 'الذي', 'أن', 'ان', 'لا', 'لها', 'له', 'the', 'and', 'of', 'to', 'in']);
// Arabic spelling evened out first (diacritics like the shadda in مسيّرة, hamza forms, ة/ه, ى/ي), so the
// same word written two ways still matches.
function words(t) {
  return new Set(String(t || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)
    .map((w) => w.replace(/^(وال|بال|فال|كال|لل|ال|و|ب)(?=\S{3})/, '').replace(/(ه|يه|ات)$/, '')).filter((w) => w.length > 2 && !STOP.has(w)));
}
// The facts that tell two official statements apart: weapon, target, numbers. Returned as one sorted string.
const WEAPONS = [[/باليستي|بالستي/, 'ballistic'], [/كروز|مجنح/, 'cruise'], [/مسير(?:تين|ات|تان)|طائرات/, 'drones'], [/مسيرة|مسيّرة|طائرة/, 'drone'],
  [/زورق|زوارق/, 'boat'], [/لغم|ألغام|الغام/, 'mine'], [/صاروخين|صواريخ/, 'missiles'], [/صاروخ/, 'missile']];
const TARGETS = ['الرياض', 'جازان', 'جيزان', 'نجران', 'أبها', 'ابها', 'خميس مشيط', 'عسير', 'الشرقية', 'شرق المملكة', 'المنطقة الشرقية', 'جدة', 'مكة', 'الطائف', 'ينبع', 'تبوك', 'الظهران', 'الدمام', 'ظهران الجنوب', 'البحر الأحمر', 'باب المندب'];
const ARNUM = { 'اثنين': 2, 'اثنتين': 2, 'ثلاث': 3, 'أربع': 4, 'اربع': 4, 'خمس': 5, 'ست': 6, 'سبع': 7, 'ثمان': 8, 'تسع': 9, 'عشر': 10 };
function facts(t) {
  t = String(t || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  const f = new Set();
  for (const [re, k] of WEAPONS) if (re.test(t)) { f.add(k); break; }
  for (const p of TARGETS) if (t.includes(p)) f.add(p.replace(/^ا(?=بها)/, 'أ').replace('جيزان', 'جازان').replace(/المنطقة الشرقية|شرق المملكة/, 'الشرقية'));
  for (const n of t.match(/\d+/g) || []) f.add(n);
  for (const [w, n] of Object.entries(ARNUM)) if (new RegExp('(^|\\s)' + w + '(ة|ه)?(\\s|$)').test(t)) f.add(String(n));
  return [...f].sort().join(',');
}
function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / Math.min(a.size, b.size);
}

// The coalition posted its video/pictures after we had published the story without them (trusted accounts
// are often faster): offer the coalition's media as its own post, one tap (the owner decides; never automatic).
async function trustedMedia(state, item, dup, s) {
  const id = String(dup.url || '').match(/status\/(\d+)/);
  // Up to 3 more clips under one post (the owner wants every new angle: the tree burning, the airport, the army
  // reopening roads), never the same channel post twice.
  // Only under a post of the last 12 hours whose words match: an old post of another operation is never quoted
  // (the owner saw a new al-Hazm drone clip quote a strike post from two days before).
  if (Date.now() - dup.at > 12 * 3600e3) return;
  // English channels (Visegrad24, Clash Report...): their caption shares no word with our Arabic post, so the match
  // is on the editor's Arabic summary of the new item too (the owner: strike videos from Iran never came).
  const ours = words(`${(dup.story || {}).tweet || ''} ${dup.summary || ''}`);
  const match = Math.max(overlap(words(`${item.title || ''} ${s.summary || ''}`), ours), overlap(words(s.summary || ''), ours));
  if (match < 0.4) { console.log(`[bot] ${item.source} media: not the same as our post (${match.toFixed(2)}), skipped:`, s.summary); return; }
  dup.extraLinks = dup.extraLinks || [];
  // A war day (strikes on Iran all night): up to 6 angles under one post.
  if (!id || dup.extraLinks.length >= 6 || dup.extraLinks.includes(item.link)) { if (id && dup.extraLinks.length >= 6) console.log('[bot] media: 6 clips already under', dup.summary); return; }
  const saudi = (s.card && s.card.iso) === 'sa' || /السعودية|الرياض|جدة|أرامكو|ارامكو|saudi/i.test(s.tweet || '');
  const dupText = `${(dup.story || {}).tweet || ''} ${dup.summary || ''} ${item.title || ''}`;
  if (saudi || item.official || SAUDI_ACCOUNTS.test(item.username || '') || /واس|SPA|أمير منطقة|أمير المنطقة|نائب أمير|الأمير|ولي العهد|خادم الحرمين|سمو|السعودية|المملكة/i.test(dupText)) return; // no clips for Saudi stories
  dup.extraLinks.push(item.link);
  const list = [...item.mediaAll].sort((a, b) => (b.type === 'video') - (a.type === 'video')).slice(0, 4);
  try {
    const v = await checkClip(s, { username: item.username, text: item.title, media: list[0] }, config.model);
    console.log(`[bot] ${item.source} media for an earlier post: ${v.ownOk ? 'OK' : 'rejected'} - ${v.reason}`);
    if (!v.ownOk) return;
    const story = { ...(dup.story || {}), ...s, card: { ...((dup.story || {}).card || {}), ...(s.card || {}) } };
    const extra = await newFact(story, [item.title]).catch(() => '');
    const rc = await publishClip(story, list, id[1], { dryRun: DRY, source: `${item.source} ${srcLink(item)}`, quote: true, extra });
    if (rc && rc.tweetId) dayMedia(state, story, rc);
  } catch (e) {
    await notify(`❌ فشل نشر مقطع ${item.source}: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
  }
}

async function officialPhotos(state, item, dup, s) {
  const id = String(dup.url || '').match(/status\/(\d+)/);
  if (!id || dup.photos) return;
  dup.photos = true;
  const photos = item.mediaAll.filter((m) => m.type === 'photo').slice(0, 4);
  s = s || {};
  const story = { ...(dup.story || {}), ...s, card: { ...((dup.story || {}).card || {}), ...(s.card || {}) } };
  if (!story.card || !story.summary) story.summary = story.summary || dup.summary;
  try {
    const rc = await publishClip(story, photos, id[1], { dryRun: DRY, source: `@${item.username}`, quote: true });
    if (rc && rc.tweetId) dayMedia(state, story, rc);
    console.log('[bot] official photos quoted:', item.username, s.summary);
  } catch (e) {
    await notify(`❌ فشل نشر صور ${item.source}: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
  }
}

async function offerCoalitionMedia(state, cm, dup, s) {
  if (dup.media || dup.mediaOffered) return;
  const base = s || dup.story;
  if (!base) return;
  dup.mediaOffered = true;
  // The owner's choice: published straight away, in the coalition's own words (only Yemeni place hashtags kept).
  const own = String(cm.text || cm.title || '').split('\n')
    .map((l) => (/^\s*(#\S+\s*)+$/.test(l) ? l.split(/\s+/).filter((t) => YEMEN_TAGS.has(t)).join(' ') : l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!own) return;
  const st = { ...base, speaker: 'coalition', media: cm.media, mediaAll: cm.mediaAll, mediaRaw: cm.mediaAll, mediaFromSpeaker: true,
    card: { ...(base.card || {}), place: 'التحالف' }, tweet: `🔴 التحالف | ${own}` };
  try {
    const r = await publishStory(st, { dryRun: DRY, makeVideo: config.makeVideo });
    dup.media = true;
    state.published.push({ at: Date.now(), summary: st.summary, headline: st.card.headline, url: r.url, media: true, story: { summary: st.summary, tweet: st.tweet, card: st.card, urgent: st.urgent } });
    state.published = state.published.slice(-300);
  } catch (e) {
    await notify(`❌ فشل نشر مرفقات التحالف: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
  }
}

// Where a held story came from, for the owner (names of the feeds/accounts, each once).
const srcList = (its) => [...new Set(its.map((i) => i.source + (i.username ? ' (@' + i.username + ')' : '')))].join('، ') || 'غير معروف';

// One story from the editor: Houthi rule, verification, publish, clip suggestions. Returns true if posted.
async function handleStory(state, s, its, opts = {}) {
  const now = Date.now();
  if (state.paused) { console.log('[bot] paused by the owner, not posted:', s.summary); return false; }
  s._since = Math.min(...its.map((i) => i.time || now));
  const allText = [s.tweet, s.reply, s.summary, s.card.headline, s.card.sub, ...its.map((i) => i.title + ' ' + i.summary)].join(' ');

  // The owner allowed statements from some official accounts (the coalition) to publish directly,
  // even when they mention the Houthis.
  // The owner's decision: coalition announcements publish directly even when they mention the Houthis.
  // Yemeni government forces striking the Houthis (their sources call them "ميليشيا الحوثي") are not a Houthi claim,
  // even when the name "القوات المسلحة اليمنية" made the editor think so. Judged on the sources, not on our tweet.
  const srcText = its.map((i) => i.title + ' ' + (i.summary || '')).join(' ');
  if (isAgainstHouthi(srcText) && (s.speaker === 'houthi' || s.action === 'hold_houthi')) {
    console.log('[bot] not a Houthi claim (government side, against the militia):', s.summary);
    s.speaker = 'other_government'; s.action = 'publish';
  }
  // A Saudi official statement about a Houthi attack (e.g. the Energy Ministry on Jazan port) is Saudi news,
  // not a Houthi claim: publish, unless the sources carry the Houthis' own voice.
  const saudiStatement = /((وزارة|وزير) (الطاقة|الدفاع|الداخلية|الخارجية)|الدفاع المدني|المتحدث (الرسمي|الأمني))[^.\n]{0,40}(السعودي|السعودية|بالمملكة|في المملكة)|وكالة الأنباء السعودية|\(واس\)|واس:/.test(srcText);
  const saudiOfficial = its.some((i) => i.official && SAUDI_ACCOUNTS.test(i.username || '')) || s.speaker === 'saudi_government' || saudiStatement;
  const houthiVoice = /(يحيى سريع|أنصار الله|انصار الله|المسيرة نت|قناة المسيرة|yahya saree|ansar ?allah|al-?masirah)/i.test(srcText);
  if (saudiOfficial && !houthiVoice && s.speaker === 'houthi') s.speaker = 'saudi_government';
  const trusted = s.speaker !== 'houthi' && (its.some((i) => i.houthiOk) || s.speaker === 'coalition' || isAgainstHouthi(srcText) || (saudiOfficial && !houthiVoice));
  // The Houthi hold only for a story that is really about them (the editor once held "North Korea threatens Japan").
  const houthiRelated = /حوث|أنصار الله|انصار الله|يحيى سريع|المسيرة|صنعاء|اليمن|يمني|houthi|ansar ?allah|yemen|sanaa/i.test(allText);
  if (houthiRelated && (s.speaker === 'houthi' || (!trusted && (s.action === 'hold_houthi' || isHouthiClaim(allText))))) {
    // The owner's order ("احجب"): a Houthi claim of an attack on Saudi Arabia is dropped, not even sent for approval.
    if (SAUDI_WORD.test([s.tweet, s.summary, s.card.headline, s.card.sub, s.card.place].join(' '))) {
      console.log('[bot] blocked: Houthi claim about Saudi Arabia:', s.summary);
      return false;
    }
    const id = crypto.randomBytes(3).toString('hex');
    state.held.push({ id, at: now, story: s, clipHours: opts.clipHours });
    state.held = state.held.slice(-50);
    await notify(`⏸️ ما نشرته (ادعاء حوثي): ${s.summary}\n\n${s.tweet}\n\n📰 المصادر: ${srcList(its)}\n\nإذا تبيه ينزل اضغط ✅ (رقمه ${id})`, { title: 'STQ - يحتاج إذنك', approveId: id, editId: id, priority: 5 });
    return false;
  }
  // The owner's Saudi rule: anything against or negative about Saudi Arabia waits for approval,
  // unless it is an official Saudi or coalition statement.
  // Our own attribution never counts as "naming Saudi Arabia", and is dropped (the owner's rule: no sources).
  s.tweet = s.tweet.replace(/[،,]?\s*(?:بحسب|وفقا ل|وفقًا ل|حسب|نقلا عن|نقلًا عن)\s*(?:وكالة الأنباء السعودية|واس)(?:\s*\(?واس\)?)?/g, '');
  // "وأفادت الوطن بمقتل…" / "وذكرت قناة X بسقوط…": who reported it goes, the fact stays (the owner's rule: no sources).
  s.tweet = s.tweet.replace(/[،,]?\s*و?(?:أفادت|أفاد|ذكرت|ذكر|نقلت|قالت|أعلنت)\s+(?:قناة|صحيفة|وكالة|موقع|مصادر|وسائل إعلام)?\s*[^\s،.]+(?:\s+[^\s،.]+)?\s+ب(مقتل|سقوط|إصابة|وقوع|مصرع)/g, '، ما أسفر عن $1');
  const saudiOk = s.speaker === 'saudi_government' || s.speaker === 'coalition' || its.some((i) => i.official && SAUDI_ACCOUNTS.test(i.username || ''));
  // Only our own words count (tweet, card, summary): source text carries unrelated headlines
  // and publisher names, which held a Turkey earthquake as a Saudi story.
  const ownText = [s.tweet, s.summary, s.card.headline, s.card.sub, s.card.place].join(' ');
  const srcTitles = its.map((i) => i.title).join(' ');
  const noAttr = (t) => t.replace(/وكالة الأنباء السعودية|واس/g, '');
  const saudiNamed = SAUDI_WORD.test(noAttr(ownText)) || SAUDI_WORD.test(noAttr(srcTitles));
  // The football account: "Saudi" is in almost every story (الدوري السعودي، السوبر السعودي) and football words
  // look hostile to the news safety net (ضربة جزاء، هجوم، تهدد مشاركة، عقوبات الاتحاد): there only the editor's
  // judgement and plainly political words hold a story.
  const sensitive = config.editor === 'sport'
    ? /(غسيل رياضي|الغسيل الرياضي|غسيل السمعة|sportswash|حقوق الإنسان|حقوق الانسان|human rights|النظام السعودي)/i.test(ownText)
    : isSaudiSensitive(ownText);
  // The owner's hard rule: security news inside Saudi Arabia (an attack, missiles, drones, explosions, air activity)
  // goes out only from an official Saudi source (SPA, the ministries, the civil defence, the coalition's own account),
  // and rumours ("unconfirmed reports", "أنباء عن") about Saudi Arabia never go out on their own. Whatever the
  // editor called the speaker: a rumour about Riyadh airport once went out labelled as a coalition story.
  const SA_PLACE = /(السعودية|السعودي|المملكة|الرياض|جدة|مكة|المدينة المنورة|الدمام|الخبر|الظهران|جازان|جيزان|نجران|أبها|ابها|خميس مشيط|الطائف|تبوك|ينبع|الجبيل|بريدة|القصيم|حائل|الأحساء|الاحساء|عسير|الباحة|سكاكا|عرعر|رأس تنورة|بقيق|أرامكو|ارامكو|مطار الملك|saudi|riyadh|jeddah|aramco)/i;
  const SA_SECURITY = /(هجوم|صاروخ|صواريخ|كروز|باليستي|مسي[ّ]?رة|مسي[ّ]?رات|طائرات? (مسي|بدون)|انفجار|انفجارات|دوي|اعتراض|اعترض|قصف|استهداف|غارة|صافرات|إنذار|انذار|تحليق|مسارات انتظار|إغلاق (المجال|المطار)|تعليق (الرحلات|الملاحة)|drone|missile|attack|explosion|intercept)/i;
  const RUMOUR = /(غير مؤكد|غير مؤكدة|أنباء عن|انباء عن|أنباء غير|تقارير عن|تقارير غير|تقارير تفيد|يتردد|متداول|متداولة|unconfirmed|unverified)/i;
  const saPlace = (s.card && s.card.iso) === 'sa' || SA_PLACE.test(noAttr(ownText));
  const saSource = its.some((i) => i.official && SAUDI_ACCOUNTS.test(i.username || '')) || saudiStatement;
  if (config.editor !== 'sport' && saPlace && (RUMOUR.test(ownText) || (SA_SECURITY.test(ownText) && !saSource))) {
    const id = crypto.randomBytes(3).toString('hex');
    state.held.push({ id, at: now, story: s, clipHours: opts.clipHours });
    state.held = state.held.slice(-50);
    console.log('[bot] held: Saudi security news without an official Saudi source:', s.summary);
    await notify(`⏸️ ما نشرته (خبر أمني داخل السعودية بدون مصدر سعودي رسمي): ${s.summary}\n\n${s.tweet}\n\n📰 المصادر: ${srcList(its)}\n\nإذا تبيه ينزل اضغط ✅ (رقمه ${id})`, { title: 'STQ - يحتاج إذنك', approveId: id, editId: id, priority: 5 });
    return false;
  }
  // Channels the owner added for fast war footage (config saudiHoldChannels): anything of theirs that touches Saudi
  // Arabia, news or clip, waits for the owner's yes (the owner's order, Jan 2027), unless an official Saudi account
  // says the same.
  const HOLD_CH = (config.saudiHoldChannels || []).map((c) => c.toLowerCase());
  const chanOf = (i) => ((String(i.link || '').match(/t\.me\/([^/]+)\//) || [])[1] || '').toLowerCase();
  const holdChan = its.find((i) => i.tg && HOLD_CH.includes(chanOf(i)));
  const saOfficial = its.some((i) => i.official && SAUDI_ACCOUNTS.test(i.username || ''));
  if (holdChan && (saPlace || saudiNamed) && !saOfficial) {
    const id = crypto.randomBytes(3).toString('hex');
    state.held.push({ id, at: now, story: s, clipHours: opts.clipHours });
    state.held = state.held.slice(-50);
    console.log(`[bot] held: Saudi story from @${chanOf(holdChan)}:`, s.summary);
    await notify(`⏸️ ما نشرته (خبر يمس السعودية من قناة @${chanOf(holdChan)}): ${s.summary}\n\n${s.tweet}\n\n📰 المصادر: ${srcList(its)}\n\nإذا تبيه ينزل اضغط ✅ (رقمه ${id})`, { title: 'STQ - يحتاج إذنك', approveId: id, editId: id, priority: 5 });
    return false;
  }
  if (!saudiOk && ((s.action === 'hold_saudi' && saudiNamed) || sensitive)) {
    const id = crypto.randomBytes(3).toString('hex');
    state.held.push({ id, at: now, story: s, clipHours: opts.clipHours });
    state.held = state.held.slice(-50);
    await notify(`⏸️ ما نشرته (خبر يمس السعودية): ${s.summary}\n\n${s.tweet}\n\n📰 المصادر: ${srcList(its)}\n\nإذا تبيه ينزل اضغط ✅ (رقمه ${id})`, { title: 'STQ - يحتاج إذنك', approveId: id, editId: id, priority: 5 });
    return false;
  }
  if (!opts.skipVerify && !isVerified(its)) {
    console.log('[bot] not verified yet, waiting:', s.summary);
    if (opts.redo) await notify(`⚠️ ما لقيت مصدرين للخبر، ما نشرته: ${s.summary}`, { title: 'STQ' });
    return false;
  }
  // Already published (the same statement reaches us again through SPA, regional accounts...): never twice.
  // A post the owner deleted counts too, so a deleted story does not come back.
  if (!opts.redo) {
    const mine = words(s.summary + ' ' + s.card.headline);
    // An all-clear is never a duplicate of the warning before it (same words, opposite news).
    const ALLCLEAR = /زوال|انتهاء|رفع (?:الإنذار|التحذير|الحظر)|عودة الوضع|إعادة فتح|استئناف/;
    const clear = ALLCLEAR.test(s.summary + ' ' + s.card.headline + ' ' + s.tweet);
    // Coalition and Saudi official statements: every new statement is news (the owner's rule), only the exact same one is a repeat.
    const official = s.speaker === 'coalition' || s.speaker === 'saudi_government' || its.some((i) => i.houthiOk);
    // They all read alike ("اعتراض وتدمير ... أطلقته ميليشيا الحوثي باتجاه ..."), so for them the key facts must match
    // too: the weapon, the target and the numbers. A cruise missile at Riyadh is not a ballistic missile at the east.
    const myFacts = facts(s.summary + ' ' + s.card.headline + ' ' + s.tweet);
    // A post the owner deleted with the button never blocks an official statement (it was wrong, the statement is right).
    const dup = state.published.find((p) => now - p.at < 48 * 3600e3 && !(official && p.deleted) && overlap(mine, words(p.summary + ' ' + (p.headline || ''))) >= 0.5
      && clear === ALLCLEAR.test(p.summary + ' ' + (p.headline || ''))
      && (!official || myFacts === facts(p.summary + ' ' + (p.headline || '') + ' ' + ((p.story || {}).tweet || ''))));
    // Close but not the same words (a follow-up of the same event retold): a strict, cheap second look.
    let dup2 = null;
    if (!dup && !clear && !official) {
      const near = state.published.filter((p) => now - p.at < 24 * 3600e3 && overlap(mine, words(p.summary + ' ' + (p.headline || '') + ' ' + ((p.story || {}).tweet || ''))) >= 0.25).slice(-5);
      if (near.length) {
        try { if (await isRepeat(s, near)) dup2 = near[near.length - 1]; } catch (e) { console.warn('[bot] repeat check failed:', e.message); }
      }
    }
    // An official statement retold hours later with nothing new (the owner saw the civil defence's toll posted twice:
    // once with the interception, then again alone): same numbers as an earlier post of the last 12 hours -> the same
    // strict second look. A new number (a new toll, a second missile) never matches, so it still goes out.
    if (!dup && !clear && official) {
      const nums = (t) => (t.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).match(/\d+/g) || []).filter((n) => n.length < 4);
      const mineN = nums(s.summary + ' ' + s.card.headline + ' ' + s.tweet);
      const near = state.published.filter((p) => {
        if (now - p.at > 12 * 3600e3 || p.deleted) return false;
        const txt = p.summary + ' ' + (p.headline || '') + ' ' + ((p.story || {}).tweet || '');
        const theirs = nums(txt);
        // The same kind of statement within 6 hours (the owner saw the coalition's interceptions posted again and again,
        // told with other words and numbers): the strict second look decides whether anything in it is new.
        if (now - p.at < 6 * 3600e3 && overlap(mine, words(txt)) >= 0.2) return true;
        if (mineN.length) return mineN.every((n) => theirs.includes(n)) && overlap(mine, words(txt)) >= 0.3;
        // A statement with no numbers (the owner saw the joint statement on Sudan posted twice, five minutes apart,
        // once as "السودان |" and once as "الخارجية السعودية |"): the same words within 3 hours -> the same second look.
        return now - p.at < 3 * 3600e3 && overlap(mine, words(txt)) >= 0.35;
      }).slice(-5);
      if (near.length) {
        try { if (await isRepeat(s, near)) dup2 = near[near.length - 1]; } catch (e) { console.warn('[bot] repeat check failed:', e.message); }
      }
    }
    // A channel the owner marked instant (e.g. the Yemeni army's media centre): every post goes out (the owner's rule).
    // Only a NEW post of it (under 30 minutes old, its link never published): an old post read again (the channel
    // re-added, a restart) is never posted twice.
    const fresh = its.some((i) => i.instant && i.time && now - i.time < 30 * 60e3 && !(state.pubLinks || []).includes(i.link));
    if ((dup || dup2) && fresh) console.log('[bot] instant channel: posted even though close to', (dup || dup2).summary);
    else if (dup || dup2) {
      const d = dup || dup2;
      console.log(`[bot] already published${dup2 ? ' (same event, nothing new)' : ''}, skipped:`, s.summary, '~', d.summary);
      // A Saudi official account (وزارة الدفاع، الخارجية…) posted photos of an event we already wrote (the owner's
      // order): its photos go out as a quote of our post, in our frame. Photos only: no clips for Saudi stories.
      const op = its.find((i) => i.official && i.username && !i.houthiOk && (i.mediaAll || []).some((m) => m.type === 'photo'));
      if (op) await officialPhotos(state, op, d, s);
      // A trusted channel (e.g. the Yemeni army's media centre) posted its video of an event we already wrote:
      // the video goes out as a quote of our post (the owner's order), after the usual look.
      // Also a media channel that is not trusted (e.g. Open Source Intel): the event itself is already confirmed by
      // our post, so its video only needs the usual clip check.
      const tv = !op && its.find((i) => i.mediaOk && (i.trusted || (i.mediaAll || []).some((m) => m.type === 'video')) && (i.mediaAll || []).length);
      if (tv) await trustedMedia(state, tv, d, s);
      if (dup2) return false;
      const dup_ = d;
      // The coalition posted its video/pictures after we had published the story without them (trusted accounts
      // are often faster): offer the coalition's media as its own post, one tap.
      const cm = its.find((i) => i.houthiOk && (i.mediaAll || []).length);
      if (cm) await offerCoalitionMedia(state, cm, dup_, s);
      return false;
    }
  }
  // Source text, so publish can tell which organisation the story is about (e.g. KSrelief behind "السعودية تدشن...").
  s._src = its.map((i) => i.title).join(' ').slice(0, 2000);
  // The owner's choice: coalition posts carry no hashtags (no #السعودية / #الرياض), the label says it.
  // Saudi hashtags are allowed now (the owner's choice): #السعودية and Saudi cities stay.
  // Coalition posts: only Yemeni place hashtags stay (the owner's choice: #تعز, #الحديدة...), nothing else.
  if (s.speaker === 'coalition') s.tweet = s.tweet.split('\n').map((l) => (/^\s*(#\S+\s*)+$/.test(l)
    ? l.split(/\s+/).filter((t) => YEMEN_TAGS.has(t)).join(' ') : l)).filter((l) => l.trim()).join('\n').trim();
  s.tweet = addYemenTags(s.tweet);
  s.tweet = saudiPeople(s.tweet);
  // "التحالف | التحالف: ..." -> "التحالف | ..." (the statement title repeats the label).
  // "إيران | إسلام آباد تعلن ..." -> "إسلام آباد | تعلن ...": the one who announces is the label.
  s.tweet = s.tweet.replace(/^((?:🚨\s*#?عاجل|🔴)\s*\|?\s*)([^\n|]+?)\s*(\|\s*|\n)(\S+(?:\s(?!ت|ي)\S+)?)\s+((?:ت|ي)(?:علن|ؤكد|قول|نفي|دين|حذر|كشف|طالب|رفض|توعد|ستدعي|عتزم|دشن|دشّن|طلق|وقع|وقّع|قدم|قدّم|وزع|وزّع|ستقبل|ودع))/u,
    (m, pre, place, sep, who, verb) => (/عاجل/.test(pre) ? `🚨 عاجل | ${who}\n${verb}` : `🔴 ${who} | ${verb}`));
  s.tweet = s.tweet.replace(/^([^\n|]*?)([^\s|]+)\s*\|\s*\2\s*:\s*/u, '$1$2 | ');
  // Saudi Defence Ministry statements (the owner's order, Jan 2027: «خذ نفس الكلام من حساب وزارة الدفاع»):
  // its own words as it posted them, under «وزارة الدفاع», never relabelled «التحالف» or reworded by the editor.
  {
    const mod = its.find((i) => i.official && /^modgovksa$/i.test(i.username || '') && (i.text || i.title));
    const modText = mod && String(mod.text || mod.title);
    if (mod && overlap(words(modText), words(`${s.tweet} ${s.summary || ''}`)) >= 0.15) {
      let body = modText.replace(/https?:\/\/\S+/g, '').replace(/#(\S+)/g, (m, w) => w.replace(/_/g, ' '))
        .replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
      if (body.length > 250) {
        const cut = body.slice(0, 250); const end = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('،'), cut.lastIndexOf('\n'));
        body = (end > 120 ? cut.slice(0, end) : cut.replace(/\s+\S*$/, '')).trim();
        if (!/[.]$/.test(body)) body += '.';
      }
      if (body.split(/\s+/).filter((w) => /[\u0600-\u06FF]/.test(w)).length >= 3) {
        const urgent = /^\s*🚨/.test(s.tweet) || s.urgent;
        s.tweet = urgent ? `🚨 عاجل | وزارة الدفاع\n${body}` : `🔴 وزارة الدفاع | ${body}`;
        s.speaker = 'saudi_government';
        console.log('[mod] tweet = the ministry\'s own words');
      }
    }
  }
  // Official statements: the label at the top of the card names who said it (e.g. "التحالف"), not the country.
  if (s.speaker === 'coalition' || s.speaker === 'saudi_government') {
    const head = (s.tweet.split('\n')[0] || '').split('|')[0].replace(/[🔴🚨]/gu, '').replace(/#?عاجل/, '').replace(/#/g, '').replace(/_/g, ' ').trim();
    if (head && head.length <= 24) s.card.place = head;
    else if (s.speaker === 'coalition') s.card.place = 'التحالف';
    // The account's own name when the story comes from it (e.g. "الدفاع المدني السعودي", not "السعودية").
    const accs = config.xAccounts || [];
    const own = its.map((i) => i.official && accs.find((a) => a.username === i.username && !a.noMedia)).find(Boolean);
    // A news agency (واس) is where it came from, not who speaks: never its name on the card (the owner's rule: no sources).
    if (own && own.name && !/واس|SPA/i.test(own.name)) s.card.place = own.name;
  }
  // The speaker's own media first: for a coalition statement, the coalition's post (its statement card),
  // not a news agency photo of the spokesman.
  // A coalition statement only ever carries the coalition's own media (never another outlet's picture).
  // An official post's picture or video only when that post is about this story: the editor once grouped a coalition
  // clip of a Taiz strike with reports about Riyadh airport, and the clip went out on the Riyadh story.
  // A short caption passes alone only for a picture (a statement card): a video with a short caption must match in words
  // (the coalition's strike video once went out on its unrelated statement about the presidential palace).
  const hasVideo = (x) => (x.mediaAll || []).some((m) => m.type === 'video' || m.type === 'animated_gif');
  const aboutIt = (i) => (String(i.title || '').trim().length < 60 && !hasVideo(i)) || overlap(words(i.title || ''), words(`${s.tweet} ${s.summary} ${s.card.headline}`)) >= 0.15;
  const offMedia = its.filter((i) => i.official && i.media && (s.speaker !== 'coalition' || i.houthiOk) && aboutIt(i));
  // Accounts the owner approved for their own videos (config mediaOk, e.g. a Taiz reporter): their clip inside our frame,
  // after the same look as eyewitness clips (right event, no gore, not a compilation, not a news card). Never for Saudi stories.
  const saudiStory = (s.card && s.card.iso) === 'sa' || /السعودية|الرياض|جدة|أرامكو|ارامكو|aramco|saudi/i.test(s.tweet);
  if (!offMedia.length && s.speaker !== 'coalition' && !saudiStory) {
    for (const i of its.filter((x) => x.mediaOk && x.media)) {
      try {
        const v = await checkClip(s, { username: i.username, text: i.title, media: i.media }, config.model);
        console.log(`[bot] @${i.username} own media: ${v.ok ? 'OK' : 'rejected'} - ${v.reason}`);
        if ((v.ok && !v.card) || (i.trusted && v.ownOk)) { offMedia.push(i); s.clipSource = `${i.username ? '@' + i.username : i.source} ${srcLink(i)}`; break; }
      } catch (e) { console.warn('[bot] own media check failed:', e.message); }
    }
  }
  // The coalition's own post may not be among the editor's items (it picked SPA's copy): look for it in the pool.
  if (s.speaker === 'coalition' && !offMedia.some((i) => i.houthiOk)) {
    const mine = words(s.summary + ' ' + s.card.headline + ' ' + s.tweet);
    const own = state.pool.filter((p) => p.houthiOk && p.media && now - p.time < 6 * 3600e3)
      .map((p) => ({ p, o: overlap(mine, words(p.title)) })).filter((x) => x.o >= 0.2).sort((a, b) => b.o - a.o)[0];
    if (own) offMedia.unshift(own.p);
    else {
      // Not in the pool: read the coalition's latest posts directly and take the matching one.
      try {
        const posts = await X.accountPosts('CJFCSpox');
        const cands = posts.filter((p) => p.media && now - Date.parse(p.created_at) < 12 * 3600e3)
          .map((p) => ({ p, o: overlap(mine, words(p.text)), d: Math.abs(Date.parse(p.created_at) - (s._since || now)) }));
        for (const c of cands) console.log(`[bot]   @CJFCSpox ${c.p.created_at} match ${c.o.toFixed(2)}: ${String(c.p.text).replace(/\s+/g, ' ').slice(0, 90)}`);
        // Same words first; otherwise (the coalition often posts the statement as a picture with little text)
        // the post closest in time to the first report of the story, if within 2 hours of it.
        let best = cands.filter((x) => x.o >= 0.2).sort((a, b) => b.o - a.o)[0];
        // Closest in time only when it is also about the story at all (a coalition clip of a Taiz strike once went
        // out on an unrelated Riyadh report because it was the nearest post in time).
        // A statement posted as a picture has almost no text: then closeness in time is enough.
        const short = (x) => String(x.p.text || '').replace(/https?:\/\/\S+/g, '').trim().length < 60;
        // Closeness in time alone only for a picture within 30 minutes: never a video (a strike clip is a story of its own).
        if (!best) best = cands.filter((x) => (x.d < 2 * 3600e3 && x.o >= 0.1) || (x.d < 30 * 60e3 && short(x) && !hasVideo(x.p))).sort((a, b) => a.d - b.d)[0];
        console.log(`[bot] coalition media from X: ${posts.length} post(s), ${cands.length} with media, picked ${best ? best.p.created_at + ' (' + best.o.toFixed(2) + ')' : 'none'}`);
        if (best) offMedia.unshift({ official: true, houthiOk: true, media: best.p.media, mediaAll: best.p.mediaAll, username: 'CJFCSpox' });
      } catch (e) { console.warn('[bot] coalition media from X failed:', e.message); }
    }
    console.log(`[bot] coalition media: ${offMedia.some((i) => i.houthiOk) ? 'found' : 'none'}`);
  }
  // The speaker's own account before the news agency: SPA's copy of a ministry statement is a logo card with SPA's
  // mark (the owner saw one go out), the ministry's own post has the statement itself.
  const AGENCY = /^(SPAregions|spagov)$/i;
  if (offMedia.length && offMedia.every((i) => AGENCY.test(i.username || ''))) {
    const mine = words(`${s.summary} ${s.card.headline} ${s.tweet}`);
    const own = (state.pool || []).filter((p) => p.official && p.media && p.username && !AGENCY.test(p.username) && !p.houthiOk && now - (p.time || 0) < 3 * 3600e3)
      .map((p) => ({ p, o: overlap(mine, words(p.title || '')) })).filter((x) => x.o >= 0.3).sort((a, b) => b.o - a.o)[0];
    if (own) offMedia.unshift(own.p);
  }
  offMedia.sort((a, b) => AGENCY.test(a.username || '') - AGENCY.test(b.username || ''));
  // Never the agency's logo as the picture (the owner saw Egypt's statement go out with SPA's logo and "واس" under it):
  // a statement gets the speaking country's flag instead.
  const im = s.card.image || {};
  if (s.card.visual === 'image' && /واس|وكالة الأنباء|saudi press|\bSPA\b/i.test(`${im.wiki} ${im.query} ${im.label}`)) {
    s.card.visual = 'flag'; s.card.image = { wiki: '', query: '', logo: false, label: '' };
    console.log('[bot] agency logo dropped, flag instead:', s.summary);
  }
  // Never the agency's name as the card's label (the owner's rule: no sources).
  if (/واس|وكالة الأنباء|SPA/i.test(s.card.place || '')) {
    const head = (s.tweet.split('\n')[0] || '').split('|').pop().replace(/[🔴🚨#]/gu, '').replace(/عاجل/, '').replace(/_/g, ' ').trim();
    s.card.place = head && head.length <= 24 && !/واس/.test(head) ? head : '';
  }
  const withMedia = offMedia.find((i) => i.houthiOk && s.speaker === 'coalition') || offMedia.find((i) => i.houthiOk) || offMedia[0];
  if (withMedia) {
    s.media = withMedia.media; s.mediaFromSpeaker = !!withMedia.houthiOk; s._mediaText = withMedia.title || '';
    // The coalition's post goes out as it was posted: all its pictures/videos, untouched, with our text.
    // So do Saudi official accounts' own posts (e.g. the civil defence's instructions picture).
    // Other Saudi official photos (SPA, ministries) go in our frame (the owner's order: "بطريقتنا").
    const rawOk = withMedia.houthiOk || (s.speaker === 'saudi_government' && /^SaudiDCD$/i.test(withMedia.username || ''));
    if (rawOk && (withMedia.mediaAll || []).length) s.mediaRaw = withMedia.mediaAll;
  }
  // Auto clips: look for an eyewitness video first and post the story with it instead of the card.
  let searched = false;
  // Searching before the news post would hold the news up for minutes: off unless config clipBeforeNews.
  if (config.clipBeforeNews && config.clipSearch && !s.media && s.clip_query) {
    searched = true;
    const c = (await findClips(s, opts.clipHours || 3))[0];
    if (c) { s.media = c.media; s.clipSource = `@${c.username} ${srcLink(c)}`; }
  }
  // Official statement without media: the account's logo on the card (unless the story is about named people).
  const GOV = ['coalition', 'saudi_government', 'other_government'];
  // The speaker's logo, never a news agency's: a coalition statement always shows the coalition's logo,
  // and accounts marked noMedia (SPA) never lend their logo.
  const noLogo = new Set((config.xAccounts || []).filter((a) => a.noMedia).map((a) => a.username));
  const fromAcc = its.find((i) => i.official && i.username && !noLogo.has(i.username));
  const logoUser = s.speaker === 'coalition' ? 'CJFCSpox' : fromAcc ? fromAcc.username : null;
  const namedPeople = s.card.visual === 'people' && (s.card.people || []).length;
  // An attack, strike or shrapnel announced by a foreign government (Dubai's media office on a building hit): a logo
  // tells nothing (the owner asked why the card was the Dubai logo). The card shows the place instead; the coalition
  // keeps its own logo (its statements carry only its media).
  const incident = /(شظايا|صاروخ|صواريخ|مسي[ّ]?رة|مسي[ّ]?رات|هجوم|استهداف|قصف|غارة|انفجار|اعتراض|حريق|سقوط|مقتل|إصابة|اصابة|قتلى|جرحى)/.test(s.tweet);
  const placeCard = s.speaker === 'other_government' && (s.card.kind === 'military' || incident);
  // No suitable picture of its own → words only (the owner: «ما لازم يكون فيه صورة، يكتفي بالكلام»): the editor's
  // picture stays only when it is a real photo search, never a logo; a city skyline says nothing about a building hit.
  if (placeCard && s.card.visual !== 'people' && (!s.card.image || s.card.image.logo || !(s.card.image.query || s.card.image.wiki))) s.card.visual = 'flag';
  if (!s.media && logoUser && GOV.includes(s.speaker) && !namedPeople && !placeCard) {
    const acc = (config.xAccounts || []).find((a) => a.username === logoUser);
    s.logo = { username: logoUser, name: (acc && acc.name) || s.tweet.split('\n')[0].split('|').pop().trim() };
  }
  // A Saudi official statement with no picture of its own and nothing better to show (SPA): the card shows
  // what the statement says (the first design, with the headline), not just a flag.
  if (!s.media && !s.logo && s.speaker === 'saudi_government' && (s.card.visual || 'flag') === 'flag' && !s.card.iso2) s.statementCard = true;
  // The editor sometimes leaves the text empty: build it from the card headline rather than post nothing.
  if (!String(s.tweet || '').replace(/#\S+/g, '').trim() && s.card.headline) {
    const tags = String(s.tweet || '').match(/#\S+/g) || [];
    s.tweet = `${s.urgent ? '🚨' : '🔴'} ${s.card.place || ''} | ${s.card.headline}${s.card.sub ? '، ' + s.card.sub : ''}${tags.length ? '\n' + tags.join(' ') : ''}`;
    console.warn('[bot] empty text from the editor, built from the headline:', s.tweet);
  }
  // Only a label (e.g. "🔴 واس | #واس"): no news written, never posted (the owner saw SPA videos go out like that).
  const body = String(s.tweet || '').replace(/#\S+/g, '').replace(/[🔴🚨]/gu, '').split('|').slice(1).join('|').trim() || String(s.tweet || '').replace(/#\S+/g, '').replace(/[🔴🚨|]/gu, '').trim();
  if (body.length < 12 || /^(واس|سبا|spa)$/i.test(body)) {
    console.warn('[bot] tweet is only a label, not posted:', s.tweet);
    return false;
  }
  if (!String(s.tweet || '').replace(/#\S+/g, '').trim()) {
    console.warn('[bot] empty tweet text, not posted:', JSON.stringify(s).slice(0, 400));
    await notify(`⚠️ ما نشرت: نص التغريدة طلع فاضي (${s.summary})`, { title: 'STQ' });
    return false;
  }
  // Review mode (the owner sent "مراجعة" on Telegram, e.g. while away or asleep): every story waits for the owner's ✅.
  if (state.review) {
    const id = crypto.randomBytes(3).toString('hex');
    state.held.push({ id, at: now, story: s, clipHours: opts.clipHours });
    state.held = state.held.slice(-50);
    await notify(`👀 وضع المراجعة، ما نشرته: ${s.summary}\n\n${s.tweet}\n\nإذا تبيه ينزل اضغط ✅ (رقمه ${id})`, { title: 'STQ - مراجعة', approveId: id, editId: id, priority: 3 });
    return false;
  }
  // A thread: an update of an event we posted in the last day goes as a reply under the latest post of that thread.
  let root = null;
  if (config.threads && s.thread_of > 0 && state._pubList && state._pubList[s.thread_of - 1]) {
    const parent = state._pubList[s.thread_of - 1];
    const rootUrl = parent.root || parent.url;
    const idOf = (u) => (String(u || '').match(/status\/(\d+)/) || [])[1];
    // Instant channels post every operation: a quote only when the text is clearly the same event (the owner saw a
    // rocket-artillery strike in al-Jawf quoting a drone strike in Marib).
    const sameEnough = !its.some((i) => i.instant) || overlap(words(s.tweet), words(((parent.story && parent.story.tweet) || '') + ' ' + (parent.summary || ''))) >= 0.5;
    if (idOf(rootUrl) && now - parent.at < 24 * 3600e3 && sameEnough) {
      root = rootUrl;
      const tail = state.published.filter((p) => p.url && (p.url === rootUrl || p.root === rootUrl)).pop();
      // Quote (default): always the event's first post. Reply mode: under the latest post of the thread.
      s.threadOf = config.threadMode === 'reply' ? idOf((tail || parent).url) || idOf(rootUrl) : idOf(rootUrl);
    }
  }
  // The owner's choice (reach): urgent news starts with "🚨 #عاجل |" (the tag on the word itself, once).
  if (s.urgent && config.urgentTag !== false && !/#عاجل/.test(s.tweet)) {
    if (/عاجل/.test(s.tweet.split('\n')[0])) s.tweet = s.tweet.replace('عاجل', '#عاجل');
    else s.tweet = s.tweet.replace(/^(\s*🚨?\s*)/, '$1#عاجل | ');
  }
  console.log('[bot] posting:', s.tweet.replace(/\n/g, ' / '), s.threadOf ? `(thread under ${s.threadOf})` : '');
  try {
    if (s.threadOf && !DRY) X.threadUnder(s.threadOf);
    const r = await publishStory(s, { dryRun: DRY, makeVideo: config.makeVideo });
    X.threadUnder(null);
    if (!r.skipped) console.log(`[lag] posted ${Math.round((Date.now() - s._since) / 1000)}s after the first report (${(its[0] && its[0].source) || ''})`);
    // No picture and not urgent: not posted, but remembered so the editor does not pick it again.
    if (r.skipped) {
      state.published.push({ at: now, summary: s.summary, headline: s.card.headline, url: null, skipped: true, story: { summary: s.summary, tweet: s.tweet, card: s.card, urgent: s.urgent } });
      return false;
    }
    // The safety net (the owner's order): a last check of what went out; a clear breach is deleted at once,
    // and the story waits for the owner's ✅ like a held one.
    if (!DRY && r.tweetId && config.audit !== false) {
      try {
        const a = await auditPost(s, its.map((i) => `${i.source}: ${i.title}`), s._mediaText);
        if (a.bad) {
          await X.deleteTweet(r.tweetId);
          const hid = crypto.randomBytes(3).toString('hex');
          state.held.push({ id: hid, at: now, story: s, clipHours: opts.clipHours });
          state.held = state.held.slice(-50);
          await notify(`🛑 حذفت تغريدة بعد نشرها: ${a.why}\n\n${s.tweet}\n\n📰 المصادر: ${srcList(its)}\n\nإذا كانت سليمة وتبيها ترجع اضغط ✅ (رقمه ${hid})`, { title: 'STQ - حذف تلقائي', approveId: hid, editId: hid, priority: 5 });
          return false;
        }
      } catch (e) { console.warn('[audit] failed:', e.message); }
    }
    dayMedia(state, s, r);
    state.pubLinks = [...(state.pubLinks || []), ...its.map((i) => i.link).filter(Boolean)].slice(-500);
    state.published.push({ at: now, summary: s.summary, headline: s.card.headline, url: r.url, root, media: !!s.media, story: { summary: s.summary, tweet: s.tweet, card: s.card, urgent: s.urgent } });
    state.published = state.published.slice(-300);
    if (!s.media) {
      if (searched) scheduleClipRetry(state, s, r.tweetId, opts.clipHours || 6);
      else await suggestClips(state, s, r.tweetId, opts.clipHours || 6);
    }
    if (!DRY && opts.day) state.daily[opts.day] = (state.daily[opts.day] || 0) + 1;
    return true;
  } catch (e) {
    console.error('[bot] publish failed:', e);
    await notify(`❌ فشل نشر خبر: ${s.summary}\nالسبب: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
    return false;
  }
}

// The owner asked to go through an account's recent videos: `node src/account-clips.js <username> [hours]`.
// Each video post goes through the editor and every rule (Houthi rule, duplicates, the clip look), then out in our frame.
const ACCTCLIPS = require('path').join(store.DIR, 'acctclips.json');
async function handleAccountClips(state) {
  const fs = require('fs');
  if (!fs.existsSync(ACCTCLIPS)) return;
  let list;
  try { list = JSON.parse(fs.readFileSync(ACCTCLIPS, 'utf8')); } catch { list = []; }
  fs.rmSync(ACCTCLIPS, { force: true });
  const { toItem } = require('./xsources');
  for (const req of Array.isArray(list) ? list : [list]) {
    const user = String(req.username || '').replace(/^@/, '');
    const acc = (config.xAccounts || []).find((a) => a.username.toLowerCase() === user.toLowerCase()) || { username: user, name: '@' + user, mediaOk: true, trusted: true };
    let posts = [];
    try { posts = await X.accountPosts(acc.username, null, { max: 40, hours: req.hours || 48 }); } catch (e) { await notify(`⚠️ ما قدرت أقرا حساب @${user}: ${e.message}`, { title: 'STQ' }); continue; }
    const vids = posts.filter((p) => (p.mediaAll || []).some((m) => m.type === 'video')).reverse(); // oldest first
    await notify(`🔎 @${user}: ${posts.length} تغريدة آخر ${req.hours || 48} ساعة، فيها ${vids.length} بمقاطع. أمرّ عليها وحدة وحدة.`, { title: 'STQ', priority: 2 });
    let done = 0;
    for (const p of vids) {
      const it = toItem({ ...acc, mediaOk: true, trusted: true }, p);
      if (!it) continue;
      state.seen[it.id] = Date.now();
      try {
        const stories = await decide({ newItems: [it], pool: [], published: recentPublished(state), maxStories: 1, model: config.model, terms: config.terms });
        const st = stories[0];
        if (!st || st.action === 'skip') { console.log('[acctclips] editor skipped:', it.title.slice(0, 100)); continue; }
        st.clip_query = '';
        if (await handleStory(state, st, [it], { clipHours: 48 })) done++;
        store.save(state);
      } catch (e) { console.warn('[acctclips]', e.message); }
    }
    await notify(`✅ خلصت مقاطع @${user}: نشرت ${done} من ${vids.length}. الباقي: مكرر، أو ادعاء حوثي ينتظر إذنك، أو المقطع ما نجح في الفحص.`, { title: 'STQ' });
  }
}

// The owner asked for videos/photos under one of our posts: `node src/clips.js <post link> "words"`.
const CLIPREQ = require('path').join(store.DIR, 'clipreq.json');
async function handleClipRequest(state) {
  const fs = require('fs');
  if (!fs.existsSync(CLIPREQ)) return;
  let list;
  try { list = JSON.parse(fs.readFileSync(CLIPREQ, 'utf8')); } catch { list = []; }
  fs.rmSync(CLIPREQ, { force: true });
  for (const req of Array.isArray(list) ? list : [list]) {
    try { await clipRequest(state, req); } catch (e) { console.warn('[clipreq] failed:', e.message); }
  }
}

async function clipRequest(state, req) {
  if (!req.tweetId || !req.query) return;
  const t = await X.getTweet(req.tweetId);
  if (!t) { await notify('⚠️ ما لقيت التغريدة: ' + req.tweetId, { title: 'STQ' }); return; }
  const lines = t.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const head = lines[0] || '';
  const [label, rest] = head.includes('|') ? head.split('|').map((x) => x.replace(/[🔴🚨]/gu, '').replace(/#?عاجل/, '').replace(/#/g, '').replace(/_/g, ' ').trim()) : ['', head];
  const body = [rest, ...lines.slice(1).filter((l) => !l.startsWith('#'))].join(' ').replace(/https?:\/\/\S+/g, '').trim();
  const story = {
    summary: body.slice(0, 120), tweet: t.text, urgent: head.includes('🚨'), clip_query: req.query, photos: true, forceX: !!req.x, _late: true,
    _since: Date.parse(t.created_at) - 6 * 3600e3,
    card: { place: label, city: req.place || '', headline: body.split(/[.،,]/)[0].split(/\s+/).slice(0, 12).join(' '), sub: '' },
  };
  if (isSaudiSensitive(t.text) || /السعودية|الرياض|أرامكو/.test(t.text)) {
    await notify('⚠️ خبر يخص السعودية: ما ندوّر له مقاطع.', { title: 'STQ' });
    return;
  }
  console.log(`[clipreq] ${req.tweetId} "${req.query}"`);
  const before = (state.clips || []).length;
  await suggestClips(state, { ...story, _manual: true }, req.tweetId, 24);
  if ((state.clips || []).length === before) await notify(`⚠️ ما لقيت مقاطع أو صور نظيفة لـ: ${req.query}\nبعيد البحث بعد 15 دقيقة.`, { title: 'STQ' });
}

// The owner asked to (re)publish a story: `node src/redo.js "words"` leaves data/redo.json for the running bot.
// Items come from the pool and from a Google News search of the last 3 days; clips are searched over 3 days.
const REDO = require('path').join(store.DIR, 'redo.json');
async function handleRedo(state) {
  const fs = require('fs');
  if (!fs.existsSync(REDO)) return;
  let list;
  try { list = JSON.parse(fs.readFileSync(REDO, 'utf8')); } catch { list = []; }
  fs.rmSync(REDO, { force: true });
  for (const req of Array.isArray(list) ? list : [list]) {
    try { await redoOne(state, req); } catch (e) { console.error('[redo]', e); }
  }
}

// The owner's "رسمي فقط" switch (Telegram), else config.officialOnlyAuto.
const offOnly = (state) => (state.officialOnly === undefined ? !!config.officialOnlyAuto : state.officialOnly);

// A news item the owner sent (text, and maybe his own video or photo). Written by the same editor and rules as
// everything else (no sources, Houthi claims never relayed...), published at once. With media: in our clip frame;
// without: the usual card (map with a pin, flag or photo).
async function ownerNews(state, note, media) {
  const item = { id: 'owner-' + Date.now(), source: 'المالك', title: note, summary: '', time: Date.now(), firstSeen: Date.now(), owner: true };
  let stories;
  try {
    stories = await decide({ newItems: [item], pool: [], published: recentPublished(state), maxStories: 1, model: config.model, owner: note.slice(0, 300), terms: config.terms });
  } catch (e) { await notify(`❌ ما قدرت أكتب الخبر: ${e.message}`, { title: 'STQ - خطأ', priority: 4 }); return; }
  if (!stories.length) {
    await notify(`⚠️ ما قدرت أكتب خبر من: «${note}»\nاكتب وش صار ووين بجملة كاملة، مثل: انفجار وحريق في مبنى سكني في بيروت${media ? '\n(المقطع محفوظ عندي، اكتب الخبر بس)' : ''}\n(وإذا كان مكرر أو ادعاء حوثي ما ينشر)`, { title: 'STQ' });
    return false;
  }
  const s = stories[0];
  s.clip_query = ''; s.photos = false;
  if (!media) { await handleStory(state, s, [item], { redo: true, skipVerify: true }); return; }
  const rc = await publishClip(s, [media], null, { dryRun: DRY, source: media.type === 'photo' ? 'صورتك' : 'مقطعك', owner: true });
  if (rc && rc.tweetId) {
    state.published.push({ at: Date.now(), summary: s.summary, headline: (s.card && s.card.headline) || s.summary, url: rc.url, story: { summary: s.summary, tweet: s.tweet, card: s.card, urgent: !!s.urgent } });
  } else if (!DRY) await notify(`⚠️ ما نزل: ${s.tweet}`, { title: 'STQ' });
}

async function redoOne(state, req) {
  // "--latest <channel>": the newest post with a photo/video from that Telegram channel, published with its media.
  if (req.latest) {
    const r = await TG.latest(req.latest);
    const it = r.item;
    if (!it) { await notify(`⚠️ ما قدرت آخذ آخر منشور من @${req.latest}: ${r.error}`, { title: 'STQ' }); return; }
    const stories = await decide({ newItems: [it], pool: [], published: [], maxStories: 1, model: config.model, focus: it.title.slice(0, 80), terms: config.terms });
    if (!stories.length) { await notify(`⚠️ المحرر ما شاف خبر يستاهل النشر في آخر منشور من @${req.latest}`, { title: 'STQ' }); return; }
    const s = stories[0];
    s.clip_query = ''; s.photos = false;
    await handleStory(state, s, [it], { redo: true });
    return;
  }
  const q = String(req.query || '').trim();
  if (!q) return;
  // Any word matches (roughly: without "ال" and the last letters), the editor then picks the story the owner meant.
  const stems = q.split(/\s+/).map((w) => w.replace(/^(ال|وال|بال)/, '')).map((w) => (w.length > 4 ? w.slice(0, -2) : w)).filter((w) => w.length >= 3);
  const has = (it) => stems.some((w) => `${it.title} ${it.summary || ''}`.includes(w));
  const found = state.pool.filter(has);
  try {
    const g = await readFeed({ name: 'إعادة', google: true, url: `https://news.google.com/rss/search?q=${encodeURIComponent(q)}+when:4d&hl=ar&gl=SA&ceid=SA:ar` });
    found.push(...g.filter(has));
  } catch (e) { console.warn('[redo] google:', e.message); }
  const items = [...new Map(found.map((i) => [i.id, { ...i, time: i.time || Date.now() }])).values()].sort((a, b) => b.time - a.time).slice(0, 40);
  if (!items.length) { await notify(`⚠️ ما لقيت أخبار عن: ${q}`, { title: 'STQ' }); return; }
  console.log(`[redo] "${q}": ${items.length} item(s)`);
  const stories = await decide({ newItems: items, pool: [], published: [], maxStories: 1, model: config.model, focus: q, terms: config.terms });
  if (!stories.length) { await notify(`⚠️ المحرر ما شاف خبر يستاهل النشر عن: ${q}`, { title: 'STQ' }); return; }
  const byId = new Map(items.map((i) => [i.id, i]));
  const s = stories[0];
  // Make sure it is the story the owner asked for: most of the request's words must be in it.
  const storyText = [s.tweet, s.summary, s.card.headline, s.card.sub].join(' ');
  const hits = stems.filter((w) => storyText.includes(w)).length;
  if (hits < Math.ceil(stems.length / 2)) {
    await notify(`⚠️ ما لقيت الخبر اللي طلبته (${q}). أقرب شي لقيته: ${s.summary}\nما نشرته.`, { title: 'STQ' });
    return;
  }
  s.clip_query = req.clips ? s.clip_query || q : ''; // clips only when the owner asked for them
  s.photos = !!req.clips;
  const its = s.item_ids.map((id) => byId.get(id)).filter(Boolean);
  await handleStory(state, s, its.length ? its : items, { redo: true, clipHours: 150 });
}

async function retryClips(state) {
  const due = (state.clipRetry || []).filter((r) => r.at <= Date.now());
  if (!due.length) return;
  state.clipRetry = state.clipRetry.filter((r) => r.at > Date.now());
  for (const r of due) await suggestClips(state, r.story, r.replyTo, r.hours);
}

let clipBusy = false;
async function tick(state) {
  await cost.dailyReport(notify).catch((e) => console.warn('[cost]', e.message));
  await cost.creditCheck(notify).catch((e) => console.warn('[cost] credit', e.message));
  // The owner's Telegram messages and buttons are read on their own clock (every 3 s, see main), not here.
  await handleRedo(state).catch((e) => console.error('[redo]', e));
  // Clip searches and checks take minutes: run them on the side so news is never held up by them.
  if (!clipBusy) {
    clipBusy = true;
    (async () => {
      await retryClips(state).catch((e) => console.error('[clips] retry', e));
      await handleClipRequest(state).catch((e) => console.error('[clipreq]', e));
      await handleAccountClips(state).catch((e) => console.error('[acctclips]', e));
      await require('./digest').maybeDigest(state).catch((e) => console.error('[digest]', e));
    })().finally(() => { clipBusy = false; store.save(state); });
  }
  // Live matches (football account): on the side too, every minute while a covered match is on.
  if (config.live) require('./live').tick(state, (st) => postLive(state, st)).catch((e) => console.error('[live]', e));
  const now = Date.now();
  // Sites, X accounts and Telegram are read at the same time (they used to wait for each other every round).
  const t0 = Date.now();
  const [{ items, errors }, xs, tgs] = await Promise.all([
    readAll(config.feeds),
    readXAccounts(config.xAccounts, state, config.xEverySeconds || 60),
    TG.readChannels(state).catch((e) => ({ items: [], errors: ['Telegram: ' + e.message] })),
  ]);
  const readSecs = ((Date.now() - t0) / 1000).toFixed(1);
  items.unshift(...xs.items);
  // Photos a Saudi official account posted of an event we already published: quoted at once (the editor would
  // only call the post a repeat).
  for (const it of xs.items) {
    if (!it.official || it.houthiOk || !(it.mediaAll || []).some((m) => m.type === 'photo')) continue;
    const mine = words(it.title);
    const p = (state.published || []).filter((q) => q.url && !q.photos && Date.now() - q.at < 24 * 3600e3)
      .map((q) => ({ q, o: overlap(mine, words(`${q.summary} ${q.headline || ''} ${(q.story || {}).tweet || ''}`)) }))
      .filter((x) => x.o >= 0.5).sort((a, b) => b.o - a.o)[0];
    if (p) await officialPhotos(state, it, p.q).catch((e) => console.warn('[bot] official photos', e.message));
  }
  errors.push(...xs.errors);
  items.push(...tgs.items);
  errors.push(...tgs.errors);
  if (errors.length) console.warn('[feeds] failed:', errors.join(' | '));

  // Drop old pool entries; normalize missing times to "first seen".
  state.pool = state.pool.filter((p) => now - p.firstSeen < config.poolHours * 60 * MIN);
  let newItems = [];
  for (const it of items) {
    if (state.seen[it.id]) continue;
    state.seen[it.id] = now;
    const time = it.time || now;
    if (now - time > config.poolHours * 60 * MIN) continue; // too old to matter
    const rec = { ...it, time, firstSeen: now };
    state.pool.push(rec);
    if (now - time <= config.freshMinutes * MIN) newItems.push(rec);
  }
  // forget "seen" ids after 2 days
  for (const [id, t] of Object.entries(state.seen)) if (now - t > 2 * 24 * 60 * MIN) delete state.seen[id];

  // config brainEverySeconds (the football account, to save money): new items wait and go to the editor
  // together, at most once per that many seconds; official or trusted items go at once.
  if (config.brainEverySeconds) {
    const byId = new Map(state.pool.map((p) => [p.id, p]));
    const waiting = (state.waiting || []).map((id) => byId.get(id)).filter((p) => p && now - p.time <= config.freshMinutes * MIN && !newItems.includes(p));
    newItems.unshift(...waiting);
    const hurry = newItems.some((i) => i.official || i.trusted || i.instant || i.houthiOk);
    if (newItems.length && !hurry && now - (state.lastBrain || 0) < config.brainEverySeconds * 1000) {
      state.waiting = newItems.map((i) => i.id).slice(-200);
      return;
    }
    state.waiting = [];
    if (newItems.length) state.lastBrain = now;
  }
  // "رسمي فقط": the bot publishes on its own only official statements (coalition, SPA and ministries, the Yemeni
  // army's channel); everything else the owner sends himself. The rest stays in the pool as background.
  if (offOnly(state) && newItems.length) {
    const n0 = newItems.length;
    newItems = newItems.filter((i) => i.official || i.houthiOk || i.instant);
    if (n0 !== newItems.length) console.log(`[bot] official only: ${n0 - newItems.length} item(s) left out`);
  }
  if (!newItems.length) return;
  console.log(`[bot] ${newItems.length} new item(s) (sources read in ${readSecs}s; newest is ${Math.round((now - Math.max(...newItems.map((i) => i.time || now))) / 1000)}s old)`);

  const day = store.today();
  const doneToday = state.daily[day] || 0;
  let left = Math.min(config.maxPerRun, config.maxPerDay - doneToday);
  // Over the daily limit: official statements and URGENT news still go out (the owner missed big news late in the day),
  // the rest waits for tomorrow.
  let urgentOnly = false;
  if (left <= 0) {
    console.log('[bot] daily limit reached: only official statements and urgent news');
    urgentOnly = true;
    left = 2;
  }

  const newIds = new Set(newItems.map((i) => i.id));
  const pool = state.pool.filter((p) => !newIds.has(p.id)).slice(-(config.poolMax || 150));
  const published = recentPublished(state);
  state._pubList = published; // the editor's P-numbers (thread_of) point into this list
  const tEd = Date.now();
  const stories = await decide({ newItems, pool, published, maxStories: left, model: config.model, terms: config.terms });
  console.log(`[time] editor ${((Date.now() - tEd) / 1000).toFixed(1)}s, ${stories.length} story(ies)`);

  const byId = new Map(state.pool.map((p) => [p.id, p]));
  const used = new Set(stories.flatMap((st) => st.item_ids));
  // A coalition post with video/pictures the editor skipped (the story was already out, without them).
  for (const i of newItems) {
    if (!i.houthiOk || used.has(i.id) || !(i.mediaAll || []).length) continue;
    const w = words(i.title);
    const dup = state.published.filter((p) => now - p.at < 6 * 3600e3 && p.story && !p.media)
      .map((p) => ({ p, o: overlap(w, words(p.summary + ' ' + (p.headline || '') + ' ' + p.story.tweet)) }))
      .filter((x) => x.o >= 0.3).sort((a, b) => b.o - a.o)[0];
    console.log(`[bot] coalition post with media, not used by the editor: ${dup ? 'matches ' + dup.p.summary + ' (' + dup.o.toFixed(2) + ')' : 'no matching story'}`);
    if (dup) await offerCoalitionMedia(state, i, dup.p);
  }
  for (const i of newItems) if (i.official && !i.strict && !used.has(i.id)) console.log(`[bot] official post skipped by editor: ${i.source}: ${i.title.slice(0, 120)}`);
  let posted = 0;
  for (const s of stories) {
    if (posted >= left) break;
    const its = s.item_ids.map((id) => byId.get(id)).filter(Boolean);
    if (!its.length || !its.some((i) => newIds.has(i.id))) continue;
    // The owner's hard rule: nothing older than 2 hours (the newest source of the story decides).
    if (Math.max(...its.map((i) => i.time || now)) < now - 120 * MIN) { console.log('[bot] older than 2 hours, skipped:', s.summary); continue; }
    if (urgentOnly && !s.urgent && !its.some((i) => i.official && !i.strict)) { console.log('[bot] daily limit, not urgent:', s.summary); continue; }
    console.log(`[bot] story from: ${its.map((i) => `${i.source} (${Math.round((now - i.time) / 60000)} min${i.firstSeen && i.firstSeen !== i.time ? '' : ', no date'})`).join(' + ')}: ${s.summary}`);
    if (await handleStory(state, s, its, { day })) posted++;
    store.save(state);
  }
}

// A live match update (src/live.js): posted like a story (the scorer's photo if free, else words only),
// remembered so the editor does not post the same goal or result again from the news feeds, then the goal's
// video is looked for on Telegram.
async function postLive(state, s) {
  try {
    const r = await publishStory(s, { dryRun: DRY, makeVideo: false });
    if (r.skipped) return;
    state.published.push({ at: Date.now(), summary: s.summary, headline: s.card.headline, url: r.url, live: true, story: { summary: s.summary, tweet: s.tweet, card: s.card, urgent: false } });
    state.published = state.published.slice(-300);
    if (s.clip_query) await suggestClips(state, s, r.tweetId, 1);
    // The fans' videos: a post of their own (not a quote), found now or on the retries.
    if (s.crowd) await suggestClips(state, s.crowd, null, 2);
  } catch (e) {
    console.error('[live] publish failed:', e);
    await notify(`❌ فشل نشر تحديث مباراة: ${s.summary}\nالسبب: ${e.message}`, { title: 'STQ - خطأ', priority: 3 });
  } finally { store.save(state); }
}

async function main() {
  const state = store.load();
  // On start, ignore anything that is no longer fresh (e.g. after the PC was off).
  console.log(`[bot] starting, DRY_RUN=${DRY}, model=${config.model}`);
  // Never post to the wrong account: this copy of the bot is for config brand.handle only.
  if (!DRY) {
    try {
      const me = await X.whoAmI();
      const want = config.brand.handle.replace('@', '');
      if (me.toLowerCase() !== want.toLowerCase()) {
        await notify(`⛔ البوت مربوط بحساب @${me} بس المفروض @${want}. وقفت النشر. سوّ تسجيل دخول إكس من جديد بالحساب الصح.`, { title: 'STQ - خطأ', priority: 5 });
        console.error(`[bot] logged in to X as @${me}, expected @${want}: not posting`);
        setInterval(() => {}, 1 << 30); return; // stays up doing nothing (an exit would make systemd restart it and warn again every few seconds)
      }
    } catch (e) { console.warn('[bot] could not check the X account:', e.message); }
  }
  await notify(DRY ? '✅ البوت اشتغل (وضع التجربة - ما ينشر شي)' : '✅ البوت اشتغل وينشر الأخبار', { title: 'STQ' });

  // The animated logo for the end of clips: made now (once per account and design), so the first clip does not wait for it.
  require('./outro').outroFile().catch((e) => console.warn('[outro]', e.message));

  // Requests from node src/tg.js (find/add a channel): answered every few seconds, even while a news round is busy.
  let tgBusy = false;
  setInterval(() => {
    if (tgBusy) return;
    tgBusy = true;
    TG.handleRequests().catch((e) => console.error('[tg]', e.message)).finally(() => { tgBusy = false; });
  }, 3000);

  // The owner's Telegram messages (his news, clips, buttons, commands) every 3 seconds, on their own clock: a long news
  // round (feeds, the editor, a clip render) never makes him wait. Saved right after anything was handled.
  let apBusy = false;
  setInterval(() => {
    if (apBusy) return;
    apBusy = true;
    handleApprovals(state).then(() => store.save(state)).catch((e) => console.error('[approve]', e.message)).finally(() => { apBusy = false; });
  }, 3000);

  // Live match updates on their own clock (every 30 s), so a long news round never delays a goal.
  if (config.mirror) setInterval(() => { require('./mirror').tick(state, { dryRun: DRY }).catch((e) => console.error('[mirror]', e)); }, 60e3);
  if (config.gallery) setInterval(() => { require('./gallery').tick(state, { dryRun: DRY }).catch((e) => console.error('[gallery]', e)); }, 10 * 60e3);
  if (config.live) setInterval(() => { require('./live').tick(state, (st) => postLive(state, st)).catch((e) => console.error('[live]', e)); }, 30e3);

  let lastError = 0;
  for (;;) {
    const started = Date.now();
    try {
      await tick(state);
      store.save(state);
      const took = (Date.now() - started) / 1000;
      if (took > 20) console.log(`[time] the round took ${took.toFixed(0)}s`);
    } catch (e) {
      console.error('[bot] error:', e);
      if (Date.now() - lastError > 30 * MIN) {
        await notify(`⚠️ خطأ في البوت: ${e.message}`, { title: 'STQ - خطأ', priority: 4 });
        lastError = Date.now();
      }
    }
    // The wait counts from the start of the round: a long round (the editor, a card) is not followed by a full wait.
    await sleep(Math.max(5000, config.checkEverySeconds * 1000 - (Date.now() - started)));
  }
}

module.exports = { tick };

if (require.main === module) {
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await closeBrowser(); process.exit(0); }); // quick restarts on update
  main();
}
