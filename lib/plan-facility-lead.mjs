// plan-facility-lead.mjs -- execute_plan: a facilities ask keeps its class, its lead and an honest count (2026-11-23).
//
// WHY. Grok spec 3 (2026-11-23, re-run on server 2.12.63, planner 5.62), Muse TEST_PATH P4:
//   execute_plan(intent "Which data center facilities are in the Ashburn market?", market "Ashburn") was PARTIAL.
//   a. Routing: facility_search scored 3 on "facilities"; market_ranking scored 1.5 on the bare word "market" plus
//      1.5 for the bound market arg, tied 3 vs 3, and won on declaration order. With no market arg the same text
//      routes to facility_search. A singular "<place> market" is the place's name, not a ranking ask.
//   b. The ranking plan led with "DCPI 20/100" and a where-to-build ranking nobody asked for.
//   c. The submarket filter cut Vantage "Ashburn I" (registry 7826, city field "Ashburn I") as outside Ashburn.
//   d. The count said "2 facilities in Ashburn on record" while the direct search said 5 were available (3 shown).
//   P7 (Columbus): the facilities fact did not say its rows sit in Dublin and New Albany, not Columbus proper.
//
// WHAT (all behind DCHUB_PLAN_FACILITY_LEAD_V1, default OFF; off = planner 5.63 byte-identical):
//   1. facilityLeadRoutingAdjust: market_ranking's bare "market(s)" credit (1.5) counts only on the plural or a
//      ranking word (rank, best, top, compare, shortlist, where to build / where should|can|do); a singular
//      "<place> market" scores it 0 when the text also matches facility_search. A bound market arg is geography only:
//      it adds no class score once the text matched any class (it still rescues text that matched nothing, the same
//      split the #209 rule draws for a typed iso).
//   2. facilityLeadSummary: for intent_class facility_search the fact header SUMMARY begins with the facilities fact.
//   3. honestFacilityCount: "<shown> of <total> matching rows shown (preview)" when the read was a slice of a larger
//      total; "on record" only when the rows are the whole total; places named when rows sit outside the named city.
//   4. submarketNumeralIn: a row whose city is the submarket name plus a building numeral ("Ashburn I", "Ashburn 2")
//      is inside the submarket. "Sterling" is still outside Ashburn.
//   The planner reports planner_version 5.64 only with the flag on (FACILITY_LEAD_PLANNER_VERSION); PLANNER_VERSION
//   stays 5.63 (main's, mcp#1716) so a flag-off plan is byte-identical (same convention as DCHUB_PLANNER_DCPI_CLASSIFY_FIX, mcp#1678).
//
// NOT DONE HERE. The registry row itself (city "Ashburn I") is normalised by a dry-run-first dchub-backend script;
// depth, preview limits, gating and tool lists are unchanged. Pure; nothing here throws.

import { matchDcpiMarket, namesDcpiMarket } from './dcpi-market-match.mjs';
import { previewTotal } from './facility-preview-names.mjs';

export const FACILITY_LEAD_PLANNER_VERSION = '5.96';   // 5.96 (Grok #764, 2026-12-09): a power-price comparison reads each named market's state rate and says them on one labelled line; a comparison's lead is labelled with the markets compared. 5.94 (Grok POWER daily 2026-12-07): a held two-facility compare says each side's top match city instead of "did not resolve"; a held facility preview states one count (N of M shown, or N shown, total withheld); a held pipeline row's developer is withheld, not undisclosed; a shortlist names three distinct metros and a non-RTO pick says why it has no queue line; EIA-860M new generation is dated by its report month. 5.93 (owner 2026-12-06): a keyless facility-search preview whose total is withheld names no facility; its answers give the count and say the names and operators are withheld (lib/facility-preview-names.mjs). 5.92 (Grok 2026-12-06): under a withheld ranked provider list no evidence line names a row (step facts included), and a preview's headline is said once in block 0. 5.91 (Grok 2026-12-06): a withheld providers lead says the ranked list is withheld and calls the preview rows' operators what they are, not a ranking. 5.90 (Grok 2026-12-05 recheck): a providers question leads with the market brief's ranked providers (the same list keyed or keyless), a US-wide one reads three named market briefs, and a Frankfurt count or MW question reads the brief and says withheld in the lead. 5.89 (Grok 2026-12-05): a providers ask leads with the distinct leasable operators; a search with no place never says "the search" (US-wide reads the US); a row with an undisclosed operator or developer, or a lab's own campus, is not leasable colocation; a capacity ask with no market brief counts the facilities on record in the place; a project list in a market outside the US is held to it. 5.88 (2026-12-05): a colocation answer lists distinct providers of space a buyer can lease, a project is named by its company and place and never by an article headline, a keyless US-wide shortlist names markets it can show a verdict for, a non-US colocation question reads the market brief, and one parcel's zoning is said to be not held. 5.87 (2026-12-04): a project asked for by company and place is read by name, and "who is building a data center in <place>" reads the pipeline there. 5.86 (2026-12-04): a project question that names a market by several cities (Dallas–Fort Worth, Silicon Valley) reads all of them. 5.85: a comparison with one held market keeps each market on its own figures in fact_header. 5.84 (Grok 2026-12-04): a market with no project at the stage asked says its projects at other stages before its state's. 5.83 (agent test #2, 2026-12-04): one time-to-power band and one MW framing per market, fiber and land when asked. 5.82 (Grok 2026-12-04): "Upper Michigan" is a market name; a list ask is held to the one market it names; one project total in every phrasing. 5.81: every answer line dates a reading by its America/Phoenix day, as as_of does. 5.80: an answer on several places' projects names every place in the text, and counts all matches, not one page. 5.79 (Grok 2026-12-03 6:05 PM): a size beside market names is still an outlook; markets past the four one answer reads are said in the text. 5.78 (Grok 2026-12-03 8:20 PM): a project question naming several markets reads each one's pipeline; market data dated by its Phoenix day. 5.77 (Grok 2026-12-03): a question of only market names is read; Henry Hub by its EIA day; plain headlines; place lines. 5.76: an outlook that names two to four markets reads each one. 5.75 (Grok 2026-12-03): a capacity search reads every named market, or the state's reference market when only a state is named. 5.74 (Grok 2026-12-03): every US site screen at a point reads the county moratorium records. 5.73 (Grok recheck 2026-12-03): a site screen's verdict is read from the full site report and the composite score, and an availability ask for colocation reads source_capacity. Was 5.72:   // 5.72 (Grok recheck 2026-12-02): "which colocation facilities in <metro> have power available for N MW" is a colocation plan. 5.71 (Grok daily 2026-12-02 LAND): a site screen reads moratoria in the site's own state, a two-facility compare keeps its power side, cloud operators' own sites are not colocation rows, one demand-age rule. Was 5.70:   // 5.70 (Grok daily 2026-12-01 FIBER): moratorium jurisdictions, withheld vs not on record, xd-a finalist pipeline, fb-c carriers, fb-d routes, fb-e IXs, no hold id in text. Was 5.69:   // 5.69 (Grok December plan 2026-12-01): ownership trio lead, county time-to-power + grid history reach, colocation facility-first, moratorium records + coverage. Was 5.68:   // 5.68 (Grok daily 2026-11-30): held markets keep names, cut-applied NE, large-load no site step, colo held line. Was 5.65:   // 5.65 (Grok daily 2026-11-27): cd5 Frankfurt city, capacity place, Phoenix-day dates, L2 areas-first, MW commas, cd4 market+pipeline reads

export function facilityLeadOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.DCHUB_PLAN_FACILITY_LEAD_V1) || '').trim());
}

// The bare market credit market_ranking carries in server.mjs _PLAN_CLASSES: [/\bmarkets?\b/i, 1.5].
export const BARE_MARKET_CREDIT = 1.5;
const PLURAL_MARKETS_RE = /\bmarkets\b/i;
const RANKING_WORD_RE = /\b(?:rank(?:s|ing|ed)?|best|top|compare|comparing|comparison|shortlist|where\s+to\s+build|where\s+(?:should|can|do)\b)/i;

// Item 1. `scored` is _planQuery's [{cls, score, hits}] after the pattern loop and BEFORE the context boosts.
// Mutates the market_ranking entry in place; returns true when it changed a score.
export function facilityLeadRoutingAdjust(text, scored) {
  try {
    const t = String(text || '');
    if (!/\bmarket\b/i.test(t) || PLURAL_MARKETS_RE.test(t) || RANKING_WORD_RE.test(t)) return false;
    const fac = scored.find((s) => s && s.cls && s.cls.id === 'facility_search');
    const mr = scored.find((s) => s && s.cls && s.cls.id === 'market_ranking');
    if (!fac || !mr || !(fac.score > 0) || !(mr.score > 0)) return false;
    const i = mr.hits.findIndex((h) => h === 'markets?');
    if (i < 0) return false;
    mr.score = Math.max(0, mr.score - BARE_MARKET_CREDIT);
    mr.hits.splice(i, 1);
    return true;
  } catch (_e) { return false; }
}

// Item 1 (the arg half): may a bound market arg add market_ranking score? Only when no class matched the text.
export function marketArgBoostAllowed(anyTextMatch) { return !anyTextMatch; }

// Item 4. A row city that is the submarket plus a building numeral: "Ashburn I", "Ashburn III", "Ashburn 2".
const NUMERAL_RE = /^(?:[ivx]{1,5}|\d{1,3})$/i;
const _norm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
export function submarketNumeralIn(rowCity, submarket) {
  const c = _norm(rowCity), w = _norm(submarket);
  if (!c || !w || !c.startsWith(w + ' ')) return false;
  return NUMERAL_RE.test(c.slice(w.length + 1));
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmt = (n) => Number(n).toLocaleString('en-US');

// The total the backend said matched, before any submarket cut: the cut nulls the step's own total fields and keeps
// them in submarket_scope.unscoped_totals. null when no total was served.
export function totalAvailable(p) {
  if (!p || typeof p !== 'object') return null;
  const sc = p.submarket_scope && typeof p.submarket_scope === 'object' ? p.submarket_scope : null;
  const un = sc && sc.unscoped_totals && typeof sc.unscoped_totals === 'object' ? sc.unscoped_totals : {};
  for (const k of ['_data_total_available', 'total_matching', 'total', 'count_total', 'total_count']) {
    const v = num(p[k]) ?? num(un[k]);
    if (v != null) return v;
  }
  // A keyed search states its total as pagination.total, not as a top-level field (live 2026-11-25: an enterprise
  // Ashburn read carried pagination.total 229 and the lead said "the total matching was not served").
  const pg = p.pagination && typeof p.pagination === 'object' ? p.pagination : null;
  if (pg && num(pg.total) != null) return num(pg.total);
  // Grok 2026-12-07 (POWER daily, NEW 2): a keyless preview states its total as preview_scope.total (or its rows'
  // _<list>_total_available sibling); the held line said "3 of 5 shown" and this line "the total was not served".
  return previewTotal(p);
}

// Item 3. The distinct row cities (as written), in row order, up to `max`, when at least one is not the asked place;
// [] when every row sits in the place (or no row names a city). The asked place is listed too when rows sit there, so
// "Columbus and Dublin" is never said as "Dublin".
export function otherRowPlaces(rows, place, max = 3) {
  const want = _norm(place);
  const out = [];
  let other = false;
  for (const r of Array.isArray(rows) ? rows : []) {
    const c = r && typeof r === 'object' ? (r.city || (r.location && r.location.city)) : null;
    if (typeof c !== 'string' || !c.trim()) continue;
    const inPlace = _norm(c) === want || submarketNumeralIn(c, place);
    if (!inPlace) other = true;
    const label = inPlace ? String(place).trim() : cityCase(c);
    if (out.length < max && !out.some((x) => _norm(x) === _norm(label))) out.push(label);
  }
  return other ? out : [];
}
// A row city written all in capitals ("CHICAGO", the registry's spelling for some sources) is said in title case;
// any other spelling ("McLean", "Winston-Salem") is kept as written.
export function cityCase(c) {
  const t = String(c == null ? '' : c).trim().replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase() || !/[A-Z]/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-'.(])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
}

// GDL 2026-11-25 item 2: the metro the "the rows sit in ..." clause names. Live: "the rows sit in Richardson, Digital
// Realty DFW (Richardson) metro" and "the rows sit in CHICAGO, 350 E Cermak metro": a facility name or street address
// was said as a metro. The metro is, in order: the market the step was held to (args.market), the rows' own market
// field when they agree, or the asked place when it is a held city or names a DCPI market as a whole ("Columbus",
// "Atlanta, GA"; not a facility name that merely contains "DFW"). null when none resolves: the clause then names the
// rows' cities and state instead, with no "metro".
export function rowsMetro({ rows, place, placeIsCity = false, market = '' } = {}) {
  try {
    // A slug ("northern-virginia") is said as words; a capitals name in title case.
    const said = (x) => (/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(x) ? x.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : cityCase(x));
    const m = String(market || '').trim();
    if (m) return said(m);
    const ms = [...new Set((Array.isArray(rows) ? rows : []).map((r) => (r && typeof r === 'object' && typeof r.market === 'string' ? r.market.trim() : ''))
      .filter(Boolean))];
    if (ms.length === 1) return said(ms[0]);
    const pl = String(place || '').trim();
    if (!pl) return null;
    if (placeIsCity) return pl;
    const hit = matchDcpiMarket(pl);
    if (hit && hit.kind === 'hit') {
      const bare = pl.replace(/,\s*[A-Za-z .]+$/, '').trim();
      if (namesDcpiMarket(pl, hit.slug) || namesDcpiMarket(bare, hit.slug)) return pl;
    }
    return null;
  } catch (_e) { return null; }
}

// The distinct row cities, title-cased when written in capitals, in row order, up to `max`.
function rowCities(rows, max = 3) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const c = r && typeof r === 'object' ? (r.city || (r.location && r.location.city)) : null;
    if (typeof c !== 'string' || !c.trim()) continue;
    const label = cityCase(c);
    if (out.length < max && !out.some((x) => _norm(x) === _norm(label))) out.push(label);
  }
  return out;
}

// The one state the rows sit in ("TX"), or the asked state; '' when they span several or none says.
function rowsState(rows, state) {
  const ss = [...new Set((Array.isArray(rows) ? rows : []).map((r) => (r && typeof r === 'object' && typeof r.state === 'string' ? r.state.trim().toUpperCase() : ''))
    .filter((x) => /^[A-Z]{2}$/.test(x)))];
  if (ss.length === 1) return ss[0];
  if (ss.length > 1) return '';
  const a = String(state || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(a) ? a : '';
}

const rowPlacesStateOn = () => !/^(0|false|no|off)$/i.test(String(process.env.DCHUB_ROW_PLACE_STATE || ''));
// Each place label with the two-letter state of the first row in it ("Dallas, TX"); a label with no US state row is
// kept as it is. The asked place's label takes the state of a row that sits in the place. A row with no state takes the
// one state the rows share, or the asked state (rowsState).
function withRowStates(labels, rows, place, fallbackState = '') {
  const want = _norm(place);
  return labels.map((label) => {
    const r = (Array.isArray(rows) ? rows : []).find((x) => {
      const c = x && typeof x === 'object' ? (x.city || (x.location && x.location.city)) : null;
      if (typeof c !== 'string' || !c.trim()) return false;
      const inPlace = _norm(c) === want || submarketNumeralIn(c, place);
      return _norm(inPlace ? String(place).trim() : cityCase(c)) === _norm(label);
    });
    const st = (r && typeof r.state === 'string' && r.state.trim() ? r.state.trim().toUpperCase() : '') || String(fallbackState || '');
    return /^[A-Z]{2}$/.test(st) && !/,\s*[A-Z]{2}$/.test(label) ? `${label}, ${st}` : label;
  });
}
const andList = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// Item 3. The count clause of the facilities fact. `n` is the count kept in the place (or matched), `returned` the
// rows the step handed back before any cut, `total` the backend's total (or null), `scopeTxt` " in Ashburn" /
// ' matching "Columbus"'. Never "on record" for a slice.
export function honestCountText({ n, returned, total, scopeTxt, rows, place, scoped, query = '', placeIsCity = false, market = '', state = '' }) {
  const label = n === 1 ? 'facility' : 'facilities';
  let head;
  if (scoped && returned > n && total != null && total > returned) {
    // A wider read (the metro query, or rows cut as outside the place): the total is the wider read's, never the place's.
    head = `${fmt(n)} of the ${fmt(returned)} rows shown sit${scopeTxt} (preview of ${fmt(total)} matching ${total === 1 ? 'row' : 'rows'}${query ? ` "${query}"` : ''})`;
  } else if (total != null && total > returned) {
    head = `${fmt(n)} of ${fmt(total)} matching ${total === 1 ? 'row' : 'rows'} shown (preview)${scopeTxt ? `,${scopeTxt.replace(/^ /, ' ')}` : ''}`;
  } else if (total != null && total === returned && !scoped) {
    head = `${fmt(n)} ${label}${scopeTxt} on record`;
  } else if (total != null && total === returned && scoped) {
    head = `${fmt(n)} of ${fmt(total)} matching ${total === 1 ? 'row' : 'rows'} sit${scopeTxt}`;
  } else {
    head = `${fmt(n)} ${label}${scopeTxt} in this read (the total matching was not served)`;
  }
  // P7: rows held to a free-text place that sit in other towns are said as those towns, of that place's metro.
  const others = !scoped && place ? otherRowPlaces(rows, place) : [];
  let where = '';
  if (others.length) {
    const metro = rowsMetro({ rows, place, placeIsCity, market });
    if (metro && rowPlacesStateOn()) {
      // Daily lead 2026-12-11 item 4: "the rows sit in Dallas, Irving and Richardson, Dallas metro" read the metro as a
      // place beside its own city. Each place is said with its row's state ("Dallas, TX / Richardson, TX"), and the
      // metro is named only when it is not one of those places. Kill: DCHUB_ROW_PLACE_STATE=0.
      const labels = withRowStates(others, rows, place, rowsState(rows, state));
      const named = others.some((o) => _norm(o) === _norm(metro));
      where = `; the rows sit in ${labels.some((l) => /, [A-Z]{2}$/.test(l)) ? labels.join(' / ') : andList(labels)}${named ? '' : ` (${metro} metro)`}`;
    } else if (metro) where = `; the rows sit in ${andList(others)}, ${metro} metro`;
    else {
      // No market resolved (a facility name or an address): the rows' own cities, never the asked text as a place.
      const cities = rowCities(rows);
      const st = rowsState(rows, state);
      if (cities.length) where = `; the rows sit in ${andList(cities)}${st ? `, ${st}` : ''}`;
    }
  }
  return head + where;
}

// The city a facility_search plan's search step was held to, "Ashburn, VA" (state when the step names one), or null:
// only when the plan is a facility search and its ran search_facilities step carries args.city.
export function facilitySearchPlace(plan) {
  try {
    if (!plan || plan.intent_class !== 'facility_search' || !Array.isArray(plan.executed)) return null;
    for (const e of plan.executed) {
      if (!e || e.tool !== 'search_facilities' || !/^(executed|gated_preview)$/.test(String(e.status || ''))) continue;
      const a = e.args && typeof e.args === 'object' ? e.args : {};
      const city = typeof a.city === 'string' ? a.city.trim() : '';
      if (!city) continue;
      const st = typeof a.state === 'string' && /^[A-Za-z]{2}$/.test(a.state.trim()) ? a.state.trim().toUpperCase() : '';
      return st ? `${city}, ${st}` : city;
    }
    return null;
  } catch (_e) { return null; }
}

// Item 2. The fact header SUMMARY segment for a facility_search plan: the facilities fact, cut at a word so the
// header stays under its cap. null when the plan's answer does not lead with a search_facilities fact.
export function facilityLeadSummary(plan, max = 170) {
  try {
    if (!plan || plan.intent_class !== 'facility_search') return null;
    const ia = plan.intent_answer && typeof plan.intent_answer === 'object' ? plan.intent_answer : null;
    if (!ia || ia.kind !== 'facility_search' || !Array.isArray(ia.facts) || !ia.facts.length) return null;
    const f = ia.facts[0];
    if (!f || f.tool !== 'search_facilities' || typeof f.text !== 'string' || !f.text.trim()) return null;
    // The header's own AS_OF carries the date: the fact's closing "(DC Hub, row as_of ...)" is left out, so a cut
    // never lands inside it (live 2026-11-25: "... (DC Hub, row..."). A long list is cut after a whole name.
    const t = f.text.replace(/\s*\(DC Hub[,;][^()]*\)\.?\s*$/, '').replace(/[\r\n|:]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const cm = cut.lastIndexOf(', ');
    const sp = cut.lastIndexOf(' ');
    const at = cm > 40 ? cm : (sp > 40 ? sp : cut.length);
    return `${cut.slice(0, at).replace(/[,;]$/, '')}...`;
  } catch (_e) { return null; }
}
