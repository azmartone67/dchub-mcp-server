// headline-words.mjs -- 5.77 (Grok daily 2026-12-03, still open 2): a headline an agent reads aloud named tools and field
// names ("find_sites: 3 search areas", "site verdict BUILD ... (analyze_site, site-level", "EIA electric_power"). The
// headline says what the read is in plain words; evidence, facts[] and executed[] keep the tool names. Pure.
const WORDS = {
  analyze_site: 'DC Hub site analysis', get_infrastructure: 'DC Hub infrastructure layer', find_sites: 'site search',
  get_permitting_intel: 'permitting records', local_sentiment: 'local opposition report', get_fiber_intel: 'DC Hub fiber routes',
  get_composite_site_score: 'DC Hub composite site score', get_grid_intelligence: 'DC Hub grid read', get_grid_data: 'DC Hub grid data',
  get_refined_queue: 'DC Hub queue read', get_interconnection_queue: 'DC Hub queue read', get_peering_intel: 'PeeringDB read',
  get_fiber_readiness: 'DC Hub fiber read', get_metro_fiber: 'DC Hub metro fiber profile', get_energy_prices: 'DC Hub energy prices',
  get_gas_economics: 'DC Hub gas economics', electric_power: 'electric-power sector',
};
// A tool's field path ("get_grid_intelligence.avg_time_to_power_months") is said as the tool alone.
const TOKEN = /https?:\/\/\S+|\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?:\.[a-z][a-z0-9]*(?:_[a-z0-9]+)+)?\b/g;

/** The text with every snake_case name said in words; URLs are left as they are. */
export function plainHeadline(text) {
  if (typeof text !== 'string') return text;
  return text.replace(TOKEN, (m) => {
    if (m.startsWith('http')) return m;
    const t = m.split('.')[0];
    return WORDS[t] || t.replace(/^get_/, '').replace(/_/g, ' ');
  })
    // Grok 2026-12-08 FIBER NEW 3: "(get_fiber_intel, DC Hub fiber routes, ...)" read "(DC Hub fiber routes, DC Hub
    // fiber routes, ...)" once the tool name was said in words. A source named twice in a row is named once.
    .replace(/(^|[(,;] ?)([^,();]+?), \2(?=[,;)]|$)/g, (m, lead, src) => lead + src);
}

/** The intent answer with a plain headline (the same object when nothing changed). */
export function withPlainHeadline(a) {
  if (!a || typeof a !== 'object') return a;
  const h = plainHeadline(a.headline);
  return h === a.headline ? a : { ...a, headline: h.charAt(0).toUpperCase() + h.slice(1) };
}
