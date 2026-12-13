// plan-compact.mjs -- execute_plan answers in compact form by default: the lead, dated facts, citations and replay
// ids; each step's full result only with detail:"full" (Grok colocation head-to-head, 2026-11-17 midday, item 3;
// owner-approved 1:03 PM MST).
//
// WHY. A keyless colocation plan was 24-44 KB of structuredContent, and block 1 carried the same object again
// (50-90 KB on the wire, measured on the 2026-11-17 08:47Z runs). Almost all of it was executed[].result: whole
// tool envelopes (rows, provenance, relay copy) an agent does not need to answer the question, because the lead,
// the fact header, intent_answer and answer_guide were already composed from them. Grok's target: under ~10 KB
// for a typical colocation ask, with the same lead.
//
// WHAT. compactPlanObject(plan) keeps the answer and drops the bodies:
//   * every answer key the plan composed (KEEP_KEYS: fact_header, dcpi_verdict, intent_answer, ranked_answer,
//     answer_guide, dropped_filters, power_evidence, unresolved, more_detail, the one relay link, ...) as it is;
//   * executed[]: each step keeps every field but `result` (status, args, ms, status_note, the manual-continue
//     note of a not_run step), plus the step's own as_of, completeness and cite_as;
//   * facts: the dated facts the steps returned (lib/plan-step-facts.mjs), the same ones the lead is built from;
//   * citations: one row per step that returned data ({step, tool, as_of, completeness, cite_as}), deduped, and
//     licences: each licence text once with the steps it covers;
//   * provenance: source, licence, as_of and its basis, completeness, what was withheld, and the per-step layers
//     cut to {step_index, layer, evidence_as_of, data_basis};
//   * replay: its ids: plan_id, planner_version and each decision's id, step and status (lib/plan-replay-id.mjs);
//   * first_full_answer_used: its counters and the held-back step numbers, without the sentence listing them;
//   * detail: "compact" and full_detail, the one line saying how to get the step bodies.
// The caller's own continue path stays (human_url, human_message, user_message, for_your_human, _upgrade, agent_hints: the
// email-first ask the owner kept). Every other envelope key goes (next_session, quota, identity, upsell_deduped ...):
// none of them is part of the answer, and identity / next_session are once-per-plan plumbing.
// If the result is still over PLAN_COMPACT_BUDGET, the optional blocks go in OPTIONAL_DROP order, then facts past
// the first four, then the per-step provenance layers.
//
// planCompactStep(result) is the LAST step of execute_plan's response pipeline (server.mjs _sourceLineCb, after
// the lead text, so block 0's plain-language lead is built from the full plan and reads the same either way): it
// rewrites structuredContent and the content block that holds the plan's JSON; the other blocks are untouched.
// Skipped: detail:"full", a paid caller unless it asks for detail:"compact" (paid callers keep every row, owner
// 2026-11-14), a loopback step, the directory / Claude / core profiles and clean platforms (each keeps its reviewed
// shape), and anything that is not a plan envelope. Kill switch DCHUB_PLAN_COMPACT=0 (read per call).

import { splitLeadingJson } from './facility-location.mjs';
import { compactReplay } from './plan-replay-id.mjs';
import { factsFromExecuted, stepAsOf, stepAsOfRaw } from './plan-step-facts.mjs';
import { compactAnswerGuide } from './compact-guide.mjs';
import { stepCiteEntry, PLAN_CITE_RE } from './plan-cite-line.mjs';

export const PLAN_COMPACT_FLAG = 'DCHUB_PLAN_COMPACT';
export const PLAN_COMPACT_BUDGET = 9500;   // bytes of the compact structuredContent; Grok's target is ~10 KB
export const PLAN_FACTS_MAX = 10;
export const FULL_DETAIL_LINE = 'Compact answer: the lead, each step\'s status, the dated facts and citations. '
  + 'Call execute_plan again with detail:"full" (same intent) for every step\'s full result.';

export function planCompactOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env[PLAN_COMPACT_FLAG]) || '').trim());
}

// The caller's `detail`: 'full' or 'compact' when it said so, else null (the default for its tier applies).
export function planDetailRequested(args) {
  const v = args && typeof args === 'object' ? args.detail : undefined;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  if (t === 'full' || t === 'compact') return t;
  return null;
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const bytes = (v) => { try { return Buffer.byteLength(JSON.stringify(v), 'utf8'); } catch (_) { return Infinity; } };

// The keys of the plan's answer, kept as they are, in this order.
export const KEEP_KEYS = Object.freeze([
  // answer / as_of: the keyless first full answer's direct sentence and its date (lib/keyless-first-full.mjs), which
  // this step used to drop when it compacted that answer a second time.
  'answer', 'as_of', 'fact_header', 'dcpi_verdict', '_entity', 'ok', 'intent', 'intent_class', 'planner_version',
  'intent_answer', 'ranked_answer', 'answer_guide', 'paired_sides', 'unresolved', 'geography_scope', 'constraint_iso',
  'dropped_filters', 'power_evidence', 'geocoded', 'grid_ranking', 'more_detail', 'route_back', 'handoff', 'gridpass_context', 'recent_permits',
  'capacity_source', 'first_full_answer_used', 'human_url', 'human_message', 'user_message', 'for_your_human', '_upgrade', 'agent_hints', 'deal_desk',
  'next_tools', 'next_recipe', 'plan_id', 'rerun', 'totals', 'minted', 'citation', 'cite_as', '_source',
]);

// answer_guide's "Compose the answer from executed[].result" sentence, said for what the compact answer carries
// (lib/compact-guide.mjs, dependency-free so lib/keyless-first-full.mjs can use it without this module's imports).
export { compactAnswerGuide, COMPACT_BODIES_CLAUSE } from './compact-guide.mjs';

// Dropped in this order while the compact answer is over PLAN_COMPACT_BUDGET (the lead, steps and citations stay).
export const OPTIONAL_DROP = Object.freeze(['minted', 'deal_desk', 'geocoded', 'recent_permits', 'grid_ranking', 'ranked_answer',
  'power_evidence', 'rerun']);

function compactStep(e) {
  if (!isObj(e)) return e;
  const { result, ...rest } = e;
  const r = isObj(result) ? result : (() => { try { const o = JSON.parse(result); return isObj(o) ? o : null; } catch (_) { return null; } })();
  if (!r) return rest;
  const out = { ...rest };
  const asOf = stepAsOf(r);
  if (asOf) out.as_of = asOf;
  const cit = isObj(r.citation) ? r.citation : null;
  const comp = (cit && str(cit.completeness)) || (isObj(r.provenance) && str(r.provenance.completeness));
  if (comp) out.completeness = comp;
  if (r.truncated === true) out.truncated = true;
  return out;
}

function citationsOf(executed) {
  const out = [];
  const seen = new Set();
  const licences = new Map();
  for (const [i, e] of executed.entries()) {
    if (!isObj(e) || !isObj(e.result)) continue;
    const r = e.result;
    const cit = isObj(r.citation) ? r.citation : {};
    const row = { step: Number.isFinite(e.step) ? e.step : i + 1, tool: e.tool };
    const asOf = stepAsOf(r);
    if (asOf) row.as_of = asOf;
    if (str(cit.completeness)) row.completeness = str(cit.completeness);
    if (str(cit.cite_as) || str(r.cite_as)) row.cite_as = str(cit.cite_as) || str(r.cite_as);
    const lic = str(cit.license);
    const k = JSON.stringify([row.tool, row.as_of, row.cite_as, lic]);
    if (seen.has(k)) continue;
    seen.add(k);
    // Live QA 2026-11-25 (after #1768): a DC Hub step cite reads like the plan's own line, "Source: DC Hub
    // (dchub.cloud), as of <that step's Phoenix day>", its PARTIAL wording in completeness_note (lib/plan-cite-line.mjs).
    // The day is the Phoenix day of the step's own as_of (unsliced: a UTC evening stamp is the Phoenix day before).
    if (row.cite_as) {
      const raw = stepAsOfRaw(r);
      out.push({ ...stepCiteEntry({ ...row, as_of: raw || row.as_of }), ...(row.as_of ? { as_of: row.as_of } : {}) });
    } else out.push(row);
    if (lic) { if (!licences.has(lic)) licences.set(lic, []); licences.get(lic).push(row.step); }
  }
  return { rows: out, licences: [...licences.entries()].map(([license, steps]) => ({ license, steps })) };
}

// Replay ids: each decision's id, step and status (the full rationale is on plan_query / detail:"full").
function replayIds(replay) {
  const cr = replay.compact === true ? replay : compactReplay(replay);
  if (!isObj(cr)) return null;
  return {
    ...(cr.plan_id ? { plan_id: cr.plan_id } : {}),
    planner_version: cr.planner_version,
    decisions: (Array.isArray(cr.decisions) ? cr.decisions : []).filter(isObj).map((d) => ({
      id: d.id, ...(d.step !== undefined ? { step: d.step } : {}), status: d.status,
      ...(d.status_note !== undefined ? { status_note: d.status_note } : {}),
    })),
    compact: true,
  };
}

// The caller's continue path without its explanations: what binds, how much is left, and the call that continues.
const UPGRADE_KEEP = ['tier', 'unlock_kind', 'binding_limit', 'remaining_today', 'next_tool', 'email_ask', 'message', 'url', 'human_url'];
function continuePath(u) {
  const out = {};
  for (const k of UPGRADE_KEEP) if (u[k] !== undefined) out[k] = u[k];
  return Object.keys(out).length ? out : u;
}

// The keyless first-full-answer block without its step-by-step sentence (each step's completeness says it).
function firstFullCounts(b) {
  if (!isObj(b)) return b;
  const out = {};
  for (const k of ['used', 'limit', 'resets']) if (b[k] !== undefined) out[k] = b[k];
  if (Array.isArray(b.held_back) && b.held_back.length) out.held_back_steps = b.held_back.map((h) => (isObj(h) ? h.step : h));
  return out;
}

function compactProvenance(p) {
  if (!isObj(p)) return p;
  const out = {};
  // as_of_kind says whether as_of is a data date or the run time (generated_at): without it a run time reads as data.
  for (const k of ['source', 'url', 'license', 'cite_as', 'retrieved_at', 'as_of', 'as_of_kind', 'as_of_basis', 'basis_class', 'basis_class_basis', 'provenance_revision', 'completeness', 'preview_warning']) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  if (isObj(p.preview)) {
    const pv = {};
    if (Array.isArray(p.preview.withheld_fields) && p.preview.withheld_fields.length) pv.withheld_fields = p.preview.withheld_fields;
    if (pv.withheld_fields && typeof p.preview.withheld_label === 'string') pv.withheld_label = p.preview.withheld_label;
    if (Number.isFinite(p.preview.shown)) pv.shown = p.preview.shown;
    if (Number.isFinite(p.preview.total)) pv.total = p.preview.total;
    if (Object.keys(pv).length) out.preview = pv;
  }
  const layers = isObj(p.evidence) && Array.isArray(p.evidence.layers) ? p.evidence.layers : null;
  if (layers) {
    out.layers = layers.filter(isObj).map((l) => {
      const o = {};
      for (const k of ['step_index', 'layer', 'evidence_as_of', 'data_basis']) if (l[k] !== undefined) o[k] = l[k];
      return o;
    });
  }
  return out;
}

// 2026-11-29 (QA answer bench, `grounded`): the budget trims below popped facts from the end, and on a keyless run
// they took the very facts the lead quotes (c03 Northern Virginia colo pricing kept 1 of 4 facts while its lead said
// "PJM ... 12.68 cents/kWh"; x03 Dallas vs Phoenix lost both DCPI cards behind "43.9/100" and "43.5/100"). A fact
// carrying a figure the lead (block 0) or the fact header's SUMMARY (which the wall's value-first line repeats) states
// is PINNED: no cap or budget trim removes it. The lead may only claim figures facts[] holds (5.39).
// Figures as numbers: dates dropped, years 1990-2039 dropped, "/100"-style scales dropped (they are not figures).
const FIG_DATE = /\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?\b/g;
const FIG_NUM = /(?<![\w./])\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.,/])\d+(?:\.\d+)?/g;
export function figureValues(text) {
  const out = new Set();
  const s = String(text || '').replace(FIG_DATE, ' ');
  for (const m of s.matchAll(FIG_NUM)) {
    const raw = m[0];
    const v = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(v)) continue;
    if (!raw.includes('.') && !raw.includes(',') && v >= 1990 && v <= 2039) continue;
    out.add(v);
  }
  return out;
}
/**
 * The figures (10 or more, or decimals) an answer's lead states: block 0's text plus the fact header SUMMARY. A number
 * the question itself carries ("50 MW", "24 months") is the question echoed, not a figure the answer claims.
 */
export function leadFigureSet(leadText, factHeader, intent = '') {
  const summary = typeof factHeader === 'string' ? (factHeader.split('\n').find((l) => l.startsWith('SUMMARY:')) || '') : '';
  const all = figureValues(`${String(leadText || '')}\n${summary}`);
  const asked = figureValues(intent);
  return new Set([...all].filter((v) => (v >= 10 || !Number.isInteger(v)) && !asked.has(v)));
}
// A lead quotes a handful of figures: at most this many facts past a cap are kept for it, so the compact form stays
// bounded whatever the lead says.
export const PINNED_EXTRA_MAX = PLAN_FACTS_MAX;
// Keeps facts[0..floor) plus up to PINNED_EXTRA_MAX later pinned facts, in order.
function keepPinned(facts, floor, pinned) {
  let extra = 0;
  return facts.filter((f, i) => i < floor || (pinned(f) && extra++ < PINNED_EXTRA_MAX));
}
const pinnedBy = (figs) => (f) => !!figs && figs.size > 0 && [...figureValues(f && f.text)].some((v) => figs.has(v));
// Removes the LAST fact that is not pinned; false when every fact left is pinned (or the floor is reached).
function popUnpinned(facts, floor, pinned) {
  if (facts.length <= floor) return false;
  for (let i = facts.length - 1; i >= 0; i--) if (!pinned(facts[i])) { facts.splice(i, 1); return true; }
  return false;
}

// The compact plan. A non-plan value comes back as it is. `lead`: block 0's plain-language text, when there is one.
export function compactPlanObject(plan, { lead = '' } = {}) {
  if (!isObj(plan) || plan._entity !== 'plan_execution' || !Array.isArray(plan.executed)) return plan;
  const out = {};
  for (const k of KEEP_KEYS) {
    if (k === 'totals' || plan[k] === undefined) continue;
    out[k] = plan[k];
  }
  out.detail = 'compact';
  out.full_detail = FULL_DETAIL_LINE;
  out.executed = plan.executed.map(compactStep);
  let facts = [];
  try { facts = factsFromExecuted(plan.executed); } catch (_) { facts = []; }
  // 5.39 (Grok cross-domain head-to-head, 2026-11-17 night): the lead may only claim figures that facts[] holds. A
  // composed answer (lib/cross-domain-answer.mjs) reads its figures from the FULL step results, which this compact
  // form no longer carries, so the facts it used go first.
  try {
    const own = isObj(plan.intent_answer) && Array.isArray(plan.intent_answer.facts) ? plan.intent_answer.facts.filter(isObj) : [];
    // 5.40 (Grok round 2, gap 4): a step fact the answer already states for the same tool and entity is the same figure
    // said twice (PJM's queue appeared as "373.5 GW of requested generation" and "queued generation: 373.5 GW").
    const key = (f) => `${f.tool}|${String(f.entity || '').toLowerCase()}`;
    // 2026-11-29 (QA answer bench #3, c05 anon `grounded`): the same tool and entity is not the same figure. The siting
    // answer's own deadline fact (get_market_dcpi_rank | Chicago: "Deadline asked: 13 months ...") dropped the step's
    // "Chicago DCPI verdict: AVOID (21.9)", and the lead's "DCPI 21.9/100" was left with no fact. A step fact under an
    // own fact's key is dropped only when every figure it says is already in an own fact under that key.
    const ownFigs = new Map();
    for (const o of own) {
      if (!o.entity) continue;
      const s = ownFigs.get(key(o)) || new Set();
      for (const v of figureValues(o.text)) s.add(v);
      ownFigs.set(key(o), s);
    }
    const sameFigure = (f) => ownFigs.has(key(f)) && [...figureValues(f.text)].every((v) => ownFigs.get(key(f)).has(v));
    // Grok 2026-12-09 recheck item 7: xd-b's own fact said "Northern Virginia: 448 facilities ..." and the raw step fact
    // "Ashburn: 448 facilities ..." under the same headline: one figure under two names. A step fact whose text after its
    // leading "<place>:" is an own fact's, same tool, is that fact. Kill: DCHUB_FACT_SAME_BODY=0.
    const body = (t) => String(t || '').replace(/^[^:.]{1,80}:\s+/, '');
    const sameBody = (f) => !/^(0|false|no|off)$/i.test(String(process.env.DCHUB_FACT_SAME_BODY || ''))
      && own.some((o) => o.tool === f.tool && body(o.text) === body(f.text) && body(f.text) !== String(f.text || ''));
    if (own.length) facts = [...own, ...facts.filter((f) => !own.some((o) => o.text === f.text) && !sameFigure(f) && !sameBody(f))];
  } catch (_) { /* facts are optional */ }
  // Block 0 clips a long headline, and the wall's value-first line repeats it whole: 2026-12-05, the Northern Virginia
  // colocation-price lead said "12.68 cents/kWh" past the clip, so the fact holding it was trimmed. Both are read.
  const said = isObj(plan.intent_answer) && typeof plan.intent_answer.headline === 'string' ? plan.intent_answer.headline : '';
  const pinned = pinnedBy(leadFigureSet(`${lead}\n${said}`, plan.fact_header, plan.intent));
  // The first PLAN_FACTS_MAX facts, plus the later facts the lead quotes (bounded).
  facts = keepPinned(facts, PLAN_FACTS_MAX, pinned);
  const ownFacts = isObj(plan.intent_answer) && Array.isArray(plan.intent_answer.facts) ? Math.min(plan.intent_answer.facts.length, PLAN_FACTS_MAX) : 0;
  if (facts.length) out.facts = facts;
  if (ownFacts && isObj(out.intent_answer)) { const { facts: _dup, ...ia } = out.intent_answer; out.intent_answer = { ...ia, facts_in: 'facts[]' }; }
  const cites = citationsOf(plan.executed);
  if (cites.rows.length) out.citations = cites.rows;
  if (cites.licences.length) out.licences = cites.licences;
  if (plan.provenance !== undefined) out.provenance = compactProvenance(plan.provenance);
  // provenance.cite_as says the plan's own cite line (it said an undated "DC Hub, dchub.cloud" beside it).
  if (isObj(out.provenance) && typeof out.provenance.cite_as === 'string' && typeof plan.cite_as === 'string'
    && PLAN_CITE_RE.test(plan.cite_as)) out.provenance = { ...out.provenance, cite_as: plan.cite_as };
  if (isObj(plan.replay)) {
    const ri = replayIds(plan.replay);
    if (ri) out.replay = ri;
  }
  if (isObj(out.first_full_answer_used)) out.first_full_answer_used = firstFullCounts(out.first_full_answer_used);
  if (isObj(out._upgrade)) out._upgrade = continuePath(out._upgrade);
  if (plan.totals !== undefined) out.totals = plan.totals;
  // Said for what this answer carries: before the budget drops (so they count its length), and again after them
  // (a block they dropped is no longer named).
  const guide = () => { if (typeof out.answer_guide === 'string') out.answer_guide = compactAnswerGuide(out.answer_guide, out); };
  guide();
  for (const k of OPTIONAL_DROP) {
    if (bytes(out) <= PLAN_COMPACT_BUDGET) break;
    delete out[k];
  }
  guide();
  // The answer's own facts stay whole: its lead names them.
  if (bytes(out) > PLAN_COMPACT_BUDGET && Array.isArray(out.facts) && out.facts.length > Math.max(4, ownFacts)) {
    const floor = Math.max(4, ownFacts);
    out.facts = keepPinned(out.facts, floor, pinned);
  }
  // last: the per-step provenance layers (each step already carries its own as_of and completeness)
  if (bytes(out) > PLAN_COMPACT_BUDGET && isObj(out.provenance) && out.provenance.layers) {
    const { layers: _l, ...pv } = out.provenance;
    out.provenance = pv;
  }
  // 5.62: still over, the facts past the answer's own go from the end (each is also in its step's citation).
  // A fact the lead quotes is never popped: the answer may run over budget rather than claim an unbacked figure.
  while (bytes(out) > PLAN_COMPACT_BUDGET && Array.isArray(out.facts) && popUnpinned(out.facts, Math.max(1, ownFacts), pinned)) { /* popped */ }
  return out;
}

// The step. `detail`: what the caller asked for ('full' | 'compact' | null). `paid`: a paid caller (full by default).
export function planCompactStep(result, { skip = false, detail = null, paid = false, env = process.env } = {}) {
  try {
    if (skip || !planCompactOn(env)) return result;
    if (detail === 'full' || (paid && detail !== 'compact')) return result;
    if (!result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
    const sc = result.structuredContent;
    if (!isObj(sc) || sc._entity !== 'plan_execution' || !Array.isArray(sc.executed)) return result;
    const b0 = result.content[0];
    const lead = b0 && b0.type === 'text' && typeof b0.text === 'string' && !/^\s*[{[]/.test(b0.text) ? b0.text : '';
    const next = compactPlanObject(sc, { lead });
    if (next === sc) return result;
    const js = JSON.stringify(next);
    let swapped = false;
    const content = result.content.map((b) => {
      if (swapped || !b || b.type !== 'text' || typeof b.text !== 'string') return b;
      const sp = splitLeadingJson(b.text);
      if (!sp || !isObj(sp.json) || sp.json._entity !== 'plan_execution') return b;
      swapped = true;
      return { ...b, text: sp.head + js + sp.rest };
    });
    return { ...result, content, structuredContent: next };
  } catch (_) { return result; }   // a shorter answer is never worth losing the answer
}
