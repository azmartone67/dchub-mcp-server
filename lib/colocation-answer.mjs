// colocation-answer.mjs — the first answer of a colocation or pricing_out_of_scope plan (planner 5.32).
//
// Brain note 2026-11-16, item f: "Colocation options in Northern Virginia (Ashburn) for about 500 kW" answered
// "Culpeper: AVOID · Aldie: AVOID · Chester: AVOID", the site-selection canvas's candidates, and never scored
// the market asked about. A colocation answer now leads with the asked market's DCPI verdict, then facility
// presence and the metro's power; any market another step ranked is listed under nearby_alternatives and never
// leads. A price ask leads with the plain statement that DC Hub does not publish colocation pricing.
//
// The shape matches buildIntentAnswer's (kind, headline, verdict, evidence, not_established, source) so the
// DCPI lead (_planDcpiLead) and the compact first answer read it unchanged. Pure; never throws.

import { FACILITY_NAMES_HELD, facilityHeldCount, facilityPreviewNamesHeld, previewTotal } from './facility-preview-names.mjs';
import { sourceLine, dataAsOfDay } from './source-line.mjs';
import { COLO_PRICING_NOTE, COLO_FASTEST_RE } from './colocation-plan.mjs';
import { factsFromExecuted, addressMatches } from './plan-step-facts.mjs';
import { lmpFact, wholesaleContextFacts, noLmpNote } from './energy-answers.mjs';
import { wholesaleAsked } from './cross-domain-answer.mjs';
import { coloSupplyLine } from './pipeline-status.mjs';
const isObjRow = (r) => !!r && typeof r === 'object' && !Array.isArray(r);
import { facilityDisplayName, namedFirst, shortProvider, cityOnlyName, distinctBuildings } from './facility-names.mjs';
import { phoenixToday, spokenDay } from './cite-day.mjs';
import { leasableRows, distinctOperators } from './self-build.mjs';
import { marketProvidersLine } from './market-providers.mjs';

// Item 6k: a colocation ask about what is open now. "available" alone, "availability", "right now", "open space".
const AVAILABILITY_RE = /\b(?:available|availability|right now|currently open|open (?:space|capacity|cabinets?|racks?)|vacan(?:t|cy))\b/i;
// "what is the local power cost", "electricity rates there", "price of power": the rate itself is asked.
const POWER_PRICE_RE = /\b(?:power|electric(?:al|ity)?|energy|utility)\s+(?:costs?|pric(?:es?|ing)|rates?|tariffs?)\b|\b(?:costs?|prices?|rates?)\s+(?:of|for)\s+(?:the\s+)?(?:local\s+)?(?:power|electricity|energy)\b/i;
export const powerPriceAsked = (intent) => POWER_PRICE_RE.test(String(intent || ''));
/**
 * A retail rate fact with `lead`, its sentence in cents/kWh. A keyless read says "10.03 cents/kWh"; a full read says
 * "0.0789 $/kWh", which this answer did not recognise, so every keyed caller lost the rate. The fact keeps both units
 * (same reading), so the step's own $/kWh fact is not a second figure in facts[].
 */
function rateInCents(f) {
  if (!f) return null;
  const text = String(f.text).replace(/\.$/, '');
  const m = /(\d*\.?\d+) \$\/kWh/.exec(text);
  if (!m) return { ...f, lead: text };
  const cents = `${Number((Number(m[1]) * 100).toFixed(2))} cents/kWh`;
  return { ...f, text: `${text.replace(m[0], `${cents}, ${m[0]}`)}.`, lead: text.replace(m[0], cents) };
}
export const availabilityAsked = (intent) => AVAILABILITY_RE.test(String(intent || ''));
// 5.89: a question that asks WHO provides colocation (providers, operators, companies), not how many facilities.
const PROVIDERS_RE = /\b(?:providers?|operators?|companies|vendors?)\b|\bwho\s+(?:are|is|has|have|offers?|operates?|runs?|provides?)\b/i;
export const providersAsked = (intent) => PROVIDERS_RE.test(String(intent || ''));
const coloProviders = (presence) => distinctOperators(presence.flatMap((pr) => pr.rows || []), shortProvider).slice(0, 6);
export const NO_AVAILABILITY_FEED = 'DC Hub has no live availability feed: these are facilities on record, not space confirmed open today.';
const VERDICTS = new Set(['BUILD', 'CAUTION', 'AVOID']);

// ── December plan (Grok's six, 2026-12-01) ───────────────────────────────────
// Live 2026-12-01: "I need about 500 kW of colocation in Ashburn. Which facilities fit?" led with "DCPI for Northern
// Virginia: AVOID, composite 20.1/100" and only then named preview rows dated 2026-03-30. A sized, available-now or
// price ask about one metro now leads with the facility rows (name, operator, status, MW when published, as_of, link,
// and a fit-or-gap line per row), then the DCPI verdict. A row date older than STALE_ROW_DAYS is said in the lead.
// The row refresh itself is backend work; this only says the age.
export const FACILITY_PAGE = 'https://dchub.cloud/facilities/';
export const STALE_ROW_DAYS = 90;
export const CAPACITY_ASK_LINE = 'Space offered for sale or lease is a separate question: ask it with source_capacity or browse https://dchub.cloud/listings.';
/** Capacity Source's own answer when the plan read it (LAND 2026-12-02 item 5): how many listings match; null when it was not read or failed. */
export function capacityReadLine(steps, today) {
  const s = (Array.isArray(steps) ? steps : []).find((x) => x && x.tool === 'source_capacity');
  const p = s && s.p;
  if (!isObjRow(p) || p.ok === false || p.error) return null;
  const items = Array.isArray(p.items) ? p.items : Array.isArray(p.listings) ? p.listings : null;
  if (!items) return null;
  const n = Math.max(items.length, num(p.total) || 0);
  if (n > 0) return `Capacity Source: ${n} live listing${n === 1 ? ' matches' : 's match'} this request (checked ${day(p.as_of) || today}); the source_capacity step has ${n === 1 ? 'it' : 'them'}.`;
  return `Capacity Source: no live listing matches this request (checked ${day(p.as_of) || today}).`;
}
export const THIRD_PARTY_PRICE_LINE = 'Third-party colocation price indices and provider quotes exist; DC Hub does not reproduce them.';
export const QUEUE_NOT_LOAD = 'The generation interconnection queue is generators asking to connect, not data-center load.';
export const fastestPowerAsked = (intent) => COLO_FASTEST_RE.test(String(intent || ''));
/** Whole days from day `a` to day `b` (YYYY-MM-DD), or null. */
export function daysBetween(a, b) {
  const x = Date.parse(String(a || '').slice(0, 10) + 'T00:00:00Z'), y = Date.parse(String(b || '').slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(x) && Number.isFinite(y) ? Math.round((y - x) / 86400000) : null;
}
/** The newest day in `days` when it is older than `max` days on `today`, else null (fresh, or no date). */
export function staleNewest(days, today, max = STALE_ROW_DAYS) {
  const ds = (Array.isArray(days) ? days : []).filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)).map((d) => d.slice(0, 10)).sort();
  if (!ds.length) return null;
  const newest = ds[ds.length - 1];
  const age = daysBetween(newest, today);
  return age != null && age > max ? newest : null;
}
const NOT_BUILT_RE = /plan|construct|announc|propos|permit|cancel|land\s*bank/i;
const rowMw = (r) => num(r && r.power_mw) ?? num(r && r.power_capacity_mw) ?? num(r && r.capacity_mw) ?? num(r && r.it_load_mw);
const fmtMw = (v) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : String(+v.toFixed(1)));
/**
 * The facility rows of one search, as a table: [{ name, operator, city?, status?, mw?, as_of?, slug?, url?, fit? }]. With a size
 * asked, each row says whether it fits (published MW at or above the size), falls short, or could not be checked. When
 * the size filter was not applied at this access level, rows that publish MW rank first, largest first (a proxy).
 * With a size, sites not built yet rank after the built ones.
 * Pure; never throws.
 */
// "Ashburn, VA" from a row's city and state; the city alone when no state; null when no city.
const rowCity = (r) => {
  const c = typeof (r && r.city) === 'string' ? r.city.trim() : '';
  if (!c) return null;
  const st = typeof r.state === 'string' ? r.state.trim() : '';
  return st && !c.toLowerCase().endsWith(`, ${st.toLowerCase()}`) ? `${c}, ${st}` : c;
};
export function facilityRowsTable(rows, { kw = null, notApplied = false, cap = 5, city = null } = {}) {
  try {
    let list = (Array.isArray(rows) ? rows : []).filter((r) => isObjRow(r) && (r.name || r.slug));
    // QA 2026-12-01: "Shortlist colocation facilities in Dallas for 500 kW" led with Carrollton and Plano rows. Named
    // rows in the searched city come first (stable); city-only names keep their place after named rows (namedFirst).
    const c = String(city || '').trim().toLowerCase();
    // 2026-12-04: "Who can do 500 kW in Ashburn?" led with a planned 15 MW site and two under construction, ahead of
    // operating ones. A sized ask is a tenant who needs space: a site not built yet ranks after the rest of its city.
    const unbuilt = (r) => (kw > 0 && NOT_BUILT_RE.test(String(r.status || '')) ? 1 : 0);
    list = list.map((r, i) => ({ r, i })).sort((a, b) => unbuilt(a.r) - unbuilt(b.r) || a.i - b.i).map((x) => x.r);
    if (c) {
      const cityOnly = (r) => cityOnlyName(r);
      list = list.map((r, i) => ({ r, i, k: cityOnly(r) ? 2 : String(r.city || '').trim().toLowerCase() === c ? 0 : 1 }))
        .sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
    }
    if (notApplied) {
      list = list.map((r, i) => ({ r, i, mw: rowMw(r) }))
        .sort((a, b) => unbuilt(a.r) - unbuilt(b.r) || (a.mw == null) - (b.mw == null) || (b.mw ?? 0) - (a.mw ?? 0) || a.i - b.i).map((x) => x.r);
    }
    return list.slice(0, cap).map((r) => {
      const mw = rowMw(r);
      const pv = shortProvider(r.provider || r.operator || '');
      const out = { name: facilityDisplayName(r) || String(r.name || r.slug), ...(pv ? { operator: pv } : {}) };
      // Grok 2026-12-08 (mcp!115 recheck): keyless preview rows had name and operator but no city or slug, so an agent
      // could not place a row or call get_facility on it. Both are on the search row at every access level.
      const where = rowCity(r);
      if (where) out.city = where;
      if (typeof r.status === 'string' && r.status.trim()) out.status = r.status.trim();
      if (mw != null) out.mw = mw;
      if (day(r.as_of)) out.as_of = day(r.as_of);
      if (typeof r.slug === 'string' && /^[a-z0-9][a-z0-9-]*$/i.test(r.slug)) { out.slug = r.slug; out.url = FACILITY_PAGE + r.slug; }
      if (kw > 0) {
        out.fit = mw == null
          ? (notApplied ? 'size not checked: no MW at this access level' : 'size not checked: no MW published')
          : mw * 1000 >= kw ? `fits: ${fmtMw(mw)} MW published, at or above ${kw} kW (a building total, not space confirmed open)`
            : `gap: ${fmtMw(mw)} MW published, below the ${kw} kW asked`;
      }
      return out;
    });
  } catch (_e) { return []; }
}
const rowShort = (x, withDate = false) => {
  const extra = [x.status, x.mw != null ? `${fmtMw(x.mw)} MW published${x.fit ? `, ${x.fit.split(':')[0]}` : ''}` : null,
    withDate && x.as_of ? `record as of ${x.as_of}` : null].filter(Boolean);
  return `${x.name}${extra.length ? ` (${extra.join(', ')})` : ''}`;
};
const fitRank = (x) => (/^fits:/.test(x.fit || '') ? 0 : /^gap:/.test(x.fit || '') ? 2 : 1);
/** The rows a lead names, with the newest-read one first when the first is stale and that one fits no worse. Pure. */
export function freshRowLeads(rows, today) {
  if (!rows.length || isFresh(rows[0].as_of, today)) return rows;
  const pick = rows.filter((x) => isFresh(x.as_of, today) && fitRank(x) <= fitRank(rows[0]))
    .sort((a, b) => String(b.as_of).localeCompare(String(a.as_of)))[0];
  return pick ? [pick, ...rows.filter((x) => x !== pick)] : rows;
}
const isFresh = (d, today) => { const n = d ? daysBetween(d, today) : null; return n != null && n <= STALE_ROW_DAYS; };
/**
 * Grok 2026-12-11 item 3: the rows the size filter left out, for a lead whose named rows are all over 90 days old:
 * facilities read within STALE_ROW_DAYS whose MW is null on the record. A withheld MW is not "not published", so a row
 * with any *_withheld key for it is left out, as are sites not built yet. Null when there is none. Pure.
 */
export function freshRowsLine(rows, named, today, max = 3) {
  const seen = new Set((Array.isArray(named) ? named : []).map((n) => String(n).toLowerCase()));
  const out = [];
  for (const r of namedFirst((Array.isArray(rows) ? rows : []).filter((x) => isObjRow(x) && (x.name || x.slug)))) {
    if (!('power_mw' in r) || rowMw(r) != null || Object.keys(r).some((k) => /(?:mw|power|capacity).*_withheld$/i.test(k))) continue;
    if (cityOnlyName(r) || NOT_BUILT_RE.test(String(r.status || '')) || !isFresh(day(r.as_of), today)) continue;
    const name = facilityDisplayName(r) || String(r.name || r.slug);
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, as_of: day(r.as_of) });
    if (out.length >= max) break;
  }
  if (!out.length) return null;
  const same = new Set(out.map((x) => x.as_of)).size === 1;
  return `Read more recently, MW not published: ${out.map((x) => (same ? x.name : `${x.name} (record as of ${x.as_of})`)).join('; ')}`
    + (same ? ` (record${out.length > 1 ? 's' : ''} as of ${out[0].as_of})` : '');
}
// A markdown table of facility rows, for the two-facility compare (hosts render it; agents can copy it).
export function rowsTableMd(rows) {
  const cell = (v) => String(v == null || v === '' ? '-' : v).replace(/\|/g, '/');
  // LAND 2026-12-02 item 1: no Link column. The one-link rule rewrites every URL after the first, so the second row's
  // cell read 'the "For your human" link in this response'. Each row keeps its url in facility_rows.
  const head = '| Facility | Operator | Status | MW (published) | Record as of |\n|---|---|---|---|---|';
  return [head, ...rows.map((x) => `| ${cell(x.name)} | ${cell(x.operator)} | ${cell(x.status)} | ${x.mw != null ? fmtMw(x.mw) : 'not published here'} | ${cell(x.as_of)} |`)].join('\n');
}
// Time to power one grid step states: avg_time_to_power_months (keyed), else the ISO-level fact a preview still carries.
function ttpOf(s) {
  const p = s && s.p;
  if (!p) return null;
  const v = num(p.avg_time_to_power_months);
  if (v != null) return { months: v, as_of: dataAsOfDay(p) || day(p.as_of), basis: 'average' };
  const facts = Array.isArray(p.answer && p.answer.facts) ? p.answer.facts : [];
  const f = facts.find((x) => x && /time_to_power_months$/.test(String(x.name || '')) && num(x.value) != null);
  return f ? { months: f.value, as_of: day(f.as_of) || day(p.as_of), basis: 'typical, ISO-level, filings-derived' } : null;
}
const reserveOf = (p) => num(p && p.reserve_margin_pct);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// Grok h2h 2026-12-08 item 6: a facility record with no PeeringDB carrier link says fiber_carrier_count 0 and
// "connectivity not yet linked". That is unknown, never "0 fiber carriers on record". Only a positive count is said.
const carrierCount = (v) => { const n = num(v); return n != null && n > 0 ? n : null; };
const CARRIERS_UNLINKED = 'fiber carriers not yet linked on the DC Hub record (unknown, not zero)';
const day = spokenDay;   // the America/Phoenix day, so as_of is the day the line says (5.78, lib/cite-day.mjs)
function parsed(full) {
  if (full && typeof full === 'object') return full;
  if (typeof full === 'string') { try { return JSON.parse(full); } catch (_e) { return null; } }
  return null;
}
function readSteps(executed, fullByEntry) {
  const out = [];
  for (const e of Array.isArray(executed) ? executed : []) {
    if (!e || !(e.status === 'executed' || e.status === 'gated_preview')) continue;
    const p = parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
    if (p) out.push({ step: e.step, tool: e.tool, args: e.args || {}, p });
  }
  return out;
}
const rowsOf = (p) => (Array.isArray(p && p.data) ? p.data : Array.isArray(p && p.facilities) ? p.facilities
  : Array.isArray(p && p.results) ? p.results : []);
// A street number then a street word, optionally with a direction: "350 East Cermak", "1232 Alma", "350 E Cermak Rd".
export const STREET_IN_NAME_RE = /(?:^|[\s(])\d{2,5}\s+(?:(?:N|S|E|W|North|South|East|West)\.?\s+)?[A-Z][A-Za-z]{2,}/;
const slugBase = (s) => String(s || '').toLowerCase().replace(/-[a-z]{2}$/, '');

// Market rows another step ranked (canvas, rank_markets, find_sites): name + verdict, never the lead.
function alternativesFrom(steps, askedSlugs) {
  const out = [];
  for (const s of steps) {
    if (!['site_selection_canvas', 'rank_markets', 'find_sites', 'ai_capacity_index'].includes(s.tool)) continue;
    const rows = Array.isArray(s.p.markets) ? s.p.markets : Array.isArray(s.p.candidates) ? s.p.candidates
      : Array.isArray(s.p.results) ? s.p.results : Array.isArray(s.p.sites) ? s.p.sites : [];
    for (const r of rows.slice(0, 5)) {
      if (!r || typeof r !== 'object') continue;
      const slug = r.market_slug || r.slug || r.nearest_market_slug || null;
      if (slug && askedSlugs.has(slugBase(slug))) continue;
      const name = r.market_name || r.name || r.market || slug;
      const v = typeof (r.verdict || r.dcpi_verdict) === 'string' ? String(r.verdict || r.dcpi_verdict).toUpperCase() : null;
      if (name) out.push({ name: String(name), ...(v && VERDICTS.has(v) ? { verdict: v } : {}), from: s.tool });
    }
  }
  return out.slice(0, 5);
}

// A named facility pair, side by side (Grok re-run 2026-11-17, Q-b: the lead was the market's DCPI, not the two
// facilities). Each side: the search that resolved it, the profile get_facility read, and the record date the search
// row carried. Only fields the steps returned; what neither read carries is listed as not established.
// One facility's specs (backend util/facility_specs.py), every tier since 2026-11-17 (item 1).
const SPEC_LABELS = { floor_space_sqft: 'floor space', facility_type: 'facility type', tier_level: 'tier level',
  certifications: 'certifications', source_url: 'source page', operator_url: 'operator website',
  // be fix/facility-specs-not-on-record-addr-mw-1127: the record's own address and power join the list when empty.
  address: 'address', power_mw: 'power capacity (MW)' };
// The fields a get_facility read withheld at this access level: preview.withheld_fields / withheld_fields, and any
// `<field>_withheld` key. power_mw's aliases count as power_mw.
const POWER_ALIASES = new Set(['power_mw', 'power_capacity_mw', 'capacity_mw', 'total_mw', 'power']);
export function withheldOf(p, f) {
  const out = new Set();
  const add = (k) => { const b = String(k || '').replace(/_withheld$/, ''); if (!b) return; out.add(POWER_ALIASES.has(b) ? 'power_mw' : b); };
  for (const o of [p, f, p && p.preview, p && p.data]) {
    if (!o || typeof o !== 'object') continue;
    if (Array.isArray(o.withheld_fields)) for (const k of o.withheld_fields) if (typeof k === 'string') add(k);
    for (const k of Object.keys(o)) if (/_withheld$/.test(k) && o[k] != null && o[k] !== false) add(k);
  }
  return out;
}
export function facilitySpecLine(f) {
  if (!f || typeof f !== 'object') return '';
  const parts = [];
  const sq = num(f.floor_space_sqft); if (sq != null && sq > 0) parts.push(`${Math.round(sq).toLocaleString('en-US')} sq ft`);
  if (typeof f.facility_type === 'string' && f.facility_type.trim()) parts.push(f.facility_type.trim());
  const tl = num(f.tier_level); if (tl != null) parts.push(`tier level ${tl} (as the source records it)`);
  if (Array.isArray(f.certifications) && f.certifications.length) parts.push(`certifications ${f.certifications.slice(0, 6).join(', ')}`);
  if (typeof f.operator_url === 'string' && /^https?:\/\//.test(f.operator_url)) parts.push(`operator page ${f.operator_url}`);
  else if (typeof f.source_url === 'string' && /^https?:\/\//.test(f.source_url)) parts.push(`source ${f.source_url}`);
  return parts.join('; ');
}
const PAIR_GAPS = [['power_mw', 'power capacity'], ['fiber_carrier_count', 'fiber carrier count'], ['available_kw', 'available space']];
function pairSides(pair, steps) {
  const out = [];
  const facs = steps.filter((s) => s.tool === 'get_facility');
  [pair.a, pair.b].forEach((asked, i) => {
    const q = String(asked || '').toLowerCase();
    const search = steps.find((s) => s.tool === 'search_facilities' && String(s.args.query || '').toLowerCase() === q);
    const rows = search ? rowsOf(search.p) : [];
    // The positional fallback never takes the OTHER side's read: when DA11's get_facility failed, the compare said
    // "Digital Realty DFW Campus vs Digital Realty DFW Campus" (local run, 2026-12-02).
    const other = String((i === 0 ? pair.b : pair.a) || '').toLowerCase();
    const otherSearch = steps.find((s) => s.tool === 'search_facilities' && String(s.args.query || '').toLowerCase() === other);
    const otherSlugs = new Set((otherSearch ? rowsOf(otherSearch.p) : []).map((r) => r && r.slug).filter(Boolean));
    const byPos = facs[i] && !otherSlugs.has(facs[i].args.slug) ? facs[i] : null;
    const fac = facs.find((f) => rows.some((r) => r && r.slug && r.slug === f.args.slug)) || byPos;
    const d = fac ? (fac.p.data && typeof fac.p.data === 'object' ? fac.p.data : fac.p) : {};
    const row = rows.find((r) => r && fac && r.slug === fac.args.slug) || rows[0] || {};
    const name = d.name || d.facility_name || row.name || null;
    // Grok 2026-12-07 (POWER daily, NEW 1): a keyless search whose names are held (mcp!96) returns rows with no name
    // or slug, so the side read as "did not resolve" although the search matched. The side is said as held: the top
    // match's city and status, never a name (lib/facility-preview-names.mjs).
    if (!name && search && rows.length && facilityPreviewNamesHeld(search.p)) {
      const top = rows.find((r) => r && (r.city || r.state)) || rows[0] || {};
      out.push({ asked, resolved: false, held: true, place: [top.city, top.state].filter(Boolean).join(', ') || null,
        status: String(top.status || top.operational_status || '').trim() || null, as_of: day(top.as_of) || null });
      return;
    }
    if (!name) { out.push({ asked, resolved: false }); return; }
    const has = (k) => (k === 'fiber_carrier_count' ? carrierCount(d[k]) != null : d[k] != null && d[k] !== '') || (k === 'power_mw' && (num(d.power_capacity_mw) != null || num(d.capacity_mw) != null));
    out.push({ asked, resolved: true, name: String(name), operator: d.operator || d.provider || row.operator || null,
      place: [d.city || row.city, d.state || row.state].filter(Boolean).join(', ') || null,
      status: d.status || null, as_of: day(row.as_of) || day(d.as_of) || day(d.updated_at),
      mw: rowMw(d) ?? rowMw(row), slug: (fac && fac.args.slug) || row.slug || null,
      carriers: carrierCount(d.fiber_carrier_count), carriersUnlinked: num(d.fiber_carrier_count) === 0, gaps: PAIR_GAPS.filter(([k]) => !has(k)).map(([, label]) => label) });
  });
  return out;
}
const sideLine = (x) => `${x.name} (${[x.operator, x.place, x.status, x.as_of ? `record as of ${x.as_of}` : null].filter(Boolean).join(', ')}`
  + `${x.carriers != null ? `; ${x.carriers} fiber carriers on record` : x.carriersUnlinked ? `; ${CARRIERS_UNLINKED}` : ''})`;

/**
 * ctx: { intent, intent_class, metro: {label, dcpi_slug} | null, metros: [{label, dcpi_slug}], kw,
 *        pair: {a, b} | null (two named facilities), address: "350 E Cermak" | null }.
 * Returns the answer or null (a plan of another class, or nothing executed).
 */
export function buildColocationAnswer(ctx, executed, fullByEntry) {
  try {
    const cls = ctx && ctx.intent_class;
    if (cls !== 'colocation' && cls !== 'pricing_out_of_scope') return null;
    const steps = readSteps(executed, fullByEntry);
    const metros = (Array.isArray(ctx.metros) && ctx.metros.length ? ctx.metros : (ctx.metro ? [ctx.metro] : []))
      .filter((m) => m && m.dcpi_slug);
    const asked = new Set(metros.map((m) => slugBase(m.dcpi_slug)));
    const evidence = [];
    const notEstablished = [];
    const onRecordGap = new Map(); // slug -> the profile's "not on record in DC Hub" line (Grok 12-08 FIBER NEW 1)

    // The asked market's DCPI read: matched on the slug the step was CALLED with (the backend may answer under a
    // canonical slug, e.g. northern-virginia -> ashburn).
    const dcpi = [];
    for (const s of steps) {
      if (s.tool !== 'get_market_dcpi_rank') continue;
      const v = typeof s.p.verdict === 'string' ? s.p.verdict.trim().toUpperCase() : '';
      if (!VERDICTS.has(v)) continue;
      const called = slugBase(s.args.market_slug);
      const metro = metros.find((m) => slugBase(m.dcpi_slug) === called);
      if (!metro) continue;
      dcpi.push({ metro, verdict: v, composite_score: num(s.p.composite_score), s });
    }
    const lead = dcpi[0] || null;

    // Facility presence per metro search.
    const presence = [];
    // The same place searched again without the size (colocationSequence): it dates the lead below and is not a second
    // count of the metro. When the sized search named nothing, it is read as the metro's search.
    const samePlace = (a, b) => ['query', 'city', 'state'].every((k) => (a.args[k] || null) === (b.args[k] || null));
    const companionOf = (s) => (s.tool !== 'search_facilities' || s.args.min_capacity_mw != null ? null
      : steps.find((o) => o !== s && o.tool === 'search_facilities' && o.args.min_capacity_mw != null && samePlace(o, s) && leasableRows(rowsOf(o.p)).length) || null);
    for (const s of steps) {
      if (s.tool !== 'search_facilities' || companionOf(s)) continue;
      // A row looked up by name stays; a metro search lists space a colocation buyer can lease.
      const named = !!(ctx.pair || ctx.address);
      const rows = named ? rowsOf(s.p) : leasableRows(rowsOf(s.p));
      // A keyless read returns preview rows and no total (total_matching null): the row count is not the count.
      const total = num(s.p.total_matching) ?? num(s.p.total) ?? num(s.p.count);
      const shown = rows.length;
      // One date per row (Grok midday re-run 2026-11-17, Q-b): the lead said DA11 "record as of 2026-11-17" while this
      // line stamped the oldest row's 2026-03-30 on the set. Rows sharing one date keep one stamp; mixed dates go per row.
      // 5.43 (Grok 2026-11-18 item 10): named rows ahead of city-only rows, each said as provider + name.
      // Owner 2026-12-06: a preview whose names are held (lib/facility-preview-names.mjs) is said as its count and the
      // withheld line, in the one slot every branch below reads names from; no row is named.
      const held = facilityPreviewNamesHeld(s.p);
      const shownRows = held ? [] : distinctBuildings(namedFirst(rows.filter((r) => r && (r.name || r.slug)))).slice(0, 3);
      const rowDays = [...new Set((held ? rows.slice(0, 3) : shownRows).map((r) => day(r && r.as_of)).filter(Boolean))];
      const asOf = rowDays.length === 1 ? rowDays[0] : null;
      const names = held ? [`${facilityHeldCount(s.p)}; ${FACILITY_NAMES_HELD}`]
        : shownRows.map((r) => `${facilityDisplayName(r)}${!asOf && day(r.as_of) ? ` (record as of ${day(r.as_of)})` : ''}`);
      // 5.89 (Grok 2026-12-05): a search with no place said 'Facilities on record for "the search"'. The label is the
      // place the step was held to; a US-wide search says "across the US"; none at all says so in words.
      const where = s.args.query || s.args.city || s.args.state || null;
      const forWhere = where ? `for "${where}"` : String(s.args.country || '').toUpperCase() === 'US' ? 'across the US' : 'in DC Hub\'s directory (no place named)';
      const providers = [...new Set(rows.filter(isObjRow).map((r) => shortProvider(r.provider || r.operator || '')).filter(Boolean))];
      const dropped = Array.isArray(s.p._params_not_applied) ? s.p._params_not_applied : [];
      presence.push({ where: where || forWhere.replace(/^(?:across|in) /, ''), forWhere, total, shown, names, asOf, s, providers, rows: rows.filter(isObjRow), held,
        notApplied: s.args.min_capacity_mw != null && dropped.includes('min_capacity_mw') });
      if (ctx.kw && s.args.min_capacity_mw != null && dropped.includes('min_capacity_mw')) {
        notEstablished.push(`The ${ctx.kw} kW size was not applied to the ${where || forWhere.replace(/^(?:across|in) /, '')} facility search (capacity fields are not readable at this access level), so these facilities are not filtered by size.`);
      }
    }
    for (const pr of presence) {
      const eg = `${pr.held ? `: ${pr.names[0]}` : pr.names.length ? `, e.g. ${pr.names.join(', ')}` : ''}${pr.asOf ? ` (facility records as of ${pr.asOf})` : ''}`;
      if (pr.total != null) evidence.push(`${pr.total} facilities in DC Hub's directory ${pr.forWhere.startsWith('for ') ? `match ${pr.forWhere.slice(4)}` : `on record ${pr.forWhere}`}${eg}.`);
      else if (pr.shown) evidence.push(`${pr.forWhere.startsWith('for ') ? `The ${pr.forWhere.slice(4)} facility search` : `The facility search ${pr.forWhere}`} returned preview rows${eg}.`);
    }
    if (presence.some((pr) => pr.total == null && pr.shown && previewTotal(pr.s.p) == null)) {
      notEstablished.push('The number of matching facilities is not in this answer: the facility search returned preview rows only, so the rows shown are not the count.');
    }

    // Power for the metro: the RTO's time to power, or the state's timeline when the metro is on no RTO.
    for (const s of steps) {
      if (s.tool === 'get_grid_intelligence') {
        const ttp = num(s.p.avg_time_to_power_months);
        const iso = s.p.iso || s.args.iso;
        // A preview withholds avg_time_to_power_months but still states the ISO-level typical figure (answer.facts).
        const t = ttp == null ? ttpOf(s) : null;
        if (ttp != null) evidence.push(`${iso} average time to power: ${ttp} months (get_grid_intelligence).`);
        else if (t && iso) evidence.push(`${iso} typical time to power: about ${t.months} months (ISO-level, filings-derived, not a promise for any site${t.as_of ? `; as of ${t.as_of}` : ''}) (get_grid_intelligence).`);
        else if (iso) evidence.push(`${iso} grid read ran; its time-to-power figure is not in this read.`);
      } else if (s.tool === 'get_power_availability_timeline') {
        evidence.push(`${s.args.state || 'State'} power-availability timeline read ran (dated supply-side signals).`);
      } else if (s.tool === 'get_facility') {
        const f = s.p.data && typeof s.p.data === 'object' ? s.p.data : s.p;
        // 5.48 (Grok daily 2026-11-19, item 14): said as provider + name ("Vantage Ashburn II"), never the directory's
        // "Ashburn II, VA, United States (Vantage Data Centers)" (lib/facility-names.mjs).
        const pv = f.operator || f.provider || '';
        const nm = facilityDisplayName({ name: f.name || f.facility_name || '', provider: pv, slug: s.args.slug }) || s.args.slug;
        const carriers = carrierCount(f.fiber_carrier_count);
        const named = pv && nm.toLowerCase().startsWith(shortProvider(pv).toLowerCase().split(/\s+/)[0]);
        evidence.push(`${nm}${pv && !named ? ` (${pv})` : ''}${carriers != null ? `: ${carriers} fiber carriers on record` : num(f.fiber_carrier_count) === 0 ? `: ${CARRIERS_UNLINKED}` : ''}.`);
        // Item 1 (2026-11-17): the facility's specs, and the ones DC Hub has no value for, said as "not on record".
        const specs = facilitySpecLine(f);
        if (specs) evidence.push(`${nm}: ${specs}.`);
        // GDL 2026-11-30 item 2: "Digital Realty 350 East Cermak Road" / "Digital Realty DFW (1232 Alma)" carry their
        // street address in the name, so "address not on record" read as wrong even where the address field is empty.
        const nameIsAddress = STREET_IN_NAME_RE.test(`${f.name || f.facility_name || ''} ${nm}`);
        // GDL 2026-12-01 item 2: "not on record" only for what DC Hub truly lacks. A field this access level withholds
        // says so; a source page on record covers "operator website"; a twin row in this run with a power figure
        // means the facility has one (the served row is not the only record of the building).
        const held = withheldOf(s.p, f);
        const twinMw = steps.some((t) => t.tool === 'search_facilities' && rowsOf(t.p).some((r) => r && (r.slug === s.args.slug
          || r.canonical_slug === s.args.slug || (r.name && f.name && String(r.name) === String(f.name))) && (rowMw(r) || 0) > 0));
        const hasSource = typeof f.source_url === 'string' && /^https?:\/\//.test(f.source_url);
        const keys = Array.isArray(f.specs_not_on_record) ? f.specs_not_on_record
          .filter((k) => !(k === 'address' && nameIsAddress))
          .filter((k) => !(k === 'operator_url' && hasSource))
          .filter((k) => !(k === 'power_mw' && twinMw)) : [];
        const withheldKeys = keys.filter((k) => held.has(k));
        const missing = keys.filter((k) => !held.has(k)).map((k) => SPEC_LABELS[k]).filter(Boolean);
        if (missing.length) {
          notEstablished.push(`${nm}: ${missing.join(', ')} not on record in DC Hub.`);
          onRecordGap.set(s.args.slug, { idx: notEstablished.length - 1, nm, missing });
        }
        const wl = withheldKeys.map((k) => SPEC_LABELS[k]).filter(Boolean);
        if (wl.length) notEstablished.push(`${nm}: ${wl.join(', ')} withheld at this access level.`);
      } else if (s.tool === 'get_metro_fiber') {
        evidence.push(`Metro fiber read for ${s.args.market || 'the market'} ran (carriers and routes).`);
      } else if (s.tool === 'get_peering_intel') {
        // PeeringDB counts, not the derived score (the tool's own rule); withheld counts are left out, never guessed.
        const c = s.p.connectivity && typeof s.p.connectivity === 'object' ? s.p.connectivity : s.p;
        const parts = [];
        const fac = num(c.facilities_nearby); if (fac != null) parts.push(`${fac} facilities nearby`);
        const ix = num(c.total_ix_presence); if (ix != null) parts.push(`${ix} IX presences`);
        const nets = num(c.total_networks); if (nets != null) parts.push(`${nets} networks`);
        const top = (Array.isArray(c.top_facilities) ? c.top_facilities : []).map((f) => f && f.name).filter(Boolean).slice(0, 3);
        evidence.push(`Peering at the metro core (PeeringDB)${parts.length ? `: ${parts.join(', ')}` : ' read ran'}${top.length ? `; led by ${top.join(', ')}` : ''} (get_peering_intel).`);
      } else if (s.tool === 'get_fiber_readiness') {
        const sc = num(s.p.score ?? s.p.connectivity_score ?? s.p.fiber_readiness_score);
        evidence.push(`Connectivity at the metro core${sc != null ? `: score ${sc}` : ' read ran'} (get_fiber_readiness).`);
      }
    }
    // A held search returns no slug by design: its names and profiles are withheld, which the held line already says.
    const searchHeld = steps.some((s) => s.tool === 'search_facilities' && facilityPreviewNamesHeld(s.p));
    for (const e of Array.isArray(executed) ? executed : []) {
      if (!searchHeld && e && e.tool === 'get_facility' && e.status === 'skipped_unresolved') {
        notEstablished.push('No facility profile was read: the facility search returned no facility slug to read it from.');
        break;
      }
    }

    // Dated driver and fiber facts the steps returned (energy rate, incentive status, timeline, on-net / key endpoint).
    // A metro search's fact names the same rows the answer does (no cloud operator's own campus).
    const factFull = ctx.pair || ctx.address ? fullByEntry : new Map((Array.isArray(executed) ? executed : []).map((e) => {
      const p = parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || (e && e.result));
      return [e, p && e.tool === 'search_facilities' && Array.isArray(p.data) ? { ...p, data: leasableRows(p.data) } : p];
    }));
    // The second, unsized search of the same place is not a second count of it (companionOf).
    const factRows = (Array.isArray(executed) ? executed : []).filter((e) => !(e && e.tool === 'search_facilities' && steps.some((s) => s.step === e.step && companionOf(s))));
    const facts = factsFromExecuted(factRows, factFull, { address: ctx.address || null });
    for (const f of facts) if (!evidence.includes(f.text)) evidence.push(f.text);
    const sides = ctx.pair && ctx.pair.a && ctx.pair.b ? pairSides(ctx.pair, steps) : [];
    // 2026-11-29 (QA answer bench c04 paid, `grounded`): the pair line says each side's fiber carrier count ("517 fiber
    // carriers on record"); each count is a dated fact of the facility record it came from.
    const pairFacts = sides.filter((x) => x.resolved && x.carriers != null).map((x) => ({ tool: 'get_facility', entity: x.name, as_of: x.as_of || null,
      text: `${x.name}: ${x.carriers} fiber carriers on record (DC Hub facility record${x.as_of ? `, as of ${x.as_of}` : ''}).` }));
    for (const x of sides) {
      if (x.held) {
        evidence.push(`"${x.asked}": the facility search matched rows in DC Hub's directory; the top match sits in ${x.place || 'a place not shown at this access level'}`
          + `${x.status ? ` (status ${x.status})` : ' (status not shown at this access level)'}; ${FACILITY_NAMES_HELD.replace(/^facility names and operators/, 'its name, operator and profile')}${x.as_of ? ` (DC Hub, row as_of ${x.as_of})` : ''}.`);
      } else if (!x.resolved) notEstablished.push(`"${x.asked}" did not resolve to a facility in DC Hub's directory in this read.`);
      else if (x.gaps.length) {
        // Grok 2026-12-08 FIBER NEW 1: one line per facility. A field the profile says is not on record in DC Hub is
        // not also "not in this read"; the rest of the pair gaps join that same line.
        const rec = x.slug ? onRecordGap.get(x.slug) : null;
        const stem = (l) => String(l).replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();
        const recStems = new Set(rec ? rec.missing.map(stem) : []);
        const rest = x.gaps.filter((g) => !recStems.has(stem(g)));
        if (rec) {
          if (rest.length) notEstablished[rec.idx] = `${rec.nm}: ${rec.missing.join(', ')} not on record in DC Hub; ${rest.join(', ')} not in this read.`;
        } else notEstablished.push(`${x.name}: ${rest.join(', ')} not in this read.`);
      }
    }
    // A named address resolved as the facility asked about (Q-f: "near 350 E Cermak" read QTS Chicago instead).
    if (ctx.address) {
      const hit = steps.find((s) => s.tool === 'get_facility' && addressMatches(
        [s.p.data && s.p.data.name, s.p.name, s.p.data && s.p.data.address, s.p.address].filter(Boolean).join(' '), ctx.address));
      // Say why: a profile cut by the step budget is not "no facility row at that address" (Grok midday re-run, Q-f).
      const cut = (Array.isArray(executed) ? executed : []).find((e) => e && e.tool === 'get_facility' && e.status === 'not_run');
      if (!hit && cut) notEstablished.push(`No facility profile at ${ctx.address} was read: get_facility was not run because the plan reached its step limit (${cut.note || 'max_steps'}), not because no facility is at that address; call get_facility with the address search's slug.`);
      else if (!hit) notEstablished.push(`No facility profile at ${ctx.address} was read; the facts below are for the address and the metro.`);
    }

    const alts = alternativesFrom(steps, asked);
    const dcpiDay = lead ? dataAsOfDay(lead.s.p) : null;
    const verdictLine = lead
      ? `Data Center Power Index (DCPI) for ${lead.metro.label}: ${lead.verdict}${lead.composite_score != null ? `, composite ${lead.composite_score}/100` : ''}${dcpiDay ? ` (as of ${dcpiDay})` : ''}.`
      : null;
    // GDL 2026-11-30 item 3: a market under DCPI hold #117162 is held, not "not read" (its step names it in dcpi_hold).
    const heldSlugs = new Set();
    for (const s of steps) {
      if (s.tool !== 'get_market_dcpi_rank' && s.tool !== 'get_market_intel') continue;
      const h = s.p && s.p.dcpi_hold;
      if (h && Array.isArray(h.markets)) for (const m of h.markets) heldSlugs.add(slugBase(m));
    }
    const heldM = metros.filter((m) => heldSlugs.has(slugBase(m.dcpi_slug)));
    const unread = metros.filter((m) => !heldSlugs.has(slugBase(m.dcpi_slug)));
    if (!lead && heldM.length) notEstablished.push(`${heldM.map((m) => m.label).join(' and ')}: DCPI verdict not available for ${heldM.length > 1 ? 'these markets' : 'this market'} right now.`);
    if (!lead && unread.length) notEstablished.push(`No DCPI verdict was read for ${unread.map((m) => m.label).join(' or ')}.`);
    const others = dcpi.slice(1).map((x) => `${x.metro.label}: ${x.verdict}${x.composite_score != null ? ` (${x.composite_score}/100)` : ''}`);

    let headline;
    let availability = false;
    // Grok 2026-12-05: a providers question leads with the market brief's ranked providers, the same list keyed and
    // keyless (the facility rows are an accident of row order), or says plainly that the list is withheld.
    const provLine = ctx.providers && cls === 'colocation' ? marketProvidersLine(steps) : null;
    const supply = ctx.supply && cls === 'colocation' ? coloSupplyLine(executed, fullByEntry) : null;
    const heldLine = !lead && heldM.length ? `${heldM.map((m) => m.label).join(' and ')}: DCPI verdict not available for ${heldM.length > 1 ? 'these markets' : 'this market'} right now.` : '';
    const fiberFacts = facts.filter((f) => f.tool === 'get_metro_fiber' || f.tool === 'get_fiber_readiness');
    const driverFacts = facts.filter((f) => f.tool === 'get_energy_prices' || f.tool === 'get_tax_incentives');

    // December plan: facility rows first for a sized, available-now or price ask about one metro.
    const today = (typeof ctx.today === 'string' && ctx.today) || phoenixToday();
    const kw = num(ctx.kw) && ctx.kw > 0 ? ctx.kw : null;
    const wholesale = cls === 'pricing_out_of_scope' && wholesaleAsked(ctx.intent);
    const fs = presence.find((pr) => pr.rows.length && !(ctx.address && String(pr.s.args.query || '') === ctx.address)) || null;
    const facilityFirst = !!fs && !sides.length && !ctx.address && !supply && metros.length <= 1 && !wholesale
      && (kw != null || availabilityAsked(ctx.intent) || cls === 'pricing_out_of_scope');
    let table = [];
    let facilityLead = '';
    let fit = '';
    let leadRows = '';
    let leadRowsAsOf = null;
    if (facilityFirst) {
      table = facilityRowsTable(namedFirst(fs.rows), { kw, notApplied: fs.notApplied, city: fs.s.args.city || fs.s.args.query || null });
      // A row read within 90 days is named when the read has one (Grok 2026-12-11 item 3): it takes the third slot.
      const lateFresh = table.slice(0, 3).some((x) => isFresh(x.as_of, today)) ? null : table.slice(3).find((x) => isFresh(x.as_of, today));
      // Grok 2026-12-12 item 4: the Dallas lead opened with a 2026-03-30 record. Among the rows named here, the one read
      // most recently leads when the first is over 90 days old (or undated) and the newer one fits no worse. The rows
      // named do not change, and an old row keeps its "last read" label.
      const shown3 = freshRowLeads(lateFresh ? [...table.slice(0, 2), lateFresh] : table.slice(0, 3), today);
      const stale = staleNewest(fs.rows.map((r) => day(r.as_of)), today);
      const dates = [...new Set(shown3.map((x) => x.as_of).filter(Boolean))];
      // Grok 2026-12-08 FIBER item 6: a named row older than STALE_ROW_DAYS is labelled even when a newer row in the
      // same read keeps the newest date fresh (Q-a: "Aligned Ashburn Campus (record as of 2026-03-30)" had no label).
      const oldShown = stale ? [] : shown3.filter((x) => x.as_of && (daysBetween(x.as_of, today) ?? 0) > STALE_ROW_DAYS);
      const oldest = oldShown.map((x) => x.as_of).sort()[0] || null;
      const age = stale ? ` (facility rows last read ${stale}, over ${STALE_ROW_DAYS} days ago)`
        : oldShown.length ? ` (${oldShown.map((x) => x.name).join(', ')}: record${oldShown.length > 1 ? 's' : ''} last read ${oldest}, over ${STALE_ROW_DAYS} days ago)`
          : dates.length === 1 ? ` (facility records as of ${dates[0]})` : '';
      if (kw) {
        const anyMw = table.some((x) => x.mw != null);
        fit = fs.notApplied
          ? (anyMw ? ` The ${kw} kW size filter was not applied at this access level, so rows are ranked by published MW (a proxy).`
            : ` The ${kw} kW size filter was not applied at this access level and no row here publishes MW, so fit is not checked.`)
          : (anyMw ? ` Fit is against ${kw} kW of published building MW, not space confirmed open.` : ` No row here publishes MW, so the ${kw} kW fit is not checked.`);
      }
      leadRows = fs.held
        ? `Facilities on record ${fs.forWhere}: ${fs.names[0]}${stale ? age : fs.asOf ? ` (facility records as of ${fs.asOf})` : ''}`
        : `Facilities on record ${fs.forWhere}: ${shown3.map((x) => rowShort(x, dates.length > 1 && !oldShown.includes(x))).join('; ')}${age}`;
      if (!fs.held && !shown3.some((x) => isFresh(x.as_of, today))) {
        const c = steps.find((x) => x !== fs.s && companionOf(x) === fs.s);
        const fresh = c && !facilityPreviewNamesHeld(c.p) ? freshRowsLine(leasableRows(rowsOf(c.p)), table.map((x) => x.name), today) : null;
        if (fresh) leadRows += `. ${fresh}`;
      }
      leadRowsAsOf = stale || oldest || (fs.held ? fs.asOf : (dates.length === 1 ? dates[0] : null));
      facilityLead = `${leadRows}.${fit}`;
    }
    // A price ask: what drives price here, from DC Hub's own power data (time to power, grid stress); the DCPI verdict
    // follows on its own. No price figure (colocation or energy) rides the lead.
    const driversLine = () => {
      const parts = [];
      for (const s of steps) {
        if (s.tool !== 'get_grid_intelligence') continue;
        const iso = s.p.iso || s.args.iso;
        const t = ttpOf(s);
        if (t) parts.push(`${iso} time to power about ${t.months} months${t.as_of ? ` (as of ${t.as_of})` : ''}`);
        const rm = reserveOf(s.p);
        if (rm != null) parts.push(`${iso} reserve margin ${rm}%${dataAsOfDay(s.p) ? ` (as of ${dataAsOfDay(s.p)})` : ''}`);
      }
      const tl = facts.find((f) => f.tool === 'get_power_availability_timeline' && f.as_of);
      if (tl) parts.push(String(tl.text).replace(/\.$/, '').replace(/^No(?= )/, 'no'));
      const where = lead ? lead.metro.label : (metros[0] ? metros[0].label : 'this market');
      return parts.length ? `What drives price in ${where}, from DC Hub's power data: power availability (the DCPI verdict); ${parts.join('; ')}.`
        : `What drives price in ${where}: power availability (the DCPI verdict), grid stress and time to power; no dated grid figure came back in this read.`;
    };
    // Grok recheck 2026-12-02 ("Which colocation facilities in Dallas have power available for 5 MW?"): no row publishes MW,
    // so a lead of facility names alone stated no power figure while the grid step held dated ones. A facility ask that
    // says "power" carries the metro's grid figures right after the names. Generation queue, not load; null = left out.
    const gridPowerLine = () => {
      if (!/\bpower\b/i.test(String(ctx.intent || ''))) return '';
      const iso = metros[0] && metros[0].iso;
      const g = iso ? steps.find((s) => s.tool === 'get_grid_intelligence' && String(s.p.iso || s.args.iso || '').toUpperCase() === iso) : null;
      if (!g) return '';
      const on = (d) => (d ? ` (as of ${d})` : '');
      const t = ttpOf(g);
      const q = num(g.p.queue_depth_gw);
      const parts = [];
      if (t) parts.push(`about ${t.months} months to new grid power${on(t.as_of)}`);
      if (q != null && q > 0 && g.p.queue_depth_basis === 'generation_queue') parts.push(`${q.toLocaleString('en-US')} GW in the generation queue${on(day(g.p.queue_depth_as_of))}`);
      return parts.length ? ` ${iso} grid: ${parts.join('; ')}.` : '';
    };
    // Place-level "fastest power": time to power by place leads, when a step returned one.
    const ttpByPlace = [];
    if (cls === 'colocation' && fastestPowerAsked(ctx.intent) && !sides.length && !ctx.address) {
      for (const m of metros) {
        const g = m.iso ? steps.find((s) => s.tool === 'get_grid_intelligence' && String(s.p.iso || s.args.iso || '').toUpperCase() === m.iso) : null;
        const t = g ? ttpOf(g) : null;
        if (t) ttpByPlace.push(`${m.label} (${m.iso}): about ${t.months} months${t.as_of ? ` (as of ${t.as_of})` : ''}`);
        else ttpByPlace.push(`${m.label}: no time to power in this read${m.iso ? '' : ` (on no US RTO; see the ${m.state} power timeline)`}`);
      }
    }
    const ttpLead = ttpByPlace.some((x) => /months/.test(x)) ? `Time to power by place: ${ttpByPlace.join('; ')}. ${QUEUE_NOT_LOAD}` : '';
    // QA 2026-12-01 (Denver 200 kW cost): the energy component in kWh, after the verdict: a kW drawn at full load is
    // about 730 kWh a month, beside the electricity rate DC Hub read (its own source and as_of). No dollar product.
    const rateFact = rateInCents(facts.find((f) => f.tool === 'get_energy_prices' && /(?:cents|\$)\/kWh/.test(String(f.text))));
    const loadLine = `kW drawn at full load is about 730 kWh a month (24 h x 365 d / 12)${kw ? `, so ${kw} kW is about ${Math.round(kw * 730).toLocaleString('en-US')} kWh a month` : ''}`;
    // QA bench c07 (paid, red since 2026-12-10): "... and what is the local power cost?" asked the rate itself, and it sat
    // past block 0's clip. Asked by name, it follows the facility rows; the kWh arithmetic stays at the end.
    const rateLine = rateFact ? rateFact.lead : '';
    const rateFirst = rateFact && facilityFirst && powerPriceAsked(ctx.intent) ? ` ${rateLine}.` : '';
    const energyLine = rateFact ? ` Energy component: a ${loadLine}${rateFirst ? '' : `; ${rateLine}`}.` : '';
    const rateOwn = rateFact ? (({ lead: _l, ...f }) => f)(rateFact) : null;
    // The lead may only state figures facts[] holds (lib/plan-compact.mjs). The facility rows with their age, the rate
    // and the kWh arithmetic are this answer's own facts, so the compact size trim cannot drop them from under the lead.
    const leadFacts = () => [
      ...(facilityLead && headline.includes(leadRows) ? [{ tool: 'search_facilities', as_of: leadRowsAsOf, entity: fs.where, text: `${leadRows} (DC Hub facility records).` }] : []),
      ...(energyLine && headline.includes(energyLine.trim()) ? [rateOwn, { tool: 'get_energy_prices', as_of: null, text: `A ${loadLine} (arithmetic, not a reading).` }] : []),
    ];
    if (cls === 'pricing_out_of_scope' && facilityFirst) {
      headline = `${leadRows}.${rateFirst}${fit} ${COLO_PRICING_NOTE.split('. ')[0]}. ${THIRD_PARTY_PRICE_LINE} ${driversLine()}`
        + (verdictLine ? ' ' + verdictLine : heldLine ? ' ' + heldLine : '') + energyLine;
    } else if (cls === 'pricing_out_of_scope' && !wholesale) {
      headline = `${COLO_PRICING_NOTE} ${THIRD_PARTY_PRICE_LINE} ${driversLine()}` + (verdictLine ? ' ' + verdictLine : heldLine ? ' ' + heldLine : '') + energyLine;
    } else if (ttpLead) {
      headline = ttpLead + (facilityLead ? ' ' + facilityLead : '') + (verdictLine ? ' ' + verdictLine : heldLine ? ' ' + heldLine : '')
        + (others.length ? ' Compared with ' + others.join('; ') + '.' : '');
    } else if (facilityFirst) {
      availability = availabilityAsked(ctx.intent);
      // MCP health benchmark 2026-12-08 item 2c: "colocation available now in Phoenix, about 1 MW" answered the
      // availability question fourth, after the facility rows. When Capacity Source was read and nothing matches,
      // that plain line leads; the facility rows follow as what is on record.
      const capLine = availability ? capacityReadLine(steps, today) : null;
      const noMatchFirst = !!capLine && capLine.startsWith('Capacity Source: no live listing');
      headline = (noMatchFirst ? capLine + ' ' : '') + facilityLead + gridPowerLine()
        + (availability ? ` ${NO_AVAILABILITY_FEED}${noMatchFirst ? '' : ` ${capLine || CAPACITY_ASK_LINE}`}` : '')
        + (verdictLine ? ' ' + verdictLine : heldLine ? ' ' + heldLine : '') + (others.length ? ' Compared with ' + others.join('; ') + '.' : '');
      if (availability && !notEstablished.includes(NO_AVAILABILITY_FEED)) notEstablished.push(NO_AVAILABILITY_FEED);
    } else if (cls === 'pricing_out_of_scope') {
      // At least one dated driver figure rides the lead (Q-c: the drivers were named, none was shown).
      // A wholesale ask leads with the wholesale figure the energy step read (LMP, else the ISO's published
      // figures), or says plainly the LMP is not in this read; the retail rate follows (Grok 2026-11-18 xd-b).
      let driver = driverFacts[0] ? driverFacts[0].text : '';
      const ep = wholesaleAsked(ctx.intent) ? steps.find((s) => s.tool === 'get_energy_prices' && s.args && s.args.iso) : null;
      if (ep) {
        const iso = String(ep.args.iso).toUpperCase();
        const l = lmpFact(ep);
        const c = l ? [] : wholesaleContextFacts(ep);
        const ws = l ? l.text : c.length ? `${noLmpNote(ep, iso)} Published ${iso} figure (not live): ${c[0].text.replace(new RegExp(`^${iso} `), '')}`
          : `${noLmpNote(ep, iso).replace(/\.$/, '')}; no ${iso} wholesale figure is in this read.`;
        for (const f of l ? [l] : c.slice(0, 1)) if (!evidence.includes(f.text)) evidence.unshift(f.text);
        driver = ws + (driver ? ' ' + driver : '');
      }
      headline = COLO_PRICING_NOTE + (driver ? ' ' + driver : '') + (verdictLine ? ' ' + verdictLine : '');
    } else if (sides.length && sides.some((x) => x.resolved)) {
      headline = sides.map((x) => (x.resolved ? sideLine(x) : `"${x.asked}" (not resolved)`)).join(' vs ') + '.'
        + (verdictLine ? ' ' + verdictLine : '');
    } else if (ctx.address && fiberFacts.length) {
      headline = fiberFacts.slice(0, 2).map((f) => f.text).join(' ') + (verdictLine ? ' ' + verdictLine : '');
    } else if (supply) {
      // Grok 2026-11-27 (cd4): a supply ask leads with the market brief and the build side, then the providers the
      // metro search named, then the verdict (lib/pipeline-status.mjs coloSupplyLine). GDL 2026-11-30 item 6: this no
      // longer waits on a DCPI verdict; under hold #117162 Phoenix had none, and the answer was null.
      // 5.88: distinct operators of leasable rows; one name is not a list of providers ("Providers in the Phoenix rows: Vantage.").
      const prov = distinctOperators(presence.flatMap((pr) => pr.rows || []), shortProvider).slice(0, 4);
      const where = lead ? lead.metro.label : (metros[0] ? metros[0].label : supply.intel && supply.intel.where ? supply.intel.where : '');
      // 5.91 (Grok 2026-12-06): a withheld ranked list names no provider at all (not from the preview rows either).
      headline = supply.text + (provLine ? '' : prov.length >= 2 ? ` Providers in the ${where ? `${where} ` : ''}rows: ${prov.join(', ')}.`
        : ((supply.intel && supply.intel.withheld) || presence.some((pr) => pr.held)) && presence.some((pr) => pr.names.length)
          ? ` Facilities on record: ${presence.find((pr) => pr.names.length).names.join(', ')}.` : '')
        + (verdictLine ? ' ' + verdictLine : heldLine ? ' ' + heldLine : '')
        + (others.length ? ' Compared with ' + others.join('; ') + '.' : '');
    } else if (providersAsked(ctx.intent) && !ctx.pair && !ctx.address && !provLine && coloProviders(presence).length >= 2) {
      // 5.90: when the market brief served its ranked list (provLine, the same keyed or keyless), that list leads instead.
      // 5.89 (Grok 2026-12-05): "Who are the colocation providers in Dallas?" led with "155 facilities match Dallas" and
      // named no provider. A providers ask leads with the distinct operators of the leasable rows (no cloud operator's own
      // site, no records storage, no undisclosed operator), then the verdict.
      const prov = coloProviders(presence);
      const pr = presence.find((x) => x.rows.length) || presence[0];
      const place = lead ? `in ${lead.metro.label}` : (pr.forWhere.startsWith('for ') ? `in ${pr.where}` : pr.forWhere);
      const avail = availabilityAsked(ctx.intent) || /\blease|leasable\b/i.test(String(ctx.intent || ''));
      headline = `Colocation providers on record ${place}: ${prov.join(', ')}${pr.asOf ? ` (facility records as of ${pr.asOf})` : ''}.`
        + (avail ? ` ${NO_AVAILABILITY_FEED}` : '')
        + (verdictLine ? ' ' + verdictLine : heldLine ? ' ' + heldLine : '')
        + (others.length ? ' Compared with ' + others.join('; ') + '.' : '');
      if (avail && !notEstablished.includes(NO_AVAILABILITY_FEED)) notEstablished.push(NO_AVAILABILITY_FEED);
      availability = avail;
    } else if (!lead && availabilityAsked(ctx.intent) && presence.some((pr) => pr.names.length)) {
      const pr = presence.find((x) => x.names.length);
      headline = `Facilities on record ${pr.forWhere}: ${pr.names.join(', ')}${pr.asOf ? ` (facility records as of ${pr.asOf})` : ''}.`
        + ` ${NO_AVAILABILITY_FEED}${heldLine ? ' ' + heldLine : ''}`;
      if (!notEstablished.includes(NO_AVAILABILITY_FEED)) notEstablished.push(NO_AVAILABILITY_FEED);
      availability = true;
    } else if (lead) {
      // The count goes in the headline only from the asked metro's own search (not a named-facility lookup) and only
      // when the search returned a total.
      const mq = String(lead.metro.query || lead.metro.label || '').toLowerCase();
      const metroSearch = presence.find((pr) => pr.total != null && String(pr.s.args.query || '').toLowerCase() === mq);
      if (availabilityAsked(ctx.intent) && presence.some((pr) => pr.names.length)) {
        // Item 6k (Grok stay-ahead 2026-11-28): "What colocation is available right now in Atlanta?" led with the
        // verdict. An availability ask leads with the facilities on record, says DC Hub holds no live availability
        // feed, then gives the verdict. No price field is read or said.
        const pr = presence.find((x) => x.names.length);
        // No facility count in the lead (owner rule): the names, and the records' date.
        const list = `Facilities on record ${pr.forWhere}:`
          + ` ${pr.names.join(', ')}${pr.asOf ? ` (facility records as of ${pr.asOf})` : ''}.`;
        headline = `${list} ${NO_AVAILABILITY_FEED} ${verdictLine}` + (others.length ? ' Compared with ' + others.join('; ') + '.' : '');
        if (!notEstablished.includes(NO_AVAILABILITY_FEED)) notEstablished.push(NO_AVAILABILITY_FEED);
        availability = true;
      } else {
        headline = verdictLine + (others.length ? ' Compared with ' + others.join('; ') + '.' : '')
          + (metroSearch ? ` ${metroSearch.total} facilities in the ${lead.metro.label} metro search.` : '');
      }
    } else if (presence[0] && presence[0].total != null) {
      headline = `${presence[0].total} facilities ${presence[0].forWhere.startsWith('for ') ? `match ${presence[0].forWhere.slice(4)}` : `on record ${presence[0].forWhere}`}.`;
    } else if (provLine && provLine.withheld) {
      headline = heldLine || '';
    } else if (presence.some((pr) => pr.names.length)) {
      // GDL 2026-11-30 item 3: a held market with a keyless search (rows, no total) still names what is on record.
      const pr = presence.find((x) => x.names.length);
      headline = `Facilities on record ${pr.forWhere}: ${pr.names.join(', ')}${pr.asOf ? ` (facility records as of ${pr.asOf})` : ''}.`
        + (heldLine ? ' ' + heldLine : '');
    } else if (provLine) {
      headline = '';
    } else {
      return null;
    }
    if (provLine) {
      // The providers lead first; a "Facilities on record" list of preview rows would contradict it, so it is dropped.
      let rest = String(headline || '');
      // A withheld list already says the brief's count and MW are withheld; the supply lead's own copy goes.
      if (provLine.withheld && supply && supply.intel && supply.intel.withheld) rest = rest.replace(`${supply.intel.text}.`, '').trim();
      // The brief's line replaces the preview rows' names, shown or withheld (5.91: a withheld one keeps no names).
      for (const pr of presence) {
        const list = `Facilities on record ${pr.forWhere}: ${pr.names.join(', ')}${pr.asOf ? ` (facility records as of ${pr.asOf})` : ''}.`;
        if (rest.startsWith(list)) { rest = rest.slice(list.length).trim(); break; }
      }
      headline = `${provLine.text} ${rest}`;
      // Grok 2026-12-11 item 10: outside the US a withheld provider list was the whole answer. The coverage limit, the DCPI
      // verdict and who holds the rest lead it (lib/keyless-lead-context.mjs nonUsLead).
      if (provLine.withheld && ctx.non_us && ctx.non_us.text) headline = `${ctx.non_us.text} ${headline}`;
    }

    // Freshness of the fiber baseline, when a fiber read is in the answer.
    const fiberStale = staleNewest(fiberFacts.map((f) => day(f.as_of)), today);
    if (fiberStale) headline = `${headline.trim()} Fiber baseline last read ${fiberStale}, over ${STALE_ROW_DAYS} days ago.`;
    // A price ask: a price-shaped figure (an energy rate) is evidence, after the rest, never the first line.
    if (cls === 'pricing_out_of_scope' && !wholesale) {
      const priced = (t) => /(?:cents|\$)\/kWh|\$\s?\d|\/MWh\b/i.test(String(t));
      const keep = evidence.filter((t) => !priced(t));
      evidence.splice(0, evidence.length, ...keep, ...evidence.filter(priced));
    }
    // The two-facility compare: the same rows as a table (operator, status, MW if published, as_of, link).
    const pairRows = sides.filter((x) => x.resolved).map((x) => ({ name: x.name, ...(x.operator ? { operator: shortProvider(x.operator) || x.operator } : {}),
      ...(x.place ? { city: x.place } : {}),
      ...(x.status ? { status: x.status } : {}), ...(x.mw != null ? { mw: x.mw } : {}), ...(x.as_of ? { as_of: x.as_of } : {}),
      ...(x.slug && /^[a-z0-9][a-z0-9-]*$/i.test(x.slug) ? { slug: x.slug, url: FACILITY_PAGE + x.slug } : {}) }));
    const namesHeld = !!(provLine && provLine.withheld);
    if (namesHeld) {
      // Every ", e.g. <names>" list goes, the step facts' own included ("3 facilities in Frankfurt in this read ...,
      // e.g. Equinix FR4 ... (DC Hub, row as_of ...)"), up to the line's date or its end.
      for (let i = 0; i < evidence.length; i++) {
        evidence[i] = String(evidence[i]).replace(/, e\.g\. .*?(?= \((?:DC Hub|facility records)\b[^()]*\)\.?$|\.?$)/, '');
      }
    }
    const rowsOut = pairRows.length >= 2 ? pairRows : table;
    const cite = lead ? lead.s : (presence[0] ? presence[0].s : null);
    const ownFacts = [...(sides.some((x) => x.resolved) && headline.includes('fiber carriers on record') ? pairFacts : []), ...leadFacts(),
      ...(provLine && provLine.withheld && ctx.non_us && Array.isArray(ctx.non_us.facts) ? ctx.non_us.facts : []),
      ...(supply && supply.queue && headline.includes(supply.queue.text) ? [supply.queue] : []),
      ...(provLine ? [{ tool: 'get_market_intel', as_of: provLine.as_of, entity: provLine.markets.join(', ') || null, text: provLine.text }] : [])];
    return {
      kind: 'colocation',
      ...(rowsOut.length ? { facility_rows: rowsOut, facility_first: true } : {}),
      ...(pairRows.length >= 2 ? { table_md: rowsTableMd(pairRows) } : {}),
      ...(ownFacts.length ? { facts: ownFacts } : {}),
      headline: headline.trim(),
      ...(lead ? { verdict: { scope: 'market', value: lead.verdict, subject: lead.metro.dcpi_slug, label: lead.metro.label,
        composite_score: lead.composite_score, source: sourceLine(lead.s.p, lead.s.tool, lead.s.args) } } : {}),
      evidence,
      not_established: notEstablished,
      ...(alts.length ? { nearby_alternatives: alts, nearby_alternatives_note: 'Other markets a step ranked; the asked market leads.' } : {}),
      ...(sides.length ? { side_by_side: sides } : {}),
      ...(cls === 'pricing_out_of_scope' ? { out_of_scope: 'colocation_pricing' } : {}),
      ...(availability ? { availability_ask: true } : {}),
      ...(cite ? { source: sourceLine(cite.p, cite.tool, cite.args) } : {}),
    };
  } catch (_e) { return null; }
}

// The answer guide for a facility-first colocation answer: the rows lead and the DCPI verdict comes second (the generic
// guide says "LEAD WITH THE VERDICT"). The held-verdict scrub (lib/dcpi-hold-verdicts.mjs) reads both phrasings.
export const FACILITY_FIRST_GUIDE = 'LEAD WITH THE FACILITY ROWS — open with intent_answer.facility_rows in the order given '
  + '(name, operator, city, status, MW if published, as_of, link; one fit-or-gap line per row when a size was asked, or the '
  + 'table_md of a two-facility compare), and say the row date when it is old; then the DCPI verdict. Quote no price. ';
export function facilityFirstGuide(ia, guide) {
  try {
    if (typeof guide !== 'string' || !ia || ia.kind !== 'colocation' || ia.facility_first !== true) return guide;
    const g = guide.replace(/LEAD WITH THE VERDICT — this run returned: ([^]*?)\. State that first, before the supporting reads;/,
      (_m, led) => `STATE THE VERDICT SECOND — this run returned: ${led}. State it right after the facility rows;`);
    return FACILITY_FIRST_GUIDE + g;
  } catch (_e) { return guide; }
}
