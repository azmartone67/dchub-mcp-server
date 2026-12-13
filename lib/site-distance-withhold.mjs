// site-distance-withhold.mjs: the distance from a point to its market's centre, withheld from a keyless answer.
//
// WHY. Grok 2026-12-13 (40.51,-79.20, capacity_mw 5): a keyless caller's daily full analyze_site run (the daily site
// lane, DCHUB_KEYLESS_SITE_FULL) served market_verdict.distance_km 68.4 and the distance_note "This point is 68 km from
// the centre of the Pittsburgh market", while the keyless preview of the same point said only "more than 50 km"
// (DCHUB_KEYLESS_MARKET_KM_BAND). The km is a below-Pro withheld figure everywhere else: the backend's below-Pro
// distance_note wording, and find_sites' preview (it would place the market anchor).
//
// WHAT. withholdMarketDistance(result, { band }): every object in the answer that carries a numeric distance_km next to
// a distance_note, or sits under a market_verdict / market key, gets distance_km null plus _distance_km_withheld, and
// its note says the band instead of the figure. The same note rewrite runs over prose blocks; a JSON text block is
// re-serialised from the masked object. Pure; never throws (any failure returns the result unchanged).
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const NEARBY_KM = 50;
const KM_SENTENCE = /\bThis point is (\d+(?:\.\d+)?) km from the centre of\b/g;

/** The note without its figure: "more than 50 km" when the band is on and the distance is past it, else "well away". */
export function bandedDistanceNote(note, km = null, { band = false } = {}) {
  if (typeof note !== 'string') return note;
  return note.replace(KM_SENTENCE, (_m, n) => {
    const d = Number.isFinite(km) ? km : Number(n);
    return band && d > NEARBY_KM ? `This point is more than ${NEARBY_KM} km from the centre of` : 'This point is well away from the centre of';
  }).replace(/(?<!more than )\b\d+(?:\.\d+)?\s*km\b/g, 'some distance');
}

function maskObj(o, band, parentKey = '') {
  if (Array.isArray(o)) return o.map((x) => maskObj(x, band, parentKey));
  if (!isObj(o)) return o;
  const out = {};
  for (const [k, v] of Object.entries(o)) out[k] = maskObj(v, band, k);
  const scoped = parentKey === 'market_verdict' || parentKey === 'market' || typeof o.distance_note === 'string';
  if (scoped && typeof o.distance_km === 'number') {
    const km = o.distance_km;
    out.distance_km = null;
    out._distance_km_withheld = true;
    if (band && km > NEARBY_KM && !out.distance_band) out.distance_band = 'over_50_km';
    if (typeof o.distance_note === 'string') out.distance_note = bandedDistanceNote(o.distance_note, km, { band });
  }
  return out;
}

export function withholdMarketDistance(result, { band = false } = {}) {
  try {
    if (!isObj(result)) return result;
    const out = { ...result };
    if (isObj(result.structuredContent)) out.structuredContent = maskObj(result.structuredContent, band);
    if (Array.isArray(result.content)) {
      out.content = result.content.map((b) => {
        if (!b || b.type !== 'text' || typeof b.text !== 'string') return b;
        const t = b.text.trim();
        if (/^[{[]/.test(t)) {
          try { return { ...b, text: JSON.stringify(maskObj(JSON.parse(t), band)) }; } catch (_) { /* prose below */ }
        }
        return /\bThis point is \d+(?:\.\d+)? km from the centre of\b/.test(b.text) ? { ...b, text: bandedDistanceNote(b.text, null, { band }) } : b;
      });
    }
    return out;
  } catch (_) { return result; }
}
