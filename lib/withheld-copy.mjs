// lib/withheld-copy.mjs — the ONE place a walled answer's "withheld" wording and its field list come from
// (owner 2026-11-21, wall items 1, 2 and 4).
//
// Three surfaces name what a preview held back, and they must name the same thing:
//   * the value-first lead in content[0]       "Withheld here: <fields>."            (lib/wall-value-first.mjs)
//   * the relay page a human opens             "Withheld from this answer: <fields>" (dchub-backend human_relay, from
//                                              the list this module builds, stored against the relay token)
//   * the licence block's licence_unlocks      [<fields>]                           (lib/licence-block.mjs)
// They all read withheldFields(sc) below, so the lists cannot drift apart. Another team's PR (preview nulls read
// "withheld") is meant to reuse WITHHELD_VALUE and withheldFieldLabel.
//
// The list starts from what the answer already says it withheld (structuredContent.preview_scope.withheld_fields,
// lib/preview-scope.mjs, else the same computation on the answer) and fixes two contradictions measured live on
// keyless /mcp 2026-11-21:
//   (c) get_energy_prices TX served taste.headline retail_rate_cents_kwh 7.68 while withheld_fields listed
//       "retail rate kwh": a field the headline itself states is not withheld, so it leaves the list.
//   (d) get_interconnection_queue PJM served withheld_fields [] on a preview ("0 of 25 projects shown"): a section
//       withheld whole names its row fields (the tool's own output schema, SECTION_FIELDS), else the section.
// Never an empty list on a preview. Pure: no ctx, no network, no plan name, no price.
import { previewScope, isPreviewAnswer, FIELD_NOUNS, LINE_BANNED } from './preview-scope.mjs';

export const WITHHELD_HERE_LABEL = 'Withheld here:';
export const WITHHELD_PAGE_LABEL = 'Withheld from this answer:';
// The value a preview puts where a figure was held back (for the "preview nulls read withheld" PR).
export const WITHHELD_VALUE = 'withheld';

// A section withheld whole -> the row fields it carries, as plain nouns. Read off the tool's own output schema
// (server.mjs get_interconnection_queue projects[]: queue_id, project_name, county, fuel_type, capacity_mw,
// queue_status, queue_date), never guessed.
export const SECTION_FIELDS = Object.freeze({
  projects: Object.freeze(['project name', 'queue id', 'county', 'fuel type', 'capacity', 'queue status', 'queue date']),
});

// Column names a person cannot read ("top risks json", "avg kwh cents") -> the noun they mean. Measured live on
// keyless get_market_dcpi_rank 2026-11-22 (the market card's _locked_fields). Checked before FIELD_NOUNS; every
// label passes LINE_BANNED (no "price": the retail rate is a rate).
export const WITHHELD_LABELS = Object.freeze({
  avg_kwh_cents: 'average retail electricity rate',
  curtailment_pct: 'curtailment share',
  emergency_count_30d: 'grid emergencies in the last 30 days',
  gen_additions_12mo_mw: 'generation added in the last 12 months',
  quality_score: 'data quality score',
  queue_capacity_mw: 'queued capacity',
  queue_wait_months: 'queue wait',
  reserve_margin_pct: 'reserve margin',
  top_opportunities_json: 'top opportunities',
  top_risks_json: 'top risks',
  // Measured live 2026-11-28 (qa-superuser grounded check, c01-ashburn-500kw): the generic underscore-to-space
  // fallback turned demand_24h into "demand 24h", a noun with a bare number that reads as an ungrounded figure
  // (engine-grade.mjs CHECKS.grounded). The field has an established noun already (lib/gate-series.mjs
  // GATE_SERIES_NOUN), used here so the withheld list never manufactures a number.
  demand_24h: 'hourly demand readings',
  // Live 2026-11-30 (keyless execute_plan, Ohio): get_power_availability_timeline's `timeline` rows keep the year
  // and unit count; what is held is each year's MW (planned, under construction, retiring, cumulative). "timeline"
  // alone read as if the dates were held. The only other `timeline` key (capacity listings) is never gated.
  timeline: 'yearly MW in the power timeline',
  // Grok benchmark 2026-12-08 3c: the time-to-power BAND (under 24 / 24 to 48 / over 48 months) is open to every
  // caller and the headline states it ("Ashburn modeled time to power over 48 months"), while the line said
  // "Withheld here: ... time to power ...". What is held is the modeled months, so the noun says so. An already
  // labelled "time to power" (preview_scope's spaced form, older licence lists) reads the same.
  time_to_power: 'time to power in months',
  // Same live Ohio plan: "Withheld here: data, …, results, …" named two list keys (search_facilities `data`,
  // get_refined_queue `results`), each cut to a preview ("results: 3 of 175 shown"). The key names said nothing;
  // what is held is the rows past the preview. Both read the same, so the line names them once.
  data: 'the rows past this preview',
  results: 'the rows past this preview',
});

// LAND 2026-12-02: a second table, so DCHUB_WITHHELD_LABELS_V2=0 gives back the earlier line (key names, every field).
export const WITHHELD_LABELS_V2 = Object.freeze({
  items: 'the rows past this preview',
  candidates: 'the rows past this preview',
  // LAND 2026-12-02 item 2: the spoken line read "build rate pct, queue depth gw, peak mw". One noun per measured key.
  build_rate_pct: 'share of markets rated BUILD',
  market_count: 'markets scored',
  build_count: 'markets rated BUILD',
  queue_depth_gw: 'queue depth (GW)',
  queue_gw: 'queue depth (GW)',
  peak_mw: 'peak demand (MW)',
  min_mw: 'minimum demand (MW)',
  load_factor: 'load factor',
  generation_mix: 'generation mix',
  generation_mix_mw: 'generation mix',
  generation_mix_pct: 'generation mix',
  data_center_load: 'data-center load',
  forward_load_mw: 'forward load (MW)',
  capacity_auction_price_usd_mw_day: 'capacity auction result (USD per MW-day)',
  queued_load_data_center_gw: 'data-center queued load (GW)',
  queued_load_dc_share_pct: 'data-center share of queued load',
  top_subregions: 'top subregions',
  single_carrier_risk: 'single-carrier risk',
  horizon_months: 'planning horizon',
  max_ttp_months: 'longest time to power',
  avg_time_to_power_months: 'average time to power',
  avg_queue_wait_months: 'average queue wait',
  grid_emergencies_30d: 'grid emergencies in the last 30 days',
  queues_ingested: 'queues covered',
  min_cents_kwh: 'lowest electricity rate',
  max_cents_kwh: 'highest electricity rate',
  retail_rate_kwh: 'retail electricity rate',
  retail_rate_cents_kwh: 'retail electricity rate',
});
export function withheldLabelsV2On(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_WITHHELD_LABELS_V2) || '').trim());
}

// Keys a person has no use for: presentation and switch fields, never named as something held back.
export const WITHHELD_INTERNAL = Object.freeze(new Set(['verdict_short', 'dark_screen', 'is_headroom']));
// The spoken line names this many, then counts the rest; the relay page and licence_unlocks keep the whole list.
export const WITHHELD_SPOKEN_MAX = 6;

// A facility answer (structuredContent._entity 'facility': search_facilities, get_facility) keeps power capacity for
// full access (server.mjs _FACILITY_FREE_FIELDS: "power capacity stays a full-access field"; the tool description:
// "MW and specs need a full-access key"). Since 2026-12-08 a search_facilities row keeps its published MW, so a list whose
// rows carry power_mw names the specs instead (FACILITY_SPEC_FIELDS).
// The last-resort noun when nothing names a field. Not a field itself: a list read back from preview_scope drops it, so
// a later, better rule (the facility rule) still runs on an answer an earlier pass reconciled.
export const DETAIL_ROWS_FALLBACK = 'the detail rows of this answer';

export const FACILITY_FULL_ACCESS_FIELDS = Object.freeze(['power capacity (MW)']);
// Owner 2026-12-08 ("add MW per row"): search_facilities rows keep published MW for every caller. When the shown
// rows carry power_mw (a number or null: the field is present), MW is not withheld; the specs are.
export const FACILITY_SPEC_FIELDS = Object.freeze(['facility specs (floor area and street address)']);
const _rowsCarryMw = (sc) => Array.isArray(sc.data) && sc.data.some((r) => isObj(r) && 'power_mw' in r);

const FIELD_RE = /^[a-z][a-z0-9_ ()\/-]{0,60}$/i;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// One field name (snake_case or already a noun) -> the plain noun a person reads.
export function withheldFieldLabel(f) {
  const s = String(f == null ? '' : f).trim();
  if (!s) return '';
  const k = s.replace(/\[\]/g, '').split('.').pop();
  // preview_scope already turned underscores into spaces ("top risks json"), so look the label up both ways.
  const lk = k.trim().replace(/\s+/g, '_');
  if (withheldLabelsV2On()) {
    if (WITHHELD_INTERNAL.has(lk)) return '';
    if (WITHHELD_LABELS_V2[lk]) return WITHHELD_LABELS_V2[lk];
  }
  if (WITHHELD_LABELS[lk]) return WITHHELD_LABELS[lk];
  if (FIELD_NOUNS[k]) return FIELD_NOUNS[k];
  const n = FIELD_RE.test(k) ? k.replace(/_in_pro$/, '').replace(/_json$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return n && !LINE_BANNED.test(n) ? n : '';
}

// "a, b and c" (every field named; the list is what the person is told, so nothing is folded into a count).
export function withheldList(fields) {
  const xs = (Array.isArray(fields) ? fields : []).map(withheldFieldLabel).filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i);
  if (xs.length <= 1) return xs.join('');
  return xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
}

// The same list cut to at most `max` characters at an item boundary, the rest counted ("a, b and 3 more fields"): for
// the relay page's stored copy (dchub-backend relay_teaser _WITHHELD_OK caps it at 200), which a plain slice cut
// mid-word. The answer itself always names every field (withheldList).
export function withheldListFit(fields, max = 200) {
  const full = withheldList(fields);
  if (full.length <= max) return full;
  const xs = (Array.isArray(fields) ? fields : []).map(withheldFieldLabel).filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i);
  for (let k = xs.length - 1; k >= 1; k -= 1) {
    const rest = xs.length - k;
    const s = xs.slice(0, k).join(', ') + ' and ' + rest + ' more field' + (rest === 1 ? '' : 's');
    if (s.length <= max) return s;
  }
  return '';
}

// "Withheld here: a, b and c." ('' when there is nothing to name).
export function withheldLine(fields, label = WITHHELD_HERE_LABEL) {
  const xs = (Array.isArray(fields) ? fields : []).map(withheldFieldLabel).filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i);
  if (!withheldLabelsV2On() || xs.length <= WITHHELD_SPOKEN_MAX + 1) { const l = withheldList(xs); return l ? label + ' ' + l + '.' : ''; }
  return label + ' ' + xs.slice(0, WITHHELD_SPOKEN_MAX).join(', ') + ' and ' + (xs.length - WITHHELD_SPOKEN_MAX) + ' more.';
}

// Two field names say the same figure (retail_rate_cents_kwh and retail_rate_kwh / "retail rate kwh").
const _sameFigure = (a, b) => {
  const n = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '').replace(/cents/g, '');
  return !!n(a) && n(a) === n(b);
};

// The figures this answer states in its headline (taste.headline, intent_answer.headline when it names a field).
function headlineFields(sc) {
  const out = [];
  for (const h of [isObj(sc.taste) ? sc.taste.headline : null, isObj(sc.intent_answer) ? sc.intent_answer.headline : null]) {
    if (isObj(h) && typeof h.name === 'string' && h.value !== null && h.value !== undefined) out.push(h.name);
  }
  return out;
}

// Sections the answer withheld whole: taste `withheld` [{section, count}], completeness.withheld.
function withheldSections(sc) {
  const s = [];
  if (Array.isArray(sc.withheld)) for (const w of sc.withheld) if (isObj(w) && typeof w.section === 'string' && w.count > 0) s.push(w.section);
  if (isObj(sc.completeness) && Array.isArray(sc.completeness.withheld)) for (const w of sc.completeness.withheld) if (typeof w === 'string') s.push(w);
  return s.filter((x, i, a) => a.indexOf(x) === i);
}

// The withheld field nouns for a preview answer: [] for a full answer, never [] for a preview.
export function withheldFields(sc) {
  if (!isObj(sc)) return [];
  const preview = isPreviewAnswer(sc) || sc._gated === true || sc._preview_only === true;
  if (!preview) return [];
  let base = isObj(sc.preview_scope) && Array.isArray(sc.preview_scope.withheld_fields)
    ? sc.preview_scope.withheld_fields.slice()
    : ((previewScope(sc) || {}).withheld_fields || []).slice();
  // (c) a field the headline states is not withheld.
  const shown = headlineFields(sc);
  base = base.filter((f) => f !== DETAIL_ROWS_FALLBACK && !shown.some((h) => _sameFigure(h, f)));
  let nouns = base.map(withheldFieldLabel).filter(Boolean);
  // (d) a section withheld whole names its row fields.
  if (!nouns.length) {
    for (const sec of withheldSections(sc)) {
      const f = SECTION_FIELDS[sec];
      nouns.push(...(f ? f : [withheldFieldLabel(sec)]));
    }
  }
  // A facility list: the full-access field, and the rows the preview cut ("the other 2 of the 5 facilities in this
  // answer", the answer's own preview_scope counts, never a registry total).
  if (!nouns.length && sc._entity === 'facility') {
    nouns.push(...(_rowsCarryMw(sc) ? FACILITY_SPEC_FIELDS : FACILITY_FULL_ACCESS_FIELDS));
    const ps = isObj(sc.preview_scope) ? sc.preview_scope : (previewScope(sc) || {});
    if (Number.isInteger(ps.shown) && Number.isInteger(ps.total) && ps.total > ps.shown) {
      // Plain digits: the noun is read back through withheldFieldLabel, whose pattern has no comma.
      nouns.push('the other ' + (ps.total - ps.shown) + ' of the ' + ps.total + ' facilities in this answer');
    }
    return nouns;
  }
  // Still nothing: what the answer itself says is missing (analyze_site's wall: `missing`, plain nouns), else the
  // locked fields as the answer lists them.
  if (!nouns.length && Array.isArray(sc.missing)) nouns = sc.missing.filter((x) => typeof x === 'string').map(withheldFieldLabel);
  if (!nouns.length && Array.isArray(sc._locked_fields)) nouns = sc._locked_fields.map(withheldFieldLabel);
  nouns = nouns.filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
  return nouns.length ? nouns : [DETAIL_ROWS_FALLBACK];
}

// structuredContent with preview_scope.withheld_fields set to withheldFields (the (c) / (d) fixes), when the answer
// carries a preview_scope. Returns sc itself when nothing changes.
export function reconcilePreviewScope(sc) {
  if (!isObj(sc) || !isObj(sc.preview_scope)) return sc;
  const next = withheldFields(sc);
  const cur = Array.isArray(sc.preview_scope.withheld_fields) ? sc.preview_scope.withheld_fields : [];
  if (next.length === cur.length && next.every((x, i) => x === cur[i])) return sc;
  return { ...sc, preview_scope: { ...sc.preview_scope, withheld_fields: next } };
}
