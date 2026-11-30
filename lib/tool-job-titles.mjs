// tool-job-titles.mjs: /mcp tool titles that name the user's job (Grok -> Brain 2026-11-29, list-to-call conversion item 1).
//
// WHY. retention connect_to_call (read 2026-11-29T10:25:24Z, listed_since 2026-11-28T08:26:30Z): claude listed 279 /
// listed+called 3, cursor 33 / 0. The handshake works; agents list the tools and do not pick one. Titles such as
// "Grid Intelligence" name the data set, not the question, so the eleven tools with the most upgrade-signal sessions
// (funnel top_signal_tools_30d, plus the execute_plan front door) now carry a title that names the job.
//
// ★ FROZEN PROFILES. The directory profiles (/mcp/claude, /mcp/muse, /mcp/chatgpt; lib/chatgpt-directory.mjs
// directoryToolsList) copy each tool's title from the /mcp listing. They are under directory review with pinned
// listings, so they keep DIRECTORY_FROZEN_TITLES, the titles that shipped before this change. Changing a frozen
// profile's titles is Jonathan's decision and may need a portal note (test/tool-job-titles.test.mjs pins both).
// No plan names, prices or counts here.

export const JOB_TITLES = Object.freeze({
  execute_plan: 'Answer a data center or energy question',
  analyze_site: 'Score a data center site',
  get_interconnection_queue: 'Look up an interconnection queue',
  get_grid_intelligence: 'Check grid headroom and time-to-power',
  get_energy_prices: 'Look up data center power and gas prices',
  rank_markets: 'Rank data center markets',
  get_market_intel: 'Brief a data center market',
  get_pipeline: 'Show the construction pipeline',
  get_fiber_intel: 'Check fiber routes and carriers',
  compare_sites: 'Compare data center sites',
  get_grid_data: 'Get live grid demand and fuel mix',
});

// The titles these tools had on every surface before 2026-11-29. The directory profiles keep them.
export const DIRECTORY_FROZEN_TITLES = Object.freeze({
  execute_plan: 'Execute Plan',
  analyze_site: 'Analyze Site',
  get_interconnection_queue: 'Interconnection Queue',
  get_grid_intelligence: 'Grid Intelligence',
  get_energy_prices: 'Energy Prices',
  rank_markets: 'Rank Markets',
  get_market_intel: 'Market Intelligence',
  get_pipeline: 'Construction Pipeline',
  get_fiber_intel: 'Fiber Intelligence',
  compare_sites: 'Compare Sites',
  get_grid_data: 'Live Grid Data',
});
