// Grok brain fix block 2026-12-08 (200 MW siting chain, VA/PJM), item 1b.
//
// execute_plan's siting answers named their market only inside executed[n].args.market_slug (the slug the
// planner minted, "northern-virginia"), while get_market_dcpi_rank answered for "ashburn". An agent chaining
// the plan into get_market_dcpi_rank / find_sites had no top-level slug to pass. Every siting-class answer now
// carries market_slug (the first market a market step answered for, as that step echoed it) and market_slugs[]
// (every one, for a state-level ask), plus requested_market_slugs when an alias moved one. A plan whose market
// steps did not answer gets no keys. Pure.
export const PLAN_SLUG_CLASSES = new Set(['capacity_search', 'site_analysis', 'siting_search', 'fiber_power_pairing',
  'hosting_capacity', 'market_outlook', 'market_ranking', 'market_comparison', 'dc_power_place']);
const MARKET_TOOLS = new Set(['get_market_dcpi_rank', 'get_market_intel', 'predict_market_trajectory']);
const PLACEHOLDER = /[<>]/;

const _read = (v) => {
  if (typeof v === 'string') { try { return JSON.parse(v); } catch (_e) { return null; } }
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
};
const _slug = (v) => (typeof v === 'string' && v.trim() && !PLACEHOLDER.test(v) ? v.trim().toLowerCase() : null);

export function planMarketSlugs(intentClass, executed, fullByEntry) {
  if (!PLAN_SLUG_CLASSES.has(intentClass) || !Array.isArray(executed)) return {};
  const slugs = [], requested = [];
  for (const e of executed) {
    if (!e || !MARKET_TOOLS.has(e.tool) || !(e.status === 'executed' || e.status === 'gated_preview')) continue;
    const p = _read((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result) || {};
    const a = e.args || {};
    const asked = _slug(a.market_slug) || _slug(a.market);
    const got = _slug(p.market_slug) || _slug(p._canonical_slug) || asked;
    if (!got) continue;
    if (!slugs.includes(got)) slugs.push(got);
    if (asked && asked !== got && !requested.includes(asked)) requested.push(asked);
  }
  // No market step answered: nothing is added (the answer keeps its shape).
  if (!slugs.length) return {};
  return {
    market_slug: slugs[0],
    market_slugs: slugs,
    ...(requested.length ? { requested_market_slugs: requested } : {}),
    market_slug_basis: 'the market slug(s) the plan\'s market steps answered for; pass one to get_market_dcpi_rank or find_sites(market=)',
  };
}
