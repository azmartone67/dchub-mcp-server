// rail-envelope.mjs -- the deterministic site rail, described inside discover_tools (card 100354, 2026-12-09).
//
// WHY. The mistral model_relations lane's #1 structural ask (12-05): to start the rail
// get_refined_queue -> get_composite_site_score -> rank_sites, an agent first had to fetch /openapi.json
// to learn the input schemas, what the predicates mean and what provenance each step carries. This puts
// that in one block of the discover_tools answer, so the rail can start from the navigator alone.
//
// DERIVED, NEVER RESTATED. Input schemas are taken from this server's own tools/list answer at call time
// (server.mjs _railEnvelopeFor), so they are exactly what tools/list serves. Not toolspec.json: that is a
// snapshot of tools/list that lags it (12-09: get_refined_queue's compact and fields were missing there).
// Not /openapi.json: it describes the REST paths, has no path for the composite score, and uses REST
// argument names. The semantics text below names only fields those schemas carry;
// test/rail-envelope-1209.test.mjs fails if a named field leaves a schema.
//
// If a rail tool is not listed or lost its schema, buildRailEnvelope returns null and discover_tools
// simply omits the block (emit-only-when-real, like not_for / not_collected).

export const RAIL_TOOLS = ['get_refined_queue', 'get_composite_site_score', 'rank_sites'];

// Fields the predicate text names, per tool. The test checks each one is in that tool's inputSchema.
export const RAIL_NAMED_FIELDS = {
  get_refined_queue: ['min_mw', 'max_ttp_months', 'iso', 'state', 'baseload_only', 'fuel_type', 'status', 'max_fiber_km', 'geocoded_only', 'limit'],
  get_composite_site_score: ['lat', 'lon', 'state'],
  rank_sites: ['candidates', 'constraints', 'objectives', 'require_complete', 'percentile', 'absolute', 'top_k'],
};

const STEP_TEXT = {
  get_refined_queue: {
    rest: 'GET /api/v1/interconnection-queue/refined',
    role: 'Candidate set: interconnection-queue projects filtered server-side, so only survivors come back.',
    predicates: 'Every predicate you pass is ANDed (an intersection): min_mw is a floor on project size, baseload_only keeps firm fuels, limit caps the rows. Inside one predicate, a comma list is a union (iso=ERCOT,PJM; state=TX,NM; fuel_type=gas,nuclear). max_ttp_months is a HARD cut on the ISO-level average wait, not a per-project date: a value under 30 leaves only SPP. max_fiber_km implies geocoded_only. status defaults to active. fuel_type is a case-insensitive substring of the raw ISO label.',
    carry_forward: 'Each result row carries candidate_id (a frozen identity, valid for candidate_ttl_days) and, on geocoded rows, site_evaluation_handoff with its lat/lon. Pass lat/lon to step 2 and candidate_id to step 3 unchanged.',
  },
  get_composite_site_score: {
    rest: null,
    role: 'One 0-100 suitability score per survivor, over validated factors only.',
    predicates: 'Call once per survivor with lat and lon from its site_evaluation_handoff (state improves the water and context lookups). A factor that cannot be measured is declared unavailable in coverage and is never imputed; confidence is complete or conditional; verdict is BUILD, CAUTION or AVOID.',
    carry_forward: 'Put composite_score (and any sub_scores you rank on) on the survivor as metric fields beside its candidate_id.',
  },
  rank_sites: {
    rest: 'POST /api/v1/rank-sites',
    role: 'Rank the scored survivors under your constraints and weights.',
    predicates: 'candidates: [{candidate_id, <metric fields>}]; frozen lat/lng, capacity_mw, fiber_km and iso load from the candidate_id, your metrics overlay them. constraints are hard filters {field: {min, max}} and fail closed: a candidate missing a constrained field is dropped. objectives are signed weights: +w maximises a field, -w minimises it. A candidate missing an objective is renormalised over the objectives it carries and the gap is named in missing_objectives; require_complete=true drops it instead. percentile or absolute give scores comparable across runs; the default is relative to this batch. top_k sets how many ranked sites come back.',
    carry_forward: 'Expired or unknown candidate_ids are dropped and named in candidate_contract, never re-resolved: re-run step 1 for fresh ids.',
  },
};

const PROVENANCE_TEXT = 'Every step answer carries a provenance block with as_of (the oldest input date: an answer is no fresher than its stalest input), source, licence and cite_as. Queue rows keep their ISO publisher\'s terms. Coordinates on queue rows may be county centroids (coordinate_precision says which), so a site score at a handoff point describes that county point, not a surveyed parcel. Carry each step\'s caveats and coverage gaps into your final answer, and cite "DC Hub (dchub.cloud), as of <as_of>" with the oldest as_of across the steps.';

function pickSchema(t) {
  const s = t && t.inputSchema;
  if (!s || typeof s !== 'object' || !s.properties || typeof s.properties !== 'object') return null;
  if (!Object.keys(s.properties).length) return null;
  return s;
}

// Pure. `spec` is a tools/list `tools` array ({name, description, inputSchema, ...}).
export function buildRailEnvelope(spec) {
  if (!Array.isArray(spec)) return null;
  const byName = new Map(spec.filter((t) => t && typeof t.name === 'string').map((t) => [t.name, t]));
  const steps = [];
  for (const [i, tool] of RAIL_TOOLS.entries()) {
    const schema = pickSchema(byName.get(tool));
    if (!schema) return null;
    const txt = STEP_TEXT[tool];
    steps.push({
      step: i + 1, tool,
      ...(txt.rest ? { rest: txt.rest } : {}),
      role: txt.role, predicates: txt.predicates, carry_forward: txt.carry_forward,
      input_schema: schema,
    });
  }
  return {
    name: 'site_rail',
    note: 'The deterministic site rail, ready to start from here without fetching /openapi.json: queue survivors, then a validated site score each, then a ranking under your constraints. Input schemas are the ones tools/list serves. For one question in plain words, execute_plan runs a plan for you instead.',
    sequence: RAIL_TOOLS.slice(),
    steps,
    provenance: PROVENANCE_TEXT,
    schema_source: 'tools/list (this server, read when the block is built)',
  };
}
