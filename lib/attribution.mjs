// ── attribution: TOP-LEVEL citation + provenance on every envelope ─────────
//
// THE MEASUREMENT THIS ACTS ON (adoption shell, live probe 2026-08-12)
// A real keyless execute_plan against production returned an envelope whose
// top-level keys were:
//   _entity ok intent intent_class planner_version executed
//   _executed_total_in_pro minted totals replay answer_guide next_recipe
//   _source _upgrade
// No `citation`. No `provenance`. `cite_as` appeared ZERO times in the whole
// response. Two other probed surfaces each carried one or the other, never
// both. An agent composing an answer reads the TOP of the object — anything
// that requires walking a step tree is missed, and attribution that is missed
// never reaches the human.
//
// WHY THE EXISTING STAMPERS MISSED IT
// server.mjs already had withCitation + withProvenance, but both sit INSIDE
// the tool body, and that body exits early on a dozen preview/tease/wall
// branches (anon trim, anon daily cap, gate.capped, depth tease, paywall,
// monthly quota). Exactly the GATED responses — the ones that most need to say
// "this is 1 of N" — returned before the stamp. withProvenance additionally
// (and correctly) refuses to fabricate: it mirrors a backend `provenance` block
// and returns byte-identical when there is none, which for a composed
// execute_plan envelope is always.
//
// So this module stamps at the ONE point every return path has merged, and it
// DERIVES the block from what the response actually contains rather than
// stamping boilerplate.
//
// THE ANTI-INFLATION CONTRACT — the whole reason this file is careful:
// a generic citation stamped on every payload is WORSE than none, because it
// makes a provenance claim the data may not support. Therefore:
//   • as_of is only ever a timestamp READ OUT of this payload. When the payload
//     carries none, as_of is null and as_of_basis says UNMEASURED — never
//     today's date, never the serve time dressed up as a data date.
//   • verification_counts are only ever summed from REAL backend provenance
//     blocks found in the payload. None found → the key is OMITTED, not zeroed.
//     (A flattering zero is a bug — house rule, three-valued reporting.)
//   • completeness is three-valued: partial_preview / unrestricted / unknown.
//     We only say "unrestricted" when the caller's tier actually removes the
//     gates AND no gating marker is present. Otherwise "unknown" — we do not
//     know what the backend withheld upstream of us.
//   • a gated or preview response says so IN the citation an agent quotes, not
//     only in a side field it can skip.

import { phoenixDay } from './cite-day.mjs';
import { buildEvidence } from './evidence-contract.mjs';
import { splitLeadingJson } from './facility-location.mjs';
import { GATE_SERIES_NOUN, gateSeriesNoun } from './gate-series.mjs';

// Agent-incentive round (owner 2026-11-21): the label a preview's withheld_fields carry. The gate is
// set by server.mjs (flag + profile); the default refuses, so nothing changes until it is wired on.
export const WITHHELD_LABEL_TEXT = 'withheld (full figure needs a DC Hub license)';
let _withheldLabelGate = () => false;
export function setWithheldLabelGate(fn) { _withheldLabelGate = (typeof fn === 'function') ? fn : () => false; }

export const ATTR_SOURCE  = 'DC Hub';
export const ATTR_URL     = 'https://dchub.cloud';
export const ATTR_LICENSE = 'CC-BY-4.0';
export const ATTR_CITE_AS = 'DC Hub, dchub.cloud';

// Licence is per layer (Grok 2026-10-06, item 10). A tool whose whole answer is a
// third-party layer must never carry the flat CC-BY-4.0 grant, in the envelope's
// provenance block either (G-4 rewrote the citation text, not this block).
export const PEERINGDB_LICENSE =
  'PeeringDB data, not CC-BY. Subject to the PeeringDB Acceptable Use Policy; see https://dchub.cloud/data-sources';
// QA sweep 2026-11-14: the facility inventory and the physical layers are COMPOSITES (DATA-LICENSE.md
// sections 3 and 4: OpenStreetMap is ODbL 1.0, share-alike; parts of the facility corpus are held from
// redistribution). These tools answer from those layers, and the backend sends no licence of its own for
// most of them, so the envelope default (the flat grant) was stamping CC-BY-4.0 over a facility record.
// They carry the backend's composite wording instead (routes/provenance.py LICENSE_COMPOSITE).
export const COMPOSITE_LICENSE = 'Mixed \u2014 see https://dchub.cloud/data-sources';
export const COMPOSITE_LICENSE_TOOLS = Object.freeze(['search_facilities', 'get_facility', 'fetch', 'search',
  'get_infrastructure']);
const TOOL_LICENSE = Object.freeze({
  get_peering_intel: PEERINGDB_LICENSE,
  ...Object.fromEntries(COMPOSITE_LICENSE_TOOLS.map((t) => [t, COMPOSITE_LICENSE])),
});

// ── basis_class: CM-1 "provenance on every number" (envelope v1.1) ─────────
// The backend's provenance envelope stays provenance_version 1 and gains, as
// additive v1.1 fields, `basis_class` (how the figure came to be),
// `provenance_revision: "1.1"` and an optional per-field `fields` map
// ({name: {basis_class, source, as_of}}). This is the ONE place the enum
// lives; result-shaping and the tests import it from here.
//
// Same anti-inflation contract as as_of below: a class is only ever READ from
// a backend block. This server cannot tell a measured figure from an estimated
// one by looking at it, so when no backend block names a valid class the
// answer is "unknown", never a guess. A response with no source timestamp is
// "unknown" for the same reason (nothing upstream dated or classed it).
export const BASIS_CLASSES = Object.freeze([
  'measured', 'derived', 'estimated', 'published', 'cited', 'unknown',
]);
const _BASIS_SET = new Set(BASIS_CLASSES);
export const PROVENANCE_REVISION = '1.1';

export function isBasisClass(v) {
  return typeof v === 'string' && _BASIS_SET.has(v);
}

// ── envelope 1.2 vocabulary (G-2, 2026-10-06), READER SIDE ONLY ─────────────
// Nothing emits revision 1.2 yet and PROVENANCE_REVISION above stays '1.1'. The
// enum and both alias maps are pinned to canonical/provenance_envelope_1_2.json,
// a byte copy of dchub-backend routes/provenance_envelope_1_2.json (the sha256 is
// asserted on both sides). A backend block may state `basis` (1.2) beside the v1.1
// `basis_class`; when only `basis` is valid, the v1.1 class is its alias.
export const BASIS_12 = Object.freeze([
  'filed', 'stated', 'measured', 'derived', 'estimated', 'modelled', 'mixed', 'unknown',
]);
export const BASIS_12_TO_V11 = Object.freeze({
  filed: 'published', stated: 'cited', measured: 'measured', derived: 'derived',
  estimated: 'estimated', modelled: 'derived', mixed: 'unknown', unknown: 'unknown',
});
export function isBasis12(v) {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(BASIS_12_TO_V11, v);
}
// The v1.1 class for a 1.2 basis, or null when it is not on the enum.
export function basisV11Alias(v) {
  return isBasis12(v) ? BASIS_12_TO_V11[v] : null;
}
// The class a backend block states: its v1.1 `basis_class`, else the alias of its
// 1.2 `basis`, else null. Never a guess.
function statedClass(block) {
  if (!block || typeof block !== 'object') return null;
  if (isBasisClass(block.basis_class)) return block.basis_class;
  return basisV11Alias(block.basis);
}

// Walk budget. execute_plan envelopes nest deeply (steps → results → rows);
// an unbounded walk on a pathological payload is a latency bug on the hot
// path. These caps are generous relative to real envelopes (~10KB) and make
// the walk O(1) in the worst case.
const MAX_NODES = 4000;
const MAX_DEPTH = 12;

// Keys that carry a DATA timestamp — when the underlying facts were current.
// `retrieved_at` / `served_at` are deliberately EXCLUDED: they describe when we
// answered, not when the data was true, and conflating the two is precisely the
// inflation this module exists to prevent.
//
// ★ SCOPE SPLIT (2026-08-28) — a collection-level `as_of` may only come from a
// COLLECTION-level timestamp. The two sets below are not stylistic; they are
// the difference between a dataset's vintage and one row's vintage.
//
// THE DEFECT THIS FIXES, measured live on `search_facilities` (authenticated,
// country=GB, limit=25): the backend correctly emits NO `as_of` for this
// surface — routes/provenance.py's own contract says "omit for live
// row-level-dated collections". Every returned row carried `last_updated`, so
// the walk below collected 25 per-RECORD dates and published the oldest as the
// COLLECTION's data date. That number is an artifact of the query, not of the
// data: the served SQL orders by `confidence DESC, power_mw DESC` — nothing to
// do with time — so the same registry answered 2026-01 for a GB slice and
// 2026-07 for an IE slice, and the value moves with `limit`/`offset`/filters
// on a corpus that did not change. Meanwhile the ingest layer really was
// running daily (/api/v1/ops/deadman), so the figure also defamed live data.
//
// Fixing the underlying column would NOT have fixed this. MIN-over-an-
// arbitrary-page is wrong in KIND, not in input: a per-record fact cannot be
// promoted to a collection claim by choosing a different row from the page.
// (Taking MAX instead would only hide it behind a fresher-looking number.)
//
// COLLECTION-scoped: describe a dataset or a feed. Admissible anywhere EXCEPT
// inside a data row (see ROW vs SUB-ENVELOPE below) — a composed `execute_plan`
// envelope carries one per step, and "no fresher than the stalest leg" is the
// right read there.
//
// ★ ROW vs SUB-ENVELOPE (2026-10-14, QA MCP-3 / issue #827). The same key names
// a row's own vintage too. Live, keyless execute_plan("…50MW data center near
// Columbus, Ohio") cited "as of 2016-01-01": ONE route in get_fiber_intel's
// features[] carries properties.as_of "2016", a per-feature vintage label the
// backend adds on purpose while its provenance block omits a collection as_of.
// Collected as a response timestamp, it dated
// get_fiber_intel's own citation and then, as the oldest of 13, the whole plan.
// compare_sites did the same with per-substation `as_of` rows ("as of
// 2014-08-28"). So a collection key now counts only where it describes a
// collection: outside any array, inside a provenance/citation block, in an
// array of sources/sections/steps, or on a sub-envelope (an object that carries
// its own `provenance` block or names the `tool` that produced it). Inside any
// other array element it dates that row and stays per-record.
const COLLECTION_AS_OF_KEYS = new Set([
  'as_of', 'as_of_date', 'data_as_of', 'generated_at', 'snapshot_date',
]);

// Arrays whose elements describe sources, sections or composed steps, not rows.
const META_LIST_KEYS = new Set([
  'sources', 'per_iso', 'sections', 'attribution', 'steps', 'executed',
]);
// A key whose subtree is a statement ABOUT the data (sources[] inside it included).
const _PROV_KEY = /^(provenance|citation)$|_provenance$/;
// An object that carries its own provenance block, or names the tool that produced it, is a
// sub-response (an execute_plan step, a compare_sites site), not a row.
function _isSubEnvelope(node) {
  const p = node.provenance;
  return (!!p && typeof p === 'object' && !Array.isArray(p)) || typeof node.tool === 'string';
}

// RECORD-scoped: describe ONE row. Admissible ONLY outside an array element,
// where such a key genuinely describes the envelope/feed rather than a row.
// Inside a result array they are per-record dates and stay per-record.
// `effective_date` is not here (GDL 2026-11-25 item 3): an effective date is a regulatory date (a FIRM panel's, an
// ordinance's, a tariff's), when a rule took force, not when DC Hub's data was read. See _regulatoryStamp.
const RECORD_AS_OF_KEYS = new Set([
  'updated_at', 'last_updated', 'published_at',
]);

const AS_OF_KEYS = new Set([...COLLECTION_AS_OF_KEYS, ...RECORD_AS_OF_KEYS]);

// A source's own data date (owner 2026-11-18, after Grok 1118 item 3): the queue route's `source_as_of` is the ISO
// report's date when `source_as_of_basis` says so (ERCOT GIS report 2026-10-31: published_report; a dated source file:
// source_file_date), and only the fetch date on a live feed (live_feed_fetch_date). The step's own `as_of` is DC Hub's
// ingest date, so without this a plan quoting ERCOT's October report read "AS_OF 2026-11-18". Counted as a collection
// stamp, under the same row rules, only beside a basis that names a data date.
const SOURCE_DATE_BASES = new Set(['published_report', 'source_file_date']);
// 5.47 (conductor live check 2026-11-20): the timeline's queue_context.iso_reported rows are the operator's own published
// queue totals (ERCOT GIS report, as of 2026-10-31: basis_class published), quoted in the plan's evidence. As rows they
// were suppressed, so the siting plan quoted ERCOT's October report under an AS_OF of DC Hub's load time. A published
// one counts like a published_report source_as_of; any other basis class stays a row date.
const _isoReportedStamp = (k, parent, pkey) => k === 'as_of' && pkey === 'iso_reported' && !!parent
  && typeof parent === 'object' && parent.basis_class === 'published';
const _sourceDateStamp = (k, parent, pkey) => (k === 'source_as_of' && !!parent && typeof parent === 'object'
  && SOURCE_DATE_BASES.has(parent.source_as_of_basis)) || _isoReportedStamp(k, parent, pkey);

// GDL 2026-11-25 item 3. A regulatory effective date is not a data date. Live L1: "AS_OF: 2017-02-17 | OLDEST_INPUT:
// analyze parcel": the parcel's flood block carries { firm_panel, panel_effective_date: '2017-02-17', as_of:
// '2017-02-17' } (util/site_flood_v2.py sets as_of to the FEMA panel's effective date), and as the oldest stamp it
// dated the whole plan. A collection key on an object is skipped when it repeats a regulatory date the same object
// states (a FIRM panel's, an ordinance's, an enactment's): the step's own read date then dates it.
const REGULATORY_DATE_KEYS = ['panel_effective_date', 'effective_date', 'enacted_date', 'enacted_on', 'ordinance_date',
  'adopted_date', 'adopted_on'];
const _dayOf = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : null);
function _regulatoryStamp(k, v, parent) {
  if (!parent || typeof parent !== 'object') return false;
  const d = _dayOf(v);
  if (!d) return false;
  return REGULATORY_DATE_KEYS.some((r) => r !== k && _dayOf(parent[r]) === d);
}

// GDL 2026-11-25 item 3 (p5). get_infra_projects' sources.transmission names the ISOs whose rows match the request
// (as_of_isos: ["PJM"]) and dates them (as_of 2026-11-19), while per_iso lists EVERY ISO's release (one of 2026-05-15).
// per_iso is a META list, so each entry's as_of counted, and the oldest unrelated ISO's release dated a VA plan
// ("OLDEST_INPUT_AS_OF 2026-05-15 (VA infra projects)") whose evidence said "PJM project list, as of 2026-11-19".
// The per_iso entries of ISOs outside a non-empty as_of_isos are not this answer's inputs: their dates are skipped.
const _normIsoTag = (x) => String(x || '').toUpperCase().replace(/[^A-Z]/g, '');
function _unrelatedPerIso(root) {
  const skip = new Set();
  try {
    walk(root, (k, v, parent) => {
      if (k !== 'per_iso' || !Array.isArray(v) || !parent || !Array.isArray(parent.as_of_isos)) return;
      const want = new Set(parent.as_of_isos.map(_normIsoTag).filter(Boolean));
      if (!want.size) return;
      for (const e of v) if (e && typeof e === 'object' && !Array.isArray(e) && !want.has(_normIsoTag(e.iso))) skip.add(e);
    });
  } catch (_) { /* fail soft */ }
  return skip;
}

const FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;          // tolerate clock skew
const MAX_AGE_MS     = 25 * 365 * 24 * 60 * 60 * 1000; // reject absurd epochs

function parseStamp(v) {
  const i = parseStampInfo(v);
  return i ? i.ms : null;
}

// G-2 (2026-10-05): a source stamp with no zone is read as UTC so the result never depends on
// the server's timezone, but it is never DISPLAYED with an invented `Z`: the stamp keeps its
// zoneless spelling and the provenance block says `as_of_zone: "unstated"`. Hour-only stamps
// ("2026-10-03T16", the EIA period spelling) used to fail Date.parse and read as undated.
const _HOUR_ONLY = /^(\d{4}-\d{2}-\d{2})T(\d{2})$/;
const _ZONELESS = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const _DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// G-2 (2026-10-07): `shown` is how the stamp is DISPLAYED, as the source gave it. Ordering still
// runs on `ms`, but a display never invents what the source did not say:
//   date-only "2026-10-03"          -> "2026-10-03"   (was "2026-10-03T00:00:00.000Z": an invented
//                                      time of day AND an invented zone)
//   zoneless "2026-09-08T12:48:24.522976" -> as given (was cut to milliseconds)
//   hour-only "2026-10-03T16"       -> "2026-10-03T16:00:00" (minutes completed; zone still unstated)
//   zoned stamps                    -> UTC ISO as before (shown: null, the caller prints the ISO)
function parseStampInfo(v) {
  if (typeof v !== 'string' || v.length < 4) return null;
  const h = _HOUR_ONLY.exec(v);
  if (h) {
    const ms = Date.parse(`${h[1]}T${h[2]}:00:00Z`);
    return Number.isFinite(ms) ? { ms, zoneless: true, shown: `${h[1]}T${h[2]}:00:00` } : null;
  }
  if (_ZONELESS.test(v)) {
    const ms = Date.parse(v.replace(' ', 'T') + 'Z');
    return Number.isFinite(ms) ? { ms, zoneless: true, shown: v.replace(' ', 'T') } : null;
  }
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) return null;
  return { ms, zoneless: false, shown: _DATE_ONLY.test(v) ? v : null };
}
// The executed steps whose own source timestamps include `asOf` (the plan's binding as_of, its OLDEST input), so the
// header and lead can say which input that date belongs to (owner 2026-11-18, Grok 1118 item 3: a lead read "as of
// 2026-11-05T09:37" beside a plan run on 11-18 with nothing saying the date was the queue report's). Each step is
// walked inside an `executed` list, exactly as buildProvenance walks it in the plan, so a stamp counts here only if it
// counted there. Pure; [] on anything unexpected.
export function planAsOfSteps(plan, asOf) {
  try {
    const target = parseStampInfo(String(asOf || ''));
    if (!target || !plan || !Array.isArray(plan.executed)) return [];
    return plan.executed.filter((e) => e && typeof e === 'object'
      && collectStamps({ executed: [e] }).stamps.some((s) => s.ms === target.ms));
  } catch (_) { return []; }
}

// How a stamp is shown: as the source gave it where that is date-only or zoneless (no Z and no
// time of day we would invent); stated zones print as UTC ISO.
const _show = (s) => (s.shown != null ? s.shown : s.iso);

// Generic bounded walker shared by every collector below.
// `inArray` is true once the walk has descended into ANY array element (the
// 2026-08-28 scope for record-scoped keys). `inRow` is true inside a DATA ROW:
// an array element that is not a source/section/step entry, not inside a
// provenance or citation block, and not under a sub-envelope nested below it
// (ROW vs SUB-ENVELOPE above). Only the as_of collector consults the two flags;
// the other visitors ignore them.
function walk(root, visit) {
  let nodes = 0;
  const seen = new Set();
  const rec = (node, depth, inArray, pkey, inRow, inMeta) => {
    if (node === null || typeof node !== 'object') return;
    if (depth > MAX_DEPTH || nodes > MAX_NODES) return;
    if (seen.has(node)) return;                 // cycle guard
    seen.add(node);
    nodes += 1;
    if (Array.isArray(node)) {
      const rows = !inMeta && !META_LIST_KEYS.has(pkey);
      for (const v of node) rec(v, depth + 1, true, pkey, inRow || rows, inMeta);
      return;
    }
    const row = inRow && !_isSubEnvelope(node);
    for (const [k, v] of Object.entries(node)) {
      visit(k, v, node, depth, inArray, pkey, row);
      rec(v, depth + 1, inArray, k, row, inMeta || (!row && _PROV_KEY.test(k)));
    }
  };
  rec(root, 0, false, null, false, false);
}

// ── as_of ──────────────────────────────────────────────────────────────────
// Collect every plausible COLLECTION-level DATA timestamp in the payload, and
// separately count the per-RECORD ones we deliberately declined to promote.
// Returns { stamps: [], suppressed: [...] } when the payload carries no
// collection date — the UNMEASURED case, which the caller must not paper over.
// `suppressed` exists so the basis can say WHICH kind of nothing this is: a
// response with no dates at all and a response whose dates are all per-record
// are both UNMEASURED, but for different reasons an agent should be told apart.
// A layer the tier withheld (`_<field>_in_pro: true`) must not date the answer:
// its value is not in the response, so citing its age as the response's oldest
// input names a number the reader cannot see (Grok 2026-10-06, item 7:
// get_grid_data citation.as_of came from the withheld operating_reserves).
function _withheldStamp(k, pkey, withheld) {
  if (!withheld || !withheld.length) return false;
  for (const raw of withheld) {
    const stem = String(raw).replace(/_(mw|gw|pct|usd\w*|lb_mwh|kw)$/i, '');
    if (!stem) continue;
    if (k === `${stem}_as_of` || k === `${raw}_as_of`) return true;
    if (k === 'as_of' && pkey && (pkey === stem || stem.endsWith(`_${pkey}`))) return true;
  }
  return false;
}

function collectStamps(payload, now = Date.now(), withheld = null) {
  const stamps = [];
  const suppressed = new Set();
  try {
    const unrelated = _unrelatedPerIso(payload);
    walk(payload, (k, v, parent, _depth, inArray, pkey, inRow) => {
      const sourceDate = _sourceDateStamp(k, parent, pkey);
      if (!AS_OF_KEYS.has(k) && !sourceDate) return;
      if (_withheldStamp(k, pkey, withheld)) return;
      if (unrelated.size && unrelated.has(parent)) return;
      if (_regulatoryStamp(k, v, parent)) return;
      const info = parseStampInfo(v);
      if (info === null) return;
      const ms = info.ms;
      if (ms > now + FUTURE_SKEW_MS) return;    // implausible future — don't claim it
      if (ms < now - MAX_AGE_MS) return;        // implausible past
      // A record-scoped key inside an array element dates ONE ROW. Promoting it
      // to the collection would make `as_of` a function of which rows this page
      // happened to return — see the SCOPE SPLIT note above.
      if (inArray && !COLLECTION_AS_OF_KEYS.has(k) && !sourceDate) { suppressed.add(k); return; }
      // A collection key on a data row is that row's vintage (one route's "2016"), not the
      // response's — see ROW vs SUB-ENVELOPE above.
      if (inRow && !_isoReportedStamp(k, parent, pkey)) { suppressed.add(k); return; }
      stamps.push({ key: k, iso: new Date(ms).toISOString(), ms, zoneless: info.zoneless, shown: info.shown });
    });
  } catch (_) { /* fail soft — an empty list is the honest fallback */ }
  return { stamps, suppressed: [...suppressed] };
}

// Public shape unchanged (an array of admissible stamps) — callers that only
// need the timestamps keep working.
export function collectTimestamps(payload, now = Date.now()) {
  return collectStamps(payload, now).stamps;
}

// ── verification counts ────────────────────────────────────────────────────
// Only ever read from a REAL backend `provenance.verification_counts` block.
// Returns null when none exists anywhere in the payload.
export function collectVerificationCounts(payload) {
  let verified = 0, tracked = 0, blocks = 0;
  try {
    walk(payload, (k, v) => {
      if (k !== 'provenance' || !v || typeof v !== 'object' || Array.isArray(v)) return;
      const vc = v.verification_counts;
      if (!vc || typeof vc !== 'object' || Array.isArray(vc)) return;
      const nv = Number(vc.verified), nt = Number(vc.tracked);
      if (!Number.isFinite(nv) && !Number.isFinite(nt)) return;
      blocks += 1;
      if (Number.isFinite(nv)) verified += nv;
      if (Number.isFinite(nt)) tracked += nt;
    });
  } catch (_) { return null; }
  if (!blocks) return null;                     // OMIT, never zero-fill
  return { verified, tracked, _summed_from_blocks: blocks };
}

// ── basis_class derivation ─────────────────────────────────────────────────
// Read every VALID basis_class carried by a backend `provenance` block in the
// payload (an execute_plan envelope carries one per step). One class across
// all of them → that class. None, or blocks that disagree → "unknown": a
// composed answer whose legs were measured and estimated is not "measured",
// and picking one leg's class would overstate the rest.
export function deriveBasisClass(payload) {
  const seen = new Set();
  try {
    walk(payload, (k, v) => {
      if (k !== 'provenance' || !v || typeof v !== 'object' || Array.isArray(v)) return;
      const c = statedClass(v);
      if (c) seen.add(c);
    });
  } catch (_) { /* fail soft: "unknown" is the honest fallback */ }
  if (seen.size === 1) {
    const only = [...seen][0];
    return { basis_class: only, basis: `read from the backend provenance block (${only})` };
  }
  if (seen.size > 1) {
    return { basis_class: 'unknown',
      basis: `backend blocks in this response disagree (${[...seen].sort().join(', ')}), so no single class applies` };
  }
  return { basis_class: 'unknown',
    basis: 'no backend provenance block in this response names a basis class; this server does not guess one' };
}

// Per-field map from a backend block: keep every entry, but an entry whose
// class is not in the enum reads "unknown". source/as_of pass through as sent;
// nothing is filled in here, so no as_of is ever invented for a field.
function normalizeFields(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return undefined;
  const out = {};
  for (const [name, f] of Object.entries(fields)) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) continue;
    const bc = statedClass(f) || 'unknown';
    const entry = bc === f.basis_class ? { ...f } : { ...f, basis_class: bc };
    if (entry.basis !== undefined && !isBasis12(entry.basis)) entry.basis = 'unknown';
    out[name] = entry;
  }
  return out;
}

// ── gating / preview detection ─────────────────────────────────────────────
// Every marker the server actually emits when it withholds data. Sourced from
// the real trim paths in server.mjs (trimForTrial stamps `_<key>_total_in_pro`
// and `_<key>_in_pro`; the anon/cap/tease branches stamp `_upgrade`,
// `_upgrade_notice`, `_free_preview`; execute_plan step results carry
// `truncated:true`; gated steps carry status `gated_preview`).
//
// ★ 2026-08-12, found by LIVE probe after the first deploy — not by the tests.
// A real keyless analyze_site came back with completeness "unknown" while its
// own envelope said `preview_is_partial: true`, `trial_preview`, `locked` and
// `upgrade`. The detector only knew the UNDERSCORED `_upgrade` form emitted by
// trimForTrial, so the whole PAYWALL/TRIAL-PREVIEW family — which uses bare
// keys — read as ungated. "unknown" is not a false claim, so nothing was
// fabricated, but a 1-of-N preview that declines to say it is one is exactly
// the under-reporting requirement 4 exists to prevent. These are the bare-key
// markers that family actually emits.
const PREVIEW_NOTE_RE = /free[- ]tier|free preview|a sample is shown|\d+\s+of\s+\d+\s+results shown|showing\s+\d+\s+of\s+\d+|sign up to unlock|upgrade for full/i;
// Bare (non-underscored) markers from the paywall / trial-preview branches.
const BARE_PREVIEW_FLAGS = new Set(['preview_is_partial', 'trial_preview', 'trial_taste']);

// ── r-cta-is-not-withholding (2026-08-28) ──────────────────────────────────
// Two of the markers below prove NOTHING was withheld — they only prove a CTA
// was printed. `upgrade CTA present` and `preview note` (2026-11-15: was `free-tier note`) ride on almost every
// free-tier response, INCLUDING ones served whole. Counting them as gating made
// `preview_warning` assert "data was withheld by tier gating" over an envelope
// whose own `withheld_fields` was `[]`. Observed live 2026-08-28 on
// search_facilities: 25 rows returned, nothing trimmed, reasons
// ['upgrade CTA present', 'preview note'], withheld_fields [] — and the
// warning still told the agent to distrust the completeness of a complete
// answer. An honesty block that cries partial on a full response is the same
// class of defect as one that stays silent on a trimmed one: both teach the
// reader to ignore it. So: keep detecting these (the `reasons` list is honest
// and useful), but only let PROVEN withholding raise the partial claim.
// Note V keyed follow-up (owner 2026-11-16): the reason reads `unlock offer present` (was `upgrade CTA present`), for
// every caller; mcp#1491 rewrote it for keyless callers only. Same meaning, no plan wording.
export const UNLOCK_OFFER_REASON = 'unlock offer present';
const _PROOFLESS_REASONS = new Set([UNLOCK_OFFER_REASON, 'preview note']);
// A SIZE trim is not tier gating. `truncated: true` is set only where a result is cut to fit the
// response (execute_plan's _slimStepResult / _slimStepText, the Grok item cap, the 8 KB inbox
// body), never by an access level; tier trims carry their own markers (_<x>_in_pro,
// _<x>_total_in_pro, gated_preview, locked), and those still prove withholding. Live 2026-11-09:
// a keyed enterprise execute_plan (every step 'unrestricted') was stamped partial_preview with
// the one reason "step result truncated", told the agent "data was withheld by tier gating",
// and got the upgrade relay link. The reason stays in `preview.reasons`; it proves nothing.
export const SIZE_ONLY_REASONS = Object.freeze(new Set(['step result truncated']));

// DCHUB_PAID_SELL_LINE (owner 2026-10-04, default OFF): the gate's own records total at the
// top of the payload outranks a nested one, and a row-capped total reads "at least". Fiber
// showed "3 of 884 shown": 884 was one route's vertex count, not the route total.
export function _citeFixOn() {
  return /^(1|true|yes|on)$/i.test(String(process.env.DCHUB_PAID_SELL_LINE || ''));
}

export function detectGating(payload) {
  const fix = _citeFixOn();
  let top = null;
  const withheld = new Set();
  const reasons  = new Set();
  let shown = null, total = null, biggestGap = 0, bestBase = null;
  // Note K 6c: per-entity series (lib/gate-series.mjs) are summed across every occurrence.
  const series = {};
  let unlockTool = null;
  // 2026-09-25 (live verify, site_selection_canvas on a free key): what KIND
  // of gating this is, so cite_as can say which part is gated instead of
  // "not the full dataset" over a shortlist whose rows are all there.
  let layerLocked = false, structural = false;

  try {
    walk(payload, (k, v, parent, depth) => {
      // trimForTrial: `_<key>_total_in_pro` = the honest total behind the gate,
      // with parent[key] holding the single teaser row that was kept.
      let m = /^_(.+)_total_in_(pro|developer|enterprise)$/.exec(k);
      if (m && Number.isFinite(Number(v))) {
        const base = m[1];
        const kept = Array.isArray(parent?.[base]) ? parent[base].length : null;
        const t = Number(v);
        if (t - (kept ?? 0) > biggestGap) {
          biggestGap = t - (kept ?? 0);
          shown = kept; total = t; bestBase = base;
        }
        if (Object.prototype.hasOwnProperty.call(GATE_SERIES_NOUN, base) && kept !== null) {
          const a = series[base] || (series[base] = { shown: 0, total: 0, n: 0 });
          a.shown += kept; a.total += t; a.n += 1;
        }
        if (fix && depth === 0 && (!top || t - (kept ?? 0) > top.total - top.shown)) top = { base, shown: kept ?? 0, total: t };
        withheld.add(base);
        reasons.add(`${base}: ${kept ?? '?'} of ${t} shown`);
        return;
      }
      // trimForTrial: `_<key>_in_pro: true` = this scalar field was nulled.
      m = /^_(.+)_in_(pro|developer|enterprise)$/.exec(k);
      if (m && v === true) { withheld.add(m[1]); reasons.add(`${m[1]} withheld`); return; }

      if (k === '_upgrade' || k === '_upgrade_notice' || k === 'upgrade') {
        // `upgrade` (bare) is the paywall/trial-preview branch; `_upgrade` is
        // trimForTrial's. Only count the bare one when it is a real CTA object,
        // so a payload with an unrelated scalar `upgrade` is not miscounted.
        if (k === 'upgrade' && !(v && typeof v === 'object' && !Array.isArray(v))) return;
        reasons.add(UNLOCK_OFFER_REASON);
        if (v && typeof v === 'object' && typeof v.next_tool === 'string') unlockTool = v.next_tool;
        return;
      }
      // Note V keyed follow-up: a trial_* flag reads `preview flag set` (the field name stays trial_preview / trial_taste).
      if (BARE_PREVIEW_FLAGS.has(k) && v) { reasons.add((k.startsWith('trial_') ? 'preview' : k) + ' flag set'); structural = true; return; }
      // `locked` names what the tier withheld — an array/object of locked
      // fields or tools. An empty one means nothing was locked, so require
      // it to be non-empty rather than merely present.
      if (k === 'locked' && v && typeof v === 'object') {
        const n = Array.isArray(v) ? v.length : Object.keys(v).length;
        if (n > 0) { reasons.add(`${n} locked field(s)`); structural = true; }
        return;
      }
      // `locked: <n>` — a COUNT of rows the tier withheld (REST /api/v1/markets/list:
      // count 10, total 132, locked 122). The object/array and `true` arms above never
      // matched it, so a list cut to 10 of 132 read completeness "full", withheld [].
      if (k === 'locked' && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        const c = Number(parent?.count), t = Number(parent?.total);
        const tied = Number.isFinite(c) && Number.isFinite(t) && c + v === t;
        const base = (tied && Object.keys(parent).find((kk) => Array.isArray(parent[kk]) && parent[kk].length === c)) || 'rows';
        withheld.add(base);
        if (tied) {
          reasons.add(`${base}: ${c} of ${t} shown`);
          if (v > biggestGap) { biggestGap = v; shown = c; total = t; }
          if (fix && depth === 0 && (!top || v > top.total - top.shown)) top = { base, shown: c, total: t };
        } else {
          reasons.add(`${v} row(s) locked`);
        }
        return;
      }
      // `locked: true` on a layer (site_selection_canvas `synthesis`): the
      // decision layer is gated; the rows beside it are not by this marker.
      if (k === 'locked' && v === true) { reasons.add('decision layer locked'); layerLocked = true; return; }
      if (k === '_free_preview' && v) { reasons.add('preview payload'); structural = true; return; }
      if (k === 'truncated' && v === true) { reasons.add('step result truncated'); structural = true; return; }
      if (k === 'status' && (v === 'gated_preview' || v === 'trial_taste')) {
        reasons.add(`step status ${v}`); structural = true; return;
      }
      if ((k === 'note' || k === '_note' || k === 'message')
          && typeof v === 'string' && PREVIEW_NOTE_RE.test(v)) {
        reasons.add('preview note'); return;
      }
    });
  } catch (_) { return null; }

  // Grok #117594 / #116860 (2026-12-11): keyless get_market_intel is a preview (`_gated: true` at the top, access
  // "partial", "Withheld here: ...") but carried no other marker, so completeness read "unknown". The source line,
  // one-CTA wall and withheld copy already read `_gated: true` as a preview. It counts only when nothing else above
  // proved the withholding, so an envelope that already reads partial keeps its reasons byte for byte.
  if (payload && typeof payload === 'object' && payload._gated === true && payload._wall !== true
      && !withheld.size && ![...reasons].some((r) => !_PROOFLESS_REASONS.has(r) && !SIZE_ONLY_REASONS.has(r))) {
    reasons.add('_gated flag set'); structural = true;
  }

  if (!reasons.size) return null;
  const g = {
    reasons: [...reasons].slice(0, 8),
    withheld_fields: [...withheld].slice(0, 12),
  };
  // Agent-incentive round (owner 2026-11-21): the list carries its label (lib/evidence-contract.mjs WITHHELD_LABEL)
  // when the server's gate allows it (DCHUB_WITHHELD_LABEL on, never the directory / Claude / core profiles).
  try { if (g.withheld_fields.length && _withheldLabelGate()) g.withheld_label = WITHHELD_LABEL_TEXT; } catch (_) { /* additive */ }
  let seriesNoun = null;
  for (const [base, a] of Object.entries(series)) {
    const gap = a.total - a.shown;
    if (gap > 0 && (bestBase === base || gap > biggestGap)) {
      biggestGap = gap; shown = a.shown; total = a.total; bestBase = base;
      seriesNoun = gateSeriesNoun(base, a.n);
    }
  }
  if (fix && top) { shown = top.shown; total = top.total; seriesNoun = null; }
  if (shown !== null && total !== null) { g.shown = shown; g.total = total; }
  if (seriesNoun && shown !== null && total !== null) g.noun = seriesNoun;
  if (fix && top && top.base === 'features' && payload && payload._truncated === true) { g.at_least = true; g.noun = 'routes'; }
  // TRUE only when a marker actually evidenced an absence: a named withheld
  // field, a shown-of-total gap, or a structural preview/locked/truncated flag.
  // A bare upgrade CTA or free-tier note does not qualify — see the block above.
  g.withholding_proven = withheld.size > 0
    || (shown !== null && total !== null && total > shown)
    || [...reasons].some((r) => !_PROOFLESS_REASONS.has(r) && !SIZE_ONLY_REASONS.has(r));
  g.size_trimmed = [...reasons].some((r) => SIZE_ONLY_REASONS.has(r));
  g.unlock_tool = unlockTool || 'unlock_more_data';
  // Which part is gated, when that is all of it: no row-count gap and no
  // structural preview/truncation flag. null = the generic partial.
  const noGap = !(shown !== null && total !== null && total > shown);
  if (noGap && !structural) {
    if (layerLocked && !withheld.size) g.scope = 'decision_layer';
    else if (withheld.size) g.scope = layerLocked ? 'row_fields_and_decision_layer' : 'row_fields';
  }
  return g;
}

// ── the block ──────────────────────────────────────────────────────────────
// `tier` is the CALLER's effective tier; only a tier that actually removes the
// gates lets us claim `unrestricted`, and only when no marker contradicts it.
const UNGATED_TIERS = new Set(['paid', 'enterprise', 'pro', 'developer', 'founding']);

export function buildProvenance(payload, opts = {}) {
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const retrievedAt = new Date(now).toISOString();
  const gating = detectGating(payload);
  const { stamps, suppressed } = collectStamps(payload, now, gating && gating.withheld_fields);

  const prov = {
    source: ATTR_SOURCE,
    url: ATTR_URL,
    license: (opts.toolName && TOOL_LICENSE[opts.toolName]) || ATTR_LICENSE,
    cite_as: ATTR_CITE_AS,
    retrieved_at: retrievedAt,
  };

  if (stamps.length) {
    // An answer is no fresher than its stalest input, so the BINDING as_of is
    // the oldest source timestamp — not the newest, which would flatter a
    // composed envelope whose oldest leg is months old.
    let oldest = stamps[0], newest = stamps[0];
    for (const s of stamps) {
      if (s.ms < oldest.ms) oldest = s;
      if (s.ms > newest.ms) newest = s;
    }
    prov.as_of = _show(oldest);
    if (oldest.zoneless) prov.as_of_zone = 'unstated';
    prov.as_of_basis = stamps.length === 1
      ? `the single source timestamp in this response (${oldest.key})`
      : `OLDEST of ${stamps.length} source timestamps in this response — an answer is no fresher than its stalest input`;
    if (oldest.ms !== newest.ms) {
      prov.as_of_range = { oldest: _show(oldest), newest: _show(newest) };
    }
  } else if (suppressed.length) {
    // UNMEASURED, but not empty-handed: the payload DOES carry dates, they are
    // just per-record. Say so, name the field, and point at the surface that
    // does answer "when was this corpus last rebuilt" — never synthesise a
    // collection date out of row dates (neither the oldest nor the newest).
    prov.as_of = null;
    prov.as_of_record_fields = suppressed;
    prov.as_of_basis = 'UNMEASURED at collection level — this response carries only '
      + `PER-RECORD dates (${suppressed.join(', ')}), which date individual rows, not `
      + 'the dataset. Which rows came back depends on your filters, limit and offset, '
      + 'so no value derived from them (oldest OR newest) is this collection\'s vintage. '
      + 'Cite the per-record field on the row you are citing; for when the corpus itself '
      + 'was last rebuilt, read https://dchub.cloud/api/v1/ops/deadman. `retrieved_at` is '
      + 'when DC Hub served this, NOT when the data was collected.';
  } else {
    // UNMEASURED. Explicitly null — never the serve time wearing a data hat.
    prov.as_of = null;
    prov.as_of_basis = 'UNMEASURED — this response carries no source timestamp. '
      + '`retrieved_at` is when DC Hub served it, NOT when the data was collected. '
      + 'Do not cite it as a data date.';
  }

  // execute_plan is never undated (Grok QA relay 2026-11-13, Gemini cold start: a keyless plan
  // whose only step carried no source timestamp returned as_of null, so the answer had no date at
  // all). When no step stated one, as_of is when DC Hub ran the plan, and it says so in as_of_kind
  // and as_of_basis. It is NOT a collection date: the evidence block keeps evidence_as_of null
  // (lib/evidence-contract.mjs LOAD_KIND) and the Source line does not print it as a data date
  // (lib/source-line.mjs). A plan whose steps carry dates keeps the OLDEST of them, as above.
  // Only a plan that RAN (_entity plan_execution): a wall or an error ran no plan, so it has no
  // run to date and keeps the null.
  if (prov.as_of == null && opts.toolName === 'execute_plan'
      && payload && payload._entity === 'plan_execution') {
    prov.as_of = retrievedAt;
    prov.as_of_kind = 'generated_at';
    prov.as_of_basis = 'generated_at: no step in this plan stated a source timestamp, so as_of is '
      + 'when DC Hub ran the plan, NOT when the data was collected. Cite each step\'s own as_of '
      + 'where one is given.';
  }

  // basis_class (CM-1): read from backend blocks, else "unknown". Never
  // upgraded from the presence of an as_of: a dated figure can still be an
  // estimate.
  const basis = deriveBasisClass(payload);
  prov.basis_class = basis.basis_class;
  prov.basis_class_basis = basis.basis;
  prov.provenance_revision = PROVENANCE_REVISION;

  // No summed verification_counts (owner decision 2026-09-28): agents quoted
  // the pair as the withdrawn facility count. collectVerificationCounts stays
  // exported for tests; server.mjs also strips any backend copy
  // (lib/verification-counts.mjs).

  if (payload && payload._wall === true && payload.error === 'pro_required') {
    // A hard wall returns NO data at all (Grok 10-08 item 1): not "unknown", and not a
    // partial preview of something that was served. Say what it is.
    prov.completeness = 'walled';
    prov.completeness_basis = (payload.site_teaser && typeof payload.site_teaser === 'object')
      // analyze_site's keyless teaser (owner 2026-10-10): bands, no figure.
      ? 'hard wall for this tier: no score or figure was served; site_teaser carries the verdict band '
        + 'and the power band only, and names the locked factors.'
      : 'hard wall for this tier: the tool returned no data, '
        + 'so nothing here is a figure, a verdict or a partial of one.';
  } else if (gating && gating.withholding_proven && opts.freeSiteRun === true) {
    // The free daily analyze_site run (structuredContent.daily_site_runs, owner 2026-11-01) is the
    // full report. The one figure it leaves out (time_to_power_months; the band is served) is named
    // here, not raised as a PARTIAL warning: agents read that as "the report is incomplete" and told
    // users so (Grok outside check, 2026-11-02).
    const named = [...(gating.withheld_fields || [])];
    prov.completeness = 'full';
    prov.withheld_fields = named;
    prov.completeness_basis = 'full site analysis from the daily run'
      + (named.length ? `; not part of the daily run: ${named.join(', ')}`
        + (named.includes('time_to_power_months') ? ' (time_to_power.time_to_power_band carries the band)' : '')
        : '')
      + '.';
  } else if (gating && gating.withholding_proven) {
    prov.completeness = 'partial_preview';
    prov.preview = gating;
    prov.preview_warning = 'PARTIAL RESPONSE — data was withheld by tier gating. '
      + 'Do not present this as a complete dataset; say what was shown out of what total.';
  } else if (gating && gating.size_trimmed) {
    // Cut for size, nothing withheld by access level (SIZE_ONLY_REASONS above). The preview block
    // ships so `reasons` stays readable; completeness says what the tier says, as for a CTA.
    prov.preview = gating;
    prov.completeness = UNGATED_TIERS.has(String(opts.tier || '').toLowerCase())
      ? 'unrestricted' : 'unknown';
    prov.completeness_basis = 'part of this response was trimmed for SIZE (arrays cut to their '
      + 'first rows, long text shortened; truncation.rows_total gives the full counts, and the '
      + 'tool named in the step can be called directly for the full payload). That is not tier '
      + 'gating: no field here is withheld by access level.';
  } else if (gating) {
    // CTA/note markers only, nothing measurably withheld (r-cta-is-not-withholding).
    // The preview block still ships — `reasons` is true and worth reading — but we
    // do NOT assert a withholding that this envelope contains no evidence of.
    prov.preview = gating;
    prov.completeness = UNGATED_TIERS.has(String(opts.tier || '').toLowerCase())
      ? 'unrestricted' : 'unknown';
    prov.completeness_basis = 'this response carries an unlock offer / preview note '
      + 'but NO evidence of withholding (no named withheld field, no shown-of-total gap) '
      + '— the offer alone does not establish that anything was removed.';
  } else if (UNGATED_TIERS.has(String(opts.tier || '').toLowerCase())) {
    prov.completeness = 'unrestricted';
  } else {
    prov.completeness = 'unknown';
    prov.completeness_basis = 'no gating marker in this response, and the caller tier '
      + 'does not by itself guarantee full depth — treat coverage as unverified.';
  }

  if (opts.toolName) prov.tool = opts.toolName;
  return prov;
}

// ── citation ───────────────────────────────────────────────────────────────
// The date the citation carries (issue #827, QA MCP-3, 2026-10-14). provenance.as_of stays the
// OLDEST input (an answer is no fresher than its stalest input), but the line an agent quotes
// is not the place for it: "as of 2014-08-28" on a compare_sites answer computed today, or a
// plan whose newest leg is today, reads as a ten-year-old dataset. When the response carries
// more than one source date, the citation names the NEWEST and says where the older ones are;
// the oldest stays in provenance.as_of_range. A single date, or none, is unchanged.
export const CITE_AS_OF_NEWEST_BASIS = 'the newest of the source dates in this response; older '
  + 'inputs are in provenance.as_of_range (provenance.as_of is the oldest). Cite a figure from an '
  + 'older input with that input\'s own as_of.';

function _citationDate(p) {
  if (!p || !p.as_of) return { as_of: null };
  const r = p.as_of_range;
  if (r && typeof r === 'object' && r.newest && r.oldest && String(p.as_of) === String(r.oldest)) {
    return { as_of: r.newest, basis: CITE_AS_OF_NEWEST_BASIS };
  }
  return { as_of: p.as_of };
}

// The PARTIAL wording a preview's citation carries ("PARTIAL preview, 3 of 188 shown"), or null when the provenance
// is not a partial preview. execute_plan keeps it out of its cite_as and says it in completeness (lib/plan-cite-line.mjs).
export function partialPhrase(p) {
  if (!p || p.completeness !== 'partial_preview') return null;
  const g = p.preview || {};
  return (g.shown !== undefined && g.total !== undefined)
    ? `PARTIAL preview, ${g.shown} of ${g.at_least ? 'at least ' : ''}${g.total}${g.noun ? ' ' + g.noun : ''} shown`
    : g.scope === 'decision_layer'
      ? 'PARTIAL: every row shown; the decision layer is not in this preview'
      : g.scope === 'row_fields_and_decision_layer'
        ? 'PARTIAL: every row shown; some row fields and the decision layer are not in this preview'
        : g.scope === 'row_fields'
          ? 'PARTIAL: every row shown; some row fields are not in this preview'
          : 'PARTIAL preview (not the full dataset)';
}

// SHAPE DECISION: always an OBJECT. See the module header in server.mjs and
// the report — the string arm stays ACCEPTED on input (and its text is
// preserved verbatim as cite_as) but is never what we EMIT.
export function buildCitation(payload, opts = {}, prov = null) {
  const p = prov || buildProvenance(payload, opts);
  const cite = {
    source: ATTR_SOURCE,
    url: ATTR_URL,
    license: p.license || ATTR_LICENSE,
    retrieved_at: p.retrieved_at,
  };
  // cite_as is the line an agent actually quotes, so the honesty has to live
  // IN it — a caveat parked in a sibling field is a caveat that gets dropped.
  let s = ATTR_CITE_AS;
  const partial = partialPhrase(p);
  if (partial) s += ' — ' + partial;
  const d = p.as_of_kind === 'generated_at'
    ? { as_of: p.as_of, basis: 'generated_at: when DC Hub ran the plan; no step stated a source date' }
    : _citationDate(p);
  if (d.as_of) {
    s += p.as_of_kind === 'generated_at'
      ? ` (plan run ${phoenixDay(String(d.as_of)) || String(d.as_of).slice(0, 10)}; no source date stated)`
      // Grok 2026-11-23 item 1: the spoken day is the America/Phoenix day of the as_of (lib/cite-day.mjs);
      // citation.as_of beside it keeps the full timestamp.
      : ` (as of ${phoenixDay(String(d.as_of)) || String(d.as_of).slice(0, 10)})`;
  }
  cite.cite_as = s;
  cite.completeness = p.completeness;
  if (d.as_of) cite.as_of = d.as_of;
  if (d.basis) cite.as_of_basis = d.basis;
  return cite;
}

// A backend block that states `as_of_kind: "retrieval"` says its as_of IS the time the answer was
// computed and carries each layer's own date separately (analyze_site / /api/site-score, owner
// 2026-10-10: as_of read 2015-05-08, the oldest per-substation record date, on an answer served
// that day). The date this server would derive from per-row stamps then must neither replace that
// as_of nor ride beside it as a range or a citation date; the layer dates stay where the backend
// put them (provenance.layer_dates).
function backendSaysRetrieval(block) {
  return !!block && typeof block === 'object' && !Array.isArray(block)
    && block.as_of_kind === 'retrieval' && parseStamp(String(block.as_of || '')) !== null;
}

export function attributionFor(payload, opts = {}) {
  const provenance = buildProvenance(payload, opts);
  if (backendSaysRetrieval(payload && payload.provenance)) {
    provenance.as_of = payload.provenance.as_of;
    provenance.as_of_basis = typeof payload.provenance.as_of_basis === 'string'
      ? payload.provenance.as_of_basis : 'retrieval time: when this answer was computed';
    delete provenance.as_of_range;
    delete provenance.as_of_zone;
  }
  // The citation is what an agent quotes. When the backend says the collection date is
  // UNMEASURED, the derived date (read off a payload field that may be a load date) must not
  // date the answer there either; mergeProvenance applies the same rule to the block.
  // When the response STATES its own collection date (the backend block's as_of, else the
  // payload's top-level as_of), that is the primary source's date, so the citation carries it
  // (issue #827) instead of the oldest stamp this server read around it. With no stated date
  // (a composed execute_plan envelope), buildCitation names the newest of the inputs.
  const bp = payload && payload.provenance;
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  let citeFrom = provenance;
  if (backendSaysUnmeasured(bp)) citeFrom = { ...provenance, as_of: null };
  else if (_backendStatesAsOf(bp)) citeFrom = { ...provenance, as_of: bp.as_of, as_of_range: undefined };
  else {
    const top = _statedTopAsOf(payload, now);
    if (top) citeFrom = { ...provenance, as_of: top, as_of_range: undefined };
  }
  const citation = buildCitation(payload, opts, citeFrom);
  return { citation, provenance };
}

function _backendStatesAsOf(block) {
  return !!block && typeof block === 'object' && !Array.isArray(block)
    && typeof block.as_of === 'string' && parseStamp(block.as_of) !== null;
}

// The payload's own top-level `as_of`, shown the way provenance shows stamps, when it is a
// plausible data date (the same window collectStamps applies). Null otherwise.
function _statedTopAsOf(payload, now) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const info = parseStampInfo(payload.as_of);
  if (!info || info.ms > now + FUTURE_SKEW_MS || info.ms < now - MAX_AGE_MS) return null;
  return _show({ ...info, iso: new Date(info.ms).toISOString() });
}

// ── the stamp ──────────────────────────────────────────────────────────────
// Applies to BOTH channels an agent might read: the JSON in content[0].text
// (what most clients parse) and structuredContent (what schema-aware clients
// treat as THE result). Additive, idempotent, never throws, never empties a
// response — attribution must NEVER break a tool result.
//
// A REAL backend provenance block wins: we only FILL what it is missing
// (as_of / completeness), never overwrite its measured values.
// G-2: a backend block that states as_of null AND its own as_of_basis is saying the collection
// date is UNMEASURED on purpose (a load date is not a data date). Null alone is not that.
function backendSaysUnmeasured(block) {
  return !!block && typeof block === 'object' && !Array.isArray(block)
    && block.as_of === null && typeof block.as_of_basis === 'string' && block.as_of_basis.trim() !== '';
}

export function mergeProvenance(existing, derived) {
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return derived;
  const out = { ...derived, ...existing };       // backend's measured values win
  // …but a backend block with no as_of must still say so rather than go silent,
  // and a gated response must still carry its warning.
  // G-2: …except when the backend says, in so many words, that the collection date is
  // UNMEASURED (as_of null AND its own as_of_basis). The payload's top-level `as_of` can be a
  // load date (interconnection queue: today's ingest over a report dated two months earlier),
  // and re-deriving from it is how the citation came to quote the load date as a data date.
  // The backend's null and its reason stand; the derived range/zone describe stamps this
  // server saw, not the collection, so they go with the derived date.
  if (backendSaysUnmeasured(existing)) {
    out.as_of = null;
    delete out.as_of_range;
    if (existing.as_of_zone === undefined) delete out.as_of_zone;
  } else if (existing.as_of === undefined || existing.as_of === null) {
    out.as_of = derived.as_of;
    out.as_of_basis = derived.as_of_basis;
  }
  // The backend's as_of is a HEADLINE reading (e.g. the demand hour). When this server also
  // saw older stamps, the derived as_of_basis ("OLDEST of N") and as_of_range describe a
  // different instant than the as_of that won — a contradiction inside one block. Say which
  // is which. The citation carries the headline date (issue #827); the oldest is in the range.
  if (existing.as_of !== undefined && existing.as_of !== null && derived.as_of
      && existing.as_of_basis === undefined) {
    const a = parseStamp(String(existing.as_of)), b = parseStamp(String(derived.as_of));
    if (a !== null && b !== null && a !== b) {
      out.as_of_basis = 'as_of is the backend-stated headline reading; this response also carries '
        + `OLDER inputs (oldest ${derived.as_of}, see as_of_range) — the citation uses the headline, `
        + 'so cite per-layer as_of values for anything older than the headline.';
    }
  }
  // G-2 (2026-10-07): `as_of_zone` describes the as_of that WON. When the backend's own as_of
  // wins, the derived flag (computed from the oldest stamp this server read) can describe a
  // different stamp: live get_grid_data had as_of "2026-10-07T03:00:00Z" (zone stated, be#6433)
  // beside as_of_zone "unstated" inherited from the payload's zoneless hour-only demand_period.
  // So the flag follows the winner: unstated only for a zoneless stamp, absent for a stated zone
  // or a bare date. A backend that sent its own as_of_zone keeps it (it was spread in above).
  if (typeof existing.as_of === 'string' && existing.as_of_zone === undefined) {
    const info = parseStampInfo(existing.as_of);
    if (info) {
      if (info.zoneless) out.as_of_zone = 'unstated';
      else delete out.as_of_zone;
    }
  }
  if (backendSaysRetrieval(existing)) {
    out.as_of = existing.as_of;
    delete out.as_of_range;
    if (existing.as_of_basis === undefined) out.as_of_basis = derived.as_of_basis;
  }
  if (existing.completeness === undefined) {
    out.completeness = derived.completeness;
    if (derived.preview) out.preview = derived.preview;
    if (derived.preview_warning) out.preview_warning = derived.preview_warning;
  }
  // CM-1: a valid backend class wins as-is. A missing or off-enum one (e.g.
  // "guess") is replaced by the derived class, and the value we declined is
  // named so the replacement is visible rather than silent.
  // G-2: a backend that states only the 1.2 `basis` gets its v1.1 alias as the class. An
  // off-enum `basis` is replaced by 'unknown' and the declined value is named.
  const viaBasis = basisV11Alias(existing.basis);
  if (!isBasisClass(existing.basis_class) && viaBasis) {
    out.basis_class = viaBasis;
    if (existing.basis_class_basis === undefined) {
      out.basis_class_basis = `read from the backend 1.2 basis (${existing.basis})`;
    }
    if (existing.basis_class !== undefined && existing.basis_class !== null) {
      out.basis_class_rejected = String(existing.basis_class).slice(0, 40);
    }
  } else if (!isBasisClass(existing.basis_class)) {
    out.basis_class = derived.basis_class;
    out.basis_class_basis = derived.basis_class_basis;
    if (existing.basis_class !== undefined && existing.basis_class !== null) {
      out.basis_class_rejected = String(existing.basis_class).slice(0, 40);
    }
  } else if (existing.basis_class_basis === undefined) {
    out.basis_class_basis = viaBasis && viaBasis !== existing.basis_class
      ? 'backend basis_class and basis disagree; basis_class kept'
      : 'read from the backend provenance block';
  }
  if (existing.basis !== undefined && existing.basis !== null && !isBasis12(existing.basis)) {
    out.basis = 'unknown';
    out.basis_rejected = String(existing.basis).slice(0, 40);
  }
  if (typeof out.provenance_revision !== 'string' || !out.provenance_revision) {
    out.provenance_revision = PROVENANCE_REVISION;
  }
  // source must be a non-empty string: an empty or non-string backend value
  // falls back to this server's attribution source.
  if (typeof out.source !== 'string' || !out.source.trim()) out.source = derived.source;
  if (existing.fields !== undefined) {
    const f = normalizeFields(existing.fields);
    if (f) out.fields = f; else delete out.fields;
  }
  return out;
}

// ── isError results (CM-1) ─────────────────────────────────────────────────
// An error, wall or auth_required result still says where it came from. Only
// structuredContent is touched; the error text an agent reads in content[]
// stays byte-identical. When the handler set no structuredContent, the one
// we mint MIRRORS the error (the JSON payload, or the text as `error`) so a
// client that prefers structuredContent still sees the failure, not a
// metadata-only object that hides it.
function stampErrorProvenance(result, opts) {
  const sc = (result.structuredContent && typeof result.structuredContent === 'object'
              && !Array.isArray(result.structuredContent)) ? result.structuredContent : null;
  let base = sc;
  if (!base) {
    let text = null;
    for (const it of result.content) {
      if (typeof it?.text !== 'string') continue;
      if (it.text.trim().startsWith('{')) {
        try {
          const o = JSON.parse(it.text);
          if (o && typeof o === 'object' && !Array.isArray(o)) { base = { ...o }; break; }
        } catch (_) { /* fall through to text */ }
      }
      if (text === null && it.text.trim()) text = it.text;
    }
    if (!base) base = { error: text || 'error' };
  }
  // tier is withheld on purpose: an error is not an "unrestricted" answer,
  // whatever the caller's plan.
  const { provenance } = attributionFor(base, { ...opts, tier: null });
  return { ...result, structuredContent: { ...base, provenance: mergeProvenance(base.provenance, provenance) } };
}

// Coerce any inbound citation to the emitted OBJECT shape, preserving real
// upstream attribution text as cite_as (back-compat with the string arm).
function reconcileCitation(existing, derived) {
  if (typeof existing === 'string' && existing.trim()) {
    return { ...derived, cite_as: existing.trim(), _normalized_from: 'string' };
  }
  if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
    // Keep the producer's fields, but never let a bare upstream object drop the
    // completeness signal this response actually warrants.
    const out = { ...derived, ...existing };
    if (existing.completeness === undefined) out.completeness = derived.completeness;
    if (derived.completeness === 'partial_preview'
        && typeof out.cite_as === 'string'
        && !/PARTIAL/i.test(out.cite_as)) {
      out.cite_as = derived.cite_as;             // honesty beats upstream wording
    }
    return out;
  }
  return derived;
}

// The citation an agent quotes and the provenance block beside it must state ONE
// licence. When the provenance names anything but the flat grant (search_facilities:
// "Mixed — see /data-sources"), the citation says the same instead of CC-BY-4.0.
function _sameLicense(cite, prov) {
  const l = prov && typeof prov.license === 'string' ? prov.license.trim() : '';
  if (!cite || typeof cite !== 'object' || !l || l === ATTR_LICENSE) return cite;
  return cite.license === l ? cite : { ...cite, license: l };
}

// Partner evidence contract (lib/evidence-contract.mjs), additive: provenance.evidence, built
// from the MERGED block so the backend's values have already won. A backend that sends its own
// `evidence` object keeps it. Off with DCHUB_EVIDENCE_CONTRACT=0.
function withEvidence(prov, payload, backendProv) {
  if (!prov || typeof prov !== 'object' || Array.isArray(prov)) return prov;
  if (backendProv && typeof backendProv === 'object' && backendProv.evidence !== undefined) return prov;
  const evidence = buildEvidence(payload, prov, walk);
  return evidence ? { ...prov, evidence } : prov;
}

// A step that adds a DATED block after stamping (the analyze_site gated preview attaches
// market_verdict, which carries the DCPI day) leaves provenance saying "no source timestamp" over a
// response that now carries one. This re-reads the stamps and, ONLY when the block's as_of is the
// one this server derived as UNMEASURED (never a backend statement, never record-level dates),
// dates it from the response's own timestamp and rebuilds the evidence block from the result.
// Pure; returns the input untouched when nothing applies.
export function refreshDerivedAsOf(sc, opts = {}) {
  try {
    if (!sc || typeof sc !== 'object' || Array.isArray(sc)) return sc;
    const prov = sc.provenance;
    if (!prov || typeof prov !== 'object' || Array.isArray(prov)) return sc;
    if (prov.as_of !== null && prov.as_of !== undefined) return sc;
    if (typeof prov.as_of_basis !== 'string' || !prov.as_of_basis.startsWith('UNMEASURED \u2014 this response carries no source timestamp')) return sc;
    const now = typeof opts.now === 'number' ? opts.now : Date.now();
    const { stamps } = collectStamps(sc, now, null);
    if (!stamps.length) return sc;
    let oldest = stamps[0], newest = stamps[0];
    for (const x of stamps) { if (x.ms < oldest.ms) oldest = x; if (x.ms > newest.ms) newest = x; }
    const next = { ...prov, as_of: _show(oldest),
      as_of_basis: stamps.length === 1
        ? `the single source timestamp in this response (${oldest.key})`
        : `OLDEST of ${stamps.length} source timestamps in this response \u2014 an answer is no fresher than its stalest input` };
    if (oldest.zoneless) next.as_of_zone = 'unstated';
    if (oldest.ms !== newest.ms) next.as_of_range = { oldest: _show(oldest), newest: _show(newest) };
    delete next.evidence;
    const body = { ...sc, provenance: next };
    const withEv = withEvidence(next, body, undefined);
    const out = { ...body, provenance: withEv };
    if (out.citation && typeof out.citation === 'object' && !Array.isArray(out.citation)
        && (out.citation.as_of === undefined || out.citation.as_of === null)) {
      out.citation = { ...out.citation, as_of: next.as_of };
    }
    return out;
  } catch (_) { return sc; }
}

export function stampEnvelopeAttribution(result, opts = {}) {
  try {
    if (!result || !Array.isArray(result.content)) return result;
    if (result.isError) return stampErrorProvenance(result, opts);

    // Derive from the richest view of the payload available.
    let payload = null;
    const sc = (result.structuredContent && typeof result.structuredContent === 'object'
                && !Array.isArray(result.structuredContent)) ? result.structuredContent : null;
    let firstIdx = -1, firstObj = null, firstTail = null;
    for (let i = 0; i < result.content.length; i += 1) {
      const it = result.content[i];
      if (typeof it?.text === 'string' && it.text.trim().startsWith('{')) {
        try {
          const o = JSON.parse(it.text);
          if (o && typeof o === 'object' && !Array.isArray(o)) { firstIdx = i; firstObj = o; }
        } catch (_) {
          // Block 0 is a JSON object FOLLOWED BY prose until a later step splits them (the gated grid,
          // price, queue, fiber and deal tools). Stamp the leading object and keep the prose byte for
          // byte; leaving it unread left content[0] without the evidence block that structuredContent
          // carried. Anything that does not split cleanly is still left intact.
          const sp = splitLeadingJson(it.text);
          if (sp && sp.json && typeof sp.json === 'object' && !Array.isArray(sp.json)) {
            firstIdx = i; firstObj = sp.json; firstTail = { head: sp.head, rest: sp.rest };
          }
        }
        break;
      }
    }
    // When block 0 had to be split (JSON + prose) and structuredContent exists, the derived stamp is read
    // from structuredContent exactly as before this branch existed: its gating markers are the fuller
    // view, and the text object only receives the result.
    payload = (firstTail && sc) ? sc : (firstObj || sc);
    if (!payload) return result;                 // nothing to describe — stay out

    // The free daily site run stamps its block on structuredContent only (server.mjs
    // _withKeylessSiteRun), so read it there whichever view the stamp is derived from.
    const freeSiteRun = !!(sc && sc.daily_site_runs && typeof sc.daily_site_runs === 'object');
    const { citation, provenance } = attributionFor(payload, freeSiteRun ? { ...opts, freeSiteRun } : opts);

    let out = result;

    // (1) content[0] JSON — the surface nearly every client parses.
    if (firstIdx >= 0 && firstObj) {
      const merged = { ...firstObj };
      merged.provenance = withEvidence(mergeProvenance(firstObj.provenance, provenance), firstObj, firstObj.provenance);
      merged.citation   = _sameLicense(reconcileCitation(firstObj.citation, citation), merged.provenance);
      const content = result.content.slice();
      content[firstIdx] = { ...content[firstIdx],
        text: firstTail ? firstTail.head + JSON.stringify(merged) + firstTail.rest : JSON.stringify(merged) };
      out = { ...out, content };
    }

    // (2) structuredContent — THE result for schema-aware clients.
    if (sc) {
      const mergedProv = withEvidence(mergeProvenance(sc.provenance, provenance), sc, sc.provenance);
      out = { ...out, structuredContent: {
        ...sc,
        citation:   _sameLicense(reconcileCitation(sc.citation, citation), mergedProv),
        provenance: mergedProv,
      } };
    }
    return out;
  } catch (_) {
    return result;                               // never break a response
  }
}
