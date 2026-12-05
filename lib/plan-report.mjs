// plan-report.mjs -- a shareable report link on every execute_plan answer (2026-11-22, flag DCHUB_PLAN_REPORT_LINK).
//
// WHY. An agent takes DC Hub's answer and the human never meets DC Hub: 223 agents a week, 0 MCP-attributed paid.
// A report link gives the agent one thing to hand its human: https://dchub.cloud/r/a/<id>, a dated, cited memo of
// this exact answer (the question, the headline, the dated facts, the sources, as_of) that the human can open and
// forward. The full detail, the PDF and alerts sit behind sign-in on that page (dchub-backend routes/plan_report.py).
//
// WHAT. planReportStep runs LAST on an execute_plan result (after every trim and wall rewrite), so the payload it
// sends is the answer AS THIS CALLER SAW IT: a keyless caller's report can hold no figure its answer withheld.
// buildReportPayload reads only a whitelist (the backend applies the same whitelist again); step bodies never leave.
// The id is drawn here (18 random bytes, base64url = 24 chars), so the mint is idempotent and the URL carries
// nothing else. The mint waits at most PLAN_REPORT_TIMEOUT_MS; a slow, failed or refused mint (503 while the
// owner-applied table is missing) means no report_url, never a broken answer and never a dead link.
//
// Where: canonical /mcp and /mcp/core (core keeps report_url, lib/core-profile.mjs). Not /mcp/chatgpt or
// /mcp/claude (their reviewed copy is frozen), not a clean platform, not a loopback step, not a plan with no data.
// Off (the default): the result is returned unchanged, by reference.
// DCHUB_CITE_REPORT_LINK (2026-11-25, default OFF): the same link as the answer's citation link, see CITE_REPORT_FLAG.

import { randomBytes } from 'node:crypto';
import { buildPlanFactHeader } from './plan-fact-header.mjs';
import { factsFromExecuted } from './plan-step-facts.mjs';

export const PLAN_REPORT_FLAG = 'DCHUB_PLAN_REPORT_LINK';
export const PLAN_REPORT_TIMEOUT_MS = 700;
export const PLAN_REPORT_URL_RE = /^https:\/\/dchub\.cloud\/r\/a\/[A-Za-z0-9_-]{24,48}$/;
const DATA_STATUSES = new Set(['executed', 'gated_preview']);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
// A line over its cap ends at its last whole sentence, else with an ellipsis: the page never stops mid-figure.
const clip = (v, cap) => {
  const t = str(v, 8000);
  if (!t || t.length <= cap) return t;
  const at = t.slice(0, cap).lastIndexOf('. ');
  return at > cap / 3 ? t.slice(0, at + 1) : t.slice(0, t.lastIndexOf(' ', cap - 2)) + '…';
};
const str = (v, cap = 600) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, cap) : null);

export function planReportOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[PLAN_REPORT_FLAG]) || '').trim());
}

// DCHUB_PLAN_REPORT_LINK_PROFILES (owner 2026-11-23, default empty = unchanged): the directory profiles and
// ChatGPT-identified platforms skipped the link at launch. `claude` opens it on the Claude directory profile,
// `chatgpt` on the ChatGPT directory profile and on clean (ChatGPT/OpenAI) platforms. Comma-separated.
export const PLAN_REPORT_PROFILES_FLAG = 'DCHUB_PLAN_REPORT_LINK_PROFILES';
export function planReportProfileOn(kind, env = process.env) {
  const v = String((env && env[PLAN_REPORT_PROFILES_FLAG]) || '').toLowerCase();
  return v.split(',').map((x) => x.trim()).filter(Boolean).includes(kind);
}

/** A report URL this server minted (the only report_url /mcp/core keeps). Pure. */
export function isPlanReportUrl(v, env = process.env) {
  return planReportOn(env) && typeof v === 'string' && PLAN_REPORT_URL_RE.test(v);
}

export function newReportId() {
  return randomBytes(18).toString('base64url');
}

// Block 0 is the plain-language lead (lib/plan-lead-text.mjs) on most surfaces, but a walled answer can open with
// wall copy instead: a link (a session-bound relay or sign-in URL must never reach a page anyone can forward), an
// email or key ask. Such a block is not the answer's lead, so it is not used; the headline and facts carry the page.
const NOT_A_LEAD = /https?:\/\/|www\.|\bemail\b|\bsign[ -]?in\b|\bapi[ _-]?key\b|\b(free|your|get a) key\b|\bwithheld\b|\bunlock|\bupgrade\b|\btrial\b/i;
// The lead's own pointer at the JSON block is for the agent, not for the person reading the page.
const AGENT_POINTER = /\s*Full answer: the JSON in the next content block[^.]*\./;
function leadText(result) {
  const b = Array.isArray(result && result.content) ? result.content[0] : null;
  const t = b && b.type === 'text' && typeof b.text === 'string' ? b.text.trim() : '';
  if (!t || t[0] === '{' || t[0] === '[' || NOT_A_LEAD.test(t)) return null;
  return str(t.replace(AGENT_POINTER, ''), 1200);
}

function verdictOf(sc) {
  const v = sc.dcpi_verdict;
  if (!isObj(v)) return null;
  const word = str(v.verdict, 40) || str(v.dcpi_verdict, 40);
  if (!word) return null;
  const out = { verdict: word };
  const market = str(v.market, 120) || str(v.market_name, 120) || str(v.market_slug, 120);
  if (market) out.market = market;
  const score = v.score ?? v.dcpi_score ?? v.composite;
  if (typeof score === 'number' && Number.isFinite(score)) out.score = score;
  const asOf = str(v.as_of, 40);
  if (asOf) out.as_of = asOf;
  const cite = str(v.cite_as, 300);
  if (cite) out.cite_as = cite;
  return out;
}

function citationsOf(sc) {
  if (Array.isArray(sc.citations)) {
    return sc.citations.filter(isObj).slice(0, 24).map((c) => ({
      ...(str(c.cite_as, 300) ? { cite_as: str(c.cite_as, 300) } : {}),
      ...(str(c.source, 200) ? { source: str(c.source, 200) } : {}),
      ...(str(c.url, 400) ? { url: str(c.url, 400) } : {}),
      ...(str(c.as_of, 40) ? { as_of: str(c.as_of, 40) } : {}),
    })).filter((c) => c.cite_as || c.source);
  }
  const out = [];
  const seen = new Set();
  for (const e of Array.isArray(sc.executed) ? sc.executed : []) {
    const r = isObj(e) && isObj(e.result) ? e.result : null;
    if (!r) continue;
    const cit = isObj(r.citation) ? r.citation : {};
    const cite = str(cit.cite_as, 300) || str(r.cite_as, 300) || (typeof r.citation === 'string' ? str(r.citation, 300) : null);
    if (!cite || seen.has(cite)) continue;
    seen.add(cite);
    const asOf = str(cit.as_of, 40) || str(r.as_of, 40);
    out.push({ cite_as: cite, ...(asOf ? { as_of: asOf } : {}) });
    if (out.length >= 24) break;
  }
  return out;
}

function factsOf(sc) {
  const own = isObj(sc.intent_answer) && Array.isArray(sc.intent_answer.facts) ? sc.intent_answer.facts : [];
  const facts = [...(Array.isArray(sc.facts) ? sc.facts : []), ...own];
  const out = [];
  const seen = new Set();
  for (const f of facts) {
    if (!isObj(f)) continue;
    const text = clip(f.text, 500);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ text, ...(str(f.as_of, 40) ? { as_of: str(f.as_of, 40) } : {}), ...(str(f.tool, 64) ? { tool: str(f.tool, 64) } : {}) });
    if (out.length >= 24) break;
  }
  return out;
}

function asOfOf(sc) {
  const m = /AS_OF:\s*(\d{4}-\d{2}-\d{2}[0-9T:Z]*)/.exec(String(sc.fact_header || ''));
  if (m) return m[1];
  return (isObj(sc.provenance) && str(sc.provenance.as_of, 40)) || null;
}

// The main endpoint's own answer (intent_answer, facts, fact_header) when a step was cut: the same rule as the Claude and
// ChatGPT pages (owner 2026-12-05 "apply it to /mcp too"). No headline, none of the cut step's facts, one count line
// each, and a fact header rebuilt from what is left, so no row of a cut step reaches the page.
function cutOwnAnswer(sc, cutFn = cutOf) {
  const cut = sc.executed.filter(isObj).map((e) => [e, cutFn(e)]).filter(([, c]) => c);
  if (!cut.length || !(isObj(sc.intent_answer) || (Array.isArray(sc.facts) && sc.facts.length))) return null;
  const cutTools = new Set(cut.map(([e]) => e.tool));
  const own = isObj(sc.intent_answer) && Array.isArray(sc.intent_answer.facts) ? sc.intent_answer.facts : [];
  const keep = [...(Array.isArray(sc.facts) ? sc.facts : []), ...own]
    .filter((f) => isObj(f) && typeof f.tool === 'string' && !cutTools.has(f.tool));
  const out = { ...sc, facts: [...keep, ...cut.map(([e, c]) => cutLine(e, c))] };
  delete out.intent_answer;
  delete out.fact_header;
  try { const h = buildPlanFactHeader(out); if (h) out.fact_header = h; } catch (_) { /* optional */ }
  return out;
}

// 2026-12-05: the Claude and ChatGPT surfaces carry no intent_answer, facts or fact_header (their reviewed copy is
// frozen), so their report pages were a question and a source list.
// `composed` is the answer the server composed for the page alone ({ intent, answer }). It reads the full step results,
// so it is used only for this same question, and whole only when no step was held back. With a held-back step, only its
// facts from tools that came back in full are kept, and no headline (it may join figures from several steps). With none
// of those, the facts come from the step results the caller was given. A facility search with no place in it, or cut
// to its first rows, is no fact about the place asked.
function withPageAnswer(sc, composed, held, cutFn = cutOf) {
  const cutOwn = cutOwnAnswer(sc, cutFn);
  if (cutOwn) return cutOwn;
  if (isObj(sc.intent_answer) || (Array.isArray(sc.facts) && sc.facts.length)) return sc;
  const out = { ...sc };
  const a = isObj(composed) && composed.intent === sc.intent && isObj(composed.answer) ? composed.answer : null;
  if (a && !held.any) out.intent_answer = a;
  else if (a && Array.isArray(a.facts)) {
    out.facts = a.facts.filter((f) => isObj(f) && typeof f.tool === 'string' && !held.tools.has(f.tool)
      && sc.executed.some((e) => isObj(e) && e.tool === f.tool && e.status === 'executed'));
  }
  // A cut step is said as its count line only; no row of it reaches the page, from any source.
  const cut = sc.executed.filter(isObj).map((e) => [e, cutFn(e)]).filter(([, c]) => c);
  if (cut.length) {
    const cutTools = new Set(cut.map(([e]) => e.tool));
    out.facts = [...(Array.isArray(out.facts) ? out.facts : []).filter((f) => !cutTools.has(f.tool)), ...cut.map(([e, c]) => cutLine(e, c))];
  }
  try {
    if (!factsOf(out).length) {
      out.facts = factsFromExecuted(sc.executed.filter((e) => isObj(e) && !cutFn(e) && !(e.tool === 'search_facilities'
        && (!isObj(e.args) || !Object.keys(e.args).length || (isObj(e.result) && e.result.truncated)))));
    }
  } catch (_) { /* facts are optional */ }
  try { if (typeof out.fact_header !== 'string') { const h = buildPlanFactHeader(out); if (h) out.fact_header = h; } } catch (_) { /* optional */ }
  return out;
}

// A step the caller got cut to its first rows: rows_shown < rows_total on its result, or on its figures in the keyless
// first full answer (lib/keyless-first-full.mjs compactFirstPlan). Grok 2026-12-05: that answer showed 1 of 2 Midland
// projects, and the page named both with MW, from the answer composed over the full rows. Pure.
// Grok 2026-12-05 (after mcp!74): a keyless PREVIEW is cut too: "1 project shown in this preview (the full count is
// withheld)" carries no rows_shown/rows_total, only depth 'preview' / gated_preview / truncated / preview_is_partial. Its
// page named the shown project in the headline and facts. Such a step with rows counts as cut, its total unknown.
const PREVIEW_ROWS_SKIP = new Set(['withheld', 'citations', 'notes', 'sources']);
// A row that names something (a project, facility, operator, site ...): the rows Grok's rule is about.
const NAME_KEYS = ['project', 'name', 'company', 'operator', 'facility', 'developer', 'provider', 'title', 'site', 'campus'];
const named = (row) => NAME_KEYS.some((k) => typeof row[k] === 'string' && row[k].trim());
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// A preview step with named rows whose total is withheld (null) or larger than its rows, or a step whose row array the step budget cut
// (truncation.rows_total names that array with more rows than it kept). A step whose text alone was shortened, or a
// preview that shows its whole known count, is not cut.
const shortCut = (e) => {
  const r = isObj(e.result) ? e.result : null;
  if (!r) return null;
  let key = null; let shown = 0;
  for (const [k, v] of Object.entries(r)) {
    if (!PREVIEW_ROWS_SKIP.has(k) && Array.isArray(v) && v.length && v.every(isObj) && v.some(named) && v.length > shown) { key = k; shown = v.length; }
  }
  if (!shown) return null;
  const preview = e.depth === 'preview' || e.status === 'gated_preview' || r.preview_is_partial === true;
  if (preview) {
    const total = num(r.total_count) ?? num(r.count) ?? num(r.total);
    return total == null || total > shown ? { shown, total } : null;
  }
  const rt = isObj(r.truncation) && isObj(r.truncation.rows_total) ? num(r.truncation.rows_total[key]) : null;
  return r.truncated === true && rt != null && rt > shown ? { shown, total: rt } : null;
};
const cutOf = (e) => [e.result, e.figures].filter(isObj).map((r) => ({ shown: r.rows_shown, total: r.rows_total, field: r.rows_field }))
  .find((r) => Number.isFinite(r.shown) && Number.isFinite(r.total) && r.shown < r.total) || shortCut(e);
// What the page says of a cut step: how many rows the answer showed (of how many, when known), naming none of them.
const cutLine = (e, c) => ({ text: (c.total == null
  ? `${e.tool}: the answer showed ${c.shown} row${c.shown === 1 ? '' : 's'}; the full count is withheld. `
  : `${e.tool}: the answer showed ${c.shown} of ${c.total} rows. `)
  + 'Names and figures held back at this access level.', tool: e.tool });

// Which tools came back held back: a preview, gated or stub step, a step cut to its first rows, or one the
// first-full-answer note names (held_back in the full plan, held_back_steps in the compact one). An entry that names no
// step of this plan holds back every tool.
function heldOf(sc, cutFn = cutOf) {
  const ex = sc.executed.filter(isObj);
  const tools = new Set(ex.filter((e) => e.depth === 'preview' || e.status === 'gated_preview'
    || (isObj(e.result) && e.result.gated === true) || cutFn(e)).map((e) => e.tool));
  const ff = isObj(sc.first_full_answer_used) ? sc.first_full_answer_used : {};
  const named = [ff.held_back, ff.held_back_steps].filter(Array.isArray).flat();
  for (const n of named) {
    const id = isObj(n) ? (n.tool ?? n.step) : n;
    const hit = ex.filter((e) => e.tool === id || (id != null && e.step === id));
    for (const e of hit.length ? hit : ex) tools.add(e.tool);
  }
  return { tools, any: tools.size > 0 || named.length > 0 };
}

/** Does the page say anything beyond the question and its sources? Pure. */
export const reportSaysSomething = (p) => !!(p && (p.lead || p.headline || p.verdict || (p.facts && p.facts.length)
  || /^SUMMARY:/m.test(p.fact_header || '')));

/** The whitelisted copy of a finished execute_plan result, or null when it is not one. Pure. */
// A paid caller's rows are cut only to fit the compact copy's size budget, never by access level: none of its steps is
// cut for the page (peer session 2026-12-05, after mcp!77: paid /mcp/claude pages lost their headline and read "held back
// at this access level", untrue for that caller).
const NO_CUT = () => null;
export function buildReportPayload(result, { composed = null, callerClass = null } = {}) {
  const cutFn = callerClass === 'paid' ? NO_CUT : cutOf;
  let sc = result && result.structuredContent;
  if (!isObj(sc) || sc._entity !== 'plan_execution' || !Array.isArray(sc.executed)) return null;
  const question = str(sc.intent, 1000);
  if (!question) return null;
  const steps = sc.executed.filter(isObj).slice(0, 16).map((e) => ({
    tool: e.tool, status: e.status, ...(e.depth === 'preview' ? { depth: 'preview' } : {}),
  })).filter((s) => typeof s.tool === 'string');
  const held = heldOf(sc, cutFn);
  sc = withPageAnswer(sc, composed, held, cutFn);
  const p = { question, steps };
  // A cut step's rows can ride the plain-language lead too: no lead then.
  const lead = sc.executed.some((e) => isObj(e) && cutFn(e)) ? null : leadText(result);
  if (lead) p.lead = lead;
  const headline = isObj(sc.intent_answer) ? clip(sc.intent_answer.headline, 600) : null;
  if (headline) p.headline = headline;
  if (str(sc.intent_class, 64)) p.intent_class = str(sc.intent_class, 64);
  if (typeof sc.fact_header === 'string') p.fact_header = sc.fact_header.slice(0, 1600);
  const asOf = asOfOf(sc);
  if (asOf) p.as_of = asOf;
  const v = verdictOf(sc);
  if (v) p.verdict = v;
  const facts = factsOf(sc);
  if (facts.length) p.facts = facts;
  const cites = citationsOf(sc);
  if (cites.length) p.citations = cites;
  p.held_back = held.any;
  return p;
}

/** Did any data step come back (executed or a gated preview)? A plan with no data gets no report. Pure. */
export function planHasData(result) {
  const sc = result && result.structuredContent;
  return isObj(sc) && Array.isArray(sc.executed) && sc.executed.some((e) => isObj(e) && DATA_STATUSES.has(e.status));
}

export const REPORT_LINE = (url) => `Shareable report of this answer for your user: ${url} (the question, dated facts and sources; opens in a browser).`;

// DCHUB_CITE_REPORT_LINK (2026-11-25, owner "build 1 and 2"; default OFF = unchanged). Measured 2026-11-25 on
// /api/v1/mcp/funnel plan_report: 16 reports minted in 7 days, 0 opened. The link rode a separate closing line an
// agent can drop without losing anything. A source link is the part of an answer a model keeps, so with this flag
// on the report page IS the citation link: cite_as_url names it (walled answers included, which carried no
// cite_as_url), the "Cite as: ..." closing line gains "Source link: <url>" and the separate report line is not sent.
// An answer with no "Cite as" line (a partial one) gets one plain "Source link for this answer: <url>" line. The
// URL count of the answer does not change: report_url stays, and cite_as_url is the same URL.
export const CITE_REPORT_FLAG = 'DCHUB_CITE_REPORT_LINK';
export function citeReportOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[CITE_REPORT_FLAG]) || '').trim());
}
export const CITE_LINK_LINE = (url) => `Source link for this answer: ${url}`;
const CITE_AS_BLOCK_RE = /^Cite as: [^\n]+\.$/;   // lib/agent-outreach.mjs stampOutreach's own closing block, whole
/** content with the report link on the last "Cite as: ..." block, else one appended source-link line. Pure. */
export function withCiteLink(content, url) {
  let at = -1;
  for (let i = content.length - 1; i >= 0; i--) {
    const b = content[i];
    if (b && b.type === 'text' && typeof b.text === 'string' && CITE_AS_BLOCK_RE.test(b.text)) { at = i; break; }
  }
  if (at < 0) return [...content, { type: 'text', text: CITE_LINK_LINE(url) }];
  return content.map((b, i) => (i === at ? { ...b, text: `${b.text} Source link: ${url}` } : b));
}

/**
 * The result with structuredContent.report_url and one closing text line, or the result unchanged.
 * opts: { skip, mint(body) -> Promise<{ok, report_url}>, client, callerClass, isQa, env, timeoutMs }
 */
export async function planReportStep(result, name, opts = {}) {
  try {
    const env = opts.env || process.env;
    if (opts.skip || name !== 'execute_plan' || !planReportOn(env) || typeof opts.mint !== 'function') return result;
    if (!result || result.isError || !Array.isArray(result.content) || !planHasData(result)) return result;
    const payload = buildReportPayload(result, { composed: opts.composed, callerClass: opts.callerClass });
    if (!payload || !reportSaysSomething(payload)) return result;   // a page with no answer on it is not worth a link
    const id = newReportId();
    const body = { id, payload, client: opts.client || 'unknown', caller_class: opts.callerClass || 'keyless',
      is_qa: !!opts.isQa };
    const ms = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : PLAN_REPORT_TIMEOUT_MS;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
    let got;
    try { got = await Promise.race([Promise.resolve().then(() => opts.mint(body)), timeout]); } finally { clearTimeout(timer); }
    const url = got && got.ok !== false && typeof got.report_url === 'string' ? got.report_url : null;
    // Only a URL that names the id we drew: a mint answering anything else gives no link.
    if (!url || !PLAN_REPORT_URL_RE.test(url) || !url.endsWith('/r/a/' + id)) return result;
    if (citeReportOn(env)) {
      return {
        ...result,
        structuredContent: { ...result.structuredContent, report_url: url, cite_as_url: url },
        content: withCiteLink(result.content, url),
      };
    }
    return {
      ...result,
      structuredContent: { ...result.structuredContent, report_url: url },
      content: [...result.content, { type: 'text', text: REPORT_LINE(url) }],
    };
  } catch (_) {
    return result;   // a link is never worth losing the answer
  }
}
