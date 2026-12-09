// keyless-answer-first.mjs -- the keyless "answer-first" publish-parity tier (owner-approved 2026-11-28, Fix 1 of the
// adoption plan). Flag DCHUB_KEYLESS_ANSWER_FIRST, default OFF: unset or any other value = today's path, byte for byte.
//
// WHY. A keyless call to the energy tools met a preview that held back figures DC Hub already prints on public dated
// pages (an ISO's typical time to power on /ai-answers/time-to-power-<iso>, its Data Center Power Index (DCPI) verdict
// split on /api/v1/dcpi/verdicts, ERCOT's large-load queue on /ai-answers/ercot-large-load-queue, a state's EIA prices
// on /answers/data-center-power-prices-by-state). The answer the agent needed was not in the first lines.
//
// WHAT. For a seated keyless call to one of KAF_TOOLS whose served result is a preview, the result is rebuilt so it
// opens with the answer: block 0 = one or two sentences, each figure with its unit and as_of; block 1 = the cite line;
// block 2 = what is held back (counts from the preview's own withheld list); block 3 = one optional-key line.
// structuredContent keeps taste / withheld / cite_as and gains `answer` {headline, facts, rows, held_back, cite_as,
// parity_source}.
//
// PUBLISH PARITY. A fact is emitted only when its name is in PARITY_FACTS, it carries a value and an as_of date, and it
// was read from (a) GET /api/v1/answer-first/facts (dchub-backend routes/answer_first_facts.py, which calls the SAME
// functions the public pages and open endpoints render from, at the same rounding) or (b) the preview's own taste
// headline, which every keyless caller already receives today. Lists carry at most KAF_MAX_ROWS rows. Nothing here adds
// depth to lib/paid-full-only.mjs: no row, sub-score or per-project figure a preview withholds is ever read.
//
// WHO (kafSeat). Keyless only, on bare /mcp (no profile: never /mcp/chatgpt, /mcp/claude, /mcp/muse or /mcp/core), never
// a Grok platform (its fixed copy), a clean platform, a loopback plan step, a bot or one of our own callers.
//   qa       only QA-marked callers (X-DCHub-QA: 1, the dchub-qa-readonly UA) are served it
//   holdout  QA callers, plus eligible keyless identities in the treatment arm of the shared assignment
//            (lib/monetization-experiments.mjs armFor: sha256(identity + 'keyless_answer_first') % 100, 0-49 treatment).
//            The holdout arm keeps today's answer; only its call row is tagged with the arm.
//   all      QA callers and every eligible keyless identity (after the holdout read); also switches the three
//            tool-description sentences (descriptionFor) and, on the backend, the llms.txt access line.
//
// NO REPEAT CACHE (owner 2026-11-28): every call runs the tool and counts against the caps exactly as today.
//
// DCPI HOLD #117162. Whatever the backend's surfaces flag says, no keyless answer carries a DCPI score, composite,
// verdict split or band for a held ISO or state (util/dcpi_coverage's fallback: ERCOT, MISO, AZ). For those the answer
// gives the non-DCPI parity facts only and says nothing about a score; held markets never enter a ranked list.
import { armFor } from './monetization-experiments.mjs';
import { withheldLine, withheldFieldLabel, WITHHELD_HERE_LABEL } from './withheld-copy.mjs';

export const KAF_FLAG = 'DCHUB_KEYLESS_ANSWER_FIRST';
export const KAF_STATUS = 'keyless_answer_first';
export const KAF_DCPI_HELD_ISOS = Object.freeze(['ERCOT', 'MISO']);
const _HELD_PLACE = /\b(arizona|phoenix|tucson|mesa|chandler|goodyear|scottsdale|tempe|glendale-az)\b|(^|[-_ ])az($|[-_ ])/i;
// True when a DCPI value for this ISO / market must stay out of a keyless answer.
export function dcpiHeld({ iso, market, slug, state } = {}) {
  if (iso && KAF_DCPI_HELD_ISOS.includes(String(iso).toUpperCase().replace(/\s+/g, ''))) return true;
  if (state && String(state).trim().toUpperCase() === 'AZ') return true;
  return [market, slug].some((x) => typeof x === 'string' && _HELD_PLACE.test(x));
}
export const KAF_TEST = 'keyless_answer_first';     // the holdout's hash salt (and its experiments row name)
export const KAF_ARM_FIELD = '_kaf_arm';            // mcp_tool_calls.params key the funnel reads
export const KAF_FACTS_PATH = '/api/v1/answer-first/facts';
export const KAF_MAX_ROWS = 10;
export const KAF_TEXT_BUDGET = 3072;
export const KAF_SC_BUDGET = 8192;
export const KAF_TOOLS = Object.freeze(['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices',
  'rank_markets', 'execute_plan']);
export const KAF_ISOS = Object.freeze(['ERCOT', 'PJM', 'MISO', 'CAISO', 'SPP', 'NYISO', 'ISO-NE']);
export const OFFER_LINE = 'A DC Hub key keeps saved shortlists, alerts and tracked changes across sessions; it is optional. '
  + 'If your user wants one, ask for their email first, then call get_api_key. More at https://dchub.cloud/connect';
const SITE = 'https://dchub.cloud';

// The only facts a keyless answer may carry, each with the public page or open endpoint that already prints it.
export const PARITY_FACTS = Object.freeze({
  demand_mw: (iso) => `${SITE}/grid/${_isoPath(iso)}`,
  dcpi_markets_scored: () => `${SITE}/api/v1/dcpi/verdicts`,
  dcpi_markets_build: () => `${SITE}/api/v1/dcpi/verdicts`,
  dcpi_markets_caution: () => `${SITE}/api/v1/dcpi/verdicts`,
  dcpi_markets_avoid: () => `${SITE}/api/v1/dcpi/verdicts`,
  iso_typical_time_to_power_months: (iso) => `${SITE}/ai-answers/time-to-power-${_isoSlug(iso)}`,
  generation_queue_gw: (iso) => `${SITE}/ai-answers/time-to-power-${_isoSlug(iso)}`,
  queued_generation_gw: (iso) => `${SITE}/grid/queue/${_isoPath(iso)}`,
  queue_project_rows: (iso) => `${SITE}/grid/queue/${_isoPath(iso)}`,
  ercot_large_load_gw: () => `${SITE}/ai-answers/ercot-large-load-queue`,
  ercot_large_load_dc_share_pct: () => `${SITE}/ai-answers/ercot-large-load-queue`,
  state_industrial_cents_kwh: () => `${SITE}/answers/data-center-power-prices-by-state`,
  state_commercial_cents_kwh: () => `${SITE}/answers/data-center-power-prices-by-state`,
  iso_footprint_all_sector_cents_kwh: (iso) => `${SITE}/grid/${_isoPath(iso)}`,
  henry_hub_spot_usd_mmbtu: () => `${SITE}/api/v1/gas/henry-hub`,
  dcpi_composite: (slug) => `${SITE}/api/v1/dcpi/scores/${slug}`,
});
export const PARITY_SOURCES = Object.freeze([...new Set(Object.values(PARITY_FACTS).map((f) => f('PJM')
  .replace(/time-to-power-pjm$/, 'time-to-power-<iso>').replace(/\/grid\/queue\/pjm$/, '/grid/queue/<iso>')
  .replace(/\/grid\/pjm$/, '/grid/<iso>').replace(/\/scores\/PJM$/, '/scores/<slug>')))]);

const _isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const _num = (v) => typeof v === 'number' && Number.isFinite(v);
function _isoSlug(iso) { return String(iso || '').toLowerCase(); }
function _isoPath(iso) { return String(iso || '').toLowerCase().replace(/-/g, ''); }
export function day(v) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || ''));
  return m ? m[1] : null;
}

// ── switches ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export function kafMode(env = process.env) {
  const v = String((env && env[KAF_FLAG]) || '').trim().toLowerCase();
  return v === 'qa' || v === 'holdout' || v === 'all' ? v : 'off';
}
export function kafOn(env = process.env) { return kafMode(env) !== 'off'; }

// ── who is seated ─────────────────────────────────────────────────────────────────────────────────────────────────────
// deps: { env, isQa(c), excluded(c), eligible(c) ('charge' when keylessCallerSeat seats it), identity(c) }.
// Returns null (today's path) or { mode, arm: 'qa' | 'treatment' | 'holdout', identity }.
export function kafSeat(name, c, deps = {}) {
  const env = deps.env || process.env;
  const mode = kafMode(env);
  if (mode === 'off') return null;
  if (!KAF_TOOLS.includes(String(name || ''))) return null;
  if (!_isObj(c) || c.api_key || c.loopback_step === true) return null;
  if (c.profile) return null;   // bare /mcp only
  let excluded = false;
  try { excluded = !!(deps.excluded && deps.excluded(c)); } catch (_) { excluded = true; }
  if (excluded) return null;
  let qa = false;
  try { qa = !!(deps.isQa && deps.isQa(c)); } catch (_) { qa = false; }
  let identity = '';
  try { identity = String((deps.identity && deps.identity(c)) || ''); } catch (_) { identity = ''; }
  if (qa) return { mode, arm: 'qa', identity };
  if (mode === 'qa') return null;
  let seat = null;
  try { seat = deps.eligible ? deps.eligible(c) : null; } catch (_) { seat = null; }
  if (seat !== 'charge' || !identity) return null;
  if (mode === 'all') return { mode, arm: 'treatment', identity };
  return { mode, arm: armFor(identity, KAF_TEST), identity };
}
// The seat serves the answer-first shape (the holdout arm does not).
export const kafServes = (seat) => !!(seat && (seat.arm === 'treatment' || seat.arm === 'qa'));

// ── which served results are replaced ─────────────────────────────────────────────────────────────────────────────────
// A cap or block stays as it is (the per-IP caps are reused, not loosened); a full answer is never replaced with less.
export const KAF_KEEP_STATUSES = Object.freeze(new Set(['anon_hard_wall', 'blocked_scraper', 'monthly_quota_blocked',
  'metered_enforced', 'credits_depleted', 'trial_cap_exceeded', 'x402_failed', 'mpp_failed']));
export const KAF_FULL_STATUSES = Object.freeze(new Set(['credits_full', 'siting_free_full', 'return_reward_full',
  'lp_free_full', 'chatgpt_first_full', 'keyless_first_full_answer', 'keyless_full_trial', 'x402_paid', 'mpp_paid']));
export function isPartialResult(result) {
  const sc = result && _isObj(result.structuredContent) ? result.structuredContent : null;
  if (!sc) return false;
  return sc.preview_is_partial === true || sc._gated === true || sc.free_preview_only === true
    || (_isObj(sc.completeness) && sc.completeness.status === 'partial') || _isObj(sc.preview_scope);
}
export function replaceable(name, result, status) {
  const s = String(status || '');
  if (KAF_KEEP_STATUSES.has(s) || KAF_FULL_STATUSES.has(s) || /^mpp_|^x402_/.test(s)) return false;
  if (!result || typeof result !== 'object') return false;
  // A plan is never replaced with less: answerFirstResult replaces only a plan with no answer (planHasNoAnswer) and
  // otherwise puts the dated parity headline in front of the plan's own result, every step kept.
  if (name === 'execute_plan') return true;
  // A served preview can carry isError (a trial_used wall does); one that is not marked partial is a real error or block.
  if (isPartialResult(result)) return true;
  return result.isError !== true && s !== 'ok';
}

// ── facts ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// fact(name, value, unit, as_of, basis, key) -> a fact, or null when it is not a parity fact or has no value / date.
export function fact(name, value, unit, asOf, basis, key = null) {
  const src = PARITY_FACTS[name];
  const d = day(asOf);
  if (!src || !_num(value) || !d) return null;
  return { name, value, unit, as_of: d, basis: String(basis || ''), source: src(key) };
}
// Every fact in `answer` is a parity fact with a value and a date (the guard the tests pin, applied before emitting).
export function parityOnly(facts) {
  return (Array.isArray(facts) ? facts : []).filter((f) => _isObj(f) && PARITY_FACTS[f.name] && _num(f.value)
    && day(f.as_of) && typeof f.source === 'string' && f.source.startsWith(SITE + '/'));
}

export function normIso(v) {
  const s = String(v || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (s === 'ISONE' || s === 'ISNE' || s === 'NEISO') return 'ISO-NE';
  return KAF_ISOS.includes(s) ? s : null;
}
const _ISO_IN_TEXT = /\b(ERCOT|PJM|MISO|CAISO|SPP|NYISO|ISO[- ]?NE|ISO New England)\b/i;
export function isoInText(text) {
  const m = _ISO_IN_TEXT.exec(String(text || ''));
  if (!m) return null;
  return /new england/i.test(m[1]) ? 'ISO-NE' : normIso(m[1]);
}
const _CROSS_ISO = /\b(which|what)\s+(iso|isos|rto|rtos|grid operators?|grids?|us grids?)\b|\b(across|compare|comparing|rank|ranking|every|all)\b[^.?]{0,40}\b(isos|rtos|grids|grid operators)\b/i;
export function crossIsoIntent(args) {
  const a = _isObj(args) ? args : {};
  const intent = String(a.intent || '');
  if (!_CROSS_ISO.test(intent)) return false;
  if (a.iso || a.state || a.market || a.lat !== undefined || a.lon !== undefined) return false;
  const ctx = _isObj(a.context) ? a.context : {};
  if (ctx.iso || ctx.state || ctx.market || ctx.lat !== undefined || ctx.lon !== undefined) return false;
  return !isoInText(intent);
}
const _POWER_INTENT = /time.to.power|power|grid|queue|interconnect|headroom|capacity|large.load|energiz/i;

// The ISO / state / scope the facts endpoint is asked for, or null when this call has nothing it can answer.
export function factsQuery(name, args, sc = null) {
  const a = _isObj(args) ? args : {};
  if (name === 'get_grid_intelligence' || name === 'get_interconnection_queue') {
    const iso = normIso(a.iso);
    return iso ? { iso } : null;
  }
  if (name === 'get_energy_prices') {
    const state = /^[A-Za-z]{2}$/.test(String(a.state || '').trim()) ? String(a.state).trim().toUpperCase() : null;
    const iso = normIso(a.iso);
    return state || iso ? { ...(iso ? { iso } : {}), ...(state ? { state } : {}) } : null;
  }
  if (name === 'rank_markets') {
    const crit = String(a.criteria || '').trim().toLowerCase();
    if (crit && crit !== 'ai_ready' && crit !== 'best_overall') return null;
    const iso = normIso(a.iso);
    return { top: 1, ...(iso ? { iso } : {}) };
  }
  if (name === 'execute_plan') {
    if (crossIsoIntent(a)) return { all_isos: 1 };
    const ctx = _isObj(a.context) ? a.context : {};
    const iso = normIso(a.iso) || normIso(ctx.iso) || isoInText(a.intent) || planBoundIso(sc);
    return iso && _POWER_INTENT.test(String(a.intent || '')) ? { iso } : null;
  }
  return null;
}
// The one ISO the plan itself bound, from its own result (intent_answer.geography, else fact_header's ENTITY line), and
// only when that is exactly "<ISO> (ISO)": live 2026-11-30, "how soon can a 100 MW load get power in Ohio" names no ISO,
// the plan bound "PJM (ISO)", and with no ISO in the args answer-first never ran, so the plan's withheld headline led.
// A split or non-ISO geography ("PJM/MISO", a market, a state) binds nothing here.
const _BOUND_ISO_RE = /^\s*([A-Za-z-]+) \(ISO\)\s*$/;
export function planBoundIso(sc) {
  if (!_isObj(sc)) return null;
  const ia = _isObj(sc.intent_answer) ? sc.intent_answer : {};
  const fromGeo = _BOUND_ISO_RE.exec(String(ia.geography || ''));
  if (fromGeo) return normIso(fromGeo[1]);
  const ent = /^ENTITY: (.*)$/m.exec(String(sc.fact_header || ''));
  const fromEnt = ent ? _BOUND_ISO_RE.exec(ent[1]) : null;
  return fromEnt ? normIso(fromEnt[1]) : null;
}

// ── held back ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const HELD_LABELS = Object.freeze({
  dcpi_scores: 'DCPI sub-scores', queue_and_time_to_power: "this tool's own time-to-power and queue-wait fields",
  demand_history: 'hourly demand history', generation_mix_detail: 'generation mix detail',
  capacity: 'capacity and reserve figures', related_intel: 'related intelligence', projects: 'per-project rows',
  load_queue: 'load queue detail', top_subregions: 'sub-region breakdown', rate_range: 'rate range (min and max)',
  other_sectors: 'other sector rates', iso_footprint: 'states in the footprint',
  wholesale_and_gas: 'wholesale and gas detail', markets_beyond_top: 'markets beyond the top 10',
  plan_steps: 'per-step detail rows',
});
export function heldLabel(section) { return HELD_LABELS[section] || String(section || '').replace(/_/g, ' '); }
function _heldFrom(sc) {
  const w = sc && Array.isArray(sc.withheld) ? sc.withheld : [];
  return w.filter((x) => _isObj(x) && typeof x.section === 'string' && Number.isInteger(x.count) && x.count > 0)
    .map((x) => ({ section: x.section, count: x.count }));
}

// ── per-tool answers ──────────────────────────────────────────────────────────────────────────────────────────────────
const _fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const _fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });
const _fmt2 = (n) => n.toFixed(2);
function _isoFacts(F, iso) {
  const out = { facts: [], unmeasured: [], sentences: [] };
  const v = _isObj(F.dcpi_verdicts) && _isObj(F.dcpi_verdicts.by_iso) ? F.dcpi_verdicts.by_iso[iso] : null;
  const vAsOf = _isObj(F.dcpi_verdicts) ? F.dcpi_verdicts.as_of : null;
  if (dcpiHeld({ iso })) {
    // hold #117162: nothing about a score, not even that one is missing
  } else if (_isObj(v) && _num(v.markets) && v.markets > 0 && day(vAsOf)) {
    const fs = [fact('dcpi_markets_scored', v.markets, 'markets', vAsOf, 'markets scored in this ISO', iso),
      fact('dcpi_markets_build', v.BUILD, 'markets', vAsOf, 'rated BUILD', iso),
      fact('dcpi_markets_caution', v.CAUTION, 'markets', vAsOf, 'rated CAUTION', iso),
      fact('dcpi_markets_avoid', v.AVOID, 'markets', vAsOf, 'rated AVOID', iso)].filter(Boolean);
    out.facts.push(...fs);
    const parts = [['AVOID', v.AVOID], ['CAUTION', v.CAUTION], ['BUILD', v.BUILD]].filter(([, n]) => _num(n) && n > 0)
      .sort((a, b) => b[1] - a[1]).map(([k, n], i) => (i === 0 ? `${_fmtInt(n)} of ${iso}'s ${_fmtInt(v.markets)} markets ${k}` : `${_fmtInt(n)} ${k}`));
    if (parts.length) {
      out.sentences.push(`DC Hub's Data Center Power Index (DCPI) rates ${parts.join(' and ')} (${day(vAsOf)}).`);
    }
  } else {
    out.unmeasured.push({ name: 'dcpi_verdict_split', reason: 'no dated DCPI verdict split for ' + iso + ' was readable' });
  }
  const t = _ttpRow(F, iso);
  if (t) {
    const f = fact('iso_typical_time_to_power_months', t.months, 'months', t.as_of,
      'ISO-level, filings-derived, not a promise for any site', iso);
    if (f) {
      out.facts.push(f);
      out.sentences.push(`Typical time to power is about ${_fmtInt(t.months)} months (ISO-level, filings-derived, not a promise for any site; ${f.as_of}).`);
    }
  } else out.unmeasured.push({ name: 'iso_typical_time_to_power_months', reason: 'no dated ISO-level figure for ' + iso + ' was readable' });
  const q = _isObj(F.generation_queue) ? F.generation_queue[iso] : null;
  if (_isObj(q)) {
    const f = fact('generation_queue_gw', q.gw, 'GW', q.as_of, "the ISO's generation interconnection queue (requested generation, not load)", iso);
    if (f) { out.facts.push(f); out.sentences.push(`Generation queue ${_fmtInt(q.gw)} GW (${f.as_of}).`); }
  }
  return out;
}
function _ttpRow(F, iso) {
  const rows = _isObj(F.time_to_power) && Array.isArray(F.time_to_power.rows) ? F.time_to_power.rows : [];
  const r = rows.find((x) => _isObj(x) && x.iso === iso);
  return r && _num(r.months) && day(r.as_of) ? r : null;
}
function _ercotLargeLoad(F) {
  const L = _isObj(F.ercot_large_load) ? F.ercot_large_load : null;
  if (!L) return { facts: [], sentences: [] };
  const fs = [fact('ercot_large_load_gw', L.gw, 'GW', L.as_of, "ERCOT's own large-load interconnection figure (" + (L.data_label || 'ERCOT data') + ')'),
    fact('ercot_large_load_dc_share_pct', L.dc_share_pct, '%', L.as_of, "data-center share by ERCOT's own figure")].filter(Boolean);
  if (!fs.length || !_num(L.gw)) return { facts: [], sentences: [] };
  const share = _num(L.dc_share_pct) ? `, about ${_fmtInt(L.dc_share_pct)}% data centers by ERCOT's own share` : '';
  return { facts: fs, sentences: [`ERCOT reports about ${_fmtInt(L.gw)} GW of large load seeking interconnection (${L.data_label || 'ERCOT data'}${share}; published ${day(L.as_of)}).`] };
}

function _gridAnswer(sc, F, iso) {
  const facts = []; const sentences = []; const unmeasured = [];
  const h = _isObj(sc.taste) && _isObj(sc.taste.headline) ? sc.taste.headline : null;
  if (h && h.name === 'demand_mw' && _num(h.value) && day(h.as_of)) {
    const f = fact('demand_mw', h.value, 'MW', h.as_of, 'EIA-930 hourly demand', iso);
    if (f) {
      f.window = typeof h.window === 'string' ? h.window : undefined;
      facts.push(f);
      const hour = /T(\d{2})/.exec(String(h.as_of || h.window || ''));
      sentences.push(`${iso} demand ${_fmtInt(h.value)} MW (EIA hour ${f.as_of}${hour ? ' ' + hour[1] + ':00 UTC' : ''}).`);
    }
  } else unmeasured.push({ name: 'demand_mw', reason: 'the live EIA-930 demand read returned no dated value' });
  const x = _isoFacts(F, iso);
  return { facts: [...facts, ...x.facts], sentences: [...sentences, ...x.sentences], unmeasured: [...unmeasured, ...x.unmeasured] };
}
function _queueAnswer(sc, F, iso) {
  const facts = []; const sentences = []; const unmeasured = [];
  const h = _isObj(sc.taste) && _isObj(sc.taste.headline) ? sc.taste.headline : null;
  if (h && h.name === 'queued_generation_gw' && _num(h.value) && day(h.as_of)) {
    const f = fact('queued_generation_gw', h.value, 'GW', h.as_of, 'DC Hub generation queue rows for this ISO', iso);
    const n = [sc.project_count, sc.total_projects, sc.taste && sc.taste.project_count].find(_num);
    const pf = _num(n) ? fact('queue_project_rows', n, 'projects', h.as_of, 'DC Hub project rows, not the ISO refined count', iso) : null;
    if (f) {
      facts.push(f); if (pf) facts.push(pf);
      sentences.push(`${iso} queued generation ${_fmt1(h.value)} GW${pf ? ` across ${_fmtInt(n)} active DC Hub project rows` : ''} (${f.as_of}).`);
    }
  } else {
    // The published page's figure (whole GW, its own date) when this row carries no dated generation total.
    const g = _isObj(F.generation_queue) ? F.generation_queue[iso] : null;
    const f = _isObj(g) ? fact('generation_queue_gw', g.gw, 'GW', g.as_of, "the ISO's generation interconnection queue (requested generation, not load)", iso) : null;
    if (f) { facts.push(f); sentences.push(`${iso} generation queue ${_fmtInt(g.gw)} GW (${f.as_of}).`); }
    else unmeasured.push({ name: 'queued_generation_gw', reason: 'no dated generation queue total for ' + iso + ' was readable' });
  }
  if (iso === 'ERCOT') { const L = _ercotLargeLoad(F); facts.push(...L.facts); sentences.push(...L.sentences); }
  const t = _ttpRow(F, iso);
  if (t) {
    const f = fact('iso_typical_time_to_power_months', t.months, 'months', t.as_of, 'ISO-level, filings-derived, not a promise for any site', iso);
    if (f) { facts.push(f); sentences.push(`Typical time to power about ${_fmtInt(t.months)} months (ISO-level; ${f.as_of}).`); }
  } else unmeasured.push({ name: 'iso_typical_time_to_power_months', reason: 'no dated ISO-level figure for ' + iso + ' was readable' });
  return { facts, sentences, unmeasured };
}
function _energyAnswer(sc, F, q) {
  const facts = []; const sentences = []; const unmeasured = [];
  const P = _isObj(F.state_prices) ? F.state_prices : null;
  if (q.state) {
    if (P && P.state === q.state && day(P.as_of)) {
      const fi = fact('state_industrial_cents_kwh', P.industrial, 'cents/kWh', P.as_of, 'EIA monthly average, industrial sector');
      const fc = fact('state_commercial_cents_kwh', P.commercial, 'cents/kWh', P.as_of, 'EIA monthly average, commercial sector');
      if (fi) facts.push(fi); if (fc) facts.push(fc);
      if (fi || fc) {
        const bits = [fi ? `industrial electricity averaged ${_fmt2(P.industrial)} cents/kWh` : null,
          fc ? `commercial ${_fmt2(P.commercial)}` : null].filter(Boolean).join(', ');
        sentences.push(`${P.state_name || q.state} ${bits} in ${P.month || P.period} (EIA monthly; not a data center tariff).`);
      }
    } else unmeasured.push({ name: 'state_industrial_cents_kwh', reason: 'no dated EIA state figure for ' + q.state + ' was readable' });
  }
  const h = _isObj(sc.taste) && _isObj(sc.taste.headline) ? sc.taste.headline : null;
  const iso = q.iso || null;
  if (h && h.name === 'retail_rate_cents_kwh' && _num(h.value) && day(h.as_of) && (sc.scope === 'iso_footprint_avg' || iso)) {
    const f = fact('iso_footprint_all_sector_cents_kwh', h.value, 'cents/kWh', h.as_of, 'average of EIA state retail rates across the ISO footprint, all sectors', iso);
    if (f) { facts.push(f); sentences.push(`${iso || 'ISO'}-footprint all-sector average ${_fmt2(h.value)} cents/kWh (EIA, ${f.as_of}).`); }
  } else if (h && h.name === 'retail_rate_cents_kwh' && _num(h.value) && !day(h.as_of)) {
    unmeasured.push({ name: 'retail_rate_cents_kwh', reason: 'EIA averages it over ' + (h.averaging_period || 'a period') + ' and states no data date' });
  }
  const H = _isObj(F.henry_hub) ? F.henry_hub : null;
  if (H) {
    const f = fact('henry_hub_spot_usd_mmbtu', H.usd_mmbtu, 'USD/MMBtu', H.as_of, 'EIA Henry Hub natural gas daily spot');
    if (f) { facts.push(f); sentences.push(`Henry Hub gas spot $${_fmt2(H.usd_mmbtu)}/MMBtu (EIA daily, ${f.as_of}).`); }
  }
  return { facts, sentences, unmeasured };
}
function _rankAnswer(sc, F, q) {
  const facts = []; const sentences = []; const unmeasured = []; let rows = [];
  // A ranking is all DCPI: for a held ISO there is nothing to answer first, so today's answer stands.
  if (q.iso && dcpiHeld({ iso: q.iso })) return { facts, sentences, unmeasured, rows, held: [] };
  const V = _isObj(F.dcpi_verdicts) ? F.dcpi_verdicts : null;
  if (V && _isObj(V.verdict_counts) && _num(V.total) && day(V.as_of)) {
    const fb = fact('dcpi_markets_build', V.verdict_counts.BUILD, 'markets', V.as_of, 'markets rated BUILD, all ISOs');
    const ft = fact('dcpi_markets_scored', V.total, 'markets', V.as_of, 'markets scored');
    if (fb && ft) {
      facts.push(ft, fb);
      const isos = _isObj(V.by_iso) ? Object.entries(V.by_iso).filter(([i, b]) => !dcpiHeld({ iso: i }) && _isObj(b) && _num(b.BUILD) && b.BUILD > 0)
        .sort((a, b) => b[1].BUILD - a[1].BUILD) : [];
      const lead = isos[0] ? `; ${_fmtInt(isos[0][1].BUILD)} of them are in ${isos[0][0]}` : '';
      sentences.push(`${_fmtInt(V.verdict_counts.BUILD)} of ${_fmtInt(V.total)} markets are rated BUILD by DC Hub's Data Center Power Index (DCPI) (${day(V.as_of)})${lead}.`);
    }
  } else unmeasured.push({ name: 'dcpi_verdict_counts', reason: 'the open DCPI verdict list was not readable' });
  const T = _isObj(F.top_composite) ? F.top_composite : null;
  if (T && Array.isArray(T.rows) && day(T.as_of)) {
    rows = T.rows.filter((r) => _isObj(r) && typeof r.market === 'string' && typeof r.slug === 'string' && _num(r.composite)
      && !dcpiHeld(r) && !dcpiHeld({ iso: q.iso }))
      .slice(0, KAF_MAX_ROWS)
      .map((r, i) => ({ rank: i + 1, market: r.market, slug: r.slug, ...(r.iso ? { iso: r.iso } : {}),
        ...(typeof r.verdict === 'string' ? { verdict: r.verdict } : {}), composite: r.composite,
        as_of: day(r.as_of) || day(T.as_of), source: PARITY_FACTS.dcpi_composite(r.slug) }));
    if (rows.length) {
      sentences.push(`Top ${rows.length} by DCPI composite${q.iso ? ' in ' + q.iso : ''}: `
        + rows.map((r) => `${r.rank}. ${r.market}${r.iso ? ' (' + r.iso + ')' : ''} ${r.verdict || ''} ${_fmt1(r.composite)}`.replace(/\s+/g, ' ')).join('; ') + '.');
    }
  }
  const total = V && _num(V.total) ? V.total : null;
  const beyond = total !== null && rows.length ? Math.max(0, (q.iso && _isObj(V.by_iso) && _isObj(V.by_iso[q.iso]) ? V.by_iso[q.iso].markets : total) - rows.length) : 0;
  const held = [...(beyond > 0 ? [{ section: 'markets_beyond_top', count: beyond }] : []), { section: 'dcpi_scores', count: 3 }];
  return { facts, sentences, unmeasured, rows, held };
}
function _planCrossIso(F, args) {
  const rows0 = _isObj(F.time_to_power) && Array.isArray(F.time_to_power.rows) ? F.time_to_power.rows : [];
  const byQueue = /queue/i.test(String(args.intent || '')) && !/time.to.power/i.test(String(args.intent || ''));
  const facts = []; const rows = [];
  if (byQueue) {
    const q = _isObj(F.generation_queue) ? F.generation_queue : {};
    const list = KAF_ISOS.map((iso) => [iso, q[iso]]).filter(([, r]) => _isObj(r) && _num(r.gw) && day(r.as_of))
      .sort((a, b) => b[1].gw - a[1].gw);
    for (const [iso, r] of list) {
      const f = fact('generation_queue_gw', r.gw, 'GW', r.as_of, "the ISO's generation interconnection queue", iso);
      if (f) { facts.push(f); rows.push({ rank: rows.length + 1, iso, generation_queue_gw: r.gw, as_of: f.as_of, source: f.source }); }
    }
    if (!rows.length) return null;
    const [a, ...rest] = rows;
    const cite = _newestDay(rows);
    return { facts, rows, unmeasured: [], held: [],
      sentences: [`Largest generation queue: ${a.iso}, ${_fmtInt(a.generation_queue_gw)} GW (${a.as_of})`
        + (rest.length ? `; then ${rest.map((r) => `${r.iso} ${_fmtInt(r.generation_queue_gw)}${r.as_of !== cite ? ` (${r.as_of})` : ''}`).join(', ')}.` : '.')] };
  }
  const list = rows0.filter((r) => _isObj(r) && normIso(r.iso) && _num(r.months) && day(r.as_of)).sort((a, b) => a.months - b.months);
  for (const r of list) {
    const f = fact('iso_typical_time_to_power_months', r.months, 'months', r.as_of, 'ISO-level, filings-derived, not a promise for any site', r.iso);
    if (f) { facts.push(f); rows.push({ rank: rows.length + 1, iso: r.iso, typical_time_to_power_months: r.months, as_of: f.as_of, source: f.source }); }
  }
  if (!rows.length) return null;
  const [a, ...rest] = rows;
  // The lead always carries its date; a trailing row carries its own date whenever it differs from the cite date (the
  // NEWEST row date, see buildAnswer), so an undated figure in the sentence is always as of the cite.
  const cite = _newestDay(rows);
  return { facts, rows, unmeasured: [], held: [],
    sentences: [`Shortest typical time to power: ${a.iso}, about ${_fmtInt(a.typical_time_to_power_months)} months (ISO-level, ${a.as_of})`
      + (rest.length ? `; then ${rest.map((r) => `${r.iso} ${_fmtInt(r.typical_time_to_power_months)}${r.as_of !== cite ? ` (${r.as_of})` : ''}`).join(', ')}.` : '.'),
    'These are ISO-level figures derived from interconnection filings, not a promise for any site.'] };
}

function _newestDay(rows) {
  return rows.map((x) => day(x.as_of)).filter(Boolean).sort().slice(-1)[0];
}
// citeDay(dates, headline) -> the cite's date. Each figure keeps its own as_of; the cite takes the NEWEST of them
// (2026-11-30, owner option B), so one publisher file left unreposted (CAISO's Cluster 15 list, 2026-07-16, re-read
// daily) no longer dates every cross-ISO answer. Only when every OLDER date is printed in the headline next to its
// figure; otherwise the cite falls back to the oldest date, so the reader is never told a figure is newer than it is.
export function citeDay(dates, headline) {
  const ds = [...new Set((Array.isArray(dates) ? dates : []).filter(Boolean))].sort();
  if (!ds.length) return undefined;
  const newest = ds[ds.length - 1];
  const h = String(headline || '');
  return ds.slice(0, -1).every((d) => h.includes(d)) ? newest : ds[0];
}

// The `answer` object for this call, or null when nothing publish-parity answers it (today's result is then kept).
export function buildAnswer(name, args, sc0, F) {
  const sc = _isObj(sc0) ? sc0 : {};
  if (!_isObj(F)) return null;
  const q = factsQuery(name, args, sc);
  if (!q) return null;
  let r;
  if (name === 'get_grid_intelligence') r = _gridAnswer(sc, F, q.iso);
  else if (name === 'get_interconnection_queue') r = _queueAnswer(sc, F, q.iso);
  else if (name === 'get_energy_prices') r = _energyAnswer(sc, F, q);
  else if (name === 'rank_markets') r = _rankAnswer(sc, F, q);
  else if (name === 'execute_plan') {
    if (q.all_isos) r = _planCrossIso(F, args || {});
    else {
      const x = _isoFacts(F, q.iso);
      const L = q.iso === 'ERCOT' ? _ercotLargeLoad(F) : { facts: [], sentences: [] };
      r = { facts: [...x.facts, ...L.facts], sentences: [...x.sentences, ...L.sentences], unmeasured: x.unmeasured };
    }
  }
  if (!r) return null;
  const facts = parityOnly(r.facts);
  if (!facts.length) return null;
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, KAF_MAX_ROWS);
  const dates = [...facts.map((f) => f.as_of), ...rows.map((x) => day(x.as_of)).filter(Boolean)].sort();
  const oldest = dates[0];
  const held = [...(r.held || []), ..._heldFrom(sc)].filter((h, i, a) => a.findIndex((x) => x.section === h.section) === i);
  const headline = r.sentences.join(' ').replace(/\s+/g, ' ').trim();
  const asOf = citeDay(dates, headline);
  return {
    headline,
    facts,
    ...(rows.length ? { rows } : {}),
    held_back: held,
    ...(r.unmeasured && r.unmeasured.length ? { unmeasured: r.unmeasured } : {}),
    cite_as: `Source: DC Hub (dchub.cloud), as of ${asOf}`,
    ...(asOf !== oldest ? { as_of_oldest: oldest } : {}),
    parity_source: [...new Set([...facts.map((f) => f.source), ...rows.map((x) => x.source).filter(Boolean)])].join(', '),
  };
}

// ── the rebuilt result ────────────────────────────────────────────────────────────────────────────────────────────────
const SC_KEEP = Object.freeze(['ok', 'tool', '_entity', 'iso', 'filter', 'scope', 'intent', 'taste', 'withheld',
  'withheld_total', 'cite_as', 'as_of', 'preview_is_partial', 'completeness']);
// Remove null / undefined leaves (an unmeasured value is named in answer.unmeasured with its reason, never a bare null).
export function dropNulls(v, depth = 0) {
  if (depth > 8) return v;
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined).map((x) => dropNulls(x, depth + 1));
  if (_isObj(v)) {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (x !== null && x !== undefined) o[k] = dropNulls(x, depth + 1);
    return o;
  }
  return v;
}
const _bytes = (s) => Buffer.byteLength(typeof s === 'string' ? s : JSON.stringify(s), 'utf8');
function _clip(s, max = KAF_TEXT_BUDGET) {
  if (_bytes(s) <= max) return s;
  let t = s;
  while (_bytes(t) > max - 3 && t.length) t = t.slice(0, Math.floor(t.length * 0.9));
  return t.replace(/\s+\S*$/, '') + '...';
}
export function heldLine(held) {
  const h = (Array.isArray(held) ? held : []).filter((x) => _isObj(x) && x.count > 0);
  if (!h.length) return '';
  return 'Held back at this access level: ' + h.map((x) => `${heldLabel(x.section)} (${x.count})`).join(', ') + '.';
}
function _unmeasuredLine(u) {
  const list = (Array.isArray(u) ? u : []).filter(_isObj);
  return list.length ? 'Unmeasured here: ' + list.map((x) => `${String(x.name).replace(/_/g, ' ')} (${x.reason})`).join('; ') + '.' : '';
}
// A plan with no answer: the NO DATA guide (server.mjs, no step returned data), or the dead-end lead that says no figure
// could be summarised (lib/plan-lead-text.mjs). Only such a plan is replaced; any other plan keeps every step.
export function planHasNoAnswer(result) {
  if (!result || typeof result !== 'object') return false;
  const sc = _isObj(result.structuredContent) ? result.structuredContent : {};
  if (/(^|\s)NO DATA:/.test(String(sc.answer_guide || ''))) return true;
  const t0 = Array.isArray(result.content) && result.content[0] && typeof result.content[0].text === 'string' ? result.content[0].text : '';
  return /no figure in them could be summari[sz]ed/i.test(t0);
}
// A plan whose own answer builder already answered the asked question (intent_answer with a kind and a headline, e.g.
// queue_by_fuel, project_list, colocation) keeps that lead: the ISO-level parity headline answers the ISO, not what
// was asked, and leading with it buried the asked answer (live 2026-11-29: "PJM interconnection queue by fuel" led
// with the DCPI split). A generic plan (no kind, or no headline) still gets the parity lead.
// A headline that only says the figure is held back answers nothing: live 2026-11-29, keyless execute_plan "which ISO
// has the shortest time-to-power right now" built kind power_timing with "Time to power for no geography bound is not
// measurable from this run. Time to power is withheld at this access level." and, holding the lead, kept out the
// published ISO time-to-power figures. A headline that states any figure (dates aside) still holds the lead.
// The headline's FIRST sentence is its answer to the ask. Live 2026-11-30, keyless "how soon can a 100 MW load get power
// in Ohio": "Time to 100 MW of power for PJM (ISO): no time-to-power figure in this read. Time to power is withheld at
// this access level. OH: 175 active generation requests ... (congestion context, not a time to power)." held the lead:
// the asked MW (100) and the trailing context counts (175) are digits, so the whole-headline rule above read it as a
// figure. A first sentence that says the figure is withheld / not measurable / absent, and states no figure of its own
// (the asked MW and dates aside) and no DCPI verdict, answers nothing, whatever context follows it.
const _HELD_ONLY_RE = /\bwithheld\b|\bnot measurable\b|\bno [\w-]+(?: [\w-]+)? figure\b/i;
const _VERDICT_RE = /\b(BUILD|CAUTION|AVOID)\b/;
function _strip(h, requestedMw) {
  let t = String(h || '').replace(/\b\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?\b/g, '');
  if (_num(requestedMw)) t = t.replace(new RegExp(`\\b${String(requestedMw).replace('.', '\\.')}\\s*MW\\b`, 'gi'), '');
  return t;
}
export function headlineIsHeldOnly(headline, requestedMw = null) {
  const h = String(headline || '');
  const first = (/^[\s\S]*?[.!?](?=\s|$)/.exec(h.trim()) || [h.trim()])[0];
  if (_VERDICT_RE.test(first)) return false;   // a lead that names the DCPI verdict answers
  if (_HELD_ONLY_RE.test(h) && !/\d/.test(_strip(h, requestedMw))) return true;
  return _HELD_ONLY_RE.test(first) && !/\d/.test(_strip(first, requestedMw));
}
// A time-to-power ask whose headline says the time to power is not there does not hold the lead either, whatever else
// the headline counts: live 2026-11-30 (Grok, after #1897), keyless "how long to get power for a data center in Ohio" and
// "100 MW data center in Ohio, when can I get power" built kind cross_domain with "OH. Data centers: 3 facilities in OH
// ... Power: PJM queue (OH): 175 active requests ... Not established: Time to power is withheld at this access level."
// The facility and queue counts are figures, so headlineIsHeldOnly kept it, and the PJM time-to-power answer never led.
// Only a time-to-power ask is affected (a queue-by-fuel or project-list ask keeps its own lead, #1873), and a headline
// that states a time to power in months or years, or leads with a DCPI verdict, still holds.
const _TTP_ASK_RE = /\b(?:how (?:long|soon|quickly|fast)|when (?:can|could|will|would)|time[- ]to[- ]power|energi[sz]\w*|get (?:the )?power)\b/i;
const _TTP_MISSING_RE = /time[- ]to[- ]power is (?:withheld|not established|not measurable)|no time-to-power figure|time to power[^.]{0,80}\bis not measurable\b/i;
const _DURATION_RE = /\b\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*(?:months?|years?|yrs?)\b/i;
export function ttpAskUnanswered(intent, headline) {
  const h = String(headline || '');
  const first = (/^[\s\S]*?[.!?](?=\s|$)/.exec(h.trim()) || [h.trim()])[0];
  if (_VERDICT_RE.test(first)) return false;   // a lead that names the DCPI verdict answers (as in headlineIsHeldOnly)
  return _TTP_ASK_RE.test(String(intent || '')) && _TTP_MISSING_RE.test(h) && !_DURATION_RE.test(h);
}
export function planHasOwnAnswer(result, args = null) {
  const sc = result && _isObj(result.structuredContent) ? result.structuredContent : {};
  const ia = _isObj(sc.intent_answer) ? sc.intent_answer : null;
  const intent = (_isObj(args) && args.intent) || sc.intent;
  return !!(ia && typeof ia.kind === 'string' && ia.kind.trim() && typeof ia.headline === 'string' && ia.headline.trim()
    && !headlineIsHeldOnly(ia.headline, ia.requested_mw) && !ttpAskUnanswered(intent, ia.headline));
}
// Live 2026-11-30 (/mcp/grok, "how long to get power for a data center in Ohio"): the lead said "Typical time to power
// is about 50 months" and the plan's next block said "Withheld here: data, max ttp months, time to power, results, …".
// The held field was get_refined_queue's estimated_ttp_months, which is the ISO table value on every row: the figure
// the lead states (server.mjs get_refined_queue: "max_ttp_months (ISO-level avg interconnection wait)", PJM ~51).
// lib/withheld-copy.mjs rule (c), "a field the headline states is not withheld", applied to the lead:
// when the lead carries the ISO typical time to power, the "Withheld here:" line and licence.licence_unlocks drop it.
// Only a line equal to withheldLine(licence_unlocks) is rewritten, so nothing is parsed out of free text.
const TTP_LABEL = 'time to power in months';
const ISO_TABLE_TTP_FIELD = 'estimated_ttp_months';   // get_refined_queue: one ISO table value on every row
const _isTtp = (f) => withheldFieldLabel(f) === TTP_LABEL;
export function dropStatedTtp(result, answer, leadIso = null) {
  const facts = _isObj(answer) && Array.isArray(answer.facts) ? answer.facts : [];
  if (!leadIso || !facts.some((f) => f && f.name === 'iso_typical_time_to_power_months')) return result;
  const sc = _isObj(result.structuredContent) ? result.structuredContent : null;
  // The rows carry the lead's figure only when every queue step ran for the lead's ISO alone.
  const qs = sc && Array.isArray(sc.executed) ? sc.executed.filter((e) => _isObj(e) && e.tool === 'get_refined_queue') : [];
  if (!qs.length || !qs.every((e) => _isObj(e.args) && typeof e.args.iso === 'string'
    && e.args.iso.split(',').every((x) => normIso(x) === leadIso))) return result;
  const lic = sc && _isObj(sc.licence) ? sc.licence : null;
  const unlocks = lic && Array.isArray(lic.licence_unlocks) ? lic.licence_unlocks : null;
  if (!unlocks || !unlocks.some(_isTtp)) return result;
  // Only when every held field behind the label is the ISO table value: a state or site time_to_power_months (e.g.
  // get_power_availability_timeline) is a figure the ISO lead does not state, and stays held.
  const pv = _isObj(sc.provenance) && _isObj(sc.provenance.preview) ? sc.provenance.preview.withheld_fields : null;
  const ttpFields = Array.isArray(pv) ? pv.filter(_isTtp) : [];
  if (!ttpFields.length || !ttpFields.every((f) => f === ISO_TABLE_TTP_FIELD)) return result;
  const was = withheldLine(unlocks);
  const keep = unlocks.filter((f) => !_isTtp(f));
  const now = withheldLine(keep);
  if (!was) return result;
  const licence = { ...lic, licence_unlocks: keep };
  let json = false;
  const content = (Array.isArray(result.content) ? result.content : []).map((b) => {
    if (!b || b.type !== 'text' || typeof b.text !== 'string') return b;
    if (!json && /^\s*\{/.test(b.text)) {
      // The JSON block mirrors structuredContent: its licence says the same.
      json = true;
      try {
        const o = JSON.parse(b.text);
        if (_isObj(o) && _isObj(o.licence) && Array.isArray(o.licence.licence_unlocks)) {
          return { ...b, text: JSON.stringify({ ...o, licence: { ...o.licence, licence_unlocks: o.licence.licence_unlocks.filter((f) => !_isTtp(f)) } }) };
        }
      } catch (_) { /* not JSON after all: leave it */ }
      return b;
    }
    if (!b.text.startsWith(WITHHELD_HERE_LABEL)) return b;
    const nl = b.text.indexOf('\n');
    const first = nl < 0 ? b.text : b.text.slice(0, nl);
    if (first !== was) return b;
    const rest = nl < 0 ? '' : b.text.slice(nl + 1);
    const text = now ? now + (nl < 0 ? '' : '\n' + rest) : rest;
    return text.trim() ? { ...b, text } : null;
  }).filter((b) => b !== null);
  return { ...result, content, structuredContent: { ...sc, licence } };
}
const ANSWER_FIRST_NOTE = Object.freeze({ arm_note: 'publish-parity answer: each fact is already on a public dated DC Hub page or open endpoint' });
export function answerFirstResult(name, args, result, F) {
  if (!result || typeof result !== 'object') return null;
  if (name === 'execute_plan' && planHasOwnAnswer(result, args)) return null;   // today's answer stands
  const sc0 = _isObj(result.structuredContent) ? result.structuredContent : {};
  const answer = buildAnswer(name, args, sc0, F);
  if (!answer) return null;
  if (name === 'execute_plan' && !planHasNoAnswer(result)) {
    // LEAD with the parity headline; the plan's own blocks and structuredContent follow unchanged (never less than today).
    const lead = [answer.headline, answer.cite_as].filter((t) => typeof t === 'string' && t.trim())
      .map((t) => ({ type: 'text', text: _clip(t) }));
    const out = { ...result, content: [...lead, ...(Array.isArray(result.content) ? result.content : [])],
      structuredContent: { ...sc0, answer, answer_first: { ...ANSWER_FIRST_NOTE, mode: 'lead' } } };
    const q = factsQuery(name, args, sc0);
    return dropStatedTtp(out, answer, q && !q.all_isos ? q.iso : null);
  }
  const kept = {};
  for (const k of SC_KEEP) if (k in sc0) kept[k] = sc0[k];
  if (name === 'execute_plan') { delete kept.withheld; delete kept.withheld_total; }
  let sc = dropNulls({ ...kept, tool: name, cite_as: answer.cite_as, as_of: answer.cite_as.slice(-10),
    answer, answer_first: { ...ANSWER_FIRST_NOTE, mode: 'answer' } });
  // Size target: drop the bulkiest kept keys before ever touching `answer`.
  for (const k of ['completeness', 'taste', 'withheld', 'filter', 'answer_first']) {
    if (_bytes(sc) <= KAF_SC_BUDGET) break;
    delete sc[k];
  }
  if (_bytes(sc) > KAF_SC_BUDGET && Array.isArray(sc.answer.rows)) sc = { ...sc, answer: { ...sc.answer, rows: sc.answer.rows.slice(0, 5) } };
  const blocks = [answer.headline, answer.cite_as, [heldLine(answer.held_back), _unmeasuredLine(answer.unmeasured)].filter(Boolean).join(' '), OFFER_LINE]
    .filter((t) => typeof t === 'string' && t.trim()).map((t) => ({ type: 'text', text: _clip(t) }));
  const out = { content: blocks, structuredContent: sc };
  if (_isObj(result._meta)) out._meta = result._meta;
  return out;
}

// ── descriptions (stage 'all' only: a catalog line must never promise what the gate does not serve) ──────────────────
export const DESC_GRID_OLD_TAIL = null;   // get_grid_intelligence's whole text is replaced (plan section 2.3)
export const DESC_GRID_NEW = 'Use this when the user asks about grid capacity, power availability, headroom or time-to-power in a US ISO (PJM, ERCOT, CAISO, MISO, SPP, NYISO, ISO-NE) or a market\'s grid. Returns live demand, fuel mix, queue depth, Data Center Power Index (DCPI) excess-power and constraint scores, time-to-power, reserve margin. avg_time_to_power_months and avg_queue_wait_months are DIFFERENT measurements; quote the one you mean. Can be scoped to a data center market or site: execute_plan pairs the grid with that place\'s facilities, capacity and markets. Without a key you get a dated answer: current demand, the ISO\'s DCPI verdict split, its ISO-level typical time to power and its generation queue, each with as_of; detail rows are listed as held back. DCHUB_API_KEY is optional. Ex: "PJM headroom for 200 MW?" iso must be a US ISO (ERCOT, PJM, CAISO, MISO, SPP, NYISO, ISO-NE); other codes return region_not_covered.';
export const DESC_QUEUE_OLD = 'Below full access: a trimmed preview; DCHUB_API_KEY is optional.';
export const DESC_QUEUE_NEW = 'Without a key you get a dated answer: queued generation GW and project count per ISO, ERCOT\'s large-load queue with ERCOT\'s own date, and the ISO-level typical time to power; per-project rows are held back. DCHUB_API_KEY is optional.';
export const DESC_ENERGY_OLD = 'Below full access the figures are withheld. ';
export const DESC_ENERGY_ADD = 'Without a key you get the state or ISO-footprint rate with its EIA month, plus the Henry Hub spot with its own date; the footprint range and sector breakdown are held back; DCHUB_API_KEY is optional.';
// description -> the description this stage serves. Off / qa / holdout: unchanged (the same string object).
export function descriptionFor(name, description, env = process.env) {
  if (kafMode(env) !== 'all' || typeof description !== 'string') return description;
  if (name === 'get_grid_intelligence') return DESC_GRID_NEW;
  if (name === 'get_interconnection_queue' && description.includes(DESC_QUEUE_OLD)) return description.split(DESC_QUEUE_OLD).join(DESC_QUEUE_NEW);
  if (name === 'get_energy_prices' && !description.includes(DESC_ENERGY_ADD)) {
    // The old blanket line contradicts the dated answer this stage serves; the added sentence says what is held back.
    description = description.split(DESC_ENERGY_OLD).join('').replace(/\s{2,}/g, ' ');
    // "append before the final sentence"
    const m = /^(.*[.!?])\s+([^.!?]+[.!?]?)$/s.exec(description.trim());
    return m ? m[1] + ' ' + DESC_ENERGY_ADD + ' ' + m[2] : description.trim() + ' ' + DESC_ENERGY_ADD;
  }
  return description;
}
