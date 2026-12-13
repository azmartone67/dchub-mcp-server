// keyless-lead-context.mjs: what a keyless lead can still say when the names, counts or MW it was asked for are withheld.
//
// WHY. Grok 2026-12-11 (items 10, 11): "Frankfurt data center market: how many projects, how many MW, and are grid
// connections constrained?" answered with three sentences that each only said "withheld"; the under-construction leads
// (Northern Virginia, Texas) said it twice and gave no power context, while the same run had read a dated queue count.
//
// WHAT. No gate changes: every figure here is one the step already served to this caller.
//   * heldProjectsText(...): ONE sentence for a names-held pipeline preview: the rows shown, then what is withheld, once.
//   * stateQueueFact(...): the dated count of active generation requests in the state, from the power timeline step.
//   * capacitySourceLine(...): the Capacity Source line when that step ran and matched nothing.
//   * nonUsLead(...): for a tracked market outside the US, the coverage limit, its DCPI verdict and who holds the rest.
import { factsFromStep } from './plan-step-facts.mjs';
import { NON_US_COUNTRIES, isNonUsMarket, marketCity } from './country-scope.mjs';
import { spokenDay } from './cite-day.mjs';
import { PREVIEW_NAMES_HELD } from './named-rows-lead.mjs';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const one = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const ran = (e) => isObj(e) && (e.status === 'executed' || e.status === 'gated_preview');
const list = (a) => (a.length > 2 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a.join(' and '));

// Grok 2026-12-12 item 3: "(1 from a linked news article)" pointed at an article this caller is not given (the source is
// withheld in the same sentence), so the preview sentence no longer says it. A keyed read still names each source.
/** "2 projects in this preview; the full count, project names, ... are withheld ...". */
export function heldProjectsText(p, rows, { label = '', date = '', also = '' } = {}) {
  const n = rows.length;
  const total = num(p && p.total_count) ?? num(p && p.count) ?? num(p && p.total);
  const what = [also, total == null ? 'the full project count' : ''].filter(Boolean).join(', ');
  return `${label ? `${label}: ` : ''}${n}${total != null && total > n ? ` of ${total}` : ''} project${n === 1 ? '' : 's'} in this preview; `
    + `${what ? `${what}, ` : ''}${PREVIEW_NAMES_HELD} and come with the full answer (DC Hub pipeline${date ? `, ${date}` : ''}).`;
}

/** The state's dated active-request count from the power timeline step, or null (no step, no count, or no ISO covers it). */
export function stateQueueFact(executed, full, state = null) {
  try {
    const want = one(state).toUpperCase();
    for (const e of Array.isArray(executed) ? executed : []) {
      if (!ran(e) || e.tool !== 'get_power_availability_timeline') continue;
      const p = full(e);
      if (!isObj(p)) continue;
      if (want && one(p.state || (e.args && e.args.state)).toUpperCase() !== want) continue;
      const f = factsFromStep(e.tool, p, e.args || {}).find((x) => /\d active generation requests/.test(x.text) && x._coverage !== 'none' && x.as_of);
      if (f) return f;
    }
  } catch (_e) { /* optional context */ }
  return null;
}

/** "DC Hub Capacity Source has no matching listing yet; ..." when the step ran and returned none; '' otherwise. */
export function capacitySourceLine(executed, full) {
  try {
    const e = (Array.isArray(executed) ? executed : []).find((x) => ran(x) && x.tool === 'source_capacity');
    const p = e ? full(e) : null;
    if (!isObj(p) || p.error || !Array.isArray(p.items) || p.items.length || num(p.count) > 0) return '';
    return 'DC Hub Capacity Source has no matching listing yet; new listings are coming soon.';
  } catch (_e) { return ''; }
}

// The DCPI verdict a market brief or DCPI step served this caller: the full brief's siting.dcpi, else the preview's headline.
function servedVerdict(executed, full) {
  for (const e of Array.isArray(executed) ? executed : []) {
    if (!ran(e) || (e.tool !== 'get_market_intel' && e.tool !== 'get_market_dcpi_rank')) continue;
    const p = full(e);
    if (!isObj(p)) continue;
    const t = isObj(p.taste) && isObj(p.taste.headline) && p.taste.headline.name === 'dcpi_verdict' ? p.taste.headline : null;
    const d = isObj(p.siting) && isObj(p.siting.dcpi) ? p.siting.dcpi : null;
    const v = one(e.tool === 'get_market_dcpi_rank' ? p.verdict : (d && d.verdict) || (t && t.value)).toUpperCase();
    if (!/^(BUILD|CAUTION|AVOID)$/.test(v)) continue;
    const at = e.tool === 'get_market_dcpi_rank' ? p.computed_at : (d && d.verdict ? d.as_of : t && t.as_of);
    return { tool: e.tool, verdict: v, as_of: spokenDay(at), provisional: !!(t && t.provisional === true) };
  }
  return null;
}

/**
 * The lead for a tracked market outside the US, or null for a US one: { text, facts }.
 * coverageSaid: the plan's own lead already states the country's coverage limit (geography_scope), so it is not said twice.
 * outlook: the planner's bound market ({slug, name, iso, state}); routeBack: lib/route-back.mjs buildRouteBack's result.
 */
export function nonUsLead({ outlook = null, routeBack = null, coverageSaid = false } = {}, executed, full) {
  try {
    if (!isNonUsMarket(outlook)) return null;
    const city = marketCity(outlook) || one(outlook.slug);
    const code = one(outlook.state).toUpperCase();
    const c = NON_US_COUNTRIES.find((x) => x.iso2 === (code === 'UK' ? 'GB' : code));
    const where = c && c.name !== city ? `${city} (${c.name})` : city;
    const parts = coverageSaid ? [] : [`${where} is outside DC Hub's US grid and queue coverage, so grid headroom and interconnection queues are not measured there.`];
    const facts = [];
    const v = servedVerdict(executed, full);
    if (v) {
      const text = `${city} Data Center Power Index (DCPI) verdict: ${v.verdict}${v.provisional ? ', provisional' : ''}, a modeled market-level screen${v.as_of ? ` (as of ${v.as_of})` : ''}.`;
      parts.push(text);
      facts.push({ tool: v.tool, entity: city, as_of: v.as_of || null, text });
    }
    const rb = isObj(routeBack) && Array.isArray(routeBack.entries) ? routeBack.entries[0] : null;
    if (rb && rb.need && Array.isArray(rb.owned_by) && rb.owned_by.length) parts.push(`For ${one(rb.need)}, see ${list(rb.owned_by.map(one))}.`);
    return parts.length ? { text: parts.join(' '), facts } : null;
  } catch (_e) { return null; }
}
