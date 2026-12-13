// market-one-reading.mjs -- planner 5.83: one time to power and one MW framing per market, on every client.
//
// WHY. Agent test #2 (Grok -> Brain 2026-12-04, "Columbus vs Atlanta, 50 MW AI: power, land and fiber"). The same question
// on the same day read "60.4 months" on a caller's first answer, nothing on the next one, and a band on clients that read
// get_market_intel; its MW was 2,111 (every listing that reports capacity) on one client and 576 / 100 / 500 (verified
// sites by status, what /markets/<slug> leads with) on another. Land and fiber, both asked, were in neither.
//
// The band (under 24 / 24 to 48 / over 48 months) is open to every caller, so every answer says it first; the modeled months
// follow only where the read served them. The MW said is siting.mw.verified, the market page's own split, when the read
// carries it. Fiber and land come from the same read's fiber_land block, which /markets/<slug> prints too.

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (n) => Number(n).toLocaleString('en-US');
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// The edges are the backend's (util/market_siting.ttp_band): under 24, 24 to 48 inclusive, over 48.
export const TTP_BAND_TEXT = Object.freeze({ under_24_months: 'under 24 months', '24_to_48_months': '24 to 48 months', over_48_months: 'over 48 months' });

/** The open band of a get_market_dcpi_rank or get_market_intel payload, or null. */
export function ttpBandOf(p) {
  if (!isObj(p)) return null;
  const t = isObj(p.siting) && isObj(p.siting.time_to_power) ? p.siting.time_to_power : null;
  for (const b of [p.time_to_power_band, t && t.band]) if (typeof b === 'string' && Object.hasOwn(TTP_BAND_TEXT, b)) return b;
  const m = num(p.time_to_power_months);
  return m == null || m <= 0 ? null : m < 24 ? 'under_24_months' : m <= 48 ? '24_to_48_months' : 'over_48_months';
}

/** "time to power over 48 months (modeled 60.4)", the bracket only where the months were served; '' with neither. */
export function ttpText(months, band) {
  const m = num(months);
  const b = band && TTP_BAND_TEXT[band] ? band : ttpBandOf({ time_to_power_months: m });
  return b ? `time to power ${TTP_BAND_TEXT[b]}${m != null ? ` (modeled ${m})` : ''}` : '';
}

// Grok 2026-12-11 item 14: Dallas read 1,324 MW / 356 facilities one week and 1,166 MW / 344 the next, with no word on why.
// DC Hub keeps no daily history of the verified MW, so the answer says what moves the figure, never a cause it cannot show.
export const VERIFIED_MW_BASIS = 'MW basis: the sum over verified sites that report capacity, by status. It can move between reads when an MW figure with no source is removed, a duplicate listing is merged, a site is retired or a status is corrected, so a change is not by itself capacity built or lost.';
/** "576 MW operational, 100 MW under construction and 500 MW planned at verified sites that report capacity", or ''. */
export function verifiedMwText(p) {
  const v = isObj(p) && isObj(p.siting) && isObj(p.siting.mw) && isObj(p.siting.mw.verified) ? p.siting.mw.verified : null;
  if (!v) return '';
  const parts = [['operational_mw', 'operational'], ['under_construction_mw', 'under construction'], ['planned_mw', 'planned']]
    .filter(([k]) => num(v[k]) > 0).map(([k, w]) => `${fmt(num(v[k]))} MW ${w}`);
  return parts.length ? `${andList(parts)} at verified sites that report capacity` : '';
}

/** What the question asks beside power. */
export function asksFiber(q) { return /\b(fib(?:er|re)|connectivity|carriers?|dark fib(?:er|re)|route[- ]miles?)\b/i.test(String(q || '')); }
export function asksLand(q) { return /\b(land|parcels?|acres?|acreage|moratori(?:um|a)|zoning)\b/i.test(String(q || '')); }

/** One market's figures beside its verdict, for a lead that has 600 characters for every market: { text, basis }.
 *  "576 MW operational, 100 building, 500 planned; 1,632 fiber route miles; no local pauses". `basis` names what each figure
 *  counts and is said once for all the markets (besideBasis); the whole sentences are evidence and facts. */
export function besideVerdict(p, asked = {}) {
  const basis = new Set(); const out = [];
  const v = isObj(p) && isObj(p.siting) && isObj(p.siting.mw) && isObj(p.siting.mw.verified) ? p.siting.mw.verified : null;
  const mw = v ? [['operational_mw', 'operational'], ['under_construction_mw', 'building'], ['planned_mw', 'planned']].filter(([k]) => num(v[k]) > 0) : [];
  if (mw.length) { out.push(mw.map(([k, w], i) => `${fmt(num(v[k]))}${i ? '' : ' MW'} ${w}`).join(', ')); basis.add('MW at verified sites'); }
  const d = isObj(p) && isObj(p.fiber_land) ? p.fiber_land : null;
  if (d && asked.fiber && d.fiber_summary) {
    const f = isObj(d.fiber) ? d.fiber : {}; const mi = num(f.route_miles); const n = num(f.carriers_present);
    if (mi > 0) { out.push(`${fmt(mi)} fiber route miles`); basis.add(`fiber as of ${f.route_miles_as_of}`); }
    else if (n > 0) { out.push(`${fmt(n)} carriers`); basis.add(`carriers from PeeringDB${f.carriers_present_as_of ? `, ${f.carriers_present_as_of}` : ''}`); }
    else out.push('no fiber record');
  }
  if (d && asked.land && d.land_summary) {
    const r = isObj(d.local_rules) ? d.local_rules : null; const n = r ? num(r.enacted_on_record) : null;
    if (n != null) { out.push(`${n === 0 ? 'no' : fmt(n)} local pause${n === 1 ? '' : 's'}`); basis.add(`pauses on record within ${num(r.radius_miles) ?? 40} miles`); }
    basis.add('no land prices held');
  }
  return { text: out.join('; '), basis: [...basis] };
}
/** "MW at verified sites; fiber as of 2026-03-17; pauses on record within 40 miles; no land prices held.", or ''. */
export function besideBasis(list) { const b = [...new Set(list.flat())].join('; '); return b ? `${b[0].toUpperCase()}${b.slice(1)}.` : ''; }

/** The whole sentences of one market's read, for evidence. */
export function fiberLandFull(p, asked) {
  const d = isObj(p) && isObj(p.fiber_land) ? p.fiber_land : null;
  return d ? [asked.fiber && d.fiber_summary, asked.land && d.land_summary].filter((x) => typeof x === 'string' && x) : [];
}
