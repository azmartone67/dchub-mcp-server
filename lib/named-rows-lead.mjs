// named-rows-lead.mjs -- project questions lead with named rows, not queue reads or counts (Grok stay-ahead pack
// 2026-11-28, item 2).
//
// WHY. Live 2026-11-28 (keyless, QA-marked):
//   * "Which data center projects over 500 MW are planned in Texas?" routed to capacity_search and led with
//     "Siting read for 500 MW ... 1735 active interconnection-queue projects": a queue count, no project.
//   * "Data center pipeline in Ohio" led with "2 curated projects shown in this preview": a count, while the step
//     held Stargate Ohio, Ohio AI Cluster and Amazon Trenton by name.
//   * "Largest Virginia data center campuses under construction" led with "3 projects shown in this preview".
//   * "What changed this week in data center projects?" led with "3 facilities new, 3 news new, 3 pipeline new":
//     the preview's page length, said as if it were the week's total.
//   * the same keyless plan ran list_saved_sites, a key-only read, and showed a failed step.
//
// WHAT. Pure helpers, nothing looked up or estimated:
//   * projectListAsk(text): a list-of-projects question (stage, size floor, largest first), or null.
//   * pipelineRows(p) / pipelineRowsFact(p, args): each pipeline row as name, company, stage, MW (a number, withheld
//     at this access level, or "not in record"), the MW basis (curated / stated in the source article), source_url
//     and as_of, each the literal "not in record" when the row carries none. Zero rows on a scoped read say "no
//     named project in record", never a queue answer.
//   * changesItems(p) / changesFacts(p): the named, dated items the change feed returned (pipeline projects first,
//     then news, then deals), and a totals line read from the feed's window totals, never from a page length. New
//     facility records are named, never counted (no raw facility counts in agent-facing text).
//   * dropKeyOnlySteps(plan, keyed, keyOnly): a keyless plan carries no key-only step.

import { newestEvidence, stageStateRollup, WITHHELD } from './ownership-trio.mjs';
import { spokenDay } from './cite-day.mjs';
import { marketArgName } from './dcpi-market-match.mjs';
import { stageNote } from './pipeline-stage.mjs';
import { pipelineProjectName, uniqueNames } from './project-names.mjs';

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const day = spokenDay;   // the America/Phoenix day, so as_of is the day the line says (5.78, lib/cite-day.mjs)
const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 10) / 10));

export const NOT_IN_RECORD = 'not in record';
export const MW_WITHHELD = 'MW withheld at this access level';
export const NAMED_ROWS_MAX = 5;
// The lead is at most 600 characters (lib/plan-lead-text.mjs): its line names the first 3; facts[] carries all 5.
export const NAMED_ROWS_IN_TEXT = 3;

// ---- routing --------------------------------------------------------------------------------------------------

const DC_RE = /\b(?:data\s*cent(?:er|re)s?|hyperscale\w*|ai\s+campus(?:es)?)\b/i;
const PROJECT_RE = /\b(?:projects?|pipeline|campus(?:es)?|developments?)\b/i;
const SHAPE_RE = /\b(?:planned|planning|proposed|announced|under\s+construction|being\s+built|pipeline|largest|biggest|which|list|over|above|at\s+least|more\s+than|or\s+more)\b|\d\s*(?:mw|gw)\s*\+/i;
// What another class owns: a site search, a power / grid / queue read, colocation, a change or news ask.
const NOT_RE = new RegExp([
  String.raw`\bwhere\s+(?:should|can|could|would)\b`, String.raw`\bsites?\s+for\b`, String.raw`\bfind\s+(?:me\s+)?(?:land|a\s+site|sites|parcels?)\b`,
  String.raw`\bbuildable\b`, String.raw`\bheadroom\b`, String.raw`\btime[\s-]+to[\s-]+power\b`, String.raw`\bqueues?\b`, String.raw`\binterconnect\w*`,
  String.raw`\bcolo(?:cation)?\b`, String.raw`\bchanged?\b`, String.raw`\bwhat'?s\s+new\b`, String.raw`\bnews\b`, String.raw`\bsince\b`,
  String.raw`\bthis\s+week\b`, String.raw`\boperational\b`, String.raw`\bversus\b`, String.raw`\bvs\.?\s`, String.raw`\bcompare\w*`, String.raw`\bhow\s+much\b`, String.raw`\bmoratori\w*`, String.raw`\bzoning\b`, String.raw`\bincentives?\b`, String.raw`\bprice\w*\b`,
].join('|'), 'i');
const FLOOR_RE = /\b(?:over|above|more\s+than|at\s+least|exceeding|bigger\s+than|larger\s+than|greater\s+than|>=?)\s*(\d[\d,]*(?:\.\d+)?)\s*(mw|gw)\b/i;
const FLOOR_PLUS_RE = /\b(\d[\d,]*(?:\.\d+)?)\s*(mw|gw)\s*(?:\+|or\s+more|and\s+(?:up|above))/i;
const LARGEST_RE = /\b(?:largest|biggest)\b/i;
// The house size for "largest campuses" (server.mjs dc_capacity, GDL 2026-11-27 cd2): 100 MW or more.
export const LARGEST_FLOOR_MW = 100;

/** A list-of-projects question, or null. { status, min_mw, largest, floor_basis }. Pure; never throws. */
export function projectListAsk(text) {
  try {
    const t = String(text || '').slice(0, 2000);
    if (!DC_RE.test(t) || !PROJECT_RE.test(t) || !SHAPE_RE.test(t) || NOT_RE.test(t)) return null;
    // A list ask, not a supply ask: a size floor, "largest", or projects asked by "which / list / planned".
    // "Data center pipeline in Ohio" and "campuses under construction in Northern Virginia" keep their classes
    // (dc_capacity, the status ask), whose answers lead with the same named rows.
    const hasFloor = FLOOR_RE.test(t) || FLOOR_PLUS_RE.test(t);
    const listAsk = /\bprojects?\b/i.test(t) && /\b(?:which|list|planned|proposed|announced)\b/i.test(t);
    if (!hasFloor && !LARGEST_RE.test(t) && !listAsk) return null;
    const status = /\b(?:under\s+construction|being\s+built)\b/i.test(t) ? 'construction'
      : /\b(?:planned|planning|proposed|announced)\b/i.test(t) ? 'announced' : null;
    const m = FLOOR_RE.exec(t) || FLOOR_PLUS_RE.exec(t);
    let min = null;
    if (m) {
      const v = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(v) && v > 0) min = /gw/i.test(m[2]) ? v * 1000 : v;
    }
    const largest = LARGEST_RE.test(t);
    const floorBasis = min != null ? 'asked' : largest ? 'largest' : null;
    if (min == null && largest) min = LARGEST_FLOOR_MW;
    return { status, min_mw: min, largest, floor_basis: floorBasis };
  } catch (_e) { return null; }
}

// ---- pipeline rows --------------------------------------------------------------------------------------------

const rowsOf = (p) => { for (const k of ['projects', 'data', 'results', 'pipeline']) if (Array.isArray(p[k])) return p[k]; return null; };
const rowsWithheld = (p) => Array.isArray(p._locked_fields) && p._locked_fields.some((f) => /^(?:data|pipeline|projects|results)$/.test(String(f)));
const mwWithheld = (p) => p.preview_is_partial === true || p.trial_preview === true
  || (Array.isArray(p._locked_fields) && p._locked_fields.some((f) => /capacity/i.test(String(f))));
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_e) { return ''; } };
const httpUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);

const fieldHeld = (p, r, k) => r[`${k}_withheld`] === true || r[`_${k}_in_pro`] === true
  || (Array.isArray(p._locked_fields) && p._locked_fields.some((f) => String(f) === k));

// Grok 2026-12-05 (5:10 PM, items 1 and 3): a keyless PREVIEW of get_pipeline whose total is withheld named its projects,
// companies and source URLs in the lead and named_rows (/mcp), and its step body carried the article headline ("... power
// 250MW data center ...") while the MW field said withheld (/mcp/claude). mcp!77 holds those names back on the report
// page; this holds them back in the answer and the step body too. A preview showing its whole known count, a full read
// and the first full answer of the day (no depth preview) are untouched. Pure.
const PIPE_NAME_KEYS = ['project', 'name', 'company', 'operator', 'developer', 'owner', 'tenant', 'headline', 'title',
  'source_url', 'url', 'source', 'article_url', 'investment', 'description', 'summary', 'notes'];
export const PREVIEW_NAMES_HELD = 'project names, companies, sources and MW are withheld at this access level';
export function pipelinePreviewNamesHeld(p, entry = null) {
  if (!isObj(p)) return false;
  const e = isObj(entry) ? entry : {};
  // Already redacted (a plan step read back through the tool chain): its rows name nothing, and that is the hold.
  if (typeof p.names_withheld === 'string' && p.names_withheld) return true;
  // The tool's JSON block marks a preview only by completeness (no preview_is_partial there; live 2026-12-06).
  const partial = (o) => isObj(o) && o.completeness === 'partial_preview';
  const preview = e.depth === 'preview' || e.status === 'gated_preview' || p.preview_is_partial === true || p.trial_preview === true
    || partial(p.citation) || partial(p.provenance);
  if (!preview) return false;
  const rows = rowsOf(p);
  if (!Array.isArray(rows) || !rows.some((r) => isObj(r) && PIPE_NAME_KEYS.some((k) => typeof r[k] === 'string' && r[k].trim()))) return false;
  const total = num(p.total_count) ?? num(p.count) ?? num(p.total);
  return total == null || total > rows.length;
}
/** The step body of a names-held preview: each row keeps its stage, place, type and dates, never a name, source or headline. */
export function redactPreviewPipelineResult(p) {
  const out = { ...p };
  for (const k of ['projects', 'data', 'results', 'pipeline']) {
    if (!Array.isArray(p[k])) continue;
    // names_withheld on the row: its developer is held, not undisclosed (Grok 2026-12-07 POWER daily, NEW 3).
    out[k] = p[k].map((r) => { if (!isObj(r)) return r; const o = {}; for (const [kk, v] of Object.entries(r)) if (!PIPE_NAME_KEYS.includes(kk)) o[kk] = v; o.names_withheld = true; return o; });
  }
  out.names_withheld = `Preview: ${PREVIEW_NAMES_HELD}.`;
  return out;
}
/** A direct get_pipeline tool result (content JSON blocks and structuredContent): each names-held preview payload
 *  is replaced by its redacted copy. `split` is the caller's leading-JSON splitter (lib/facility-location.mjs). */
export function redactPreviewPipelineToolResult(result, split) {
  try {
    if (!isObj(result)) return result;
    let changed = false;
    // Live 2026-12-06: at this seam only structuredContent carries the preview flag; the JSON block gets its
    // citation / provenance completeness later in the chain. A held structuredContent holds the block's rows too.
    const scHeld = isObj(result.structuredContent) && pipelinePreviewNamesHeld(result.structuredContent);
    const content = Array.isArray(result.content) ? result.content.map((b) => {
      if (!isObj(b) || b.type !== 'text' || typeof b.text !== 'string' || typeof split !== 'function') return b;
      const sp = split(b.text);
      if (!sp || !isObj(sp.json) || !(pipelinePreviewNamesHeld(sp.json) || (scHeld && Array.isArray(rowsOf(sp.json))))) return b;
      changed = true;
      return { ...b, text: sp.head + JSON.stringify(redactPreviewPipelineResult(sp.json)) + sp.rest };
    }) : result.content;
    const sc = scHeld ? redactPreviewPipelineResult(result.structuredContent) : null;
    if (!changed && !sc) return result;
    return { ...result, ...(changed ? { content } : {}), ...(sc ? { structuredContent: sc } : {}) };
  } catch (_e) { return result; }
}
/** Over a plan's executed steps: replace each names-held preview get_pipeline body with its redacted copy (never the full read). */
export function redactPreviewPipelineSteps(executed) {
  let n = 0;
  for (const e of Array.isArray(executed) ? executed : []) {
    try {
      if (!isObj(e) || e.tool !== 'get_pipeline' || !isObj(e.result)) continue;
      if (!pipelinePreviewNamesHeld(e.result, e)) continue;
      e.result = redactPreviewPipelineResult(e.result); n += 1;
    } catch (_e) { /* the body stays as it was */ }
  }
  return n;
}

/** Each pipeline row as a named record; every field present, the literal "not in record" when the row has none. */
export function pipelineRows(p, max = NAMED_ROWS_MAX) {
  if (!isObj(p)) return [];
  const rows = rowsOf(p) || [];
  const withheld = mwWithheld(p);
  const readDay = day(p.last_updated) || day(p.as_of) || null;
  const out = [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const name = pipelineProjectName(r);   // 5.88: never an article headline, never a size the MW field withholds
    if (!name) continue;
    const mw = num(r.capacity_mw) ?? num(r.capacity);
    const reported = r.confidence === 'reported';
    const mwShown = mw != null && mw > 0 ? mw : null;
    out.push({
      name,
      // A name-lookup row's operator sits in its ownership block once its legacy developer is reconciled away.
      company: one(r.company || r.operator || (isObj(r.ownership) && isObj(r.ownership.operator) ? r.ownership.operator.value : '') || r.developer) || NOT_IN_RECORD,
      stage: one(r.status) || NOT_IN_RECORD,
      mw: mwShown != null ? mwShown : (withheld ? 'withheld' : NOT_IN_RECORD),
      // stated: DC Hub's curated figure; reported: the figure the linked article states (never summed with stated).
      // DC Hub does not estimate MW, so no row is ever "estimated".
      mw_basis: mwShown == null ? (withheld ? 'withheld' : NOT_IN_RECORD) : (reported ? 'reported_in_source' : 'stated'),
      // December plan (owner): "withheld at this access level" and "not in record" are different answers.
      source_url: httpUrl(r.source_url) || (fieldHeld(p, r, 'source_url') ? WITHHELD : NOT_IN_RECORD),
      as_of: day(r.as_of) || (fieldHeld(p, r, 'as_of') ? WITHHELD : NOT_IN_RECORD),
      evidence_newest: newestEvidence(r, { locked: p._locked_fields }),
      as_of_basis: day(r.as_of) ? 'source' : (readDay ? `row undated; DC Hub read the pipeline on ${readDay}` : NOT_IN_RECORD),
    });
    if (out.length >= max) break;
  }
  return out;
}

const mwText = (r) => (typeof r.mw === 'number'
  ? `${fmt(r.mw)} MW${r.mw_basis === 'reported_in_source' ? ' per article' : ''}`
  : r.mw === 'withheld' ? 'MW withheld' : `MW ${NOT_IN_RECORD}`);
// Compact, so three rows fit the 600-character lead; facts[].named_rows carries every field in full.
const rowText = (r) => {
  const srcMiss = r.source_url === NOT_IN_RECORD || r.source_url === WITHHELD;
  const dayMiss = r.as_of === NOT_IN_RECORD || r.as_of === WITHHELD;
  const prov = srcMiss && dayMiss && r.source_url === r.as_of ? `source and date ${r.source_url}`
    : `${srcMiss ? `source ${r.source_url}` : hostOf(r.source_url) || 'linked source'}, ${dayMiss ? `date ${r.as_of}` : r.as_of}`;
  return `${r.name} (${r.company === NOT_IN_RECORD ? `company ${NOT_IN_RECORD}` : r.company}, ${r.stage}, ${mwText(r)}, ${prov})`;
};

function scopeWords(args, ask) {
  const a = isObj(args) ? args : {};
  const floor = num(a.min_capacity_mw) ?? (ask && ask.min_mw);
  const status = one(a.status) || (ask && ask.status) || '';
  const stage = status === 'construction' ? 'under construction' : status === 'announced' ? 'planned or announced' : status;
  return { floor, stage, where: one(marketArgName(a.market) || a.state) };
}

/** The named-rows line for one get_pipeline step, or null. Zero rows on a scoped read: "no named project in record". */
export function pipelineRowsFact(p, args, { asOf = null, spoken = null, namesHeld = false } = {}) {
  try {
    if (!isObj(p) || p.error || p.success === false) return null;
    const rows = rowsOf(p);
    if (!Array.isArray(rows) || rowsWithheld(p)) return null;
    const { floor, stage, where } = scopeWords(args);
    const scope = [floor != null ? `of ${fmt(floor)} MW or more` : '', stage].filter(Boolean).join(', ');
    const dated = spoken || asOf;
    const tail = ` (DC Hub pipeline${dated ? `, read on ${dated}` : ''}).`;
    if (namesHeld) {
      return { tool: 'get_pipeline', as_of: asOf, entity: where || null, _named_rows: [], names_withheld: true,
        text: `${where ? `${where} d` : 'D'}ata-center projects${scope ? ` ${scope}` : ''} in this preview: ${PREVIEW_NAMES_HELD}${tail}` };
    }
    const named = pipelineRows(p);
    if (!named.length) {
      if (rows.length) return null;              // rows with no name: the count line says what there is
      const total = num(p.total_count) ?? num(p.total);
      if (total != null && total > 0) return null;  // withheld rows, not an empty read
      return { tool: 'get_pipeline', as_of: asOf, entity: where || null, _named_rows: [],
        text: `No named project in record: no ${where ? `${where} ` : ''}data-center project${scope ? ` ${scope},` : ''} is in DC Hub's pipeline${tail}` };
    }
    const order = floor != null ? ', largest first' : '';
    // 5.82: the total leads the line; the count sentence after the names is cut at 600 characters.
    const matched = num(p.total_count);
    const onRecord = matched != null && matched >= named.length && !isObj(p.completion_filter) && !isObj(p.submarket_scope) ? ` (${fmt(matched)} on record)` : '';
    const split = pipelineMwSplit(p);
    const splitText = split.stated_rows || split.reported_rows
      ? ` MW split: stated ${split.stated_mw != null ? `${fmt(split.stated_mw)} MW (${split.stated_rows})` : 'none'}, article-reported ${split.reported_mw != null ? `${fmt(split.reported_mw)} MW (${split.reported_rows}, not summed with stated)` : 'none'}, estimated none.`
      : (mwWithheld(p) ? ` ${MW_WITHHELD} (stated and article-reported); DC Hub does not estimate MW.` : '');
    return { tool: 'get_pipeline', as_of: asOf, entity: where || null, _named_rows: named, named_rows: named, mw_split: split,
      text: `Named ${where ? `${where} ` : ''}data-center projects${scope ? ` ${scope}` : ''}${onRecord}${order}: ${uniqueNames(named.slice(0, NAMED_ROWS_IN_TEXT).map(rowText)).join('; ')}${named.length > NAMED_ROWS_IN_TEXT ? `; ${named.length - NAMED_ROWS_IN_TEXT} more named in facts[]` : ''}${tail}${splitText}` };
  } catch (_e) { return null; }
}

/** Stated vs reported MW over the rows the step returned (never summed together; DC Hub does not estimate MW). */
export function pipelineMwSplit(p) {
  const rows = isObj(p) ? (rowsOf(p) || []) : [];
  let stated = 0, statedN = 0, reported = 0, reportedN = 0, unsized = 0;
  for (const r of rows) {
    if (!isObj(r)) continue;
    const mw = num(r.capacity_mw) ?? num(r.capacity);
    if (mw == null || mw <= 0) { unsized += 1; continue; }
    if (r.confidence === 'reported') { reported += mw; reportedN += 1; } else { stated += mw; statedN += 1; }
  }
  return { stated_mw: statedN ? stated : null, stated_rows: statedN, reported_mw: reportedN ? reported : null,
    reported_rows: reportedN, estimated_mw: null, estimated_basis: 'DC Hub does not estimate project MW', unsized_rows: unsized };
}

// ---- change feed ----------------------------------------------------------------------------------------------

const LANE_ORDER = ['pipeline_new', 'news_new', 'transactions_new', 'facilities_new'];
const LANE_WORD = { pipeline_new: 'pipeline project', news_new: 'news item', transactions_new: 'deal', facilities_new: 'new facility record' };
// Totals lines never count facility records (no raw facility counts in agent-facing text).
const TOTAL_LANES = ['pipeline_new', 'news_new', 'transactions_new'];

function laneItem(lane, r) {
  if (!isObj(r)) return null;
  if (lane === 'pipeline_new') {
    const who = one(r.operator || r.company);
    const head = one(r.headline || r.title);
    const mk = /^(?:unknown|n\/?a|none|null)$/i.test(one(r.market)) ? '' : one(r.market);
    const name = head || [who, mk].filter(Boolean).join(', ');
    if (!name) return null;
    return { kind: 'pipeline_project', name: head && who && !head.toLowerCase().includes(who.toLowerCase()) ? `${who}: ${head}` : name,
      stage: one(r.status || r.phase) || NOT_IN_RECORD, date: day(r.first_seen) || day(r.announced) || NOT_IN_RECORD,
      url: httpUrl(r.source_url) || NOT_IN_RECORD };
  }
  if (lane === 'news_new') {
    const name = one(r.title || r.headline);
    if (!name) return null;
    return { kind: 'news', name, date: day(r.published_date) || day(r.published_at) || NOT_IN_RECORD,
      url: httpUrl(r.url || r.source_url) || NOT_IN_RECORD, publisher: one(r.source) || null };
  }
  if (lane === 'transactions_new') {
    const parts = [one(r.acquirer), one(r.target)].filter(Boolean);
    if (!parts.length) return null;
    return { kind: 'deal', name: `${parts.join(' / ')}${one(r.deal_type) ? ` (${one(r.deal_type)})` : ''}`,
      date: day(r.announced_date) || day(r.announced_on) || NOT_IN_RECORD, url: httpUrl(r.source_url || r.url) || NOT_IN_RECORD };
  }
  if (lane === 'facilities_new') {
    const name = one(r.name);
    if (!name) return null;
    return { kind: 'facility_record', name, date: day(r.discovered_at) || day(r.first_seen) || NOT_IN_RECORD,
      url: httpUrl(r.source_url) || NOT_IN_RECORD };
  }
  return null;
}

/** The named, dated items the feed returned: projects first, then news, deals, facility records. */
export function changesItems(p, max = NAMED_ROWS_MAX) {
  const diff = isObj(p) ? (isObj(p.diff) ? p.diff : (isObj(p.changes) ? p.changes : null)) : null;
  if (!diff) return [];
  const out = [];
  for (const lane of LANE_ORDER) {
    const rows = Array.isArray(diff[lane]) ? diff[lane] : [];
    const items = rows.map((r) => laneItem(lane, r)).filter(Boolean)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    for (const it of items) { if (out.length >= max) break; out.push(it); }
  }
  return out;
}

/** The window's totals per lane: the feed's own totals_in_window when served, else a floor when the page was full. */
export function changesTotals(p) {
  if (!isObj(p)) return {};
  const tw = isObj(p.totals_in_window) ? p.totals_in_window : null;
  const counts = isObj(p.counts) ? p.counts : {};
  const atLimit = new Set(Array.isArray(p.counts_at_limit) ? p.counts_at_limit : []);
  const out = {};
  for (const lane of TOTAL_LANES) {
    const t = tw ? num(tw[lane]) : null;
    if (t != null) { out[lane] = { n: t, exact: true }; continue; }
    const c = num(counts[lane]);
    if (c != null) out[lane] = { n: c, exact: !atLimit.has(lane) };
  }
  return out;
}

const itemText = (it) => `${it.date === NOT_IN_RECORD ? `date ${NOT_IN_RECORD}` : it.date}: ${it.name}`
  + `${it.stage && it.stage !== NOT_IN_RECORD ? ` (${it.stage})` : ''}`
  + ` [${it.url === NOT_IN_RECORD ? `link ${NOT_IN_RECORD}` : hostOf(it.url) || 'link'}]`;

/** get_changes: the named items line, then the totals line. Empty when the feed returned no named item. */
export function changesNamedFacts(p, { asOf = null } = {}) {
  try {
    const items = changesItems(p);
    if (!items.length) return [];
    // A window's start is a boundary the caller asked for, not a data date: its own calendar day, never shifted.
    const since = (/^\d{4}-\d{2}-\d{2}/.test(one(p.since)) ? one(p.since).slice(0, 10) : null) || one(p.since) || 'the last pull';
    const out = [{ tool: 'get_changes', as_of: asOf, entity: 'changes', named_items: items,
      text: `Named changes since ${since}: ${items.slice(0, NAMED_ROWS_IN_TEXT).map(itemText).join('; ')}${items.length > NAMED_ROWS_IN_TEXT ? `; ${items.length - NAMED_ROWS_IN_TEXT} more named in facts[]` : ''}.` }];
    const tot = changesTotals(p);
    const parts = TOTAL_LANES.filter((l) => tot[l] && tot[l].n > 0)
      .map((l) => `${tot[l].exact ? '' : 'at least '}${fmt(tot[l].n)} ${LANE_WORD[l]}${tot[l].n === 1 ? '' : 's'}`);
    if (parts.length) {
      const exact = TOTAL_LANES.every((l) => !tot[l] || tot[l].exact);
      out.push({ tool: 'get_changes', as_of: asOf, entity: 'changes',
        text: `In the window: ${parts.join(', ')} (DC Hub change feed${asOf ? `, as of ${asOf}` : ''}${exact ? '' : '; "at least" marks a lane whose page was full'}).` });
    }
    return out;
  } catch (_e) { return []; }
}

// ---- keyless plans --------------------------------------------------------------------------------------------

/** A keyless plan without its key-only steps (they answer 401 keyless). Returns the dropped tools. Mutates plan. */
export function dropKeyOnlySteps(plan, keyed, keyOnly) {
  try {
    if (keyed || !isObj(plan) || !Array.isArray(plan.recommended_sequence) || !keyOnly) return [];
    const has = (t) => (typeof keyOnly.has === 'function' ? keyOnly.has(t) : Array.isArray(keyOnly) && keyOnly.includes(t));
    const drop = plan.recommended_sequence.filter((s) => s && has(s.tool));
    if (!drop.length) return [];
    const gone = new Set(drop.map((s) => s.step));
    plan.recommended_sequence = plan.recommended_sequence.filter((s) => !(s && gone.has(s.step)));
    if (Array.isArray(plan.execution_waves)) {
      plan.execution_waves = plan.execution_waves.map((w) => (Array.isArray(w) ? w.filter((n) => !gone.has(n)) : w))
        .filter((w) => !Array.isArray(w) || w.length);
    }
    const tools = [...new Set(drop.map((s) => s.tool))];
    const gone2 = new Set(tools);
    const groups = (g) => (Array.isArray(g) ? g.map((x) => (Array.isArray(x) ? x.filter((t) => !gone2.has(t)) : x)).filter((x) => !Array.isArray(x) || x.length) : g);
    if (isObj(plan.execution_strategy)) plan.execution_strategy = { ...plan.execution_strategy, parallel_groups: groups(plan.execution_strategy.parallel_groups) };
    if (isObj(plan.replay)) {
      const r = { ...plan.replay };
      if (Array.isArray(r.decisions)) r.decisions = r.decisions.filter((x) => !(isObj(x) && x.kind === 'step' && gone.has(x.step)));
      if (isObj(r.execution_graph)) r.execution_graph = { ...r.execution_graph, parallel_groups: groups(r.execution_graph.parallel_groups),
        ...(Array.isArray(r.execution_graph.waves) ? { waves: r.execution_graph.waves.map((w) => (Array.isArray(w) ? w.filter((n) => !gone.has(n)) : w)).filter((w) => !Array.isArray(w) || w.length) } : {}) };
      plan.replay = r;
    }
    // A note that names a dropped tool is replaced, not left to send a keyless caller to it.
    if (typeof plan.coverage_notes === 'string' && tools.some((t) => plan.coverage_notes.includes(t))) {
      plan.coverage_notes = plan.coverage_notes.split(/(?<=\.)\s+/).filter((x) => !tools.some((t) => x.includes(t))).join(' ');
    }
    plan.keyless_steps_dropped = { tools, note: 'These reads need a DC Hub key, so a keyless plan does not run them.' };
    return tools;
  } catch (_e) { return []; }
}

/** Kill switch: DCHUB_NAMED_ROWS_LEAD=0 restores the count-led lines and the earlier routing. Default on. */
export function namedRowsLeadOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_NAMED_ROWS_LEAD) || '').trim());
}

// ---- answers ---------------------------------------------------------------------------------------------------

const ranStep = (e) => isObj(e) && (e.status === 'executed' || e.status === 'gated_preview');
function parsedStep(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}

/** The project_list answer: the named rows (or "no named project in record"), then the count line. Or null. */
export function buildProjectListAnswer(ctx, executed, fullByEntry, { countFact = null, asOf = null, spoken = null } = {}) {
  try {
    if (!ctx || ctx.intent_class !== 'project_list' || !namedRowsLeadOn()) return null;
    const e = (Array.isArray(executed) ? executed : []).find((x) => x && x.tool === 'get_pipeline' && ranStep(x));
    if (!e) return null;
    const p = parsedStep((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
    if (!p) return null;
    const namesHeld = pipelinePreviewNamesHeld(p, e);
    const named = pipelineRowsFact(p, e.args || {}, { asOf, spoken, namesHeld });
    const count = typeof countFact === 'function' ? countFact(p, e.args || {}) : null;
    if (!named && !count) return null;
    // December plan (owner) item 4: one stage-by-state line over the rows shown, disclosed vs reported MW, and a
    // missing MW said as missing, never as zero. A fact, not the lead (the lead stays within 600 characters).
    const roll = named && Array.isArray(named._named_rows) && named._named_rows.length
      ? stageStateRollup(rowsOf(p) || [], { mwWithheld: mwWithheld(p) }) : null;
    const rollFact = roll ? { tool: 'get_pipeline', as_of: named.as_of || null, entity: named.entity || null, kind: 'stage_state_rollup', rollup: roll.groups, text: roll.text } : null;
    const facts = [named, count, rollFact].filter(Boolean).map((f) => {
      const o = {}; for (const k of Object.keys(f)) if (!k.startsWith('_')) o[k] = f[k]; return o;
    });
    return {
      kind: 'project_list',
      headline: stageNote(e, one(marketArgName((e.args || {}).market))) + (namesHeld ? [count && count.text, named && named.text] : [named && named.text, count && count.text]).filter(Boolean).join(' '),
      evidence: [namesHeld ? 'Projects from get_pipeline held to the place, stage and size the question named; this preview gives the count only.'
        : 'Projects from get_pipeline held to the place, stage and size the question named; each row carries its source_url and as_of, or "not in record".'],
      facts,
      ...(named && named.named_rows ? { named_rows: named.named_rows, mw_split: named.mw_split } : {}),
      not_established: ['DC Hub does not estimate project MW: a row with no figure says withheld or not in record.'],
    };
  } catch (_e) { return null; }
}
