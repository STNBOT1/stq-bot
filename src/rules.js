// Hard safety checks in code, on top of what Claude decides.

// HOUTHI RULE: hold any story that mentions the Houthis together with a claim/announcement word.
const HOUTHI = /(الحوثي|الحوثيين|الحوثيون|حوثي|أنصار الله|انصار الله|يحيى سريع|المسيرة)/;
const CLAIM = /(يعلن|أعلن|اعلن|تعلن|أعلنت|يقول|قال|تقول|يتبنى|تبنى|تبنت|يزعم|زعم|استهداف|استهدف|استهدفت|بيان|متحدث|سريع)/;

function isHouthiClaim(text) {
  return HOUTHI.test(text) && CLAIM.test(text);
}

// A story is verified if it has 2+ different sources, or 1 official source.
function isVerified(items) {
  const sources = new Set(items.map((i) => i.source));
  return sources.size >= 2 || items.some((i) => i.official);
}

module.exports = { isHouthiClaim, isVerified };
