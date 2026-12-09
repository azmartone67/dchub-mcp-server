// readable-filters.mjs: a filter on a field is applied only for a caller who can read
// that field.
//
// callAPI reaches the backend with the server's own credential, so the backend answers
// every MCP call at its full depth and this server's masks are what shape the answer for
// the real caller. A mask runs on the OUTPUT. A filter the caller supplies runs on the
// INPUT, before any mask, so it has to follow the same rule: capacity and facility-tier
// filters on search_facilities are forwarded only when the answer would carry those fields.
//
// Pure: no I/O. server.mjs decides `canRead` (paid depth, a live pack balance, or a
// payment on this call) and calls stripUnreadableFilters before the handler runs.

// tool -> the params that filter on a field only paid-depth callers read
export const READ_GATED_FILTERS = {
  // Owner 2026-12-08 ("add MW per row"): a search_facilities row now carries its published building MW (power_mw) at
  // every tier, so the MW floor and ceiling filter on a field every caller reads and apply to everyone. tier stays gated.
  search_facilities: ['tier'],
  // rank_markets rows carry total_mw only at paid depth; the floor filters on it (measured 2026-10-18:
  // anonymous floor 5000 took 3 rows to 1 with total_mw null).
  rank_markets: ['min_capacity_mw'],
  // Owner 2026-12-08 ("Keyless min_mw filter: approved", all three tools): min_mw applies for every
  // caller on get_power_pipeline, get_refined_queue and get_global_power. The rows still mask
  // capacity_mw below paid depth; the owner accepted that a sweep of floors narrows which rows are
  // how large (measured 2026-10-18, anonymous: get_power_pipeline floor 1500 took 3 rows to 1;
  // get_refined_queue floor 3000 took 3 to 2; get_global_power an absurd floor took 3 rows to 0).
  // max_ttp_months cuts on estimated_ttp_months, an ISO-level figure Pro-only on the rows: each
  // threshold decides which ISOs survive, so a sweep reads every ISO's time-to-power (measured
  // 2026-10-18, anonymous: 18 -> 0 rows, 24 -> SPP, 40 -> CAISO/ERCOT/MISO, estimated_ttp_months null).
  // It stays gated: the owner's decision named min_mw only.
  get_refined_queue: ['max_ttp_months'],
  // Same class as the min_mw floors #1050 did not cover (measured keyless 2026-10-18: an absurd floor
  // took the answer from 3 rows to 0 while the row's own figure is null).
  get_infra_projects: ['min_capacity'],  // capacity_mmcfd null on gas_pipeline_projects
};

// Tools whose backend ORDER BY is a field the output mask hides (rank_markets orders by total_mw for
// most_capacity, cheapest_power, best_overall and breaks most_operators ties on it). For a caller who
// cannot read it, the server asks the backend for the order of figures the rows publish
// (visible_order=1; dchub-backend routes/mcp_tier1_tools.py). Measured 2026-10-18: the anonymous
// preview's three rows were the three largest markets, in MW order, with total_mw null.
// Kill switch for the owner's 2026-12-08 keyless min_mw decision: DCHUB_KEYLESS_MIN_MW=0 gates min_mw
// again on the three tools (the rule before it). Read per call, so the variable flips it without a deploy.
const KEYLESS_MIN_MW_TOOLS = ['get_power_pipeline', 'get_refined_queue', 'get_global_power'];
export function keylessMinMwOn() {
  return String(process.env.DCHUB_KEYLESS_MIN_MW ?? '1').trim() !== '0';
}
/** The filters this tool gates for a caller who cannot read the field (READ_GATED_FILTERS + the kill switch). */
export function gatedFiltersFor(tool) {
  const keys = READ_GATED_FILTERS[tool] || [];
  if (!keylessMinMwOn() && KEYLESS_MIN_MW_TOOLS.includes(tool)) return ['min_mw', ...keys];
  return keys.length ? keys : undefined;
}

export const READ_ORDERED_TOOLS = new Set(['rank_markets']);

const present = (v) => {
  if (v === undefined || v === null || v === '' || v === false) return false;
  const n = Number(v);
  return Number.isFinite(n) ? n !== 0 : true;     // 0 is the no-op the backend treats as "unset"
};

/** True when `params` carries any filter this tool gates (cheap: no I/O, decides if a lookup is needed). */
export function hasReadGatedFilter(tool, params) {
  const keys = gatedFiltersFor(tool);
  if (!keys || !params || typeof params !== 'object') return false;
  return keys.some((k) => present(params[k]));
}

/**
 * -> { params, ignored }. `params` is a NEW object (the input is never mutated) without
 * the gated filters when `canRead` is false; `ignored` names the ones that were dropped.
 * A caller who can read the field gets their params back untouched.
 */
export function stripUnreadableFilters(tool, params, canRead) {
  const keys = gatedFiltersFor(tool);
  if (canRead === true || !keys || !params || typeof params !== 'object') return { params, ignored: [] };
  const out = { ...params };
  const ignored = [];
  for (const k of keys) {
    if (k in out) {
      if (present(out[k])) ignored.push(k);
      delete out[k];
    }
  }
  return { params: out, ignored };
}

/**
 * Same rule, applied IN PLACE to the original args object (the tier gate and several
 * branches call handler(args) directly, so the original must carry the decision, the
 * way the cohort tag is normalised once at the top of the wrapper). -> the names ignored.
 */
export function dropUnreadableFilters(tool, args, canRead) {
  const r = stripUnreadableFilters(tool, args, canRead);
  if (!r.ignored.length) return [];
  for (const k of gatedFiltersFor(tool)) delete args[k];
  return r.ignored;
}

/** The values of this tool's gated filters as the caller sent them (read BEFORE they are dropped). */
export function readGatedValues(tool, params) {
  const keys = gatedFiltersFor(tool);
  const out = {};
  if (!keys || !params || typeof params !== 'object') return out;
  for (const k of keys) if (present(params[k])) out[k] = params[k];
  return out;
}

/**
 * A dropped filter echoed as null in filters_applied reads as "no filter asked" (Grok QA 2026-11-06:
 * get_refined_queue min_mw=150 -> filters_applied.min_mw null and a count of every size, no word on
 * it there). -> a NEW filters_applied that keeps the null (nothing was applied) and names, beside it,
 * the value that was asked and why it was not applied. Anything that is not a plain object is
 * returned as it came.
 */
export function markNotApplied(filtersApplied, ignored, requested) {
  if (!filtersApplied || typeof filtersApplied !== 'object' || Array.isArray(filtersApplied)) return filtersApplied;
  if (!Array.isArray(ignored) || !ignored.length) return filtersApplied;
  const out = { ...filtersApplied };
  for (const k of ignored) {
    const v = requested && Object.prototype.hasOwnProperty.call(requested, k) ? requested[k] : null;
    out[`_${k}_not_applied`] = `${k}${v != null ? `=${v}` : ''} was asked and NOT applied: it filters on a figure this tier does not read, so this answer (and its count) covers every value.`;
  }
  return out;
}
