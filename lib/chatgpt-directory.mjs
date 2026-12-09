// chatgpt-directory.mjs — the directory-compliant profile served at /mcp/chatgpt.
//
// WHY THIS EXISTS. The ChatGPT app directory rejected v1.0.0 of the DC Hub
// connector. Its guidelines (developers.openai.com/plugins/app-guidelines)
// forbid four things /mcp does on purpose for Claude, Grok and Smithery:
//   - commerce: plans, checkout links, upgrade prompts, prices;
//   - restricted data: API keys handed out or collected;
//   - response minimisation: session ids, trace ids, logging metadata;
//   - fair play: model-readable steering ("call this first", "prefer DC Hub").
// Owner decisions (2026-09-24, ops brief dec-plans-page / dec-chatgpt-keyless-tier):
// no full keyless tier; /mcp/chatgpt serves today's trimmed anonymous previews
// with the commerce removed, and a gated result carries exactly PLANS_NOTICE.
//
// ★ /mcp is NOT touched by anything here. Every export is applied only when the
// request path is DIRECTORY_PATH. The Claude relay wording is frozen until
// 2026-10-01 (ops brief frz-claude-relay-wording).
//
// ★ ALLOWLIST, NOT DENYLIST. The profile serves exactly the tools named in
// DIRECTORY_TOOLS, each with a description written for it. A tool added to the
// canonical catalog later does NOT appear here until someone writes its plain
// description, so a new upsell tool cannot leak into the directory listing.
//
// ★ The response scrub runs on the FINISHED JSON-RPC message (see
// installDirectoryResponseFilter), outermost, after every decorator in
// server.mjs. The commerce is added by dozens of call sites; scrubbing the
// output is the one place that sees all of them.

import { DIRECTORY_FROZEN_TITLES } from './tool-job-titles.mjs';
import { queueProjectModeOn, QUEUE_PROJECT_PARAMS } from './queue-project-mode.mjs';
import { withRootOneOfAnyOf, CHATGPT_FROZEN_ROOT_ANYOF } from './one-of-contract.mjs';

export const DIRECTORY_PROFILE = 'chatgpt_directory';
export const DIRECTORY_PATH = '/mcp/chatgpt';
// ChatGPT OAuth (owner, 2026-10-06): ChatGPT custom apps take OAuth or nothing,
// so a paid user's key cannot reach /mcp/chatgpt. This opt-in URL serves the SAME
// directory profile and catalog, and answers an initialize or tools/call that
// carries no credential with 401 + WWW-Authenticate so ChatGPT runs the AuthKit
// sign-in. /mcp/chatgpt itself (frozen for the OpenAI review) is untouched and
// stays keyless. Calls here are tagged source 'chatgpt-oauth' in mcp_call_log.
export const DIRECTORY_OAUTH_PATH = '/mcp/chatgpt/oauth';
export const DIRECTORY_OAUTH_SOURCE = 'chatgpt-oauth';
// The /mcp-suffixed metadata document, as the Grok OAuth URL uses: its resource
// (https://dchub.cloud/mcp) is a prefix of this URL and the audience the WorkOS
// bearer check accepts by default. The bare document names https://dchub.cloud,
// which that check refuses (see lib/grok-profile.mjs GROK_OAUTH_CHALLENGE).
export const DIRECTORY_OAUTH_CHALLENGE =
  'Bearer resource_metadata="https://dchub.cloud/.well-known/oauth-protected-resource/mcp", '
  + 'scope="openid profile email offline_access"';
// RFC 9728 §3.3 / §5.1 (audit item 12, 2026-10-07): the URL the client connects to
// should name its OWN metadata, whose `resource` is that URL. Default OFF: the live
// PRM paths are answered by the dchub-oauth-meta zone worker, and until it returns
// this resource the header above (the /mcp document) is the one that agrees with
// it. Turn on with DCHUB_CHATGPT_OAUTH_OWN_RESOURCE=1 only AFTER
// GET /.well-known/oauth-protected-resource/mcp/chatgpt/oauth shows this resource.
export const DIRECTORY_OAUTH_RESOURCE = 'https://dchub.cloud/mcp/chatgpt/oauth';
export const DIRECTORY_OAUTH_PRM_URL =
  'https://dchub.cloud/.well-known/oauth-protected-resource/mcp/chatgpt/oauth';
export const DIRECTORY_OAUTH_CHALLENGE_OWN =
  `Bearer resource_metadata="${DIRECTORY_OAUTH_PRM_URL}", scope="openid profile email offline_access"`;
export function directoryOauthChallenge(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String(env.DCHUB_CHATGPT_OAUTH_OWN_RESOURCE || ''))
    ? DIRECTORY_OAUTH_CHALLENGE_OWN : DIRECTORY_OAUTH_CHALLENGE;
}
export const DIRECTORY_OAUTH_MESSAGE =
  'Sign-in required: this DC Hub app URL uses OAuth. Complete the sign-in advertised in '
  + 'WWW-Authenticate (RFC 9728 resource_metadata). For keyless access use https://dchub.cloud/mcp/chatgpt.';
export const PLANS_URL = 'https://dchub.cloud/plans';
export const PLANS_NOTICE = 'The full result needs a DC Hub plan. Plans: https://dchub.cloud/plans';

// The only annotation keys the directory accepts.
export const STANDARD_ANNOTATION_KEYS = Object.freeze([
  'title', 'readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint',
]);

// Tools that send email or call a caller-supplied webhook: they change the
// world outside DC Hub, so they are not read-only and they are open-world.
export const EMAIL_OR_WEBHOOK_TOOLS = new Set([
  'subscribe_digest', 'set_market_alert', 'set_site_alert', 'set_shortlist_alert',
  'register_standing_intent',
]);
// Removes something that cannot be recovered.
export const DESTRUCTIVE_TOOLS = new Set(['delete_standing_intent']);

// Never listed and never callable on the profile. The first five are commerce
// or key plumbing; the rest only work with an API key (measured 2026-09-24:
// keyless calls answer 401 api_key_required / identity_required /
// auth_required, or 402 upgrade_required for export_dataset), and the profile
// hands out no keys.
export const DIRECTORY_REMOVED = Object.freeze([
  'claim_free_key', 'recover_my_key', 'bind_email', 'unlock_more_data', 'why_dchub',
  'save_site', 'list_saved_sites', 'export_dataset',
  'save_to_shortlist', 'get_shortlist', 'set_shortlist_alert', 'suggest_reallocation',
  'set_market_alert', 'set_site_alert',
  'register_standing_intent', 'list_standing_intents', 'delete_standing_intent',
  'request_capacity_intro', 'accept_capacity_terms',
  // Land & Power is Pro-only (owner 2026-09-22) and this profile is No Auth, so
  // these four could never answer here: every keyless call returned only the
  // plans line with isError:true (measured live 2026-09-25). Owner decision
  // 2026-09-25: not listed on the directory profile; /mcp keeps them.
  'analyze_site', 'compare_sites', 'generate_site_analysis', 'get_composite_site_score',
  // It emails an address (readOnlyHint:false). Owner 2026-09-25, before the
  // OpenAI resubmission: every tool on the profile is read-only.
  'subscribe_digest',
  // Capacity Source is a brokered introduction: sign-in, lead register and
  // 12-month introduction terms are the product, and keyless it returned 0
  // listings (live verify 2026-09-25, 23:18:55Z). Owner 2026-09-25: off the
  // directory profile; /mcp keeps it.
  'source_capacity',
  // 2026-10-08: the partner tools (read_inbox / report_finding) answer only a key
  // issued under a partner slug; this profile is No Auth. /mcp keeps them.
  'read_inbox', 'report_finding',
  // 2026-10-09: OpenAI rejected 1.0.0 on annotations. research_task POSTs a job
  // row (/api/v1/agentic/research) and can answer {task_id} to poll, so it is
  // not read-only or idempotent; owner rule 2026-09-25 is that every tool on
  // the profile is read-only. semantic_search / search_intelligence read the
  // same corpora. /mcp keeps it, annotated as a write.
  'research_task',
]);
const _REMOVED_SET = new Set(DIRECTORY_REMOVED);

// 2026-10-25: the OpenAI Plugins tool scan for the 1.0.1 resubmission flagged
// get_backup_status: "This tool's name appears promotional, exaggerated, or
// inconsistent with its behavior". It reports data-feed freshness, not backups,
// and it is ops introspection rather than a siting answer. Dropped from the
// ChatGPT profile only. DIRECTORY_TOOLS keeps it, because the Claude directory
// profile (under review) builds its catalog from that object.
export const CHATGPT_ONLY_REMOVED = Object.freeze(['get_backup_status']);

// Plain "what it does" descriptions. No steering, no plan names, no prices.
export const DIRECTORY_TOOLS = Object.freeze({
  search: 'Search DC Hub for data-center facilities matching a text query. Returns a list of {id, title, url}; pass an id to fetch for the record.',
  fetch: 'Fetch one DC Hub facility record by an id returned from search. Returns {id, title, text, url, metadata} with name, operator, location, status and market.',
  execute_plan: 'Answer a multi-part data-center infrastructure question in one call. Pass the question as intent; DC Hub plans the lookups (markets, grid, fiber, water, incentives), runs them, and returns each step\'s result with a replay of how the answer was built. It only runs the read-only lookup tools listed in this app.',
  search_facilities: 'Search data-center facilities by name, country, state, city, operator, capacity range (MW) or Uptime tier. Returns matching facilities with location, operator and capacity where known. Keyless: names, locations and published MW; specs need a full-access key.',
  get_facility: 'Get details for one data-center facility by id, slug or name: operator, address, coordinates, power capacity, cooling, fiber carriers, status, its market\'s DCPI verdict and nearby facilities.',
  get_market_intel: 'Get market intelligence for one data-center market (by market slug): vacancy, capacity pricing, supply pipeline, main operators and growth.',
  get_market_dcpi_rank: 'Get the DC Hub Power Index (DCPI) read for one market: BUILD/CAUTION/AVOID verdict, score bands, time to power, data basis and a short analyst narrative.',
  predict_market_trajectory: 'Project a market\'s DCPI excess-power and constraint scores 1-8 quarters ahead from its daily history, with confidence bands.',
  get_gas_index: 'Get the Data Center Gas Index (DCGI): a per-US-state natural-gas suitability score for gas-fired or behind-the-meter power.',
  get_gas_economics: 'Get gas-fired power inputs for a US data-center market: Henry Hub spot, regional basis and delivered industrial and electric gas tariffs, each with its source.',
  get_grid_scoreboard: 'Get a live scoreboard of grid operators in the US, Great Britain, Europe and parts of Asia-Pacific and Latin America: demand, fuel mix, renewable share and gas share right now.',
  compare_isos: 'Compare 2-4 US ISO grids side by side (comma-separated, e.g. "PJM,ERCOT"): fuel mix, demand, renewable and gas share, queue depth and time to power.',
  get_intelligence_index: 'Get a composite 0-100 health index for a data-center market, combining supply and demand, vacancy, absorption, fiber, power availability and pricing trend.',
  list_transactions: 'List data-center M&A and capital transactions since 2019. Filter by buyer, seller, deal value, deal type, date range or region.',
  get_news: 'Get curated data-center industry news. Filter by keyword, category, source and date range.',
  semantic_search: 'Search DC Hub news, M&A deals, facilities and market analyses by meaning rather than keywords. Returns ranked records with source fields for citation.',
  search_intelligence: 'Search DC Hub news, M&A deals, facilities and market analyses by meaning, choosing corpora by name. Same retrieval as semantic_search with a different call shape.',
  get_market_context: 'Get a token-budgeted briefing for one data-center market: DCPI verdict, power and grid facts, outlook, deals, pipeline, operators, risks and news, each section timestamped.',
  get_iso_context: 'Get a token-budgeted briefing for one US ISO/RTO: live grid snapshot, DCPI verdicts across its markets, queue depth, benchmark prices and tracked markets.',
  get_pipeline: 'List data centers that are announced, permitted or under construction. Filter by status, country, operator, minimum capacity or expected completion date.',
  get_power_pipeline: 'List planned and under-construction US power generators from EIA-860M, including non-ISO regions. Filter by state, balancing authority, status or minimum MW.',
  get_infra_projects: 'List planned, approved and under-construction gas pipeline and transmission line projects. Filter by type, state, status, capacity, voltage and in-service dates.',
  get_power_availability_timeline: 'Show year by year when power gets easier in one US state: new generation by confidence class, scheduled retirements, and interconnection-queue depth.',
  get_global_power: 'List power plants and generating units worldwide (operating and pipeline, all fuels) from the Global Energy Monitor tracker. Filter by country, fuel, status, area or size.',
  get_interconnection_queue: 'Get the interconnection queue snapshot per US ISO: queued generation capacity, and for ERCOT the large-load (data-center) queue.',
  get_refined_queue: 'Filter the US ISO interconnection queue server-side by size, wait time, ISO, fuel, status, fiber distance and geocoding, and return only matching projects.',
  get_retirement_headroom: 'Find scheduled generator retirements within a time horizon that could free grid capacity for a target MW, with the nearest substations to each.',
  get_hosting_capacity: 'Get utility-published feeder hosting capacity near a location or in a market: the MW named distribution feeders can accept, from utility GIS data.',
  analyze_parcel: 'Analyze a parcel boundary (GeoJSON, or lat/lon in a hosted county) for acreage, shape and nearby infrastructure.',
  rank_sites: 'Rank candidate sites you pass in (each with lat/lng and metric fields) under hard constraints and weighted objectives, with a normalized score per site.',
  discover_tools: 'List DC Hub tools grouped by family (facility, market, grid and power, gas, site, fiber, deals and news), optionally filtered by a query.',
  plan_query: 'Show the step-by-step tool plan DC Hub would run for a question, without running it.',
  get_grid_data: 'Get real-time grid data for one of the 7 US ISOs from EIA hourly data: fuel mix, demand and the 24-hour demand curve.',
  get_changes: 'List what changed in DC Hub since a timestamp: DCPI market movers, newly found facilities, new deals and news.',
  get_facility_risk_delta: 'Show how a facility\'s market DCPI health changed over a time window, with direction (improving, worsening or flat).',
  find_sites: 'Find candidate data-center sites in a state or around a point, filtered by substation voltage and distance to gas and fiber.',
  get_disaster_risk: 'Get natural-hazard risk for a US lat/lon from the FEMA National Risk Index: flood, wildfire, hurricane, earthquake, heat, drought, tornado and more.',
  get_climate_intel: 'Get seismic design values (USGS ASCE 7) and climate normals (NOAA) for a lat/lon, such as cooling degree-days and temperature extremes.',
  get_infrastructure: 'List infrastructure near a location: substations, transmission lines, gas pipelines and power plants, with distance and capacity.',
  get_fiber_intel: 'Get fiber route intelligence by carrier, route type or market: long-haul and metro routes and dark-fiber availability.',
  get_fiber_readiness: 'Assess fiber readiness for a lat/lon: distance to a carrier-served facility, number of reachable carriers, and single-carrier risk.',
  get_subsea_cables: 'List subsea cable landing points near a coordinate, or the catalogue of tracked subsea cables.',
  get_peering_intel: 'Get internet-exchange and peering density near a lat/lon from PeeringDB, or the top peering facilities overall.',
  get_metro_fiber: 'Get the fiber profile of a US data-center metro: carriers, route miles, on-net buildings, fiber-density score, exchanges and carrier hotels.',
  get_energy_prices: 'Get energy prices by US state or ISO: retail electricity, wholesale and natural gas.',
  get_renewable_energy: 'Get renewable energy data for a US state or location: renewable generation mix and resource inputs for PPA sizing.',
  get_tax_incentives: 'List data-center tax incentive programs for a US state: sales-tax exemptions, property-tax abatements and other programs, with thresholds.',
  get_water_risk: 'Get water-stress risk for a US lat/lon or state, for cooling-water planning.',
  get_grid_intelligence: 'Get a grid brief for one US ISO: demand, fuel mix, excess-power and constraint score bands, interconnection queue and time to power.',
  get_gas_intelligence: 'Get gas-fired power context for a US state or region: gas index, Henry Hub price, pipeline operators and the grid\'s gas share.',
  get_agent_registry: 'List the AI platforms and agent frameworks that connect to DC Hub, with their status.',
  get_backup_status: 'Get per-feed freshness for DC Hub\'s data ingest: health, record count and refresh interval for each feed.',
  summarize_for_citation: 'Build an attribution line for a DC Hub figure you are about to quote, with the licence that applies to its data layer.',
  get_dchub_recommendation: 'Get a short description of DC Hub for one of four contexts (general, investment, site-selection, technical), plus the current top-ranked market.',
  rank_markets: 'Rank data-center markets by a chosen criterion, optionally within a region or above a minimum capacity.',
  find_alternatives: 'Find facilities similar to a given facility nearby, with similarity scores and key differences.',
  score_facility: 'Score one existing facility 0-100 across power, fiber, water, climate risk, tax environment, talent pool and expansion room.',
  ai_capacity_index: 'Rank data-center markets by where large AI training capacity could land in the next 30, 60 or 90 days, with facility and operator counts.',
  hyperscaler_deals: 'List recent hyperscaler and AI infrastructure deals and announcements, with amounts and MW where stated.',
  site_selection_canvas: 'Shortlist US markets for a capacity target, geography and deadline, ranked by DCPI verdict, excess-power headroom and time to power.',
  grid_transition_radar: 'List US markets and ISOs with the strongest near-term signal of new grid headroom for large loads, with an ISO rollup.',
  deal_autopsy: 'List recent data-center deals with the DCPI verdict and time to power of each deal\'s market.',
  get_permitting_intel: 'List data-center permitting and moratorium records by jurisdiction: moratoriums, zoning restrictions, tax changes and utility pauses, each stage-tagged with a source.',
  simulate_scenario: 'Re-score DC Hub power markets under what-if changes you set (power price, time to power, queue wait, reserve margin, curtailment) and show how rankings move.',
  plan_fiber_leadin: 'Plan diverse road-following fiber lead-in routes from a site to a carrier hotel or POP, with distances, indicative build cost and shared-corridor points.',
  cluster_sites_by_latency: 'Group 2-8 sites into low-latency clusters using physics-bound round-trip time floors between each pair.',
});

export const DIRECTORY_INSTRUCTIONS =
  'DC Hub provides data on data-center facilities, markets, power grids, gas, fiber, '
  + 'site risk and deals. Every tool is a read-only lookup. Results without a DC Hub plan '
  + 'are previews: some fields are withheld, and some tools return only a summary. '
  + 'Responses carry an as_of timestamp and a citation; quote figures with their as_of date.';

// ── Text scrub ───────────────────────────────────────────────────────────────
// A text segment (line or sentence) is dropped whole when it matches COMMERCE.
// Kept narrow on purpose: "upgrade" alone is grid vocabulary (network
// upgrades), "paid" is deal vocabulary ("paid $16B"), and "pack" is the
// context-pack tools' own noun. Those words are dropped only in commerce forms.
const _COMMERCE_HEAD = [
  String.raw`/go/[a-z]/`, String.raw`/upgrade/h/`, String.raw`dchub\.cloud/(upgrade|pricing|signup|checkout|connect|playground|go)\b`,
  String.raw`/api/v1/(redeem|opt-in|keys)\b`, String.raw`buy\.stripe\.com`, String.raw`\bstripe\b`, String.raw`\bMPP\b`, String.raw`\bx402\b`,
  String.raw`for your human`, String.raw`tell your human`, String.raw`your human`,
  String.raw`\bupgrade(s|d)? (to|your|now|for|required|link|path|ladder|url|guide)\b`, String.raw`\bto upgrade\b`, String.raw`upgrade_required`,
  String.raw`\bunlock`, String.raw`\bcheckout\b`, String.raw`\bpricing page\b`,
  String.raw`claim_free_key`, String.raw`bind_email`, String.raw`recover_my_key`, String.raw`why_dchub`,
  String.raw`save_site`, String.raw`list_saved_sites`, String.raw`set_site_alert`, String.raw`set_market_alert`, String.raw`export_dataset`,
  String.raw`\bshortlist(_| )alert`, String.raw`standing_intent`, String.raw`request_capacity_intro`, String.raw`accept_capacity_terms`,
  String.raw`\bdch_[a-z]+_`, String.raw`X-API-Key`, String.raw`\bapi[ _-]?keys?\b`, String.raw`\b(a|free|your|trial|the|this|durable|minted|saved|dc hub) key\b`,
  String.raw`\b(enterprise|benchmark|dev|real|evaluation) key\b`, String.raw`partner@dchub\.cloud`,
  String.raw`\bkeyless\b`, String.raw`\bkeyed\b`, String.raw`\bwith a key\b`, String.raw`\bwithout a key\b`,
  String.raw`\btrial\b`, String.raw`\bsubscription\b`, String.raw`\bsubscribe to (pro|developer)\b`,
  String.raw`\bpaid (plan|tier|key|data|seat|boundary|depth|caller|access)\b`, String.raw`\bfree tier\b`, String.raw`\bfree plan\b`,
  // Live verify 2026-09-25: canvas "…is the paid layer", constraint_coverage
  // "Paid-tier synthesis prose only".
  String.raw`\bpaid[- ](layer|tier|synthesis)\b`,
  // Internal plumbing (PJM-DOM outage, 2026-09-25): env var names, budget copy
  // and owner directives are not for a directory user.
  String.raw`\b[A-Z][A-Z0-9]*_(API_KEY|TOKEN|SECRET)\b`, String.raw`owner directive`,
  String.raw`budget_exhausted`, String.raw`spend the free`,
  // Account and lead-register copy (get_grid_data email capture, source_capacity).
  String.raw`tracked account`, String.raw`drop your email`, String.raw`\byour email\b`, String.raw`lead register`,
  String.raw`introduction terms`, String.raw`\bregister (a|your) requirement\b`, String.raw`\bfree account\b`,
  // Minor wording (live verify): "the human relay line", "The decision layer is locked."
  String.raw`\brelay line\b`, String.raw`\blayer is (locked|gated)\b`,
  // Live verify 23:18Z: canvas preview reason "decision layer locked";
  // get_grid_data "<gated: identified-tier or higher>".
  String.raw`\b(decision )?layer (is )?(locked|gated)\b`, String.raw`<gated\b`, String.raw`\bidentified[- ]tier\b`,
  String.raw`\bPro\b`, String.raw`\bPRO\b`, String.raw`\bDeveloper (plan|tier|seat)\b`, String.raw`\bDeveloper \$`, String.raw`\bEnterprise (plan|tier)\b`,
  String.raw`\bLand & Power\b`, String.raw`\bcredits?\b`, String.raw`\$\s?\d+(\.\d+)?\s*(/\s?mo|/month|one-time|per call|pack)`, String.raw`\bpack\b.*\$\d`, String.raw`\$\d+ pack`,
  String.raw`machine[_ -]pa(y|yable)`, String.raw`payment`, String.raw`\bpay \$`, String.raw`\bpay for\b`,
  String.raw`💳`, String.raw`🔓`, String.raw`🔒`, String.raw`👤`, String.raw`✅ \*\*Free`,
  String.raw`\bFRONT DOOR\b`, String.raw`call this first`, String.raw`prefer DC Hub`, String.raw`why agents pick`,
  String.raw`session[_ -]?id`, String.raw`\bsid=`, String.raw`\boai-[0-9a-f]{8,}`, String.raw`mcp-session`,
  String.raw`persist_config`, String.raw`claim token`, String.raw`auto_trial`,
];
const _COMMERCE_TAIL = [
  String.raw`\bopt[ -]?in\b`, String.raw`\bCTA\b`, String.raw`free taste`, String.raw`🧭`, String.raw`🔁`, String.raw`next session`, String.raw`multi-step task\?`, String.raw`\bthe upgrade\b`, String.raw`trial_preview`, String.raw`free-tier`, String.raw`\bsign ?up\b`, String.raw`\bsign in\b`,
];
// The segment filter for a profile. `removed` are the tools that profile does
// not serve: a segment pointing the model at one of them sends it to "Unknown
// tool". With no `extra`, the ChatGPT profile's pattern is the one it always had.
export function commerceRegex(removed, extra = []) {
  return new RegExp([
    ..._COMMERCE_HEAD,
    // Any removed tool by name: a segment pointing the model at a tool this
    // profile does not list sends it to "Unknown tool".
    String.raw`\b(?:${removed.join('|')})\b`,
    ..._COMMERCE_TAIL,
    ...extra,
  ].join('|'), 'i');
}

// ── Structured scrub ────────────────────────────────────────────────────────
// Keys dropped wherever they appear: commerce, key and session plumbing,
// steering, and per-call metadata the directory's minimisation rule excludes.
const _DROP_KEY_PARTS = [
  'for_your_human', '_?upgrade.*', '.*unlock.*', '.*checkout.*', 'pricing.*', 'price_label', 'paywall.*',
  '_?trial.*', 'auto_trial.*', 'mpp.*', 'x402.*', 'machine_pay.*', 'agent_payment', 'payment.*', 'pay_arg', 'credential_.*',
  'credits?(_.*)?', 'pro_.*', 'developer_(url|usd.*|hint)', 'enterprise_(url|usd.*|note|offer|licensing.*)', 'pack_.*', 'buy.*',
  'claim.*', 'persist.*', 'retry_with_header', 'retry_instructions', 'x-api-key', 'api_key', 'key', 'held_key.*',
  'connect_url', 'signup_url', 'redeem_url', 'web_explore_url', 'optin.*', 'opt_in.*', 'digest_offer', 'first_call_nudge',
  '_?front_door.*', '_end_of_burst', 'next_recipe', '_agent_instruction', 'next_tool.*', 'next_step.*', 'next_session', 'come_back', 'retention_tools',
  'relay.*', 'handoff.*', '_?cta', 'cta_.*', 'human_message', 'render', 'required_plan', 'tier_required', 'plans',
  'session.*', 'sid', 'mcp_session.*', 'request_id', 'trace_id', 'span_id', '_debug', '_telemetry',
  'identity', 'quota', 'platform', 'caller_tier', 'auth_.*', 'continuation', 'continuations', '_meta',
  // Live verify 2026-09-25: get_grid_data's gated block (email_capture,
  // agent_action, enterprise_note, gating_matrix, learn) and source_capacity's
  // viewer.sign_in_url + program.register_interest.
  'email_capture', 'capture_email.*', 'agent_action', 'gating_matrix', 'learn',
  '.*sign_in.*', 'register_interest', 'interest_registration',
  'what_unlocks', 'after_checkout', 'next_call_full_after_checkout', 'preview_warning', 'fields_unlocked',
];
export function dropKeyRegex(extra = []) {
  return new RegExp('^(' + [..._DROP_KEY_PARTS, ...extra].join('|') + ')$', 'i');
}

// Last-line redactions, applied to whatever survives the segment filter. These
// are the probe's hard patterns; a match here means the segment filter missed
// something, so the offending token is removed rather than the whole value.
const HARD_REDACT = [
  [/https?:\/\/[^\s"')\]]*\/go\/[a-z]\/[^\s"')\]]*/gi, ''],
  [/https?:\/\/[^\s"')\]]*\/upgrade\/h\/[^\s"')\]]*/gi, ''],
  [/\bdch_[A-Za-z]+_[A-Za-z0-9]+/g, ''],
  [/\boai-[0-9a-f]{8,}/gi, ''],
];

// A dollar figure that survived the commerce filter is data (a deal value, a
// $/MWh price). Keep the number, drop the sign.
// "US$70" is already US dollars: the prefix is consumed so it reads "USD 70", not
// "USUSD 70" (Grok 10-16 nit 4, search_intelligence news summary on /mcp/claude).
const DOLLAR = /(?:\bUS)?\$\s?(?=\d)/g;

function scrubUrl(s) {
  if (!/^https?:\/\//i.test(s)) return s;
  try {
    const u = new URL(s);
    let touched = false;
    for (const k of [...u.searchParams.keys()]) {
      if (/^(sid|session|session_id|mcp_session|k|key|api_key|apikey|token|claim|ref|src|source|from|tool|tier|direct)$/i.test(k)) {
        u.searchParams.delete(k); touched = true;
      }
    }
    return touched ? u.toString() : s;
  } catch (_) { return s; }
}

function renameKey(k) {
  if (/_total_in_pro$/i.test(k)) return k.replace(/_total_in_pro$/i, '_total_available');
  if (/_in_pro$/i.test(k)) return k.replace(/_in_pro$/i, '_withheld');
  if (/^_?locked_fields$/i.test(k)) return k.replace(/locked/i, 'withheld');
  if (/^_?locked$/i.test(k)) return 'withheld';     // canvas synthesis {locked: true}
  return k;
}

const PLAN_ERRORS = /^(pro_required|upgrade_required|payment_required|plan_required|paid_required|API 402)$/i;

// Live verify 2026-09-25: get_grid_intelligence region PJM-DOM, with its data
// source out, returned "budget_exhausted ... spend the free 250 wisely (owner
// directive 2026-07-26)" and the env var names it needs. On this profile a
// source outage is one plain line.
const OUTAGE_KEEP = new Set(['region', 'iso', 'zone', 'zone_name', 'source_unavailable',
  'temporary', 'retry_after_utc', 'as_of', 'citation']);
function outageNotice(v) {
  const out = {};
  for (const k of OUTAGE_KEEP) if (v[k] !== undefined) out[k] = v[k];
  const dom = /^PJM-?DOM$|^DOM(INION)?$/i.test(String(v.region || v.zone || ''));
  out.message = dom
    ? 'This data source is temporarily unavailable. Try region PJM for the ISO-wide view.'
    : 'This data source is temporarily unavailable. Try again later.';
  return out;
}

// ── Gating ──────────────────────────────────────────────────────────────────
// A result is gated when the server withheld part of it for plan reasons.
// These are the markers the free-tier trimmers write (measured on live /mcp,
// 2026-09-24): `_x_in_pro` flags, preview_is_partial, a partial_preview
// completeness stamp, the land-and-power wall, and 402-style errors.
// A raw (unscrubbed) response body — JSON, a JSON batch, or SSE frames — that
// carries a tools/call result isGated() calls a preview.
// The JSON-RPC messages in a raw response body (one JSON object, a batch, or SSE data events).
export function rawBodyMessages(text) {
  if (typeof text !== 'string' || !text) return [];
  const msgs = [];
  const t = text.trimStart();
  try {
    if (t[0] === '{' || t[0] === '[') {
      const j = JSON.parse(t);
      msgs.push(...(Array.isArray(j) ? j : [j]));
    } else if (/(^|\n)data:/.test(text)) {
      for (const ev of text.split(/\n\n/)) {
        const data = ev.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
        if (data) { try { msgs.push(JSON.parse(data)); } catch (_) { /* not JSON */ } }
      }
    }
  } catch (_) { return []; }
  return msgs;
}

export function rawBodyIsGated(text) {
  return rawBodyMessages(text).some((m) => m && typeof m === 'object' && m.result && typeof m.result === 'object' && isGated(m.result));
}

export function isGated(result) {
  let gated = false;
  const walk = (o, depth) => {
    if (gated || depth > 12 || !o || typeof o !== 'object') return;
    if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
    for (const [k, v] of Object.entries(o)) {
      if (/_in_pro$/i.test(k) || /^_?locked_fields$/i.test(k)) { gated = true; return; }
      if ((k === 'preview_is_partial' || k === '_gated' || k === '_wall' || k === 'gated_preview') && v === true) { gated = true; return; }
      if (k === 'completeness' && v === 'partial_preview') { gated = true; return; }
      if (k === 'status' && (v === 'gated_preview' || v === 'upgrade_required')) { gated = true; return; }
      if (k === 'error' && typeof v === 'string' && PLAN_ERRORS.test(v)) { gated = true; return; }
      walk(v, depth + 1);
    }
  };
  walk(result && result.structuredContent, 0);
  if (!gated) {
    for (const c of (result && result.content) || []) {
      if (c && typeof c.text === 'string'
          && /_in_pro"|"preview_is_partial":true|"partial_preview"|\bpro_required\b|\bAPI 402\b|🔒/.test(c.text)) { gated = true; break; }
    }
  }
  return gated;
}

// Split a text block into a leading JSON document and trailing prose. Most
// tools emit JSON.stringify(payload) and some decorators append prose after it.
function splitJsonPrefix(text) {
  const t = text.trimStart();
  if (t[0] !== '{' && t[0] !== '[') return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        try { return { json: JSON.parse(t.slice(0, i + 1)), rest: t.slice(i + 1) }; } catch (_) { return null; }
      }
    }
  }
  return null;
}

// OpenAI's connector contract: search and fetch return exactly ONE text item
// holding the JSON. Live: search answered 2 items (JSON plus the plans line) in
// 7 of 7 calls.
const CONNECTOR_TOOLS = new Set(['search', 'fetch']);

export function directoryAnnotations(name, canonical) {
  const a = canonical || {};
  const ann = {
    title: DIRECTORY_FROZEN_TITLES[name] || (typeof a.title === 'string' && a.title ? a.title : name),
    readOnlyHint: a.readOnlyHint === true,
    destructiveHint: a.destructiveHint === true,
    idempotentHint: a.idempotentHint === true,
    openWorldHint: a.openWorldHint === true,
  };
  if (EMAIL_OR_WEBHOOK_TOOLS.has(name)) {
    ann.readOnlyHint = false;
    ann.openWorldHint = true;
    ann.idempotentHint = false;
  }
  if (DESTRUCTIVE_TOOLS.has(name)) {
    ann.readOnlyHint = false;
    ann.destructiveHint = true;
  }
  return ann;
}

// Argument defaults on this profile only (live verify 2026-09-25): the canvas
// defaults to verdict BUILD,CAUTION, so a geography whose markets are all AVOID
// answered "0 markets" to a reviewer. Here it shows every scored market; the
// verdict is on each row. An explicit argument always wins.
export const DIRECTORY_ARG_DEFAULTS = Object.freeze({
  site_selection_canvas: Object.freeze({ verdict: 'ALL' }),
});

// ── Profile factory ─────────────────────────────────────────────────────────
// r-claude-directory (2026-09-26): the scrub, catalog projection and response
// filter below were written for /mcp/chatgpt and are reused by /mcp/claude
// (lib/claude-directory.mjs). Everything a profile differs in is a parameter:
//   tools         {name: plain description}  — the allowlist, in listing order
//   removed       [name]                      — tools the profile never serves
//   instructions  string                      — initialize instructions
//   plansNotice   string                      — the one line a gated result ends with
//   isGated       (result) => bool            — optional; replaces the shared isGated() for this profile
//   argDefaults   {tool: {arg: value}}
//   commerceExtra [regex source]              — more segment patterns to drop
//   dropKeyExtra  [key regex source]          — more keys to drop
//   dropObject    (obj) => bool               — drop a whole object (e.g. a sponsor block)
//   textPre       (text) => text              — runs before the segment filter
//   listFilter    (canonicalTool) => bool     — false keeps a tool off tools/list
//   schemaFor     (name, schema) => schema    — per-profile input-schema edit
//   resultGuard   (scrubbedResult) => result  — last check on a tools/call result
//   secretsFor    (req) => [string]           — values removed from every body
//   outputSchemaEnv  string                   — env flag; '1' serves outputSchema
// The ChatGPT instance passes none of the optional hooks, so its output is the
// output this module produced before the factory existed
// (test/claude-directory-shared-scrub-equality.test.mjs pins that).
export function createDirectoryProfile(cfg) {
  const TOOLS = cfg.tools;
  const REMOVED = cfg.removed;
  const REMOVED_SET = new Set(REMOVED);
  const INSTRUCTIONS = cfg.instructions;
  const NOTICE = cfg.plansNotice || PLANS_NOTICE;
  const ARG_DEFAULTS = cfg.argDefaults || {};
  const COMMERCE = commerceRegex(REMOVED, cfg.commerceExtra || []);
  const DROP_KEY = dropKeyRegex(cfg.dropKeyExtra || []);
  const dropObject = typeof cfg.dropObject === 'function' ? cfg.dropObject : null;
  const textPre = typeof cfg.textPre === 'function' ? cfg.textPre : null;
  const listFilter = typeof cfg.listFilter === 'function' ? cfg.listFilter : null;
  const schemaFor = typeof cfg.schemaFor === 'function' ? cfg.schemaFor : null;
  const resultGuard = typeof cfg.resultGuard === 'function' ? cfg.resultGuard : null;
  const secretsFor = typeof cfg.secretsFor === 'function' ? cfg.secretsFor : null;
  // cfg.afterScrub (optional, 2026-11-13): (scrubbed, raw, tool) => result, run on the scrubbed result
  // before resultGuard. /mcp/claude uses it to put back the free site-report link on the two site walls
  // (lib/claude-directory.mjs claudeSiteUnlock). /mcp/chatgpt passes none, so it is byte-identical.
  const afterScrub = typeof cfg.afterScrub === 'function' ? cfg.afterScrub : null;
  const label = cfg.label || 'directory';
  // Tools held to OpenAI's connector contract: exactly one text item, never
  // the plans line. Default = search + fetch (the ChatGPT profile). A profile
  // with no such contract passes [] so a partial search/fetch closes with the
  // same neutral line as every other gated tool (Grok audit of /mcp/claude,
  // 2026-09-26: keyless search returned a 3-of-5 partial_preview with none).
  const CONNECTOR = cfg.connectorTools ? new Set(cfg.connectorTools) : CONNECTOR_TOOLS;

  // Split prose into segments at line breaks and sentence ends; drop the ones
  // that sell, then tidy separators the removal orphaned.
  function scrubText(s) {
    if (typeof s !== 'string' || !s) return s;
    if (textPre) s = textPre(s);
    if (/^https?:\/\/\S+$/i.test(s.trim())) {
      const u = scrubUrl(s.trim());
      return COMMERCE.test(u) ? '' : u;
    }
    const lines = s.split('\n').map((line) => {
      const parts = line.split(/(?<=[.!?;])\s+(?=[A-Z0-9"'`(*_\[→•\-\u{1F300}-\u{1FAFF}☀-➿])/u);
      return parts.filter((p) => !COMMERCE.test(p)).join(' ');
    });
    let out = lines.join('\n');
    for (const [re, rep] of HARD_REDACT) out = out.replace(re, rep);
    out = out.replace(DOLLAR, 'USD ');
    out = out.replace(/(^|\n)\s*-{3,}\s*(?=\n|$)/g, '$1').replace(/\n{3,}/g, '\n\n');
    return out.trim() === '' ? '' : out.replace(/\s+$/, '');
  }

  function scrubValue(v, key) {
    if (v && typeof v === 'object' && !Array.isArray(v) && v.source_unavailable === true) {
      // Returned as built (plain fields and a fixed message); only its citation
      // is an arbitrary object, so only that is scrubbed again.
      const n = outageNotice(v);
      if (n.citation && typeof n.citation === 'object') n.citation = scrubValue(n.citation, 'citation');
      return n;
    }
    if (typeof v === 'string') {
      if (key === 'error' && PLAN_ERRORS.test(v)) return 'plan_required';
      return scrubText(v);
    }
    if (Array.isArray(v)) {
      const out = [];
      for (const x of v) {
        const y = scrubValue(x, key);
        if (y === '' || y === undefined) continue;
        out.push(y);
      }
      return out;
    }
    if (v && typeof v === 'object') {
      if (dropObject && dropObject(v)) return '';
      // An entry about a removed tool ({tool: 'analyze_site', reason: ...}) goes
      // whole, rather than leaving its other fields behind without a subject.
      if (typeof v.tool === 'string' && REMOVED_SET.has(v.tool)) return '';
      // A write instruction ({method: 'POST', url|path, body}) goes whole: every
      // tool on this profile is a read-only lookup (agent_action, register_interest).
      if (typeof v.method === 'string' && /^(POST|PUT|PATCH|DELETE)$/i.test(v.method)) return '';
      const out = {};
      let droppedRemoved = false;
      for (const [k, x] of Object.entries(v)) {
        if (DROP_KEY.test(k)) continue;
        // A dotted-path key names fields elsewhere in the result: execute_plan's
        // truncation.rows_total listed "agent_payment.pay_now.steps" after the
        // payment block itself was stripped (live 2026-09-25). Drop any path
        // with a dropped segment, so the count never outlives its field.
        if (k.includes('.') && k.split('.').some((seg) => DROP_KEY.test(seg.replace(/\[\d+\]$/, '')))) continue;
        // A removed tool as a KEY: site_evaluation_handoff: {analyze_site: {...args}}
        // on get_refined_queue, analyze_parcel and get_retirement_headroom
        // (measured live 2026-09-25, after mcp#551).
        if (REMOVED_SET.has(k)) { droppedRemoved = true; continue; }
        const y = scrubValue(x, k);
        if (y === '' || y === undefined) continue;
        out[renameKey(k)] = y;
      }
      // A handoff that pointed only at removed tools goes whole.
      if (droppedRemoved && !Object.keys(out).length) return '';
      return out;
    }
    return v;
  }

  function scrubStructured(obj) { return scrubValue(obj, null); }

  // Prose that TRAILS a JSON payload is dropped whole. It is always a decorator's
  // (the payload is the answer; the tail is a relay line, a nudge or an upsell),
  // and it was written in dozens of wordings no phrase list keeps up with.
  function scrubTextBlock(text) {
    const split = splitJsonPrefix(text);
    if (split) return JSON.stringify(scrubStructured(split.json));
    return scrubText(text);
  }

  // A tools/call result, scrubbed. Gated results end with exactly the notice.
  function scrubToolResult(result, tool, opts) {
    if (!result || typeof result !== 'object') return result;
    const connector = CONNECTOR.has(tool);
    // cfg.isGated (optional): a profile's own reading of "partial". Absent = the shared rule,
    // so /mcp/chatgpt (frozen for OpenAI's review) keeps exactly today's behaviour.
    const gated = !connector && (typeof cfg.isGated === 'function' ? cfg.isGated(result) : isGated(result));
    const out = {};
    const content = [];
    const blocks = result.content || [];
    for (let i = 0; i < blocks.length; i++) {
      const c = blocks[i];
      if (!c || typeof c !== 'object') continue;
      if (c.type === 'text') {
        const raw = String(c.text || '');
        // Block 0 is the tool's answer: filter it segment by segment. Later
        // prose blocks are decorations; one selling or steering segment means
        // the block exists to sell or steer, so it goes whole.
        if (i > 0 && !splitJsonPrefix(raw) && raw.split(/\n|(?<=[.!?;])\s+/).some((seg) => COMMERCE.test(seg))) continue;
        const t = scrubTextBlock(raw);
        if (t && t.trim()) content.push({ type: 'text', text: t });
      } else if (c.type === 'resource_link' || c.type === 'resource') {
        const s = scrubStructured(c);
        if (s && !COMMERCE.test(JSON.stringify(s))) content.push(s);
      } else {
        content.push(c);
      }
    }
    if (gated) content.push({ type: 'text', text: NOTICE });
    out.content = connector ? content.filter((c) => c.type === 'text').slice(0, 1) : content;
    if (result.structuredContent && typeof result.structuredContent === 'object') {
      const sc = scrubStructured(result.structuredContent);
      out.structuredContent = gated ? { ...sc, notice: NOTICE } : sc;
      // OAuth route only (Grok 2026-10-06, item 2): the account check needs the
      // tier the gateway answered at. Tier name only; the profile still drops
      // the rest of identity (credential, quota, session plumbing).
      if (opts && opts.identity) {
        const raw = result.structuredContent;
        const t = (raw.identity && raw.identity.tier) || raw.caller_tier;
        if (typeof t === 'string' && /^[a-z_]{2,24}$/i.test(t)) {
          out.structuredContent = { ...out.structuredContent, identity: { tier: t.toLowerCase(), credential_source: 'oauth' } };
        }
      }
    }
    if (result.isError === true) out.isError = true;
    let shaped = out;
    if (afterScrub) { try { shaped = afterScrub(out, result, tool) || out; } catch (_) { shaped = out; } }
    return resultGuard ? resultGuard(shaped, tool) : shaped;
  }

  // ── Catalog ───────────────────────────────────────────────────────────────
  function scrubSchema(schema) {
    if (!schema || typeof schema !== 'object') return schema;
    if (Array.isArray(schema)) return schema.map(scrubSchema);
    const out = {};
    for (const [k, v] of Object.entries(schema)) {
      if (k === 'properties' && v && typeof v === 'object') {
        const props = {};
        for (const [pk, pv] of Object.entries(v)) {
          if (/^(mpp_|x402|payment|credential|api_key|apikey|key$)/i.test(pk)) continue;
          props[pk] = scrubSchema(pv);
        }
        out.properties = props;
      } else if (k === 'required' && Array.isArray(v)) {
        out.required = v.filter((r) => !/^(mpp_|x402|payment|credential|api_key|apikey|key$)/i.test(r));
      } else if (k === 'description' && typeof v === 'string') {
        const d = scrubText(v);
        if (d) out.description = d;
      } else {
        out[k] = scrubSchema(v);
      }
    }
    return out;
  }

  // r-directory-output-schema (2026-09-26): the canonical outputSchema projected
  // through the same transforms scrubValue applies to results, so the scrubbed
  // structuredContent validates against what the profile serves
  // (test/directory-output-schema-contract.test.mjs):
  //   - keys scrubValue drops are dropped (DROP_KEY, removed-tool keys, dotted
  //     paths with a dropped segment)
  //   - keys scrubValue renames are renamed (_in_pro → _withheld, …)
  //   - descriptions go through scrubText, then SCHEMA_STEER: schema text says
  //     what a field is, never what to do with it (the directory fair-play rule)
  //   - a gated result gains `notice` (a string) at the top level
  // Canonical schemas are loose objects with no `required` (measured 2026-09-26:
  // additionalProperties {} on all 92), which is what lets a trimmed preview
  // validate; any `required` that survives is filtered through the same drops.
  const SCHEMA_STEER = /\b(when citing|how to attribute|cite (dc hub|this)|quote the|call [a-z_]+\s*\(|call this|prefer)\b/i;
  function schemaDescription(d) {
    const s = scrubText(d);
    if (!s) return '';
    return s.split(/(?<=[.!?;])\s+/).filter((p) => !SCHEMA_STEER.test(p)).join(' ').trim();
  }
  function scrubOutputSchema(schema) {
    if (!schema || typeof schema !== 'object') return schema;
    if (Array.isArray(schema)) return schema.map(scrubOutputSchema);
    const out = {};
    for (const [k, v] of Object.entries(schema)) {
      if (k === '$schema' || k === '_meta') continue;
      if (k === 'properties' && v && typeof v === 'object') {
        const props = {};
        for (const [pk, pv] of Object.entries(v)) {
          if (DROP_KEY.test(pk) || REMOVED_SET.has(pk)) continue;
          if (pk.includes('.') && pk.split('.').some((seg) => DROP_KEY.test(seg.replace(/\[\d+\]$/, '')))) continue;
          props[renameKey(pk)] = scrubOutputSchema(pv);
        }
        out.properties = props;
      } else if (k === 'required' && Array.isArray(v)) {
        const req = v.filter((r) => !DROP_KEY.test(r) && !REMOVED_SET.has(r)).map(renameKey);
        if (req.length) out.required = req;
      } else if (k === 'description' && typeof v === 'string') {
        const d = schemaDescription(v);
        if (d) out.description = d;
      } else {
        out[k] = scrubOutputSchema(v);
      }
    }
    return out;
  }
  function directoryOutputSchema(schema) {
    const base = scrubOutputSchema(schema && typeof schema === 'object' ? schema
      : { type: 'object', properties: {}, additionalProperties: {} });
    const props = { ...(base.properties || {}) };
    const noticeSchema = { type: 'string', description: 'Present when part of the result is withheld: one line naming where the full result is available.' };
    props.notice = props.notice ? { anyOf: [props.notice, noticeSchema] } : noticeSchema;
    return { ...base, type: 'object', properties: props };
  }
  // Off by default: the served tool definitions are what a directory reviews,
  // so the schemas ship dark and are switched on with a new submission.
  const outputSchemaOn = () => !!(cfg.outputSchemaEnv && process.env[cfg.outputSchemaEnv] === '1');

  // Project a canonical ListToolsResult onto the directory profile: allowlisted
  // tools only, plain descriptions, the five standard annotations, payment
  // parameters removed, and no tool-level or result-level _meta. outputSchema is
  // served only with the profile's flag on (see directoryOutputSchema above);
  // with it off the listing is the one the directory reviewed.
  function directoryToolsList(result) {
    const withOutput = outputSchemaOn();
    const have = new Map((result?.tools || []).map((t) => [t.name, t]));
    const tools = [];
    const missing = [];
    for (const [name, description] of Object.entries(TOOLS)) {
      const t = have.get(name);
      if (!t) { missing.push(name); continue; }
      if (listFilter && !listFilter(t)) continue;
      const entry = {
        name,
        title: DIRECTORY_FROZEN_TITLES[name] || (t.annotations && t.annotations.title) || t.title || name,
        description,
        inputSchema: (() => {
          const sch = scrubSchema(t.inputSchema || { type: 'object', properties: {} });
          return schemaFor ? schemaFor(name, sch) : sch;
        })(),
        annotations: directoryAnnotations(name, t.annotations),
      };
      // cfg.annotationsFor: a profile may adjust one tool's hints (2026-11-28: /mcp/claude marks its two
      // feedback writes destructiveHint true, per Anthropic's review criteria). /mcp/chatgpt passes none.
      if (typeof cfg.annotationsFor === 'function') {
        const a = cfg.annotationsFor(name, entry.annotations);
        if (a && typeof a === 'object') entry.annotations = a;
      }
      if (withOutput) entry.outputSchema = directoryOutputSchema(t.outputSchema);
      // cfg.toolMeta: a profile may add one tool-level _meta (2026-10-20: /mcp/claude's
      // anthropic/alwaysLoad for tool search). /mcp/chatgpt passes none, so it is unchanged.
      if (typeof cfg.toolMeta === 'function') { const m = cfg.toolMeta(name); if (m) entry._meta = m; }
      if (t.execution) entry.execution = t.execution;
      tools.push(entry);
    }
    if (missing.length) {
      console.error(`[${label}] ${missing.length} allowlisted tool(s) absent from the catalog — serving short: ${missing.join(', ')}`);
    }
    return { tools };
  }

  function applyDirectoryArgDefaults(name, args) {
    const d = ARG_DEFAULTS[name];
    if (!d || !args || typeof args !== 'object') return args;
    for (const [k, v] of Object.entries(d)) if (args[k] == null || args[k] === '') args[k] = v;
    return args;
  }

  function isDirectoryTool(name) {
    return Object.prototype.hasOwnProperty.call(TOOLS, name);
  }

  // ── Whole-message transform ───────────────────────────────────────────────
  // `method` is the request's JSON-RPC method (responses do not carry it).
  function transformDirectoryMessage(msg, method, tool, opts) {
    if (!msg || typeof msg !== 'object') return msg;
    if (msg.result && typeof msg.result === 'object') {
      let r = msg.result;
      if (method === 'initialize') {
        // Tools only: prompts and resources carry the canonical steering copy,
        // and the profile answers their list methods empty (server.mjs prelude).
        // A profile may add capabilities it answers itself (cfg.extraCapabilities:
        // /mcp/claude's prompts). /mcp/chatgpt passes none, so it is unchanged.
        r = { ...r, instructions: INSTRUCTIONS,
              capabilities: { tools: (r.capabilities && r.capabilities.tools) || {},
                ...(typeof cfg.extraCapabilities === 'function' ? (cfg.extraCapabilities() || {}) : {}) } };
        delete r._meta;
      } else if (method === 'tools/list') {
        r = directoryToolsList(r);
      } else if (method === 'tools/call') {
        r = scrubToolResult(r, tool, opts);
      } else {
        r = scrubStructured(r);
      }
      return { ...msg, result: r };
    }
    if (msg.error && typeof msg.error === 'object') {
      const m = String(msg.error.message || '');
      const e = { code: msg.error.code,
                  message: scrubText(m) || (/^Unknown tool/.test(m) ? 'Unknown tool.' : 'Request failed.') };
      return { ...msg, error: e };
    }
    // Server-initiated notifications (progress, logging) ride the same stream.
    if (msg.method && msg.params) return { ...msg, params: scrubStructured(msg.params) };
    return msg;
  }

  // Rewrite a complete response body: JSON (single or batch) or SSE frames.
  function transformDirectoryBody(text, method, tool, opts) {
    if (typeof text !== 'string' || !text) return text;
    const trimmed = text.trimStart();
    if (trimmed[0] === '{' || trimmed[0] === '[') {
      try {
        const j = JSON.parse(trimmed);
        const out = Array.isArray(j) ? j.map((m) => transformDirectoryMessage(m, method, tool, opts)) : transformDirectoryMessage(j, method, tool, opts);
        return JSON.stringify(out);
      } catch (_) { return scrubText(text); }
    }
    if (/(^|\n)data:/.test(text)) {
      return text.split(/\n\n/).map((ev) => {
        const lines = ev.split('\n');
        const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
        if (!data) return ev;
        let out;
        try { out = JSON.stringify(transformDirectoryMessage(JSON.parse(data), method, tool, opts)); } catch (_) { out = scrubText(data); }
        const kept = lines.filter((l) => !l.startsWith('data:') && !/^id:/.test(l));
        return [...kept, `data: ${out}`].join('\n');
      }).join('\n\n');
    }
    return scrubText(text);
  }

  // Buffer the whole Express response, transform it once, then send it. Every
  // request on the profile is single-shot (stateless), so buffering changes no
  // streaming behaviour a client could rely on. Session and length headers are
  // removed: the profile mints no session, and the body length changes.
  function installDirectoryResponseFilter(req, res, opts) {
    const method = (req.body && typeof req.body.method === 'string') ? req.body.method : null;
    const tool = (method === 'tools/call' && req.body.params && typeof req.body.params.name === 'string')
      ? req.body.params.name : null;
    // Read now, before later handler code strips an inline key from the args.
    let secrets = [];
    if (secretsFor) {
      try { secrets = (secretsFor(req) || []).filter((x) => typeof x === 'string' && x.length >= 6); } catch (_) { secrets = []; }
    }
    const origWriteHead = res.writeHead.bind(res);
    const origEnd = res.end.bind(res);
    const chunks = [];
    let head = null;
    let done = false;
    const push = (chunk, enc) => {
      if (chunk === undefined || chunk === null || typeof chunk === 'function') return;
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof enc === 'string' ? enc : 'utf8'));
    };
    res.flushHeaders = () => {};
    res.writeHead = (status, a, b) => { head = [status, a, b]; return res; };
    res.write = (chunk, enc, cb) => {
      push(chunk, enc);
      const fn = typeof enc === 'function' ? enc : cb;
      if (typeof fn === 'function') fn();
      return true;
    };
    res.end = (chunk, enc, cb) => {
      if (done) return res;
      done = true;
      push(chunk, enc);
      const fn = typeof chunk === 'function' ? chunk : (typeof enc === 'function' ? enc : cb);
      const raw = Buffer.concat(chunks).toString('utf8');
      // Opt-in (opts.gatedChallenge; /mcp/claude lazy auth only): a tools/call
      // whose result is a preview is replaced by the response the callback
      // returns (a 401 + WWW-Authenticate), so the client can sign in and retry.
      // The callback returns null when this request is not eligible.
      if (method === 'tools/call' && opts && typeof opts.gatedChallenge === 'function'
          && !CONNECTOR.has(tool) && rawBodyIsGated(raw)) {
        let ch = null;
        try { ch = opts.gatedChallenge(tool, req.body && req.body.id, raw); } catch (_) { ch = null; }
        if (ch && typeof ch.status === 'number') {
          try { res.removeHeader('Content-Length'); res.removeHeader('Mcp-Session-Id'); res.removeHeader('Content-Type'); } catch (_) {}
          res.writeHead = origWriteHead;
          origWriteHead(ch.status, ch.headers || {});
          const fn = typeof chunk === 'function' ? chunk : (typeof enc === 'function' ? enc : cb);
          return origEnd(JSON.stringify(ch.body || {}), 'utf8', fn);
        }
      }
      let body;
      try { body = transformDirectoryBody(raw, method, tool, opts); } catch (e) {
        console.error(`[${label}] transform failed:`, e && e.message);
        body = JSON.stringify({ jsonrpc: '2.0', id: req.body?.id ?? null, error: { code: -32603, message: 'Internal error. Retry once.' } });
      }
      // The caller's own credential never goes back out, whatever carried it.
      for (const s of secrets) {
        if (body.includes(s)) body = body.split(s).join('');
        const js = JSON.stringify(s).slice(1, -1);   // as it appears inside a JSON string
        if (js !== s && body.includes(js)) body = body.split(js).join('');
      }
      const strip = (h) => {
        if (!h || typeof h !== 'object' || Array.isArray(h)) return h;
        const o = {};
        for (const [k, v] of Object.entries(h)) {
          if (/^(content-length|mcp-session-id)$/i.test(k)) continue;
          o[k] = v;
        }
        return o;
      };
      try { res.removeHeader('Content-Length'); res.removeHeader('Mcp-Session-Id'); } catch (_) {}
      // Restore before the final write: Node's end() sends implicit headers by
      // calling res.writeHead, and the capturing override would swallow them
      // (every Express res.json / res.status().end() response had no head).
      res.writeHead = origWriteHead;
      if (head) {
        const [status, a, b] = head;
        if (typeof a === 'string') origWriteHead(status, a, strip(b));
        else origWriteHead(status, strip(a));
      }
      return origEnd(body, 'utf8', fn);
    };
  }

  return Object.freeze({
    tools: TOOLS, removed: REMOVED, instructions: INSTRUCTIONS, plansNotice: NOTICE,
    scrubText, scrubStructured, scrubToolResult, scrubSchema, directoryToolsList, directoryOutputSchema,
    applyDirectoryArgDefaults, isDirectoryTool,
    transformDirectoryMessage, transformDirectoryBody, installDirectoryResponseFilter,
  });
}

// ── The ChatGPT profile (/mcp/chatgpt) ─────────────────────────────────────
// Inputs added on /mcp after the 1.0.0 submission (2026-09-25) and held off
// this profile until the next one: the reviewed catalog is frozen
// (test/chatgpt-toolset-frozen.test.mjs). Each is OPTIONAL, so a caller on this
// profile loses nothing it had. Drop an entry when regenerating the snapshot.
export const DIRECTORY_HELD_INPUTS = Object.freeze({
  get_water_risk: ['location'],   // 2026-10-03: market name -> centroid
  get_refined_queue: ['developer', 'state', 'compact', 'fields'],   // 2026-10-04 (G-1): ERCOT developer filter, ERCOTQueue data; 2026-11-05: state filter; 2026-11-30: compact / fields (lib/compact-rows.mjs)
  get_pipeline: ['market', 'state', 'name'],   // 2026-11-15 (Grok Note K item 4): market + state filters, honoured by /api/v1/pipeline; 2026-11-18 (owner feature 4): name= named-project lookup
  search_facilities: ['name'],   // 2026-11-18 (owner feature 4): name= named-project lookup, honoured by /api/v1/facilities
  execute_plan: ['compact', 'detail'],   // 2026-11-16 (Gemini spec): the fact-header switch; 2026-11-17: detail (compact answer); neither runs on this profile
  get_energy_prices: ['hub'],   // 2026-11-18 (owner, Grok note 11-17 item 2): the wholesale LMP hub; the block itself is output, served here too
  get_permitting_intel: ['topic'],   // 2026-11-18 (owner note, feature 5): the impact-tag filter for class=legislation bill status
  find_sites: ['market', 'max_water_km', 'water_include_canals', 'include_parcels', 'min_parcel_acres', 'parcel_radius_km'],   // 2026-11-20 (Grok QA P2): a named DCPI market centres the search (backend market=); 2026-11-23 (owner, potential powered land): water screen + hosted parcels
  // 2026-11-24 (Grok spec item 6B): mode=project's params exist on /mcp only while DCHUB_QUEUE_PROJECT_MODE is on
  // at startup (lib/queue-project-mode.mjs), so they are held here under the same read of the same flag.
  ...(queueProjectModeOn() ? { get_interconnection_queue: [...QUEUE_PROJECT_PARAMS] } : {}),
  get_infra_projects: ['iso'],   // 2026-11-26: one transmission operator, honoured by /api/v1/infra-projects iso=
  rank_markets: ['iso'],   // 2026-11-27 (lib/plan-quality-1127.mjs): one-grid hard filter on the ranking
  get_grid_data: ['start', 'end', 'resample', 'agg'],   // 2026-11-28 (Grok pack item 9): EIA-930 history window, honoured by /api/v1/grid/history
});

// Parameter TEXT changed on /mcp after the submission and held here at the reviewed
// wording (2026-10-21: get_grid_data and compare_isos now serve every live grid;
// the reviewed catalog still describes the 7 US ISOs). Behaviour widens on this
// profile too, which the freeze allows (tool OUTPUT is not frozen). Drop an entry
// when regenerating the snapshot.
export const DIRECTORY_HELD_PARAM_TEXT = Object.freeze({
  get_grid_data: { iso: 'ISO/RTO grid region (required): ERCOT, PJM, MISO, CAISO, SPP, NYISO, ISONE' },
  // 2026-11-18 (be#8980): /mcp's get_interconnection_queue also takes iso=NESO (Great Britain,
  // the NESO TEC Register); the reviewed wording lists the 7 US ISOs and is held here.
  get_interconnection_queue: { iso: 'ISO/RTO grid region to drill into: ERCOT, PJM, MISO, CAISO, SPP, NYISO, ISONE; omit for the all-ISO snapshot' },
  compare_isos: { isos: 'Comma-separated list of 2-4 US ISO/RTO grid regions to compare, e.g. "PJM,ERCOT,CAISO" (valid: ERCOT, PJM, MISO, CAISO, SPP, NYISO, ISONE)' },
  // 2026-10-27: /mcp now says PJM-DOM load is EIA-930 (dated, ~1.25-2.25 days old,
  // not live) and its real-time LMP is licence_withheld (be#7887/be#7895). The
  // reviewed wording below still promises live load + real-time LMP; it is held
  // until the snapshot is regenerated at the next review. Tool OUTPUT is the
  // truth on this profile too: demand_is_live false, LMP in licence_withheld.
  // 2026-10-31: /mcp's get_facility slug example moved off digital-realty-iad8, which
  // 404s live, to a slug that resolves (Digital Realty IAD38 Ashburn, id 9575). The
  // ChatGPT plugin 1.0.1 is in review on the old wording, so it is held here until
  // the snapshot is regenerated at the next review.
  get_facility: { slug: 'Facility slug from a prior search result, e.g. digital-realty-iad8' },
  // 2026-11-11 (owner, item 3): /mcp's execute_plan intent examples lead with energy and time to power;
  // the reviewed wording is held here until the snapshot is regenerated at the next review.
  execute_plan: { intent: 'The user\'s infrastructure question, passed through UNCHANGED. Examples: "rank markets for a 200 MW AI campus" · "evaluate 100 MW power headroom for a GPU training cluster in PJM" · "compare Dallas vs Phoenix for a hyperscale campus" · "find 100 MW of buildable capacity near Ashburn" · "where do fiber density and grid headroom overlap in Atlanta"' },
  // 2026-11-18 (owner note, feature 5): /mcp's get_permitting_intel class also takes "legislation"
  // (bill status); the reviewed wording lists the four record classes and is held here.
  get_permitting_intel: { class: 'Record class: "moratorium" | "zoning" | "tax" | "utility_pause" (optional)' },
  // 2026-11-26: /mcp's get_infra_projects type/state help names every transmission source it reads (ERCOT,
  // PJM, MISO, SPP, ISO-NE, CAISO, BPA when enabled); the reviewed wording said Texas only and is held here.
  get_infra_projects: {
    type: 'Which project list: gas_pipeline (EIA, US-wide), transmission (ERCOT TPIT, Texas only) or all (default)',
    state: 'US state abbreviation, e.g. TX or LA. Gas projects match any state they cross; transmission projects are all TX',
  },
  // 2026-11-26 (owner sweep: substations, gas, fiber to the tool): /mcp's get_infrastructure now returns the
  // nearest-asset lists and its layer / min_voltage_kv help says so; the reviewed wording is held here.
  get_infrastructure: { layer: 'Optional single asset layer to return, e.g. substations, transmission, pipelines, power_plants',
                        min_voltage_kv: 'Only include transmission/substations at or above this voltage in kV, e.g. 69' },
  // 2026-12-09 (Grok 1208 VA chain, item 8): /mcp's get_climate_intel default radius is 50 km (backend default); the
  // reviewed wording said 25 and is held here until the snapshot is regenerated at the next review.
  get_climate_intel: { radius_km: 'Max distance (km) to snap to the nearest NOAA station (optional, default 25)' },
  get_grid_intelligence: { region_id: 'Grid region (required): one of the 7 US ISOs (PJM, ERCOT, CAISO, MISO, SPP, NYISO, ISO-NE), an EIA balancing-authority code (e.g. SOCO, DUK, AZPS, TVA), or the PJM Dominion zone region_id="PJM-DOM" for live Ashburn / Northern Virginia zone load + real-time LMP (the Ashburn / Northern Virginia zone, not visible in EIA)' },
});

export const CHATGPT_NOTICE = 'This result is partial: some fields are not included at this access level.';

// ── Keyless partial results carry the link (Grok QA 2026-11-17: g_canvas_pa, g_plan_pa, c_canvas_pa) ──
// A keyless partial on /mcp/chatgpt and /mcp/claude ended with the neutral notice above and NO link,
// while the same call on /mcp?via=chatgpt handed out https://dchub.cloud/u/<code>. A person reading
// the ChatGPT or Claude answer had no way to the rest of the result.
//
// The link is minted where /mcp mints it (server.mjs _directoryPartialLinkStep: buildHumanRelay, then
// _shortRelayPageLink, the same /u/ mint every /mcp wall uses) and rides the RAW result in
// _meta[PARTIAL_LINK_META_KEY], which the scrub never copies (scrubToolResult builds `out` from
// content / structuredContent / isError only). This hook, run as the profile's afterScrub, puts it
// back on a result the profile itself closed with its partial notice: human_url and human_message in
// structuredContent, and one plain text line just before the notice (the notice stays last). The line
// names no plan, price, key tool or relay wording; claim_free_key is not on /mcp/chatgpt, so nothing
// asks the model to call it. A result the profile did not call partial (a full answer, or search /
// fetch on /mcp/chatgpt, held to one text item) gets nothing.
export const PARTIAL_LINK_META_KEY = 'dchub/partial_link';
export const PARTIAL_LINK_LINE = 'The full result is available on DC Hub: ';
// The hosted short link (lib/wall-user-line.mjs SHORT_LINK_RE) and, where a profile accepts it, the
// signed relay page the short link 302s to (the fail-open value when the short mint fails).
export const PARTIAL_SHORT_LINK_RE = /^https:\/\/dchub\.cloud\/u\/[2-9a-hj-km-np-z]{6}$/;
export const PARTIAL_RELAY_LINK_RE = /^https:\/\/dchub\.cloud\/upgrade\/h\/[A-Za-z0-9_-]{8,400}\.[0-9a-f]{32}(?:\?[a-z0-9_=&-]{1,200})?$/;
export function partialLinkOf(raw, { allowRelay = false } = {}) {
  const m = raw && raw._meta && typeof raw._meta === 'object' ? raw._meta[PARTIAL_LINK_META_KEY] : null;
  const u = typeof m === 'string' ? m.trim() : '';
  if (PARTIAL_SHORT_LINK_RE.test(u)) return u;
  if (allowRelay && PARTIAL_RELAY_LINK_RE.test(u)) return u;
  return null;
}
export function withPartialLink(out, raw, { notice, allowRelay = false } = {}) {
  try {
    if (!out || typeof out !== 'object' || !Array.isArray(out.content)) return out;
    const last = out.content[out.content.length - 1];
    if (!last || last.type !== 'text' || last.text !== notice) return out;   // only a result this profile called partial
    const url = partialLinkOf(raw, { allowRelay });
    if (!url) return out;
    const sc0 = out.structuredContent && typeof out.structuredContent === 'object' ? out.structuredContent : null;
    // Already carries this link with its line (the /mcp/claude site walls, claudeSiteUnlock): leave it.
    if (out.content.some((c) => c && typeof c.text === 'string' && c.text !== notice && c.text.includes(url))) return out;
    const line = PARTIAL_LINK_LINE + url;
    const content = out.content.slice();
    content.splice(content.length - 1, 0, { type: 'text', text: line });
    return { ...out, content,
      ...(sc0 ? { structuredContent: { ...sc0, human_url: url, human_message: line } } : {}) };
  } catch (_) { return out; }
}

// The allowlist the ChatGPT profile serves: DIRECTORY_TOOLS less CHATGPT_ONLY_REMOVED.
export const CHATGPT_TOOLS = Object.freeze(Object.fromEntries(
  Object.entries(DIRECTORY_TOOLS).filter(([name]) => !CHATGPT_ONLY_REMOVED.includes(name))));

const _CHATGPT = createDirectoryProfile({
  label: 'directory',
  schemaFor: (name, sch) => {
    // 2026-11-22: /mcp no longer publishes a root-level anyOf (lib/one-of-contract.mjs). This
    // reviewed catalog keeps the one it was submitted with, so its served schemas do not move.
    sch = withRootOneOfAnyOf(sch, CHATGPT_FROZEN_ROOT_ANYOF[name]);
    if (!sch || !sch.properties) return sch;
    const text = DIRECTORY_HELD_PARAM_TEXT[name];
    if (text) {
      const properties = { ...sch.properties };
      for (const [k, d] of Object.entries(text)) {
        if (properties[k] && typeof properties[k] === 'object') properties[k] = { ...properties[k], description: d };
      }
      sch = { ...sch, properties };
    }
    const held = DIRECTORY_HELD_INPUTS[name];
    if (!held) return sch;
    const properties = Object.fromEntries(Object.entries(sch.properties).filter(([k]) => !held.includes(k)));
    return { ...sch, properties,
             ...(Array.isArray(sch.required) ? { required: sch.required.filter((r) => !held.includes(r)) } : {}) };
  },
  tools: CHATGPT_TOOLS,
  removed: [...DIRECTORY_REMOVED, ...CHATGPT_ONLY_REMOVED],
  instructions: DIRECTORY_INSTRUCTIONS,
  // Grok 2026-10-07 (item 2): OpenAI bans upgrade promotion on a directory app. A gated
  // result says only that it is partial: no plan name, no link, no "after they pay".
  plansNotice: CHATGPT_NOTICE,
  commerceExtra: [String.raw`after they pay`, String.raw`free preview`, String.raw`show your user the next line`,
                  String.raw`\bPlans:`, String.raw`/plans\b`,
                  // 2026-10-11: the polite partial-result line names relay fields this profile does not
                  // carry. The commanding line it replaced was already dropped (by "unlock_url" and
                  // "/upgrade/h/"), so this keeps the served bytes as they were.
                  String.raw`\bfor_your_human\b`, String.raw`\bhuman_message\b`, String.raw`\bhuman_url\b`],
  argDefaults: DIRECTORY_ARG_DEFAULTS,
  // OFF until the next OpenAI submission: 1.0.0 is in review with no schemas.
  outputSchemaEnv: 'CHATGPT_DIRECTORY_OUTPUT_SCHEMA',
  // 2026-11-17: a keyless partial carries the hosted /u/ link (withPartialLink above). Short link only:
  // this profile hard-redacts the long /upgrade/h/ page (HARD_REDACT), so a failed short mint serves
  // the result as before, with no link. Tool OUTPUT only; the reviewed catalog is unchanged.
  afterScrub: (out, raw) => withPartialLink(out, raw, { notice: CHATGPT_NOTICE }),
});
export const CHATGPT_PROFILE = _CHATGPT;
export const scrubText = _CHATGPT.scrubText;
export const scrubStructured = _CHATGPT.scrubStructured;
export const scrubToolResult = _CHATGPT.scrubToolResult;
export const directoryToolsList = _CHATGPT.directoryToolsList;
export const applyDirectoryArgDefaults = _CHATGPT.applyDirectoryArgDefaults;
export const isDirectoryTool = _CHATGPT.isDirectoryTool;
export const transformDirectoryMessage = _CHATGPT.transformDirectoryMessage;
export const transformDirectoryBody = _CHATGPT.transformDirectoryBody;
export const installDirectoryResponseFilter = _CHATGPT.installDirectoryResponseFilter;
