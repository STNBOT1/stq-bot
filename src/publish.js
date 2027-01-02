// Renders a story and posts it as ONE post: the text with our card (or the official photo/video inside our frame).
const path = require('path');
const fs = require('fs');
const { renderImage, renderVideo, renderOverlay, composeMedia } = require('./render');
const X = require('./x');
const TG = require('./telegram');
const { notify } = require('./notify');
const { portraits } = require('./portraits');
const { topicImage } = require('./images');
const { checkPicture } = require('./clipcheck');
const config = require('./config');

const OUT = path.join(__dirname, '..', 'output');
const LOGOS = path.join(__dirname, '..', 'data', 'logos');

// Keep the output folder small: delete renders older than 7 days.
function cleanup() {
  const fs = require('fs');
  try {
    for (const d of fs.readdirSync(OUT)) {
      const p = path.join(OUT, d);
      if (Date.now() - fs.statSync(p).mtimeMs > 7 * 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {}
}

async function download(u, file, maxBytes = 300 * 1024 * 1024) {
  if (TG.isTg(u)) return TG.download(u.replace(/\?.*$/, ''), file);
  // A file already on this server (the owner's own video, sent to the alerts bot).
  if (u.startsWith('file:')) { fs.copyFileSync(u.slice(5), file); return file; }
  const r = await fetch(u, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error('download ' + r.status);
  const n = Number(r.headers.get('content-length') || 0);
  if (n > maxBytes) throw new Error('file too big');
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

const firstHeadline = (story) => (story.card && story.card.headline) || story.summary || '';
// Height > width (a statement page)? Read from ffmpeg's report of the image size.
function isTall(file) {
  try {
    const { spawnSync } = require('child_process');
    const out = spawnSync(require('ffmpeg-static'), ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '';
    const m = out.match(/, (\d{2,5})x(\d{2,5})[ ,]/);
    return !!m && Number(m[2]) > Number(m[1]) * 1.05;
  } catch { return false; }
}

// A story whose official source posted a photo or video: put that media inside our frame
// and post it as the main tweet. Returns null if anything fails (the normal card is used instead).
async function publishWithMedia(story, dir, card, dryRun) {
  const m = story.media;
  fs.mkdirSync(dir, { recursive: true });
  if (story.mediaRaw && story.mediaRaw.length) {
    const files = [];
    for (const [i, x] of story.mediaRaw.entries()) {
      const f = path.join(dir, `raw${i}.${x.type === 'video' ? 'mp4' : 'jpg'}`);
      await download(x.type === 'photo' ? x.url + (x.url.includes('?') ? '' : '?name=large') : x.url, f);
      files.push({ path: f, type: x.type });
    }
    if (dryRun) return { files };
    return { tweetId: await X.postWithMedia(story.tweet, files), files };
  }
  const overlay = await renderOverlay({ ...card, style: config.clipStyle, motion: require('./render').motionOf(card, `${story.tweet || ''} ${story.summary || ''}`) }, dir);
  if (m.type === 'photo') {
    const photo = await download(m.url + (m.url.includes('?') ? '' : '?name=large'), path.join(dir, 'source.jpg'));
    // A statement card (a page of text, taller than wide) from the speaker itself: posted as it is,
    // our frame would shrink the text until nobody can read it.
    if (story.mediaFromSpeaker && isTall(photo)) {
      if (dryRun) return { image: photo };
      return { tweetId: await X.postWithImage(story.tweet, photo, firstHeadline(story)), image: photo };
    }
    const image = composeMedia(overlay, photo, dir, { video: false });
    if (dryRun) return { image };
    return { tweetId: await X.postWithImage(story.tweet, image), image };
  }
  const src = await download(m.url, path.join(dir, 'source.mp4'));
  const video = composeMedia(overlay, src, dir, { video: true });
  if (dryRun) return { video };
  return { tweetId: await X.postWithVideo(story.tweet, video), video };
}

// Saudi cities and regions with their English Wikipedia article (weather stories: the city's picture).
const SA_CITIES = [['الرياض', 'Riyadh'], ['جدة', 'Jeddah'], ['مكة المكرمة', 'Mecca'], ['مكة', 'Mecca'], ['المدينة المنورة', 'Medina'],
  ['الدمام', 'Dammam'], ['الخبر', 'Khobar'], ['الظهران', 'Dhahran'], ['الأحساء', 'Al-Ahsa Oasis'], ['الاحساء', 'Al-Ahsa Oasis'],
  ['الطائف', 'Taif'], ['أبها', 'Abha'], ['ابها', 'Abha'], ['خميس مشيط', 'Khamis Mushait'], ['الباحة', 'Al Bahah'], ['جازان', 'Jazan'],
  ['جيزان', 'Jazan'], ['نجران', 'Najran'], ['تبوك', 'Tabuk, Saudi Arabia'], ['حائل', 'Ha\'il'], ['بريدة', 'Buraidah'], ['عنيزة', 'Unaizah'],
  ['القصيم', 'Al-Qassim Province'], ['الجوف', 'Al-Jawf Province'], ['سكاكا', 'Sakakah'], ['عرعر', 'Arar, Saudi Arabia'],
  ['ينبع', 'Yanbu'], ['العلا', 'AlUla'], ['الجبيل', 'Jubail'], ['حفر الباطن', 'Hafar Al-Batin'], ['القريات', 'Al Qurayyat'],
  ['عسير', 'Asir Province'], ['النماص', 'Al Namas'], ['بيشة', 'Bisha'], ['القنفذة', 'Al Qunfudhah'], ['رابغ', 'Rabigh'],
  ['المنطقة الشرقية', 'Eastern Province, Saudi Arabia'], ['الشرقية', 'Eastern Province, Saudi Arabia'],
  ['شرورة', 'Sharurah'], ['الخرج', 'Al-Kharj'], ['المجمعة', 'Al Majma\'ah'], ['الزلفي', 'Az Zulfi'], ['وادي الدواسر', 'Wadi ad-Dawasir'], ['الدوادمي', 'Dawadmi'],
  ['رفحاء', 'Rafha'], ['طريف', 'Turaif'], ['تيماء', 'Tayma'], ['الوجه', 'Al Wajh'], ['أملج', 'Umluj'], ['املج', 'Umluj'], ['صبيا', 'Sabya'], ['محايل', 'Muhayil'],
  ['السعودية', '']]; // the country alone: a rain or sky photo, never Riyadh's skyline for another town's weather

// Football: a line of hashtags always ends the post (the editor once put a proverb after them).
function tagsLast(t) {
  if (config.editor !== 'sport' || !t) return t;
  // No exclamation marks on the football account (the owner's rule).
  t = t.replace(/\s*[!！]+(?=[ \t]*\S)(?![ \t]*[\p{Extended_Pictographic}#])/gu, '،').replace(/\s*[!！]+/g, '');
  const lines = t.split('\n');
  const isTags = (l) => /^\s*(#[^\s#]+\s*)+$/.test(l);
  if (!lines.some(isTags) || isTags(lines[lines.length - 1])) return t;
  return [...lines.filter((l) => !isTags(l)), ...lines.filter(isTags)].join('\n');
}

async function publishStory(story, { dryRun, makeVideo }) {
  // The editor sometimes writes its decision into the text («SKIP», «HOLD»...) instead of the action: a post
  // «🚨 عاجل | التحالف / SKIP» went out. The body (without the label line, hashtags and emoji) must be real Arabic words.
  const body = String(story.tweet || '').replace(/^[^\n|]*\|/, '').replace(/#\S+|[\p{Extended_Pictographic}\uFE0F|]/gu, '').trim();
  if (/^(skip|hold|hold_\w+|publish|none|null|n\/a|-+)?[.\s]*$/i.test(body) || !/[\u0600-\u06FF]{2,}(\s+[\u0600-\u06FF]{2,}){2,}/.test(body)) {
    throw new Error('النص فاضي أو فيه كلمة مثل SKIP بدل الخبر، فما نزلته: ' + JSON.stringify(story.tweet).slice(0, 120));
  }
  story.tweet = tagsLast(story.tweet);
  cleanup();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(OUT, stamp);
  const card = { ...story.card, urgent: story.urgent, layout: config.cardLayout };
  // The card's label is only the country or region (the owner's order): a person, a title or an organisation
  // there («ولي العهد»، «التحالف»، «وزارة الخارجية») becomes the country.
  if (/(^|\s)(ولي العهد|الملك|الأمير|الامير|خادم الحرمين|الرئيس|رئيس|وزير|وزارة|التحالف|الجيش|الحكومة|المتحدث|مجلس|هيئة|الأمم المتحدة|البيت الأبيض)/.test(card.place || '')) {
    const AR = { sa: 'السعودية', ye: 'اليمن', ae: 'الإمارات', qa: 'قطر', kw: 'الكويت', bh: 'البحرين', om: 'عُمان', iq: 'العراق', sy: 'سوريا', lb: 'لبنان', jo: 'الأردن', eg: 'مصر', sd: 'السودان', ir: 'إيران', il: 'إسرائيل', ps: 'فلسطين', tr: 'تركيا', us: 'الولايات المتحدة', ru: 'روسيا', ua: 'أوكرانيا', cn: 'الصين', gb: 'بريطانيا', fr: 'فرنسا', de: 'ألمانيا', ly: 'ليبيا', so: 'الصومال', pk: 'باكستان', in: 'الهند' };
    card.place = AR[String(card.iso || '').toLowerCase()] || (/ولي العهد|الملك|خادم الحرمين|الأمير|الامير/.test(card.place) ? 'السعودية' : '');
  }
  // The phone sign only for a real phone call, the meeting sign only for meeting in person (the owner's order):
  // checked against the words of the story and its sources, not only the editor's choice.
  {
    const words = `${story.tweet || ''} ${story._src || ''}`;
    const isCall = /اتصال(?:اً|ا)?\s*هاتف|اتصال|مكالمة|هاتفيا|هاتفياً|phone call|call with|spoke by phone|telephone/i.test(words);
    const isMeet = /يلتقي|التقى|لقاء|يستقبل|استقبل|اجتماع|يجتمع|اجتمع|زيارة|يزور|زار|يصل إلى|وصل إلى|مباحثات|محادثات رسمية|قمة|met with|meeting|visit|received/i.test(words);
    if (card.link === 'call' && !isCall) card.link = isMeet ? 'meeting' : '';
    else if (card.link === 'meeting' && isCall && !isMeet) card.link = 'call';
    else if (card.link === 'call' && isCall && isMeet && !/اتصال|مكالمة|هاتف|phone/i.test(story.tweet || '')) card.link = 'meeting';
  }
  if (!String(story.tweet || '').replace(/#\S+/g, '').trim()) throw new Error('نص التغريدة فاضي');
  const firstLine = story.tweet.split('\n')[0];

  if (story.media) {
    try {
      const r = await publishWithMedia(story, dir, card, dryRun);
      if (dryRun) {
        await notify(`🧪 تجربة (ما نشرت) مع ${story.media.type === 'video' ? 'الفيديو' : 'الصورة'} داخل إطارنا: ${firstLine}\n\n${story.tweet}\n\nالملفات: ${dir}`, { title: 'STQ - تجربة', files: [r.video, r.image, ...(r.files || []).map((f) => f.path)] });
        return { tweetId: null, url: null, dir, ...r };
      }
      const url = `https://x.com/${config.brand.handle.replace('@', '')}/status/${r.tweetId}`;
      await notify(`✅ نشرت خبر مع ${story.media.type === 'video' ? 'فيديو' : 'صورة'}: ${firstLine}\n${url}${story.clipSource ? '\nالمصدر: ' + story.clipSource : ''}`, { title: story.urgent ? 'STQ - عاجل' : 'STQ', priority: story.urgent ? 4 : 3, click: url, approveId: 'del:' + (url.match(/status\/(\d+)/) || [])[1], approveLabel: '🗑️ احذف' });
      return { tweetId: r.tweetId, url, dir, ...r };
    } catch (e) {
      console.warn('[publish] media failed, using the normal card:', e.message);
    }
  }

  // Statement of an official account (e.g. the coalition): its logo on the card.
  // An organisation the owner gave an X account for (config orgLogos, e.g. KSrelief): its own logo from X,
  // never a stock photo found by searching its name.
  if (!story.logo && !story.media && ['image', 'flag', 'map'].includes(card.visual)) {
    const im = card.image || {};
    const hay = [im.wiki, im.label, im.query, card.headline, story.tweet, story._src].join(' ');
    const org = (config.orgLogos || []).find((o) => new RegExp(o.match, 'i').test(hay));
    if (org) story = { ...story, logo: { username: org.username, name: org.name } };
  }
  if (story.logo) {
    try {
      const file = path.join(LOGOS, story.logo.username.replace(/\W/g, '') + '.jpg');
      if (!fs.existsSync(file) || Date.now() - fs.statSync(file).mtimeMs > 7 * 86400e3) {
        const a = await X.avatar(story.logo.username);
        if (!a) throw new Error('no profile picture');
        fs.mkdirSync(LOGOS, { recursive: true });
        await download(a.url, file, 5e6);
      }
      card.visual = 'people'; card.link = '';
      card.peopleImgs = [{ name: story.logo.name, file, credit: '', logo: true }];
      // (Jan 2027 the owner moved these to the new design too: the photo or logo big, the band by kind of story.)
    } catch (e) {
      console.warn('[publish] logo failed:', e.message);
    }
  }
  // A Saudi official statement with nothing to show: the first design, with the statement's headline.
  // A Saudi official statement with nothing to show keeps the first design (a headline, there is no picture).
  if (story.statementCard && !card.peopleImgs) card.layout = '';
  // Weather (rain, floods, dust, snow...) in a Saudi city or region (the owner's order): the label is the city and the
  // picture is that city.
  {
    const hay = `${story.tweet || ''} ${story.summary || ''} ${card.headline || ''}`;
    if (/أمطار|امطار|مطر|سيول|غبار|عاصفة|عواصف|ثلوج|برد|ضباب|الأرصاد|الارصاد|حالة مطرية|رياح|صواعق|تقلبات جوية/.test(hay) && !story.media && !story.logo) {
      const city = SA_CITIES.find(([ar]) => new RegExp(`(^|[\\s#،,.:|(«"]|[وبل])${ar}(?=$|[\\s،,.:|)»"])`, 'u').test(hay));
      if (city && !city[1]) {
        card.visual = 'image'; delete card.peopleImgs;
        card.image = { label: '', wiki: '', query: 'rain clouds desert | storm clouds sky | heavy rain street', need: 'rain, clouds or a stormy sky; no city skyline, no building' };
      } else if (city) {
        card.place = city[0]; card.visual = 'image'; delete card.peopleImgs;
        card.image = { label: '', wiki: city[1], query: `${city[1]} skyline panorama | ${city[1]} aerial view city | ${city[1]} landmark`,
          need: 'a WIDE view of the whole city: its skyline, a famous landmark or its landscape; NOT one ordinary building, office, shop, street corner or sign' };
      }
    }
  }
  // Oil prices and markets (the owner's order): a picture that says "oil market" at a glance — a pumpjack at
  // sunset, oil barrels, a trading screen with oil prices — never storage tanks behind a fence or a plain plant.
  {
    const hay = `${card.place || ''} ${card.headline || ''} ${story.tweet || ''} ${story.summary || ''}`;
    if (/(أسواق|اسواق|أسعار|اسعار|سعر|برميل|برنت|خام|أوبك|اوبك)[^\n]{0,25}(النفط|الخام|برنت)|برنت|أوبك\+?|اوبك/.test(hay)
      && ['image', 'flag', 'map'].includes(card.visual) && !story.media && !story.logo) {
      card.visual = 'image'; delete card.peopleImgs;
      card.image = { label: 'أسواق النفط', wiki: '', query: 'crude oil barrels | oil pumpjack sunset' };
      // Up or down: the arrow (green up, red down) and the figure (a percent, or the price in dollars).
      const up = /ارتفاع|ارتفع|ترتفع|يرتفع|صعود|تصعد|يصعد|مكاسب|تقفز|قفز|زيادة|أعلى مستوى|اعلى مستوى/.test(hay);
      const down = /انخفاض|انخفض|تنخفض|ينخفض|تراجع|يتراجع|تتراجع|هبوط|تهبط|يهبط|خسائر|خسارة|أدنى مستوى|ادنى مستوى/.test(hay);
      if (up !== down) {
        card.trend = up ? 'up' : 'down';
        const pct = hay.match(/(\d+(?:[.,٫]\d+)?)\s*(?:%|٪|في المئة|بالمئة|في المائة)/);
        const usd = hay.match(/(\d+(?:[.,٫]\d+)?)\s*(?:دولار|\$)/);
        card.trendText = pct ? `${up ? '+' : '-'}${pct[1].replace(/[,٫]/, '.')}%` : usd ? `$${usd[1].replace(/[,٫]/, '.')}` : '';
      }
    }
  }
  // Oil markets: our own drawing (black barrels before a price line, red down, green up) instead of a photo search.
  if (card.image && card.image.label === 'أسواق النفط' && !card.peopleImgs) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const f = await require('./render').oilArt(card.trend, path.join(dir, 'oil.png'));
      card.peopleImgs = [{ name: 'أسواق النفط', file: f, credit: '' }];
    } catch (e) { console.warn('[publish] oil picture failed:', e.message); }
  }
  // The thing the story is about (an organisation's logo, a railway, a passport...), looked up like a person would.
  if (card.visual === 'image' && !card.peopleImgs) {
    const im = card.image || {};
    const subject = [im.label, im.wiki, im.query].filter(Boolean).join(' / ') + (im.need ? ` (must be ${im.need})` : '');
    const verify = config.checkPictures === false ? null
      : (file, name) => checkPicture(file, { subject, story: story.summary || firstLine, name, place: card.place }, config.model);
    const got = await topicImage(im, { verify, tag: (im.label || '').replace(/[^\w\u0600-\u06FF]+/g, '_').slice(0, 40) }).catch((e) => { console.warn('[publish] topic image failed:', e.message); return null; });
    if (got) card.peopleImgs = [{ name: im.label && im.label !== card.place ? im.label : '', file: got.file, credit: got.credit, logo: got.logo }];
    else card.visual = 'flag';
  }
  if (card.visual === 'people' && !card.peopleImgs) {
    card.peopleImgs = await portraits(card.people).catch(() => []);
    // No free photo: a meeting, call or visit gets a picture of what it was about (the owner's choice);
    // a person killed, arrested or hurt: text only, never another picture.
    if (!card.peopleImgs.length && card.image && (card.image.query || card.image.wiki)
      && !/اغتيال|مقتل|قتل|اعتقال|القبض|توقيف|وفاة|توفي|إصابة|اصابة|استشهاد|حكم|إعدام|اعدام|محاكمة|المؤبد|بالسجن/.test(story.tweet + ' ' + (story.summary || ''))) {
      const im = card.image;
      const verify = config.checkPictures === false ? null
        : (file, name) => checkPicture(file, { subject: [im.label, im.wiki, im.query].filter(Boolean).join(' / '), story: story.summary || firstLine, name, place: card.place }, config.model);
      const got = await topicImage(im, { verify, tag: (im.label || '').replace(/[^\w\u0600-\u06FF]+/g, '_').slice(0, 40) }).catch(() => null);
      if (got) { card.visual = 'image'; card.peopleImgs = [{ name: im.label && im.label !== card.place ? im.label : '', file: got.file, credit: got.credit, logo: got.logo }]; }
    }
    if (!card.peopleImgs.length) card.visual = 'flag'; // no free photo: flag instead of a map
  }
  // Accounts with no maps (config noMap, the football account): a map story goes out like one with no picture.
  if (config.noMap && card.visual === 'map') card.visual = 'flag';
  // A map with no exact spot would show a whole country or region (says nothing): treat it as no picture.
  // The editor sometimes names the spot but gives no coordinates: frequent places from a fixed list.
  if ((card.lat == null || card.lon == null)) {
    const KNOWN = [[/رأس عيسى|راس عيسى/, 15.12, 42.83], [/الصليف/, 15.31, 42.67], [/الحديدة/, 14.80, 42.95], [/المخا/, 13.32, 43.25],
      [/مأرب|مارب/, 15.46, 45.32], [/تعز/, 13.58, 44.02], [/صنعاء/, 15.37, 44.19], [/عدن/, 12.79, 45.03], [/صعدة/, 16.94, 43.76],
      [/الجوف/, 16.15, 44.78], [/البيضاء/, 13.99, 45.57], [/الضالع/, 13.70, 44.73], [/حجة/, 15.69, 43.60], [/باب المندب/, 12.58, 43.33]];
    const hay = `${card.city || ''} ${card.headline || ''} ${story.tweet || ''}`;
    const k = KNOWN.find(([re]) => re.test(hay));
    if (k && (!card.iso || card.iso === 'ye')) { card.lat = k[1]; card.lon = k[2]; if (!card.city) card.city = (hay.match(k[0]) || [''])[0]; }
  }
  // The exact spot: the place's own coordinates (Wikidata) instead of the editor's guess.
  if ((card.visual || 'map') === 'map' && card.city && card.lat != null && card.lon != null && config.geocode !== false) {
    const g = await require('./map3d').geocode(card.city, Number(card.lat), Number(card.lon)).catch(() => null);
    if (g) { console.log(`[publish] spot of ${card.city}: ${card.lat},${card.lon} -> ${g.lat},${g.lon}`); card.lat = g.lat; card.lon = g.lon; }
  }
  // An empty visual means a map too (the card draws one): with no exact spot it would be a whole country, never that.
  if ((card.visual || 'map') === 'map' && (card.lat == null || card.lon == null)) card.visual = 'flag';
  // Accounts with config noPictureCard (the football account): no real picture → our own headline card
  // (the first design: headline, detail line, logo, handle, date), never a lone flag and never words only.
  if (card.visual === 'flag' && !story.statementCard && config.noPictureCard) {
    card.layout = ''; card.iso = ''; card.iso2 = ''; card.visual = '';
  }
  // The owner's rule: no real picture (photo, logo, portrait) and no map → words only, never a lone flag card.
  // Official statement cards (SPA headline) and logo cards stay.
  if (card.visual === 'flag' && !story.statementCard && config.textWhenNoPicture !== false) {
    // The owner's choice (reach): words-only posts get little reach; only urgent news, a thread update
    // or a Saudi/coalition official statement goes out without a picture.
    // It used to be dropped (the owner lost the Taiz mosque shelling this way, Jan 2027). The owner's choice: no
    // picture → the tweet goes out as words only, no card.
    {
    if (dryRun) {
      await notify(`🧪 تجربة (ما نشرت) - نص فقط بدون صورة: ${firstLine}\n\n${story.tweet}`, { title: 'STQ - تجربة' });
      return { tweetId: null, url: null, dir };
    }
    const tweetId = await X.postText(story.tweet);
    const url = `https://x.com/${config.brand.handle.replace('@', '')}/status/${tweetId}`;
    await notify(`✅ نشرت خبر (نص فقط، ما لقيت صورة مناسبة): ${firstLine}\n${url}`, { title: story.urgent ? 'STQ - عاجل' : 'STQ', priority: story.urgent ? 4 : 3, click: url, approveId: 'del:' + (url.match(/status\/(\d+)/) || [])[1], approveLabel: '🗑️ احذف' });
    return { tweetId, url, dir };
    }
  }
  const image = await renderImage(card, dir);
  // Picture-only map cards: an animated video, the camera coming down from above onto the place.
  let zoomVideo = null;
  if (card.layout === 'visual' && (card.visual || 'map') === 'map' && (card.iso || (card.lat != null && card.lon != null)) && config.mapVideo !== false) {
    // The 3D satellite map when the spot is known (the owner's choice); the flat zoom if it fails.
    if (config.map3d !== false && card.lat != null && card.lon != null) {
      try { zoomVideo = await require('./map3d').renderMap3d(card, image, dir); } catch (e) { console.warn('[publish] 3D map failed, flat map instead:', e.message); }
    }
    if (!zoomVideo) try { zoomVideo = await renderVideo(card, dir); } catch (e) { console.warn('[publish] map video failed, using the picture:', e.message); }
  }

  if (dryRun) {
    let video = null;
    if (makeVideo) video = await renderVideo(card, dir);
    await notify(config.editor === 'sport' ? story.tweet : `🧪 تجربة (ما نشرت): ${firstLine}\n\n${story.tweet}\n\nالملفات: ${dir}`, { title: 'STQ - تجربة', files: [video || zoomVideo || image] });
    return { tweetId: null, url: null, dir, image, video: video || zoomVideo };
  }

  // Photo credits (the licences require them) go in the image description, not on the card.
  const credits = (card.peopleImgs || []).filter((p) => p.credit).map((p) => `${p.name}: ${p.credit}`).join(' · ');
  const alt = `${card.headline || ''}${credits ? '\nالصور: ' + credits : ''}`;
  let tweetId = null;
  if (zoomVideo) {
    try { tweetId = await X.postWithVideo(story.tweet, zoomVideo, undefined, `${card.headline || card.city || ''}\nصور القمر الصناعي: ${require('./map3d').attribution()}`); } catch (e) { console.warn('[publish] map video upload failed, posting the picture:', e.message); }
  }
  if (!tweetId) tweetId = await X.postWithImage(story.tweet, image, alt);
  const url = `https://x.com/${config.brand.handle.replace('@', '')}/status/${tweetId}`;
  await notify(`✅ نشرت خبر: ${firstLine}\n${url}`, { title: story.urgent ? 'STQ - عاجل' : 'STQ', priority: story.urgent ? 4 : 3, click: url, approveId: 'del:' + (url.match(/status\/(\d+)/) || [])[1], approveLabel: '🗑️ احذف' });

  // Optional animated version as a reply (config makeVideo); off by default: one post per story.
  if (makeVideo) {
    try {
      await X.replyWithVideo('', await renderVideo(card, dir), tweetId);
    } catch (e) {
      await notify(`⚠️ الخبر نزل، بس الفيديو فشل: ${e.message}`);
    }
  }
  return { tweetId, url, dir, image };
}

// A video the owner picked from the suggestions: a new post with the video inside our frame,
// quoting the original news post (which stays as it is).
// media: one item or a list (up to 4 photos/videos from the same post): all go in ONE standalone post (owner's choice: no quote, X would show our card next to the clip).
const { addOutro } = require('./outro');
const FP = require('./fingerprint');
async function publishClip(story, media, replyTo, { dryRun, source, quote, extra, owner } = {}) {
  if (story.tweet) story = { ...story, tweet: tagsLast(story.tweet) };
  let list = (Array.isArray(media) ? media : [media]).slice(0, 4);
  // Last guard before posting: a photo that is a news card (often our own card reposted by someone) never goes out,
  // even from a suggestion made before this check existed.
  const { checkClip } = require('./clipcheck');
  const kept = [];
  for (const m of list) {
    // The owner's own picture (a statement he chose) is his call: not checked.
    if (m.type !== 'photo' || owner) { kept.push(m); continue; }
    try {
      const v = await checkClip(story, { username: '', text: '', media: m }, config.model);
      if (v.card) { console.log('[clip] dropped a news card photo:', v.reason); continue; }
    } catch (e) { console.warn('[clip] photo check failed, dropped:', e.message); continue; }
    kept.push(m);
  }
  // Nothing to do for the owner: only in the log (the owner found the phone note noise).
  if (!kept.length) { console.log('[clip] all chosen photos were news cards, nothing posted:', story.summary); return {}; }
  list = kept;
  const dir = path.join(OUT, 'clip-' + new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  try { fs.writeFileSync(path.join(dir, 'text.txt'), `${story.tweet || ''}\n${story.summary || ''}`); } catch {}
  const card = { ...story.card, urgent: story.urgent, style: config.clipStyle };
  card.motion = require('./render').motionOf(card, `${story.tweet || ''} ${story.summary || ''}`);
  const overlay = await renderOverlay(card, dir);
  const files = [];
  const prints = [];
  let dupes = 0;
  for (const [i, m] of list.entries()) {
    const isPhoto = m.type === 'photo';
    const sub = path.join(dir, String(i));
    fs.mkdirSync(sub, { recursive: true });
    const src = await download(m.url, path.join(sub, isPhoto ? 'source.jpg' : 'source.mp4'));
    // The same footage reposted by several channels, or already posted by us: only once.
    const fp = FP.print(src, !isPhoto);
    if (prints.some((q) => FP.same(fp, q)) || FP.posted(fp)) { dupes++; console.log('[clip] same footage, skipped:', m.url); continue; }
    prints.push(fp);
    let made = composeMedia(overlay, src, sub, { video: !isPhoto });
    // Our animated logo at the end of every video; if it fails the clip still goes out without it.
    if (!isPhoto) {
      try { made = await addOutro(made); } catch (e) { console.warn('[clip] ending not added:', e.message); }
    }
    files.push({ path: made, type: isPhoto ? 'photo' : 'video' });
  }
  if (!files.length) {
    await notify(`ℹ️ المقطع/الصور سبق نشرها، ما كررتها: ${story.summary}`, { title: 'STQ', priority: 2 });
    return {};
  }
  const videos = files.filter((f) => f.type === 'video').length;
  const where = (story.card && (story.card.city || story.card.place)) || '';
  const tags = story.tweet.split('\n').filter((l) => l.trim().startsWith('#')).pop() || '';
  // Hashtags now sit inside the text (the owner's choice): the place keeps its tag in the clip post too.
  const whereTag = where && story.tweet.includes('#' + where.replace(/\s+/g, '_')) ? '#' + where.replace(/\s+/g, '_') : where;
  // Strikes on the Houthis by our side (the owner's choice): fire and target marks on the label.
  const hit = /الحوثي/.test(`${story.tweet} ${story.summary}`) && /استهداف|يستهدف|تستهدف|غارة|غارات|قصف|تدمير|يدمر|تدمر|ضربة|ضربات|مقتل|تحييد/.test(`${story.tweet} ${story.summary}`)
    && story.speaker !== 'houthi';
  const label = (videos ? (hit ? '🎥🔥 مشاهد' : '🎥 مشاهد') : (files.length > 1 ? '📸 صور' : '📸 صورة')) + '';
  const aim = hit ? ' 🎯' : '';
  // The design has no headline strip any more: the headline goes in the post text instead.
  const head = (story.card && story.card.headline) || story.summary || '';
  // A quote of our news post (found later): the headline is already above it, so only what is new.
  let text = quote
    ? `${label}${where ? ' من ' + whereTag : ''}${aim}${extra ? '\n' + extra : ''}${tags ? '\n' + tags : ''}`
    : `${label}${where ? ' من ' + whereTag : ''}${aim}${head ? '\n' + head : ''}${tags ? '\n' + tags : ''}`;
  // The football account (the owner's choice): the goal or the moment goes out as its own post with the
  // story's full text above the video/photo (e.g. "⚽ هدف للهلال! / ميتروفيتش 23' / الهلال 1 - 0 النصر"),
  // never a quote with only "مشاهد".
  const sportText = config.editor === 'sport' && story.tweet ? `${videos ? '🎥 ' : ''}${story.tweet}`.slice(0, 280) : null;
  if (sportText) { text = sportText; quote = false; }
  if (dryRun) {
    await notify(config.editor === 'sport' ? text : `🧪 تجربة: جهزت ${files.length} داخل إطارنا (ما نشرته)\n${text}\n${files.map((f) => f.path).join('\n')}`, { title: 'STQ - تجربة', files: files.map((f) => f.path) });
    return { files };
  }
  let id;
  try {
    id = await X.postWithMedia(text, files, quote ? replyTo : undefined);
  } catch (e) {
    if (files.length < 2) throw e;
    // X refused the mix: post the first one alone rather than nothing.
    console.warn('[clip] several media refused, posting the first:', e.message);
    id = await X.postWithMedia(text, files.slice(0, 1), quote ? replyTo : undefined);
  }
  FP.remember(prints);
  const url = `https://x.com/${config.brand.handle.replace('@', '')}/status/${id}`;
  await notify(`✅ نشرت ${files.length > 1 ? files.length + ' مقاطع/صور' : 'المقطع'} (${quote ? 'اقتباس للخبر' : 'تغريدة مستقلة'}): ${story.summary}\n${url}${source ? '\nالمصدر:\n' + source : ''}`, { title: 'STQ', click: url, approveId: 'del:' + (url.match(/status\/(\d+)/) || [])[1], approveLabel: '🗑️ احذف' });
  return { files, url, tweetId: id };
}

module.exports = { publishStory, publishClip, tagsLast };
