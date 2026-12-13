// plan-step-facts.mjs -- dated facts an execute_plan step already returned, as plain sentences for the answer lead.
//
// WHY. Grok's colocation head-to-head re-run (2026-11-17, server 2.12.59) found answers whose payload held the
// figure the question asked for while the lead said something thinner:
//   * "Fastest grid power in Texas" led with "DC Hub ran 2 lookups for ..." while its timeline step carried
//     ERCOT's own queue total (461.4 GW, as of 2026-10-31) and the 2026 firm-supply signal (16,796 MW);
//   * the Phoenix colocation-price answer named its drivers but showed none of the dated figures it had
//     (the AZ retail rate, the AZ incentive status);
//   * the Chicago 350 E Cermak answer never said the building is a key fiber endpoint or that the point is on-net.
//
// WHAT. One function per step tool, each reading only fields the step returned at the caller's depth (a withheld
// field stays out; nothing is looked up or estimated). Each fact is { text, as_of, tool }: text is one sentence
// that names its source and date. Pure; nothing here throws.

import { FACILITY_NAMES_HELD, facilityPreviewNamesHeld } from './facility-preview-names.mjs';
import { ttpBandOf, ttpText, verifiedMwText } from './market-one-reading.mjs';
import { queueDateWord } from './queue-data-words.mjs';
import { historyLine, historySummary } from './grid-history.mjs';
import { asOfIsReadTime } from './no-future-day.mjs';
import { isNameLookup, namedLookupFacts } from './named-project-facts.mjs';
import { facilityDisplayName, namedFirst, cityOnlyName, distinctBuildings } from './facility-names.mjs';
import { spokenDay, spokenTime, isMidnightUtc } from './cite-day.mjs';
import { demandFreshness, staleDemandSentence } from './demand-freshness.mjs';
import { queueCoverageLine, refinedQueueIsos, servingGridQueue, queueMwClause, mwRowsOf } from './state-queue-coverage.mjs';
import { queueFileDatesText } from './queue-file-dates.mjs';
import { disasterFacts, waterFact, climateFact } from './hazard-answer.mjs';
import { facilityLeadOn, honestCountText, totalAvailable } from './plan-facility-lead.mjs';
import { changesNamedFacts, namedRowsLeadOn } from './named-rows-lead.mjs';
import { scoreBand } from './paywall-contract.mjs';
import { lookupProjectName } from './project-names.mjs';
import { marketArgName } from './dcpi-market-match.mjs';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = spokenDay;   // the America/Phoenix day, so as_of is the day the line says (5.78, lib/cite-day.mjs)
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(n));
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

// A street address in a question: "350 E Cermak", "60 Hudson St", "111 8th Ave". Case-sensitive on the street
// word so sizes ("500 kW", "100 MW") never match.
const ADDRESS_RE = /\b(\d{2,5}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][a-z]+|\d{1,3}(?:st|nd|rd|th))(?:\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Pkwy|Parkway|Way|Pl|Place|Ln|Lane)\b\.?)?)/;
export function addressFromText(text) {
  const m = ADDRESS_RE.exec(String(text || '').slice(0, 2000));
  return m ? m[1].replace(/\.$/, '').trim() : null;
}
// "350 E Cermak Rd", "350 East Cermak Road" and "Digital Realty 350 E Cermak" name the same building: the street
// number and the street word both appear.
const DIRS = new Set(['n', 's', 'e', 'w', 'north', 'south', 'east', 'west']);
const SUFFIXES = new Set(['st', 'street', 'ave', 'avenue', 'rd', 'road', 'blvd', 'boulevard', 'dr', 'drive', 'pkwy', 'parkway', 'way', 'pl', 'place', 'ln', 'lane']);
function addressParts(a) {
  const w = String(a || '').toLowerCase().replace(/[.,]/g, ' ').split(/\s+/).filter(Boolean);
  if (w.length < 2 || !/^\d{2,5}$/.test(w[0])) return null;
  const street = w.slice(1).find((x) => !DIRS.has(x) && !SUFFIXES.has(x));
  return street ? { number: w[0], street } : null;
}
export function addressMatches(haystack, address) {
  const a = addressParts(address);
  if (!a) return false;
  // Any punctuation separates words: "Digital Realty CHI (350 E Cermak)" names 350 E Cermak (Grok 2026-11-18 Q-f).
  const h = ' ' + String(haystack || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  return h.includes(' ' + a.number + ' ') && h.includes(' ' + a.street + ' ');
}

/** The newest data date a step result names about itself, as the America/Phoenix day its line says, or null. Grok recheck
 *  2026-12-03 (5.78): cut at character 10, an evening stamp gave as_of 2026-12-04 beside text dated 2026-12-03. */
export function stepAsOf(p) {
  return spokenDay(stepAsOfRaw(p));
}

/** The same field stepAsOf reads, unsliced (its time and zone kept), for a line's spoken day; or null. */
export function stepAsOfRaw(p) {
  if (!isObj(p)) return null;
  const at = (v) => (day(v) ? v : null);
  return at(p.as_of) || at(p.data_as_of) || (isObj(p.provenance) && at(p.provenance.as_of))
    || (isObj(p.citation) && at(p.citation.as_of)) || null;
}

function timelineFacts(p, args, ctx = {}) {
  const out = [];
  const st = one(p.state || (args && args.state));
  const qc = isObj(p.queue_context) ? p.queue_context : null;
  const reported = qc && Array.isArray(qc.iso_reported) ? qc.iso_reported : [];
  const ir = reported.find((r) => isObj(r) && r.primary) || reported.find(isObj);
  if (ir && num(ir.gw) != null) {
    const d = day(ir.as_of);
    // _echo: the operator's own queue total; a plan that also read get_interconnection_queue says the GW once
    // (lib/cross-domain-answer.mjs mergeQueueEcho).
    out.push({ tool: 'get_power_availability_timeline', as_of: d, _echo: true, _iso: one(ir.iso), _gw: num(ir.gw), _requests: num(ir.requests),
      text: `${ir.iso ? `${ir.iso}'s` : 'The grid operator\'s'} own reported generation queue: ${fmt(num(ir.gw))} GW`
        + `${num(ir.requests) != null ? ` across ${fmt(num(ir.requests))} requests` : ''}`
        + ` (${ir.iso ? `${ir.iso} report` : 'operator report'}${d ? `, as of ${d}` : ''}).` });
  }
  const rows = Array.isArray(p.timeline) ? p.timeline : [];
  const firm = rows.find((r) => isObj(r) && num(r.cumulative_firm_signal_mw) != null);
  if (firm) {
    const vint = isObj(p.sources) && isObj(p.sources.planned_generators) ? day(p.sources.planned_generators.vintage) : null;
    out.push({ tool: 'get_power_availability_timeline', as_of: vint,
      text: `${st ? `${st} ` : ''}${firm.year ? `${firm.year} ` : ''}firm-supply signal: ${fmt(num(firm.cumulative_firm_signal_mw))} MW`
        + ` (EIA-860M${vint ? `, as of ${vint}` : ''}).` });
  }
  return out.length ? out : timelineContextFacts(p, args, ctx);
}

function energyFacts(p, args) {
  const st = one((isObj(p.filter) && p.filter.state) || (args && args.state) || (args && args.iso));
  const h = isObj(p.taste) && isObj(p.taste.headline) ? p.taste.headline : null;
  if (h && num(h.value) != null) {
    const d = day(h.as_of) || stepAsOf(p);
    return [{ tool: 'get_energy_prices', as_of: d,
      text: `${st ? `${st} ` : ''}${one(h.sector) || 'average'} retail electricity rate: ${h.value} ${one(h.unit) || 'cents/kWh'}`
        + `${h.window ? ` (${h.window} average` : ' ('}${h.window ? ', ' : ''}EIA${d ? `, as of ${d}` : ''}).` }];
  }
  for (const [k, label] of [['industrial_rate_kwh', 'industrial'], ['commercial_rate_kwh', 'commercial'], ['retail_rate_kwh', 'average retail']]) {
    const v = num(p[k]);
    if (v == null) continue;
    const d = stepAsOf(p);
    return [{ tool: 'get_energy_prices', as_of: d,
      text: `${st ? `${st} ` : ''}${label} electricity rate: ${v} ${v < 1 ? '$/kWh' : 'cents/kWh'} (EIA${d ? `, as of ${d}` : ''}).` }];
  }
  return [];
}

function taxFacts(p, args) {
  const rows = Array.isArray(p.data) ? p.data : [];
  const want = one(args && args.state).toUpperCase();
  const r = rows.find((x) => isObj(x) && (!want || String(x.abbr || x.state || '').toUpperCase() === want)) || null;
  if (!r) return [];
  const name = one(r.name) || want;
  const d = day(r.status_as_of) || day(r.last_verified);
  if (typeof r.status === 'string' && r.status) {
    return [{ tool: 'get_tax_incentives', as_of: d,
      text: `${name} data-center tax incentive: ${r.status.replace(/_/g, ' ')}${d ? ` (as of ${d})` : ''}.` }];
  }
  if (typeof r.has_incentive === 'boolean') {
    return [{ tool: 'get_tax_incentives', as_of: d,
      text: `${name} ${r.has_incentive ? 'has' : 'has no'} data-center sales-tax incentive on record${d ? ` (verified ${d})` : ''}.` }];
  }
  return [];
}

const leadCarrierWithheldOn = () => !/^(0|false|no|off)$/i.test(String(process.env.DCHUB_LEAD_CARRIER_WITHHELD || ''));

/** The fields a payload says were withheld: `_<f>_withheld: true`, provenance.withheld_fields, provenance.preview.withheld_fields. */
export function withheldFields(p) {
  const out = new Set();
  if (!isObj(p)) return out;
  for (const k of Object.keys(p)) { const m = /^_(.+)_withheld$/.exec(k); if (m && p[k] === true) out.add(m[1]); }
  const pv = isObj(p.provenance) ? p.provenance : null;
  for (const l of [pv && pv.withheld_fields, pv && isObj(pv.preview) && pv.preview.withheld_fields]) {
    if (Array.isArray(l)) for (const f of l) if (typeof f === 'string') out.add(f);
  }
  return out;
}
const withheldField = (p, f) => withheldFields(p).has(f);

function fiberReadinessFacts(p, args, ctx) {
  const where = (ctx && ctx.address) || (num(p.lat) != null ? `${p.lat}, ${p.lon}` : (pointOf(args) || 'the point read'));
  const onNet = p.on_net === true || /^on[\s-]?net$/i.test(one(p.near_net_bucket));
  const bucket = onNet ? 'on-net' : one(p.near_net_bucket);
  const km = num(p.nearest_carrier_km);
  if (!bucket && km == null) return [];
  const d = stepAsOf(p);
  // 5.77 (Grok 2026-12-03, still open 7): the carrier behind the distance is named when served, else said as withheld.
  const tc = Array.isArray(p.top_carriers) ? p.top_carriers[0] : null;
  const who = one(typeof tc === 'string' ? tc : tc && (tc.carrier || tc.name || tc.carrier_name));
  // Grok 2026-12-08 FIBER item 9: inside execute_plan the gate is stated in provenance.withheld_fields, not as
  // _top_carriers_withheld, so a keyless read said "carrier not named in this read" instead of why.
  // Grok 2026-12-09 recheck item 9: the Q-f, fb-a and fb-c leads read the step's full payload, which carries none of
  // the gate's marks; factsFromExecuted hands over the marks of the step's gated result (ctx._withheld) and its depth.
  // Kill: DCHUB_LEAD_CARRIER_WITHHELD=0.
  const held = withheldField(p, 'top_carriers')
    || (leadCarrierWithheldOn() && ctx && ((ctx._withheld instanceof Set && ctx._withheld.has('top_carriers'))
      || (ctx._preview === true && p.top_carriers === undefined)));
  const named = who ? ` (${who})` : held ? ', carrier name withheld at this access level'
    : p.top_carriers === undefined ? ', carrier not named in this read' : '';
  // 2026-12-02: PeeringDB lists no carrier here but FCC filings show fiber close by. "unknown" alone read as no fiber.
  if (p.carrier_data_coverage === 'none_listed_fiber_nearby' && num(p.fiber_coverage_km) != null) {
    return [{ tool: 'get_fiber_readiness', as_of: d,
      text: `Fiber at ${where}: FCC filings show fiber service ${p.fiber_coverage_km} km away; PeeringDB lists no carrier facility`
        + `${num(p.radius_km) != null ? ` within ${p.radius_km} km` : ' nearby'}, which does not mean no carrier serves the site${d ? ` (as of ${d})` : ''}.` }];
  }
  return [{ tool: 'get_fiber_readiness', as_of: d,
    text: `Fiber at ${where}: ${bucket || 'carrier read'}${km != null ? `, nearest carrier ${km} km${named}` : ''}`
      + ` (PeeringDB carrier presence + FCC fiber coverage${d ? `, as of ${d}` : ''}).` }];
}

function metroFiberFacts(p, args, ctx) {
  const addr = ctx && ctx.address;
  if (!addr) return [];
  const d = stepAsOf(p);
  const carriers = Array.isArray(p.carriers) ? p.carriers : [];
  const names = carriers.filter((c) => isObj(c) && Array.isArray(c.key_endpoints)
    && c.key_endpoints.some((e) => typeof e === 'string' && addressMatches(e, addr))).map((c) => one(c.carrier)).filter(Boolean);
  const summary = isObj(p.summary) ? p.summary : {};
  const hotel = (Array.isArray(summary.key_carrier_hotels) ? summary.key_carrier_hotels : [])
    .some((h) => typeof h === 'string' && addressMatches(h, addr));
  if (!names.length && !hotel) return [];
  const who = names.length ? names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '') : '';
  return [{ tool: 'get_metro_fiber', as_of: d,
    text: `${addr} is ${who ? `a key fiber endpoint for ${who}` : ''}${who && hotel ? ' and ' : ''}${hotel ? 'a key carrier hotel' : ''}`
      // The curated carrier profiles are a fixed baseline (no public source publishes them; backend
      // routes/fiber_provenance METRO_FIBER_BASELINE), so the date is said as one.
      // GDL 2026-11-30 item 9: the curation re-check (baseline.ownership_checked, mcp#1822 on fiber answers) is said here too.
      + ` in ${one(p.market) || 'the metro'}'s curated carrier profiles (DC Hub baseline${d ? ` as of ${d}` : ''}`
      + `${reChecked(p, d) ? ` (carrier ownership and build status re-checked ${reChecked(p, d)})` : ''}, not a live feed).` }];
}

// ---- 5.34 (Grok MCP-dominance evals 2026-11-17, gap 2): every step that returned a dated headline gets a line ----
// The lead said "DC Hub ran N lookups" on price (TX vs VA), fiber, changes, pipeline and timeline answers whose
// steps each carried a headline. These readers add the step kinds those answers ran; tasteFacts reads any step's
// taste.headline ({name, value, unit, window, as_of}, lib/free-decision-taste.mjs) when no reader below applies.

const MW_NOT_HELD = 'MW not held';
export { MW_NOT_HELD };
const rowsOf = (p, keys) => { for (const k of keys) if (Array.isArray(p[k])) return p[k]; return null; };
const placeOf = (args, p) => one((args && (marketArgName(args.market) || args.state || args.iso || args.query || args.location))
  || (isObj(p.scope) && (p.scope.market || p.scope.state)) || p.market || p.state || p.iso || '');
const humanName = (n) => one(String(n || '').replace(/_(pct|gw|mw|mwh|kwh|cents_kwh|usd|count)$/i, '').replace(/_/g, ' '));

// get_pipeline: the projects on record and their MW. A null capacity is said as "MW not held", never as 0 MW
// (gap 5: Ohio returned 2 rows with capacity null and the answer gave no figure and no reason).
// /api/v1/pipeline rows carry `capacity` and `project`, not capacity_mw and name: reading only capacity_mw said
// "MW not held" for the 600 MW Stargate Abilene row (Grok weekly brief 2026-11-18). A preview nulls capacity on
// every row; that is said as withheld, not as not held, and the count is the full list length, not the rows shown.
const PIPELINE_MW_WITHHELD = 'MW withheld at this access level';
export { PIPELINE_MW_WITHHELD };
const rowMw = (r) => (isObj(r) ? (num(r.capacity_mw) ?? num(r.capacity)) : null);
const pipelinePreview = (p) => p.preview_is_partial === true || p.trial_preview === true
  || (Array.isArray(p._locked_fields) && p._locked_fields.some((f) => /capacity/i.test(String(f))));
// The count line. The named rows are lib/named-rows-lead.mjs pipelineRowsFact, which the project and capacity answers
// lead with (Grok stay-ahead 2026-11-28 item 2); this reader keeps index 0 for the composers that read it.
/** Projects a get_pipeline read matched, or null. `count` is the page's rows: "announced in TX" read with limit 10 says count 10,
 *  total_count 25, and the answer said 10 on record (5.80). A completion or submarket filter cuts the rows after that total. */
export function pipelineMatched(p) {
  const c = num(p && p.count); const t = num(p && p.total_count);
  return t != null && !isObj(p.completion_filter) && !isObj(p.submarket_scope) && (c == null || t > c) ? t : c;
}
function pipelineFacts(p, args) {
  const rows = rowsOf(p, ['projects', 'data', 'results', 'pipeline']) || [];
  const total = num(p.total) ?? pipelineMatched(p) ?? num(p.total_count)
    ?? num(p._data_total_available) ?? num(p._pipeline_total_available) ?? num(p._projects_total_available);
  // 5.56 (Grok daily 2026-11-20, item 4): execute_plan slims a long step to its first rows and records the full row
  // count in truncation.rows_total. facts[] reads the slim step and paired_sides the full one, so a preview with no
  // total said "1 project shown" in one and "2" in the other. The row count is the full one either way.
  const rowsKey = ['projects', 'data', 'results', 'pipeline'].find((k) => Array.isArray(p[k]));
  const cutTotal = rowsKey && isObj(p.truncation) && isObj(p.truncation.rows_total) ? num(p.truncation.rows_total[rowsKey]) : null;
  const n = total != null ? total : (cutTotal != null && cutTotal > rows.length ? cutTotal : rows.length);
  if (!n) return [];
  const where = placeOf(args, p);
  // be#9030: rows marked confidence=reported are projects named in a linked article, MW as the article states
  // it. Two articles can describe one project, so their MW is never summed; they are counted apart.
  const cur = rows.filter((r) => !(isObj(r) && r.confidence === 'reported'));
  const cc = isObj(p.confidence_coverage) ? p.confidence_coverage : null;
  // The backend names these curated_count / reported_count so a preview nulls them; bare names are the first shape.
  const rep = (cc && (num(cc.reported_count) ?? num(cc.reported))) ?? (rows.length - cur.length);
  const curN = (cc && (num(cc.curated_count) ?? num(cc.curated))) ?? (rep ? cur.length : n);
  const mws = cur.map(rowMw).filter((x) => x != null);
  const sum = mws.reduce((a, b) => a + b, 0);
  const d = stepAsOf(p);
  // The line says the America/Phoenix day of the stamp (lib/cite-day.mjs); as_of keeps the machine day (Grok 2026-11-23:
  // "DC Hub pipeline, as of 2026-11-24" at 17:40 Phoenix).
  const sd = spokenDay(stepAsOfRaw(p));
  const first = rows.length && isObj(rows[0]) ? lookupProjectName(rows[0]) : '';
  const named = one(args && args.query) && first
    ? ` First match: ${first}${one(rows[0].status) ? ` (${one(rows[0].status)})` : ''}.` : '';
  const unsized = pipelinePreview(p) ? PIPELINE_MW_WITHHELD : MW_NOT_HELD;
  const cut = total == null && cutTotal != null && cutTotal > rows.length;
  const mwPart = !curN ? ''
    : cut ? '; MW per project is in the full step result (this copy keeps its first rows)'
    : mws.length
      ? `, ${fmt(Math.round(sum * 10) / 10)} MW across the ${mws.length === cur.length ? '' : `${mws.length} `}project${mws.length === 1 ? '' : 's'} that state a size`
        + (mws.length < cur.length ? `; ${unsized} for ${cur.length - mws.length}` : '')
      : `; ${unsized} for ${curN === 1 ? 'it' : 'them'}`;
  // Grok 2026-12-12 item 3: a preview that withholds its total, MW and sources does not split its rows by a linked
  // article the caller cannot open. One count, one withheld clause.
  const heldPreview = total == null && !cut && pipelinePreview(p) && !mws.length;
  const repPart = rep > 0
    ? `${curN ? '; ' : ', '}${curN ? `${fmt(rep)} ` : rep === 1 ? '' : 'all '}reported in ${rep === 1 ? 'a linked news article (MW as the article states it)' : 'linked news articles (each with its source; MW as the article states it, not summed)'}`
    : '';
  // 5.82 (Grok 2026-12-04): one total in every phrasing. "Pipeline projects in Midland-Odessa" said "0 curated projects on
  // record, 1 more reported" where the same question with two more places said "1 pipeline project". Curated and reported
  // are the split after the total, never the total.
  const count = rep > 0 ? curN + rep : n;
  // A preview that withholds every total leaves only the rows it shows: those are "shown in this preview", not the
  // projects on record (a keyless plan said "3 projects on record" in one line and "22" in another, 2026-11-19).
  const tally = total == null && pipelinePreview(p) ? 'shown in this preview (the full count is withheld)' : 'on record';
  // GDL 2026-11-27 (cd1): a date that is only the read time is said "read on" and labelled in as_of_basis.
  const readTime = asOfIsReadTime(p);
  return [{ tool: 'get_pipeline', as_of: d, ...(readTime ? { as_of_basis: 'read_time: the pipeline rows carry no date; this is when DC Hub read them' } : {}), entity: where,
    text: `${where ? `${where} ` : ''}data-center pipeline: ${fmt(count)} project${count === 1 ? '' : 's'} ${tally}`
      + `${heldPreview ? `; ${PIPELINE_MW_WITHHELD} for ${count === 1 ? 'it' : 'them'}`
        : `${rep > 0 && curN ? `: ${fmt(curN)} curated` : ''}${mwPart}${repPart}`} (DC Hub pipeline${sd ? `, ${readTime ? 'read on' : 'as of'} ${sd}` : ''}).${named}` }];
}

function reChecked(p, d) {
  const c = day(isObj(p.baseline) ? p.baseline.ownership_checked : null);
  return c && c !== d ? c : null;
}

// get_market_dcpi_rank: the market's verdict, as served.
function dcpiFacts(p, args) {
  const v = typeof p.verdict === 'string' ? p.verdict.trim().toUpperCase() : '';
  if (!/^(BUILD|CAUTION|AVOID)$/.test(v)) return [];
  const m0 = one(p.market_name || p.market || (args && args.market_slug) || p.market_slug).replace(/-/g, ' ');
  // GDL 2026-11-30 item 4: the backend serves market_name 'ASHBURN' for some markets; the line says "Ashburn".
  const m = m0 && m0 === m0.toUpperCase() && /[A-Z]{4,}/.test(m0) ? m0.toLowerCase() : m0;
  // The line says the America/Phoenix day (lib/cite-day.mjs): computed_at 00:31Z on 11-24 is 11-23 there (Grok 2026-11-23
  // read "ASHBURN DCPI verdict: AVOID (20) (DCPI, as of 2026-11-24)" under a 2026-11-23 headline). as_of is the same day (5.78).
  const sd = spokenDay(day(p.computed_at) ? p.computed_at : stepAsOfRaw(p));
  const ttp = num(p.time_to_power_months);
  return [{ tool: 'get_market_dcpi_rank', as_of: sd, entity: m,
    text: `${m ? m.replace(/\b[a-z]/g, (c) => c.toUpperCase()) + ' ' : ''}DCPI verdict: ${v}${num(p.composite_score) != null ? ` (${p.composite_score})` : ''}`
      + `${ttpText(ttp, ttpBandOf(p)) ? `, ${ttpText(ttp, ttpBandOf(p))}` : ''}`
      + `${sd ? ` (DCPI, as of ${sd})` : ''}.` }];
}

// analyze_site: the site-level verdict band the step returned (site_teaser.verdict on a preview, verdict in full).
export function siteVerdictOf(p) {
  if (!isObj(p)) return null;
  for (const v of [p.verdict, isObj(p.site_teaser) && p.site_teaser.verdict, isObj(p.preview_bands) && p.preview_bands.verdict]) {
    const t = typeof v === 'string' ? v.trim().toUpperCase() : '';
    if (/^(BUILD|CAUTION|AVOID)$/.test(t)) {
      const pw = isObj(p.site_teaser) && typeof p.site_teaser.power_infrastructure === 'string' ? p.site_teaser.power_infrastructure : null;
      return { verdict: t, power: pw };
    }
  }
  // Grok recheck 2026-12-03 (#546, NEW 3): the FULL report carries no band field, only overall_score, so a caller who got
  // more data was told "no BUILD/CAUTION/AVOID verdict was produced". Same banding as the preview (server.mjs _siteTeaser).
  if (p.success === false || p.ok === false || p.error) return null;
  const v = scoreBand(num(p.overall_score) ?? NaN);
  if (!v) return null;
  return { verdict: v, power: isObj(p.scores) ? scoreBand(num(p.scores.power_infrastructure) ?? NaN) : null };
}
function siteFacts(p, args) {
  const sv = siteVerdictOf(p);
  if (!sv) return [];
  const where = num(args && args.lat) != null ? `${args.lat}, ${args.lon}` : one(args && (args.address || args.location)) || 'the site';
  return [{ tool: 'analyze_site', as_of: stepAsOf(p), entity: where,
    text: `Site read at ${where} (analyze_site): ${sv.verdict}${sv.power ? `; power infrastructure ${sv.power}` : ''} (site-level band).` }];
}

// get_grid_data: the live reading, or nothing (an EU zone with no stored load and no shares is a null step).
export function gridReadingOf(p) {
  if (!isObj(p)) return null;
  const m = isObj(p.metrics) ? p.metrics : {};
  const val = (k) => (isObj(m[k]) ? num(m[k].value) : null);
  const out = {
    demand_mw: num(p.demand_mw) ?? val('demand_mw'),
    renewable_pct: num(p.renewable_pct) ?? val('renewable_pct') ?? num(p.renewable_share_pct),
    gas_pct: num(p.gas_pct) ?? val('gas_pct') ?? num(p.gas_share_pct),
    generation_total_mw: val('generation_total_mw'),
  };
  return Object.values(out).some((v) => v != null) ? out : null;
}
function gridDataFacts(p, args) {
  const r = gridReadingOf(p);
  if (!r) return [];
  const g = one(p.iso || (args && args.iso));
  const d = day(p.newest_at) || stepAsOf(p);
  const parts = [];
  // GDL 2026-11-26 item 1: a demand hour older than DEMAND_FRESH_HOURS is not a live reading (factsFromStep adds
  // the one stale sentence in its place).
  const fr = r.demand_mw != null ? demandFreshness(p) : null;
  if (r.demand_mw != null && !(fr && fr.stale)) parts.push(`demand ${fmt(Math.round(r.demand_mw))} MW`);
  if (r.gas_pct != null) parts.push(`gas ${r.gas_pct}% of generation`);
  if (r.renewable_pct != null) parts.push(`renewables ${r.renewable_pct}%`);
  if (!parts.length && r.generation_total_mw != null) parts.push(`generation ${fmt(Math.round(r.generation_total_mw))} MW`);
  let sd = spokenDay(day(p.newest_at) ? p.newest_at : stepAsOfRaw(p)) || d;   // the line's Phoenix day; as_of unchanged
  if (!parts.length) return [];
  // 2026-11-27: a fresh demand figure is dated by its OWN hour. When the backend serves the ISO's real-time load in
  // place of a stale EIA hour (demand_source), the step's as_of is still the oldest labelled figure (the EIA 24h
  // series), so the line read "demand 52,281 MW (grid operator feed, as of 2026-11-11)" for a reading minutes old.
  let asOf = d;
  if (fr && !fr.stale && parts[0].startsWith('demand ')) { asOf = day(fr.hour) || d; sd = fr.day || sd; }
  return [{ tool: 'get_grid_data', as_of: asOf, entity: g,
    text: `${g ? `${g} ` : ''}${fr && fr.stale ? '' : 'live '}grid reading: ${parts.join(', ')} (grid operator feed${sd ? `, as of ${sd}` : ''}).` }];
}

// get_changes: how much moved in the window (counts of the arrays the diff holds).
function changesFacts(p) {
  // Grok stay-ahead 2026-11-28 item 2: named, dated items first, then the window's totals (never a page length).
  if (namedRowsLeadOn()) {
    const named = changesNamedFacts(p, { asOf: day(p.generated_at) || stepAsOf(p) });
    if (named.length) return named;
  }
  const diff = isObj(p.diff) ? p.diff : (isObj(p.changes) ? p.changes : null);
  if (!diff) return [];
  const parts = Object.entries(diff).filter(([, v]) => Array.isArray(v) && v.length)
    .slice(0, 4).map(([k, v]) => `${v.length} ${humanName(k)}`);
  if (!parts.length) return [];
  const d = day(p.generated_at) || stepAsOf(p);
  return [{ tool: 'get_changes', as_of: d, entity: 'changes',
    text: `Since ${one(p.since) || 'the last pull'}: ${parts.join(', ')} (DC Hub change feed${d ? `, as of ${d}` : ''}).` }];
}

// Any step: taste.headline when it holds a value.
function tasteFacts(tool, p, args) {
  const h = isObj(p.taste) && isObj(p.taste.headline) ? p.taste.headline : null;
  if (!h || h.value == null || (typeof h.value !== 'number' && typeof h.value !== 'string') || h.value === '') return [];
  const ent = pointOf(args) || placeOf(args, p);
  const d = day(h.as_of) || stepAsOf(p);
  // A live-feed figure has no report date; lib/headline-preview.mjs (DCHUB_WALL_IDENTITY_V2) stamps when DC Hub
  // collected it, and the fact says "collected", never "as of". Absent the stamp, the line is unchanged.
  const col = !d ? day(h.collected_at) : null;
  const unit = one(h.unit);
  const val = typeof h.value === 'number' ? fmt(h.value) : one(h.value);
  const label = humanName(h.name) || tool.replace(/^get_/, '').replace(/_/g, ' ');
  // The line says the Phoenix clock and day (lib/cite-day.mjs): an hourly window "2026-11-24T02" (an EIA UTC hour) reads
  // "2026-11-23 19:00 MST", and as_of reads its Phoenix day. as_of / collected_at keep the machine day.
  const w = one(h.window);
  // A window that is a date stored as midnight UTC is said as that date (isMidnightUtc), never 17:00 the day before.
  const winT = w && !isMidnightUtc(w) ? spokenTime(w) : null;
  const win = w ? (winT || (isMidnightUtc(w) ? w.slice(0, 10) : w)) : '';
  // One line, one clock: when the window is a reading's hour, the line's day is that hour's Phoenix day.
  const sd = d ? ((winT && winT.slice(0, 10)) || spokenDay(day(h.as_of) ? h.as_of : stepAsOfRaw(p)) || d) : null;
  return [{ tool, as_of: d, entity: ent, ...(col ? { collected_at: col } : {}),
    text: `${ent ? `${ent} ` : ''}${label}: ${val}${unit && !/verdict/i.test(unit) ? (unit === '%' ? '%' : ` ${unit}`) : ''}`
      + `${win ? ` (${win}` : ' ('}${win ? ', ' : ''}DC Hub${sd ? `, as of ${sd}` : (col ? `, collected ${col}` : '')}).` }];
}

// ---- 5.37 (Grok dominance evals, gaps 4 and 6): a point read is about the POINT ----
// A step that ran at a lat/lon is labelled by that point, never by a state or market the response carried (a New York
// point read must not group, or print, as New Jersey because the nearest record sits across the river).
const pointOf = (args) => (args && num(args.lat) != null && num(args.lon) != null ? `${args.lat}, ${args.lon}` : '');

// get_infrastructure: counts inside the box around the point, by asset class. A null count is "not measured", never 0.
const INFRA_NAMES = { substations: 'substations', transmission_lines_eia: 'transmission line segments',
  gas_pipelines: 'gas pipeline segments', discovered_power_plants: 'power plants' };
function infrastructureFacts(p, args) {
  const c = isObj(p.counts) ? p.counts : null;
  if (!c) return [];
  const f = isObj(p.filter) ? p.filter : {};
  const where = pointOf(args) || (num(f.lat) != null ? `${f.lat}, ${f.lon}` : '');
  if (!where) return [];
  const r = num(f.radius_km) ?? num(args && args.radius_km);
  const have = [], unmeasured = [];
  for (const [k, label] of Object.entries(INFRA_NAMES)) {
    if (!(k in c)) continue;
    const n = num(c[k]);
    if (n == null) unmeasured.push(label); else have.push(`${fmt(n)} ${label}`);
  }
  if (!have.length) return [];
  const d = stepAsOf(p);
  // Grok LAND 2026-12-09 item 7: the L2 answer named no power plant. The nearest EIA-860 plants the read returns are
  // named with fuel and distance (MW only where it is served).
  const pp = isObj(p.nearest) && isObj(p.nearest.power_plants) && Array.isArray(p.nearest.power_plants.items)
    ? p.nearest.power_plants.items.filter((x) => isObj(x) && one(x.name)).slice(0, 3) : [];
  const plants = pp.length ? `; nearest EIA-860 plants: ${pp.map((x) => `${one(x.name)} (${[one(x.energy_source), num(x.capacity_mw) != null ? `${fmt(x.capacity_mw)} MW` : '', num(x.distance_km) != null ? `${x.distance_km} km` : ''].filter(Boolean).join(', ')})`).join('; ')}` : '';
  return [{ tool: 'get_infrastructure', as_of: d,
    text: `Within ${r != null ? `${fmt(r)} km` : 'the radius'} of ${where}: ${have.join(', ')}`
      + `${unmeasured.length ? `; ${unmeasured.join(', ')} not measured` : ''}${plants} (HIFLD/EIA asset counts, box search${d ? `, as of ${d}` : ''}).` }];
}

// get_subsea_cables near a point: the nearest landing point and its distance, and how many are in range.
function subseaFacts(p, args) {
  const pts = Array.isArray(p.landing_points) ? p.landing_points.filter(isObj) : null;
  if (!pts) return [];
  const q = isObj(p.query) ? p.query : {};
  const where = pointOf(args) || (num(q.lat) != null ? `${q.lat}, ${num(q.lng) ?? q.lon}` : 'the point');
  const r = num(q.radius_km) ?? num(args && args.radius_km);
  const d = stepAsOf(p);
  const src = ` (DC Hub subsea landing points${d ? `, as of ${d}` : ''}).`;
  if (!pts.length) return [{ tool: 'get_subsea_cables', as_of: d, text: `No subsea landing point within ${r != null ? `${fmt(r)} km` : 'the radius'} of ${where}${src}` }];
  const n = pts[0];
  const km = num(n.distance_km);
  const total = num(p.total_nearby) ?? pts.length;
  return [{ tool: 'get_subsea_cables', as_of: d,
    text: `Nearest subsea landing to ${where}: ${one(n.name) || 'a landing point'}${km != null ? `, ${km} km` : ''}; `
      + `${fmt(total)} landing point${total === 1 ? '' : 's'} within ${r != null ? `${fmt(r)} km` : 'the radius'}${src}` }];
}

// get_peering_intel at a point: PeeringDB counts (never the derived score), withheld counts left out.
function peeringFacts(p, args) {
  const c = isObj(p.connectivity) ? p.connectivity : p;
  const parts = [];
  const fac = num(c.facilities_nearby); if (fac != null) parts.push(`${fmt(fac)} facilities nearby`);
  const ix = num(c.total_ix_presence); if (ix != null) parts.push(`${fmt(ix)} IX presences`);
  const nets = num(c.total_networks); if (nets != null) parts.push(`${fmt(nets)} networks`);
  if (!parts.length) return [];
  const where = pointOf(args) || 'the point';
  const d = stepAsOf(p);
  return [{ tool: 'get_peering_intel', as_of: d, text: `Peering around ${where}: ${parts.join(', ')} (PeeringDB${d ? `, as of ${d}` : ''}).` }];
}

// ---- 5.40 (Grok energy + cross-domain round 2, 2026-11-17): power-side steps that returned figures no fact carried ----

// get_refined_queue: the requests matching the filters (a state slice when state= was set), dated by the ISO file.
// A request count, never MW: keyless rows withhold MW and a request is not built capacity.
// Grok LAND 2026-12-09 item 7: the L2 answer had the state slice of the queue and no county figure. A one-state read
// carries summary.requests_by_county (backend be: request counts for every caller, MW only at full access); the top
// three counties are said beside the state count. '' when the block is absent.
export function queueCountyClause(p) {
  const b = isObj(p) && isObj(p.summary) && isObj(p.summary.requests_by_county) ? p.summary.requests_by_county : null;
  const top = b && Array.isArray(b.top) ? b.top.filter((r) => isObj(r) && one(r.county) && num(r.requests) != null).slice(0, 3) : [];
  if (!top.length) return '';
  const n = num(b.counties);
  return `; most requests by county: ${top.map((r) => `${one(r.county)} County ${fmt(r.requests)}${num(r.mw) != null ? ` (${fmt(Math.round(r.mw))} MW)` : ''}`).join(', ')}`
    + `${n != null && n > top.length ? ` (of ${fmt(n)} counties)` : ''}`;
}
export function refinedQueueFacts(p) {
  const total = num(p.count_total_matching);
  if (total == null) return [];
  const fa = isObj(p.filters_applied) ? p.filters_applied : {};
  const st = typeof fa.state === 'string' && /^[A-Z]{2}$/.test(fa.state) ? fa.state : '';
  const iso = typeof fa.iso === 'string' ? fa.iso.toUpperCase() : '';
  const status = typeof fa.status === 'string' && fa.status ? fa.status.toLowerCase() : 'active';
  // The loaders drop withdrawn rows, so a withdrawn count of 0 is "not served", never a fact (Grok 2026-11-18 e7).
  if (status === 'withdrawn' && total === 0) return [];
  const fr = isObj(p.freshness_by_iso) ? Object.values(p.freshness_by_iso).filter(isObj) : [];
  const d = fr.map((f) => day(f.source_as_of)).filter(Boolean).sort()[0] || null;
  const when = queueDateWord(p);
  const fuel = isObj(p.summary) && isObj(p.summary.by_fuel_class) ? p.summary.by_fuel_class : null;
  // summary covers the rows the server reduced (200 of 1,761 for TX on 2026-11-19), not every match: its fuel split is
  // said only when it sums to the total (Grok 2026-11-18 item 7: "1,761 active requests (175 firm)" mixed the two).
  const fuelSum = fuel ? Object.values(fuel).reduce((a, v) => a + (num(v) || 0), 0) : 0;
  const firm = fuel && fuelSum === total ? num(fuel['firm/baseload-capable']) : null;
  const where = `${iso || 'US'} interconnection queue${st ? `, ${st} slice` : ''}`;
  // 2026-12-01 (QA Reno P2): when the ISO's rows come from publisher files of different dates (CAISO: Public Queue Report
  // 2026-11-30, Cluster 15 2026-07-16), name both instead of the oldest alone (lib/queue-file-dates.mjs). as_of unchanged.
  // Only when every row is from that one ISO: a multi-ISO slice keeps the generic oldest-date wording.
  const rowIsos = iso ? [iso] : refinedQueueIsos(p);
  const fileIso = rowIsos.length === 1 ? rowIsos[0] : null;
  const stIsos = isObj(p.source_staleness) && isObj(p.source_staleness.stale_isos) ? p.source_staleness.stale_isos : {};
  const files = fileIso && isObj(stIsos[fileIso]) ? queueFileDatesText(p, fileIso) : null;
  // A state off the US ISOs: a 0 is "no rows held", and rows from an ISO that does not serve the state's load are said
  // as rows from that ISO's file located in the state. An ISO filter names the rows' source itself.
  const cov = st && status === 'active' ? queueCoverageLine(st, total, iso ? [iso] : refinedQueueIsos(p)) : null;
  if (cov && cov.zero) {
    return [{ tool: 'get_refined_queue', as_of: d, entity: st, _slice: true, _status: status, _count: total, _coverage: 'none',
      text: `${cov.text} (not a count of ${st}'s queue).` }];
  }
  if (cov) {
    return [{ tool: 'get_refined_queue', as_of: d, entity: st, _slice: true, _status: status, _count: total, _coverage: 'foreign', _src: cov.src,
      text: `${fmt(total)} active generation request${total === 1 ? '' : 's'} ${cov.text}`
        + ` (${files ? `${files}; ` : d ? `${when} ${d}; ` : ''}a request count, not MW or headroom).` }];
  }
  return [{ tool: 'get_refined_queue', as_of: d, entity: [iso, st].filter(Boolean).join(' ') || null, _slice: !!st, _status: status, _count: total,
    text: `${where}: ${fmt(total)} ${status === 'all' ? '' : `${status} `}generation request${total === 1 ? '' : 's'}`
      + `${firm != null && status !== 'withdrawn' ? ` (${fmt(firm)} firm or baseload-capable)` : ''}`
      + `${st ? queueCountyClause(p) : ''}`
      + ` (${files || `${iso || 'ISO'} queue file${d ? `, ${when} ${d}` : ''}`}; a request count, not MW or headroom).` }];
}

// get_hosting_capacity: utility-published feeder hosting capacity near a point. The feeder table is distribution
// grain (single-digit MW per feeder), never a site's available load: said as not binding.
export function hostingFacts(p, args) {
  const tot = isObj(p.totals) ? p.totals : {};
  const n = num(tot.feeders);
  if (!n) return [];
  const head = typeof p.headline === 'string' ? p.headline : '';
  const best = num(tot.max_mw) ?? (() => { const m = head.match(/best\s+([\d.]+)\s*MW/i); return m ? Number(m[1]) : null; })();
  const utils = isObj(p.utilities) ? Object.keys(p.utilities).slice(0, 2).map((u) => u.replace(/\s*\((?:load|gen|bus headroom)\)\s*$/i, '')) : [];
  const ctype = isObj(p.capacity_by_type) && isObj(p.capacity_by_type.load) ? 'load-serving ' : '';
  const d = stepAsOf(p);
  const at = isObj(args) && args.place_label ? String(args.place_label) : '';
  return [{ tool: 'get_hosting_capacity', as_of: d,
    text: `Utility-published ${ctype}feeder hosting capacity${at ? ` near ${at}` : ''}: ${fmt(n)} feeders${best != null ? `, best ${fmt(best)} MW` : ''}`
      + `${utils.length ? ` (${utils.join(', ')})` : ''}; distribution grain, not binding: verify with the utility${d ? ` (as of ${d})` : ''}.`,
    _short: `utility feeder hosting capacity ${fmt(n)} feeders${best != null ? `, best ${fmt(best)} MW` : ''}${utils.length ? ` (${utils[0]}; not binding)` : ' (not binding)'}` }];
}

// get_retirement_headroom: filed generator retirements in the region (EIA-860M), each with its date. A filing, not a
// promise: the utility's current plan may keep the unit running.
export function retirementFacts(p) {
  const rows = Array.isArray(p.data) ? p.data.filter((r) => isObj(r) && isObj(r.generator)) : [];
  if (!rows.length) return [];
  const g = rows[0].generator;
  const meta = isObj(p.meta) ? p.meta : {};
  const base = typeof meta.baseline_age === 'string' ? meta.baseline_age : null;
  const fa = isObj(p.filters_applied) ? p.filters_applied : {};
  const region = Array.isArray(fa.region_iso) ? fa.region_iso.join('/') : (typeof fa.region_iso === 'string' ? fa.region_iso : '');
  const mw = num(g.capacity_mw);
  const n = num(p.count_returned) ?? rows.length;
  return [{ tool: 'get_retirement_headroom', as_of: null, ...(base ? { collected_at: base } : {}),
    text: `Filed retirements${region ? ` in ${region}` : ''}: ${fmt(n)} returned; first ${one(g.name)}${g.generator_id ? ` unit ${one(String(g.generator_id))}` : ''}`
      + ` (${one(g.fuel_category || 'generator')}${mw != null ? `, ${fmt(mw)} MW` : ''}${g.county ? `, ${one(g.county)} County` : ''}${g.state ? `, ${one(g.state)}` : ''})`
      + `${g.retirement_date ? ` filed to retire ${day(g.retirement_date) || one(g.retirement_date)}` : ''}`
      + ` (EIA-860M${base ? ` baseline ${base}` : ''}${isObj(meta.irp_divergence) ? '; the utility\'s current plan may keep it running longer' : ''}).` }];
}

// get_power_availability_timeline with the MW withheld: the dated queue context it still carries (active requests
// located in the state), said as derived, so a keyless timeline is not read as "no power figure".
function timelineContextFacts(p, args, ctx = {}) {
  const qc = isObj(p.queue_context) ? p.queue_context : null;
  let n = qc ? num(qc.active_projects) : null;
  if (n == null) return [];
  const st = one(p.state || (args && args.state));
  const d = day(qc.as_of);
  let isos = Array.isArray(qc.by_iso) ? qc.by_iso.filter(isObj).map((r) => one(r.iso)).filter(Boolean) : [];
  let mw = num(qc.active_mw);
  // QA 2026-11-24 (Charlotte, SERC / Duke): the state's rows are read for the market's own grid when the plan stamped it
  // (lib/state-queue-coverage.mjs stampServingGrid); none from it says so, never another ISO's count.
  const grid = qc.serving_grid || (ctx && ctx.serving_grid) || (args && args.serving_grid) || null;
  const sg = grid ? servingGridQueue(st, qc.by_iso, grid) : null;
  if (sg && sg.none) {
    return [{ tool: 'get_power_availability_timeline', as_of: d, _coverage: 'none', text: `${sg.text} (DC Hub derived from ISO queues; not a count of this market's queue).` }];
  }
  if (sg) {
    n = sg.n; mw = sg.mw; isos = sg.isos;
    return [{ tool: 'get_power_availability_timeline', as_of: d,
      text: `${st ? `${st}: ` : ''}${fmt(n)} active generation requests located in the state${queueMwClause(mw, n, sg.mwRows, fmt)}`
        + ` (${isos[0]} queue rows${sg.others.length ? `; ${sg.others.join(', ')} rows in ${st || 'the state'} left out` : ''})`
        + ` (DC Hub derived from ISO queues${d ? `, as of ${d}` : ''}; congestion context, not a time to power).` }];
  }
  // A state off the US ISOs (GA, AZ ...): never "0 requests" (DC Hub holds no rows), and rows from an ISO that does not
  // serve the state's load are named by their source file (2026-11-23 head-to-head: "GA: 0", "AZ ... (CAISO queue rows)").
  const cov = queueCoverageLine(st, n, isos);
  if (cov && cov.zero) {
    return [{ tool: 'get_power_availability_timeline', as_of: d, _coverage: 'none', text: `${cov.text} (DC Hub derived from ISO queues; not a count of ${st}'s queue).` }];
  }
  if (cov) {
    return [{ tool: 'get_power_availability_timeline', as_of: d,
      text: `${st}: ${fmt(n)} active generation requests ${cov.text}${queueMwClause(mw, n, mwRowsOf(qc), fmt)} (DC Hub derived from ISO queues${d ? `, as of ${d}` : ''}; congestion context, not a time to power).` }];
  }
  return [{ tool: 'get_power_availability_timeline', as_of: d,
    text: `${st ? `${st}: ` : ''}${fmt(n)} active generation requests located in the state${queueMwClause(mw, n, mwRowsOf(qc), fmt)}`
      + `${isos.length ? ` (${isos.join(', ')} queue rows)` : ''} (DC Hub derived from ISO queues${d ? `, as of ${d}` : ''}; congestion context, not a time to power).` }];
}

// get_gas_index: the state's Data Center Gas Index (DCGI) verdict and, when this caller can read it, the gas price.
export function gasIndexFacts(p, args) {
  const s = isObj(p.score) ? p.score : null;
  if (!s) return [];
  const st = one(s.state || p.state || (args && args.state));
  const d = day(s.data_as_of) || stepAsOf(p);
  const out = [];
  const price = num(s.gas_price);
  const win = Array.isArray(s.gas_price_window) && s.gas_price_window.length === 2 ? `${s.gas_price_window[0]} to ${s.gas_price_window[1]}` : '';
  if (price != null) {
    out.push({ tool: 'get_gas_index', as_of: d, entity: st || null, _gas_price: true,
      text: `${st ? `${st} ` : ''}natural-gas price: $${fmt(price)}/MMBtu (EIA${s.gas_price_sector ? ` ${one(s.gas_price_sector)}` : ''}${win ? `, trailing 12 months ${win}` : ''}${d ? `, as of ${d}` : ''}).` });
  } else if (s._gas_price_withheld) {
    out.push({ tool: 'get_gas_index', as_of: d, entity: st || null, _gas_price: true, _withheld: true,
      text: `${st ? `${st} ` : ''}natural-gas price: withheld at this access level${win ? ` (EIA trailing-12-month mean, ${win})` : ''}.` });
  }
  const v = typeof s.verdict === 'string' ? s.verdict.trim().toUpperCase() : '';
  if (v) {
    const bands = [s.gas_access_score_band ? `gas access ${one(s.gas_access_score_band)}` : '', s.gas_cost_score_band ? `gas cost ${one(s.gas_cost_score_band)}` : ''].filter(Boolean);
    out.push({ tool: 'get_gas_index', as_of: d, entity: st || null,
      text: `${st ? `${st} ` : ''}Data Center Gas Index (DCGI) verdict: ${v}${bands.length ? ` (${bands.join(', ')})` : ''}${d ? ` (as of ${d})` : ''}.` });
  }
  return out;
}

// 5.62 (Grok answer-quality note 2026-11-23, P4): search_facilities had no extractor, so a facility search's answer led
// with its grid pairing line and named no facility. The line counts the rows kept in the place the question named
// (submarket_scope.kept when the rows were cut to a town, else the search total), names the scope (Ashburn), never the
// metro query, and is dated by the newest row date (rows carry their own as_of; the step itself often names none).
// A row cut as outside the place is never listed; a row that could not be placed is marked so.
const FAC_ROW_KEYS = ['facilities', 'data', 'results'];
export function facilityRows(p) {
  if (!isObj(p)) return [];
  for (const k of FAC_ROW_KEYS) if (Array.isArray(p[k])) return p[k].filter(isObj);
  return [];
}
export function newestRowDate(rows) {
  let best = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isObj(r)) continue;
    const d = day(r.as_of) || day(r.updated_at) || day(r.last_updated) || day(r.last_verified) || day(r.verified_at);
    if (d && (!best || d > best)) best = d;
  }
  return best;
}
export function facilityCount(p) {
  const sc = isObj(p && p.submarket_scope) ? p.submarket_scope : null;
  if (sc && num(sc.kept) != null) return { n: num(sc.kept), place: one(sc.submarket), scoped: true, unverified: num(sc.unverified) || 0 };
  const rows = facilityRows(p);
  const n = num(p && p.total_matching) ?? num(p && p.total) ?? num(p && p.count) ?? num(p && p.total_count)
    ?? num(p && p._data_total_available) ?? (rows.length ? rows.length : null);
  return { n, place: '', scoped: false, unverified: 0 };
}
// get_market_intel: the market's data centers, as lib/cross-domain-answer.mjs marketIntelFact words them (the same text,
// so a composed answer's own fact and this one dedupe). 2026-11-29 (QA answer bench, `grounded`): the fact header's
// "Tracked 11,313 MW" (siting.mw.total_mw), which the wall's value-first line repeats, had no fact behind it: this tool
// had no extractor, and its taste fallback returns nothing. stats.total_power_mw first, else siting.mw.total_mw.
export function marketIntelFacts(p, args) {
  const st = isObj(p.stats) ? p.stats : {};
  const sm = isObj(p.siting) && isObj(p.siting.mw) ? p.siting.mw : null;
  const name = one((isObj(p.market) && p.market.name) || (args && args.market) || '');
  const asOf = spokenDay(stepAsOfRaw(p));   // the America/Phoenix day, in the line and in as_of (5.78)
  const n = num(st.facility_count);
  const fromStats = num(st.total_power_mw) != null;
  const mw = fromStats ? num(st.total_power_mw) : (sm ? num(sm.total_mw) : null);
  const rep = fromStats ? num(st.mw_reporting_count) : (sm ? num(sm.rows_reporting) : null);
  const parts = [];
  if (n != null) parts.push(`${fmt(n)} facilities tracked`);
  // 5.83: the MW said is the split /markets/<slug> leads with; the all-listings sum only when the read has no split.
  const vmw = verifiedMwText(p);
  if (vmw) parts.push(vmw);
  else if (mw != null) parts.push(`${fmt(mw)} MW across the ${rep != null ? `${fmt(rep)} ` : ''}that report capacity (a floor)`);
  if (!parts.length) return [];
  return [{ tool: 'get_market_intel', as_of: asOf, entity: name || null,
    text: `${name ? `${name}: ` : ''}${parts.join(', ')} (DC Hub market data${asOf ? `, as of ${asOf}` : ''}).` }];
}

// rank_markets most_capacity: the ranked metros by operational MW, one line (2026-11-29, QA answer bench x04: the lead
// names the metros it ranks, and every MW it says is here). args.state (dc_power_place's metro ask) holds the rows to
// that state, five at most. A caller who cannot read total_mw is not ranked by it (READ_ORDERED_TOOLS), so with no MW
// the line names the markets without calling them the largest. The registry carries no collection date (provenance
// as_of is null), so the line says the day it was served.
export function rankMarketsFacts(p, args) {
  const crit = one(p.criteria || (args && args.criteria));
  if (crit !== 'most_capacity') return [];
  const want = one(args && args.state).toUpperCase();
  const rows = (Array.isArray(p.results) ? p.results : [])
    .filter((r) => isObj(r) && one(r.city) && (!want || one(r.state).toUpperCase() === want)).slice(0, 5);
  if (!rows.length) return [];
  const states = [...new Set(rows.map((r) => one(r.state).toUpperCase()).filter(Boolean))];
  const where = want || (states.length === 1 ? states[0] : '');
  const served = day(p.served_on) || day(p.provenance && p.provenance.retrieved_at);
  const byMw = rows.some((r) => num(r.total_mw) != null);
  const list = rows.map((r) => `${one(r.city)}${num(r.total_mw) != null ? ` ${fmt(num(r.total_mw))} MW` : ''}`).join(', ');
  const src = `DC Hub facility registry${byMw ? ', operational MW' : ''}${served ? `, served ${served}` : ''}`;
  return [{ tool: 'rank_markets', as_of: null, ...(served ? { collected_at: served } : {}), entity: where || null, ...(byMw ? {} : { _mwWithheld: true, _names: list }),
    text: byMw ? `Most data-center capacity${where ? ` in ${where}` : ''}: ${list} (${src}).`
      : `Data-center markets${where ? ` in ${where}` : ''} in DC Hub's ranking: ${list}; capacity MW is withheld at this access level, so not ordered by MW (${src}).` }];
}

// get_grid_intelligence at full depth: the headroom figures, worded as lib/cross-domain-answer.mjs headroomFact words
// them (so the two dedupe), then the taste line. 2026-11-29 (QA answer bench c03 paid, `grounded`): the colocation-price
// lead said "PJM average time to power: 48.3 months (get_grid_intelligence)" while facts[] had no grid line: a paid
// read carries no taste headline, and this tool had no extractor. A preview (no headroom figure) keeps the taste line.
export function gridIntelFacts(p, args) {
  const iso = one(p.iso || (args && args.iso)).toUpperCase().replace(/^ISONE$/, 'ISO-NE');
  const d = day(p.as_of) || stepAsOf(p);
  const parts = [];
  const ttp = num(p.avg_time_to_power_months);
  if (ttp != null) parts.push(`average time to power ${fmt(ttp)} months`);
  const br = num(p.build_rate_pct);
  if (br != null) parts.push(`${fmt(br)}% of its scored markets rated BUILD`);
  const res = num(p.operating_reserve_mw);
  if (res != null) parts.push(`operating reserve ${fmt(Math.round(res))} MW`);
  if (!parts.length) return [];
  return [{ tool: 'get_grid_intelligence', as_of: d, entity: iso || null,
    text: `${iso ? `${iso} ` : ''}grid headroom: ${parts.join(', ')} (DC Hub grid intelligence${d ? `, as of ${d}` : ''}).` },
  ...tasteFacts('get_grid_intelligence', p, args || {})];
}

export function searchFacilitiesFacts(p, args) {
  const rows = facilityRows(p);
  const c = facilityCount(p);
  // The place is the town the rows were cut to, or the city / place label the step was held to. A free-text query
  // (a metro, an operator or a facility name) is said as what it is: rows matching it.
  const where = c.place || one((args && (args.city || args.place_label)) || '');
  const q = !where ? one((args && args.query) || '') : '';
  const place = where || q || one((args && args.state) || '');
  const scopeTxt = where ? ` in ${where}` : (q ? ` matching "${q}"` : (place ? ` in ${place}` : ''));
  const d = newestRowDate(rows) || stepAsOf(p);
  // DCHUB_PLAN_FACILITY_LEAD_V1 (off): a date read from the rows' update stamp (no row carries as_of) is said as
  // the newest row update, not as an as_of the rows do not state (live 2026-11-25: "row as_of 2026-05-23").
  const updatedOnly = facilityLeadOn() && !!newestRowDate(rows) && !rows.some((r) => day(r.as_of));
  // Grok 2026-12-08 FIBER item 6: rows of different dates are stamped as a range and the fact is dated by the oldest,
  // so a 2026-03-30 row is never hidden under a fresh "row as_of 2026-12-08".
  const asOfs = rows.map((r) => isObj(r) && day(r.as_of)).filter(Boolean).sort();
  const oldest = !updatedOnly && asOfs.length && asOfs[0] < d ? asOfs[0] : null;
  const dated = d ? (updatedOnly ? `DC Hub, newest row update ${d}` : oldest ? `DC Hub, rows as of ${oldest} to ${d}` : `DC Hub, row as_of ${d}`) : 'DC Hub; the rows carry no date';
  if (c.n == null) return [];
  if (c.n === 0) {
    return [{ tool: 'search_facilities', as_of: d, entity: place || null,
      text: `No facility row on record${scopeTxt} in this read (${dated}); that is not proof there is none.` }];
  }
  // A row whose name is only its city ("Flexential Atlanta, GA") names no facility; it is counted, not listed.
  // Owner 2026-12-06: a preview whose names are held (lib/facility-preview-names.mjs) is counted, never listed.
  const held = facilityPreviewNamesHeld(p);
  const shown = held ? [] : distinctBuildings(namedFirst(rows.filter((r) => r.submarket_match !== 'out' && !cityOnlyName(r)))).slice(0, 3);
  // facilityDisplayName already leads with the operator ("Vantage Ashburn II"); the operator is said once.
  const names = shown.map((r) => `${facilityDisplayName(r)}${r.submarket_match === 'unverified' ? ' [location not verified]' : ''}`)
    .filter((x) => x.trim());
  const unv = c.unverified ? `, ${fmt(c.unverified)} not placed by city or coordinates` : '';
  // DCHUB_PLAN_FACILITY_LEAD_V1 (off): a slice is said as N of M, "on record" only for the whole set, and rows held
  // to a free-text place that sit in other towns name those towns (lib/plan-facility-lead.mjs).
  const count = facilityLeadOn()
    ? honestCountText({ n: c.scoped ? c.n : rows.length, returned: c.scoped ? (num(p.submarket_scope.kept) || 0) + (num(p.submarket_scope.dropped_outside_submarket) || 0) : rows.length,
      total: totalAvailable(p), scopeTxt, rows, place: q || where, scoped: c.scoped, query: one((args && args.query) || ''),
      placeIsCity: !q && !!where, market: one((args && args.market) || ''), state: one((args && args.state) || '') })
    : `${fmt(c.n)} ${c.n === 1 ? 'facility' : 'facilities'}${scopeTxt} on record`;
  // 2026-12-01 (head-to-head QA, fix 1): an operator filed under several names says whose sites these are and which
  // names they are filed under (lib/operator-alias.mjs), so "Centersquare Denver (DEN1)" reads as a Csquare site.
  const og = p && typeof p === 'object' && p.operator_group && typeof p.operator_group.display === 'string' ? p.operator_group : null;
  const filedAs = og && og.rows_filed_as && typeof og.rows_filed_as === 'object' ? Object.keys(og.rows_filed_as) : [];
  const ogLead = og ? `${og.display} sites${filedAs.length ? ` (one operator; these rows are filed under ${filedAs.join(', ')})` : ''}: ` : '';
  // Grok LAND 2026-12-09 NEW 2: a MW floor keeps only rows with a published MW (backend be: mw_unpublished_excluded
  // counts the place's rows it dropped for having none), and the lead named fewer rows than it said were shown. The
  // line says how many rows were left out for no published MW, and how many shown rows it does not name.
  const noMw = num(p && p.mw_unpublished_excluded);
  const shownN = c.scoped ? c.n : rows.length;
  const unnamed = names.length && shownN > names.length ? shownN - names.length : 0;
  const noMwTxt = noMw ? `; ${fmt(noMw)} more matching ${noMw === 1 ? 'row has' : 'rows have'} no published MW, so the MW floor left ${noMw === 1 ? 'it' : 'them'} out` : '';
  return [{ tool: 'search_facilities', as_of: oldest || d, entity: place || null, _rows: shown.length,
    _count: count.split(';')[0], ...(noMw ? { _noMw: noMw } : {}),
    text: `${ogLead}${count}${unv}`
      + `${names.length ? `, e.g. ${names.join(', ')}${unnamed ? ` (${fmt(unnamed)} more not named here)` : ''}` : held ? `; ${FACILITY_NAMES_HELD}` : ''}${noMwTxt} (${dated}).` }];
}

const BY_TOOL = {
  search_facilities: searchFacilitiesFacts,
  rank_markets: rankMarketsFacts,
  get_refined_queue: refinedQueueFacts,
  get_hosting_capacity: hostingFacts,
  get_retirement_headroom: retirementFacts,
  get_gas_index: gasIndexFacts,
  get_infrastructure: infrastructureFacts,
  get_subsea_cables: subseaFacts,
  get_peering_intel: peeringFacts,
  get_power_availability_timeline: timelineFacts,
  get_energy_prices: energyFacts,
  get_tax_incentives: taxFacts,
  get_fiber_readiness: fiberReadinessFacts,
  get_metro_fiber: metroFiberFacts,
  get_pipeline: pipelineFacts,
  get_market_dcpi_rank: dcpiFacts,
  get_market_intel: marketIntelFacts,
  get_grid_intelligence: gridIntelFacts,
  analyze_site: siteFacts,
  get_grid_data: gridDataFacts,
  get_changes: changesFacts,
  // Item 6l (Grok stay-ahead 2026-11-28): one dated, sourced figure per hazard step (lib/hazard-answer.mjs).
  get_disaster_risk: (p) => disasterFacts(p),
  get_water_risk: (p) => { const f = waterFact(p); return f ? [f] : []; },
  get_climate_intel: (p) => { const f = climateFact(p); return f ? [f] : []; },
};

/** Facts from one step result ({tool, args, p}); ctx: { address }. Each fact carries `entity` (the place it is about). */
// GDL 2026-11-26 item 1: a get_grid_data step whose demand hour is stale says so in one sentence, and no demand
// line of it survives to be read as current (the preview taste headline "ERCOT demand: 54,223 MW (2026-11-10 ...)").
// The stale fact leads with the sentence and is marked _stale_demand so a composer can file it as not_established.
function gateStaleDemand(out, p, args, tool = 'get_grid_data') {
  const fr = demandFreshness(p);
  if (!fr || !fr.stale) return out;
  const iso = one(p.iso || p.region || args.iso).toUpperCase();
  const kept = out.filter((x) => !/\bdemand\b/i.test(String(x && x.text || '')));
  // No demand figure was served (withheld at this access level): the caller's withheld line stands.
  if (kept.length === out.length && !(gridReadingOf(p) || {}).demand_mw) return out;
  const stale = { tool, as_of: fr.day, entity: iso || null, _stale_demand: true, text: staleDemandSentence(iso, fr) };
  // A grid read's other figures (time to power, reserve) keep the lead; its demand note follows them.
  return tool === 'get_grid_intelligence' ? [...kept, stale] : [stale, ...kept];
}

export function factsFromStep(tool, p, args, ctx = {}) {
  try {
    if (!isObj(p)) return [];
    // A name lookup (get_pipeline / search_facilities name=) answers one named project: its own line.
    if ((tool === 'get_pipeline' || tool === 'search_facilities') && isNameLookup(p)) return namedLookupFacts(tool, p);
    // Grok stay-ahead 2026-11-28 item 9: a get_grid_data history read (lib/grid-history.mjs) is one dated series line.
    if (tool === 'get_grid_data' && p._entity === 'grid_history') {
      const t = historyLine(p) || historySummary(p);   // a preview's taste carries no rows (December plan, reach)
      return t ? [{ tool, entity: p.region || p.respondent || null, as_of: p.as_of ? String(p.as_of).slice(0, 10) : null,
        text: t, series_id: p.series_id || null }] : [];
    }
    const f = BY_TOOL[tool];
    let out = f ? f(p, args || {}, ctx || {}) : [];
    if (!out.length) out = tasteFacts(tool, p, args || {});
    // LAND 2026-12-02 item 6: one rule for a demand reading in every plan; get_grid_intelligence's line had no age check.
    // Kill: DCHUB_GRID_INTEL_DEMAND_AGE=0.
    if (tool === 'get_grid_data' || (tool === 'get_grid_intelligence' && !/^(0|false|no|off)$/i.test(String(process.env.DCHUB_GRID_INTEL_DEMAND_AGE || '')))) out = gateStaleDemand(out, p, args || {}, tool);
    const ent = pointOf(args || {}) || placeOf(args || {}, p);
    return out.map((x) => ({ ...x, entity: x.entity != null ? x.entity : ent }));
  } catch (_e) { return []; }
}

function parsed(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}

/** A fact without its internal `_` marks (composers read them; facts[] never carries them). */
export function publicFact(f) {
  const o = {};
  for (const k of Object.keys(f || {})) if (!k.startsWith('_')) o[k] = f[k];
  return o;
}

/** Facts from every step that ran, in step order. executed: execute_plan's executed[]; fullByEntry optional. */
export function factsFromExecuted(executed, fullByEntry, ctx = {}) {
  const out = [];
  try {
    for (const e of Array.isArray(executed) ? executed : []) {
      if (!e || !(e.status === 'executed' || e.status === 'gated_preview')) continue;
      const p = parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
      if (!p) continue;
      // The gated result's withheld marks and the step's depth reach the fact even when it reads the full payload.
      const gated = parsed(e.result);
      const sctx = { ...ctx, _withheld: gated && gated !== p ? withheldFields(gated) : new Set(),
        _preview: e.depth === 'preview' || e.status === 'gated_preview' || e.completeness === 'partial_preview' };
      for (const f of factsFromStep(e.tool, p, e.args, sctx)) if (!out.some((x) => x.text === f.text)) out.push(publicFact(f));
    }
  } catch (_e) { /* a fact is optional */ }
  return out;
}

/** The plain caveat for state-grain supply facts. */
export function stateGrainCaveat(state) {
  return `${state ? `${state}-wide` : 'State-wide'} supply signals, not a time to power for a specific load.`;
}
