// Grok brain fix block 2026-12-08 (200 MW siting chain, VA/PJM), item 2.
//
// Market slugs disagreed across tools: get_market_dcpi_rank(market_slug=northern-virginia) answered market_slug
// "ashburn" (echoing only underscore-prefixed _requested_slug/_canonical_slug), analyze_site(location=northern-virginia)
// read the Ashburn row with resolved_from.market_slug "northern-virginia". The alias map itself is one table
// (dchub-backend util/market_aliases.DCPI_METRO_ALIASES, read by the rank, forecast, find_sites and the get_changes
// watchlist). This echoes it the same way everywhere: requested_slug + canonical_slug, set only when an alias moved
// the slug. Pure.
const _s = (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null);

export function slugEcho(requested, canonical) {
  const r = _s(requested), c = _s(canonical);
  return r && c && r !== c ? { requested_slug: r, canonical_slug: c } : {};
}

// A tool result that carries the backend's _requested_slug/_canonical_slug pair also gets the plain-named pair.
export function withSlugEcho(sc) {
  if (!sc || typeof sc !== 'object' || Array.isArray(sc) || sc.requested_slug || sc.canonical_slug) return sc;
  const e = slugEcho(sc._requested_slug, sc._canonical_slug);
  return Object.keys(e).length ? { ...sc, ...e } : sc;
}
