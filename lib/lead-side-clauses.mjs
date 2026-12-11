// lib/lead-side-clauses.mjs — a siting / power-timing lead says what its fiber (or facility) step and its timing found
// (Grok QA 2026-12-10).
//
// WHY. Keyless execute_plan "Where can I get 50 MW of power in Texas within 24 months, and which ERCOT interconnection
// queue projects and fiber routes matter?" ran search_facilities, get_refined_queue, get_power_availability_timeline and
// get_fiber_intel, and the plain-text lead (intent_answer.headline, block 0) said only the TX power / queue figures: the
// fiber routes asked about were in a step body nobody read into the lead.
//
// WHAT. When the run executed get_fiber_intel, the lead gains ONE clause from that step's own returned fields: the route
// count it returned (said "at least" when the backend hit its row ceiling), how many rows this access level shows, and
// the ingest date; the route names and carriers are pointed at in the JSON steps, never listed here. Without a fiber step,
// a search_facilities step gives the clause instead (lib/plan-step-facts.mjs searchFacilitiesFacts, which already counts
// a preview whose names are held instead of listing them). When get_power_availability_timeline ran and the lead says
// nothing about time to power, "Time to power: N months (<field>)." is added only from a months figure a step returned
// (the timeline's own, else the queue rows' estimated_ttp_months); a withheld figure adds nothing. ONLY RETURNED FIELDS.
// No verdict word and no DCPI score is ever written here, so the keyless held-verdict scrub never has a reason to touch
// these sentences. Kill switch DCHUB_LEAD_SIDE_CLAUSES=0 (default ON). Pure; never throws.
import { factsFromStep } from './plan-step-facts.mjs';

export const LEAD_SIDE_CLAUSES_FLAG = 'DCHUB_LEAD_SIDE_CLAUSES';
export function leadSideClausesOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env[LEAD_SIDE_CLAUSES_FLAG]) || '').trim());
}

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v) => (v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (n) => Number(n).toLocaleString('en-US');
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const cap = (s) => String(s).replace(/\b[a-z]/g, (c) => c.toUpperCase());
const TTP_SAID = /\btime[- ]to[- ]power\b|\btime to power\b/i;
const FIBER_SAID = /\bfiber route/i;

/** "Fiber: 145 routes on record for Dallas, 3 shown here (get_fiber_intel, ingested as of 2026-05-20); ..." or ''. */
export function fiberClause(step) {
  if (!step || !isObj(step.p)) return '';
  const p = step.p;
  const prov = isObj(p.provenance) ? p.provenance : {};
  const feats = Array.isArray(p.features) ? p.features : null;
  const total = num(p._features_total_available) ?? num(prov.total) ?? (feats ? feats.length : null);
  const shown = num(prov.shown) ?? (feats ? feats.length : null);
  const market = typeof (step.args && step.args.market) === 'string' && step.args.market.trim()
    ? cap(step.args.market.trim().replace(/-[a-z]{2}$/, '').replace(/-/g, ' ')) : '';
  const d = day(prov.as_of) || day(isObj(p.citation) ? p.citation.as_of : null);
  const where = market ? ` for ${market}` : '';
  if (total == null || total <= 0) return `Fiber${where}: the routes this run read are in the JSON steps (get_fiber_intel).`;
  const atLeast = p._truncated === true ? 'at least ' : '';
  const part = shown != null && shown < total ? `, ${fmt(shown)} shown here` : '';
  return `Fiber: ${atLeast}${fmt(total)} route${total === 1 ? '' : 's'} on record${where}${part}`
    + ` (get_fiber_intel${d ? `, ingested as of ${d}` : ''}); route names and carriers are in the JSON steps.`;
}

/** "Time to power: 32.6 months (estimated_ttp_months on the queue rows shown)." from a returned figure, or ''. */
export function timingClause(steps, queueTtp) {
  const tl = steps.find((s) => s.tool === 'get_power_availability_timeline');
  if (!tl) return '';
  const own = isObj(tl.p) ? (num(tl.p.time_to_power_months) ?? num(tl.p.estimated_ttp_months)) : null;
  if (own != null && own > 0) return `Time to power: ${own} months (get_power_availability_timeline).`;
  if (queueTtp && num(queueTtp.lo) != null && num(queueTtp.hi) != null) {
    const { lo, hi } = queueTtp;
    return `Time to power: ${lo === hi ? lo : `${lo}-${hi}`} months (estimated_ttp_months on the queue rows shown).`;
  }
  return '';
}

/**
 * The headline with the side clauses. steps: lib/intent-answers.mjs readSteps rows ({ tool, args, p }).
 * queueTtp: that builder's { lo, hi } from the queue rows, or null.
 */
export function withLeadSideClauses(headline, { steps, queueTtp = null, env = process.env } = {}) {
  try {
    if (!leadSideClausesOn(env) || !Array.isArray(steps)) return headline;
    const h = typeof headline === 'string' ? headline.replace(/\s+$/, '') : '';
    const add = [];
    const fiber = steps.find((s) => s.tool === 'get_fiber_intel');
    if (fiber) {
      const c = FIBER_SAID.test(h) ? '' : fiberClause(fiber);
      if (c) add.push(c);
    } else {
      const fac = steps.find((s) => s.tool === 'search_facilities');
      const f = fac ? factsFromStep('search_facilities', fac.p, fac.args)[0] : null;
      const t = f && typeof f.text === 'string' ? f.text.trim() : '';
      if (t && !h.includes(t)) add.push(`Facilities: ${t}`);
    }
    if (!TTP_SAID.test(h)) { const t = timingClause(steps, queueTtp); if (t) add.push(t); }
    if (!add.length) return headline;
    return [h, ...add].filter(Boolean).join(' ');
  } catch (_) { return headline; }
}
