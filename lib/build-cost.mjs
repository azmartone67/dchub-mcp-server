// build-cost.mjs: what it costs to BUILD a data center (2026-12-02).
//
// "What does it cost per MW to build a liquid-cooled AI data center in 2026, and what comparable project budgets are
// there?" scored facility_search on "data center in 2026" and led "50 of 26,201 matching rows". A build-cost ask is not a
// facility list. DC Hub holds no construction unit costs ($/MW, $/sq ft) and must not imply one, but it does hold dated
// reporting on construction costs and announced project values. This module is the pure part:
//   * buildCostAsk(text): a construction cost / capex / budget ask about a data center. A colocation rate, a power or
//     land price, a fiber lateral or a power plant is another question and keeps its class.
//   * buildCostSequence({text, state}): the question against the intelligence corpus, announced project values beside it,
//     and the state's incentive (construction materials and equipment are what it exempts) when a state is named.
//   * buildBuildCostAnswer: says first that DC Hub publishes no unit cost, then names the dated sources it read. Never a
//     $/MW of its own: a headline value over a headline MW mixes shells, chips and land.
// PURE: no I/O, never throws.

import { stateName } from './reach-answers.mjs';

export const BUILD_COST_CLASS = 'build_cost';
export const BUILD_COST_NOTE = 'DC Hub doesn\'t publish data-center construction unit costs ($/MW or $/sq ft), so none is quoted from it. '
  + 'It covers dated reporting on construction costs, announced project values, and the site drivers of a budget: power, fiber, incentives and permitting.';

const DC_RE = /\b(?:data\s*cent(?:er|re)s?|hyperscal\w*|ai\s+(?:campus|factory|facility)|(?:powered|warm)\s+shell)\b/i;
const COLO_RE = /\b(?:colo|colocation|co-location|cages?|cabinets?|lease|leasing|rent)\b/i;
// The thing built is not the data center.
const OTHER_BUILD_RE = /\b(?:build\w*|construct\w*|lay(?:ing)?|extend\w*)\s+(?:(?:an?|the|new|out|of|dark|long[-\s]haul|\d+\s*(?:kv|mw|miles?|km))\s+)*(?:fib(?:er|re)|laterals?|lead-?ins?|transmission|substations?|gas\b|pipelines?|power\s+plants?|solar|wind|batter(?:y|ies)|generation|roads?)|\b(?:fib(?:er|re)|lateral|transmission|substation|pipeline)\s+(?:construction|build)\b/i;
// "power cost", "land price": the cost of an input, not of the build.
const COST = '(?<!\\b(?:power|electricity|energy|land|water|gas|operating|labou?r)\\s)(?:costs?|capex|budgets?|prices?|how\\s+much|\\$)';
const TO_BUILD_RE = new RegExp(COST + '[^.?!]{0,80}\\b(?:to|for)\\s+(?:build\\w*|construct\\w*|develop\\w*|fit(?:ting)?\\s*out)\\b', 'i');
const TAX_RE = /\b(?:tax(?:es)?|incentives?|abatements?|exemptions?)\b/i;
const ASK_RES = [
  /\b(?:construction|building|build|build[-\s]?out|fit[-\s]?out|capital|development)\s+(?:costs?|budgets?|capex|prices?|expenditures?)\b/i,
  TO_BUILD_RE,
  new RegExp('\\b(?:build\\w*|construct\\w*)\\b[^.?!]{0,80}' + COST + '(?:[^.?!]{0,20}(?:\\bper\\b|/)\\s*(?:mw|megawatts?|kw|kilowatts?|sq(?:uare)?\\s*(?:ft|foot|feet))\\b)', 'i'),
  /\bcapex\b/i,
  /\b(?:project|comparable)\s+budgets?\b/i,
];

export function buildCostAsk(text) {
  try {
    const t = String(text || '').slice(0, 1000);
    if (!DC_RE.test(t) || COLO_RE.test(t) || OTHER_BUILD_RE.test(t)) return false;
    // A tax or incentive ask that mentions construction costs is the incentive question.
    if (TAX_RE.test(t) && !TO_BUILD_RE.test(t)) return false;
    return ASK_RES.some((re) => re.test(t));
  } catch (_e) { return false; }
}

export function buildCostSequence({ text = '', state = null } = {}) {
  const st = typeof state === 'string' && /^[A-Z]{2}$/.test(state) ? state : null;
  const place = st ? ` in ${stateName(st)}` : '';
  const q = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'data center construction cost per MW';
  const seq = [
    { step: 1, tool: 'semantic_search', depends_on: [], estimated_calls: 1,
      why: 'Dated reporting on data-center construction costs, searched with the question as asked. DC Hub publishes no unit cost of its own.',
      args_hint: { query: q, k: 8 } },
    { step: 2, tool: 'semantic_search', depends_on: [], estimated_calls: 1,
      why: `Announced data-center projects with a stated value${place}: comparables, each as its source reports it.`,
      args_hint: { query: `data center project investment value MW construction${place}`, k: 8 } },
  ];
  if (st) seq.push({ step: 3, tool: 'get_tax_incentives', depends_on: [], estimated_calls: 1,
    why: `The ${st} incentive: what it exempts (construction materials, equipment) changes the budget.`, args_hint: { state: st } });
  return seq;
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
function payloadOf(e, full) {
  const v = (full && full.get && full.get(e)) || e.result;
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}
const ran = (e) => !!e && (e.status === 'executed' || e.status === 'gated_preview');
const MONEY_RE = /[$€£]\s?\d|\b(?:costs?|capex|budgets?|spending)\b/i;

/** One line per source: its headline, its publisher and its date. Only rows about money, search order kept. */
function sourceLines(p, seen, max) {
  const out = [];
  for (const r of Array.isArray(p && p.results) ? p.results : []) {
    if (out.length >= max) break;
    const c = isObj(r) && isObj(r.cite) ? r.cite : {};
    const title = String(c.title || (isObj(r) && r.title) || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const d = day(c.published_at) || day(isObj(r) ? r.published_at : null) || day(isObj(r) ? r.as_of : null);
    if (!title || !d || !MONEY_RE.test(title) || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    out.push({ text: `"${title}" (${c.source ? `${c.source}, ` : ''}${d})`, as_of: d });
  }
  return out;
}

export function buildBuildCostAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== BUILD_COST_CLASS) return null;
    const ex = (Array.isArray(executed) ? executed : []).filter((e) => e && e.tool === 'semantic_search');
    const seen = new Set();
    const lines = [];
    for (const e of ex) if (ran(e)) lines.push(...sourceLines(payloadOf(e, fullByEntry), seen, 4));
    const tax = (Array.isArray(executed) ? executed : []).find((e) => e && e.tool === 'get_tax_incentives');
    const st = (tax && tax.args && typeof tax.args.state === 'string' && tax.args.state) || ctx.state || null;
    const asOf = lines.map((l) => l.as_of).sort()[0] || null;
    const headline = BUILD_COST_NOTE + (lines.length
      ? ` Reporting it holds on the question: ${lines.slice(0, 3).map((l) => l.text).join('; ')}.`
      : ' The search for dated cost reporting returned nothing to cite in this run.');
    return {
      kind: BUILD_COST_CLASS, requested_mw: null, geography: st || 'not place-specific',
      headline, verdict: null,
      evidence: lines.slice(3).map((l) => l.text),
      not_established: [
        'No $/MW or $/sq ft figure is established: take unit costs from a published cost guide or a contractor estimate, and cite it.',
        'An announced project value is not a construction budget: it can include chips, land and later phases, so it is not divided by MW here.',
      ],
      out_of_scope: 'construction_unit_costs',
      as_of: asOf, relay: null,
      source: `Source: the publishers named, found through DC Hub (dchub.cloud)${asOf ? `, oldest dated ${asOf}` : ''}`,
    };
  } catch (_e) { return null; }
}
