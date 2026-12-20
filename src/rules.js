// Hard safety checks in code, on top of what Claude decides.

// HOUTHI RULE: hold any story that mentions the Houthis together with a claim/announcement word.
const HOUTHI = /(الحوثي|الحوثيين|الحوثيون|حوثي|أنصار الله|انصار الله|يحيى سريع|قناة المسيرة|المسيرة نت|houthi|ansar ?allah|yahya saree|al-?masirah)/i;
const CLAIM = /(يعلن|أعلن|اعلن|تعلن|أعلنت|يقول|قال|تقول|يتبنى|تبنى|تبنت|يزعم|زعم|استهداف|استهدف|استهدفت|بيان|متحدث|سريع|claim|announce|said|says|statement|spokes|target|attack|struck|strike|launched)/i;

function isHouthiClaim(text) {
  return HOUTHI.test(text) && CLAIM.test(text);
}

// The same outlet can arrive under different names (its own feed vs Google News).
// Map known outlets to one key so it is counted once.
const OUTLETS = [
  [/sky|سكاي/i, 'sky'], [/hadath|الحدث/i, 'hadath'], [/cnn.*(arabic|عرب)|سي إن إن/i, 'cnn-ar'], [/cnn/i, 'cnn'],
  [/arabiya|(^|[\s(])العربية/i, 'arabiya'], [/reuters|رويترز/i, 'reuters'], [/associated press|\bap\b|أسوشيتد/i, 'ap'],
  [/axios|أكسيوس/i, 'axios'], [/fox|فوكس/i, 'fox'], [/wsj|wall street|وول ستريت/i, 'wsj'],
  [/new york times|nytimes|نيويورك تايمز/i, 'nyt'], [/\brt\b|روسيا اليوم/i, 'rt'],
  [/jazeera|الجزيرة/i, 'jazeera'], [/aawsat|asharq al-?awsat|الشرق الأوسط/i, 'aawsat'], [/bbc/i, 'bbc'],
  [/france ?24|فرانس/i, 'f24'], [/\bdw\b|دويتشه/i, 'dw'], [/واس|spa\b|saudi press/i, 'spa'],
  [/ekhbariya|الإخبارية|الاخبارية/i, 'ekhbariya'],
];
const outlet = (name) => { for (const [re, k] of OUTLETS) if (re.test(name || '')) return k; return String(name || '').trim().toLowerCase(); };

// A story is verified if it has 2+ different outlets, or 1 official source.
function isVerified(items) {
  const sources = new Set(items.map((i) => outlet(i.source)));
  return sources.size >= 2 || items.some((i) => i.official || i.trusted);
}

module.exports = { outlet, isHouthiClaim, isVerified };

// Safety net for the owner's Saudi rule: Saudi Arabia mentioned together with a hostile or negative word.
const SAUDI = /(السعودية|السعودي|المملكة العربية|الرياض|جدة|أرامكو|ارامكو|ولي العهد السعودي|saudi|riyadh|aramco|jeddah|\bmbs\b)/i;
const NEGATIVE = /(يتهم|تتهم|تنتقد|تهدد|هدد|يهاجم|تهاجم|هاجم|اتهام|اتهمت|ينتقد|انتقاد|انتقدت|يدين|إدانة|تدين|هجوم على|استهداف|استهدف|قصف|ضربة|ضربات|غارة|غارات|انتهاك|انتهاكات|عقوبات|فضيحة|تورط|قمع|إعدام|اعتقال|حصار|تهديد|يهدد|accus|criticiz|condemn|attack|strike|struck|sanction|violation|scandal|execut|threat)/i;
const isSaudiSensitive = (text) => SAUDI.test(text) && NEGATIVE.test(text);
module.exports.isSaudiSensitive = isSaudiSensitive;
module.exports.SAUDI_WORD = SAUDI;
