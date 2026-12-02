// grok-profile.mjs — the Grok-sized endpoint served at /mcp/grok (G1, G2, G5
// of the 2026-09-27 Grok path audit).
//
// WHY THIS EXISTS. Measured 2026-09-27 on live /mcp: tools/list is 92 tools and
// 457-479 KB (outputSchema ~236 KB of it). xAI documents that without
// `allowed_tools` every tool definition is injected into Grok's context, and
// grok.com consumer connectors have no documented tool filter, so a consumer
// Grok user gets the whole catalogue on every turn. The server has to do the
// scoping. Tool RESULTS are the other half: get_grid_scoreboard, the call the
// install page recommends as the first one, returned 46,912 characters of text
// (plus ~53k of structuredContent) — measured against a hosted connector that
// keeps 20,000 text bytes.
//
// WHAT THIS PATH DOES, and nothing else:
//   · tools/list lists GROK_TOOLS only, each description <= 600 characters,
//     with no outputSchema (structuredContent is still returned; MCP allows it
//     without a declared schema). Annotations, _meta and inputSchema pass
//     through unchanged, so access/maturity markers stay what /mcp says.
//   · tools/call text is capped at GROK_TEXT_MAX_CHARS (see capToolResultText).
//     structuredContent is never touched.
//   · /mcp/grok/oauth (and /mcp/grok?auth=oauth) answers an unauthenticated
//     initialize with 401 + WWW-Authenticate so a connector's setup step can
//     run the AuthKit OAuth flow. The plain path stays keyless.
//
// ★ A LISTING SCOPE, NOT AN ENTITLEMENT SCOPE — same contract as the r-pack
// paths in server.mjs. tools/call on /mcp/grok still accepts any DC Hub tool by
// name, every gate runs on the caller's key exactly as on /mcp, and nothing
// here reads or writes a key, a trial or a paywall line.
//
// /mcp is NOT changed by anything in this file.

import { readFileSync } from 'node:fs';
import { PLAN_SUFFIX, stripPlanSuffix } from './dchub-identity.mjs';

export const GROK_PATH = '/mcp/grok';
export const GROK_OAUTH_PATH = '/mcp/grok/oauth';
export const GROK_PACK_NAME = 'grok';
export const GROK_DESCRIPTION_MAX = 600;
export const GROK_TEXT_MAX_CHARS = 12000;
// The cap on the whole tools/list response body this path may serve. Pinned by
// test/grok-profile.test.mjs against the real handler.
export const GROK_TOOLS_LIST_MAX_BYTES = 40000;

// Why these eleven (brief §4 and §6 G1, measured 2026-09-27):
//   · eight free or free-preview tools a keyless Grok user can actually get an
//     answer from: execute_plan (the front door), get_grid_scoreboard (the
//     install-test call), get_market_dcpi_rank, search_facilities,
//     get_power_availability_timeline, get_hosting_capacity, source_capacity
//     and get_changes;
//   · the two paid flagships with the most measured demand from free users in
//     30 days: get_grid_intelligence (90) and analyze_site (72);
//   · discover_tools, so the endpoint is not a dead end: it names the rest of
//     the catalogue, all of which stays callable by name.
// Not the "Grok starter toolkit": 4 of its 9 were paid or metered.
export const GROK_TOOLS = Object.freeze([
  'execute_plan', 'get_grid_scoreboard', 'get_market_dcpi_rank', 'search_facilities',
  'get_power_availability_timeline', 'get_hosting_capacity', 'source_capacity', 'get_changes',
  'get_grid_intelligence', 'analyze_site', 'discover_tools',
]);

// Hand-written for every tool whose /mcp description is over the cap. Only
// arguments the tool actually declares are named. A tool whose /mcp
// description already fits (get_market_dcpi_rank today) is served as-is, so it
// cannot drift from /mcp.
// ★ No facility COUNT (owner decision 2026-09-27) and no "pending" caveat on the wording
// (owner decision 2026-10-15, G-1014-33):
// /mcp and /mcp/chatgpt carry none, and this path shipped "24,900+" from
// canon_phrases.json until 2026-09-28. The facility line uses the same wording
// as /mcp's search_facilities (mcp#611/#612). Pinned by
// test/grok-no-facility-count.test.mjs against the served tools/list.
export function grokDescriptions({ countries = '170+' } = {}) {
  // Owner GO 2026-10-20 (tool search): each opens "Use this when ..." with the domain words a user
  // types; execute_plan is the recommended entry for a multi-part question, not an order.
  return {
    execute_plan: 'Answers any data center power, grid, interconnection queue, time-to-power, fiber or site question in one call. '
      + 'Pass the user\'s question unchanged as intent. Returns one dated, cited answer, with markets and the Data Center '
      + 'Power Index (DCPI), grid headroom, interconnection queues, fiber, water and climate risk, tax incentives and deals.',
    get_grid_scoreboard: 'Use this when the user asks how power grids compare right now: US operators (PJM, '
      + 'ERCOT, CAISO, MISO, SPP, NYISO, ISO-NE, BPA, TVA), Great Britain, European bidding zones, Taiwan, '
      + 'Japan, South Korea and Brazil, ranked on each feed\'s latest reading: renewable share, gas share, '
      + 'fuel mix in MW and demand. Freshness differs by feed: read each row\'s mix_age_hours. No arguments.',
    search_facilities: `Use this when the user asks which data centers exist or who operates where: DC Hub's global data-center facility map (${countries} countries) by `
      + 'text query, country, state, city, operator, or capacity range (min_capacity_mw, max_capacity_mw); '
      + 'limit and offset page. Returns name, provider, location and capacity. For power, fiber or risk '
      + 'context as well, execute_plan covers it.',
    get_power_availability_timeline: 'Use this when the user asks when power will be available (time to '
      + 'power) in a US state, year by year: new generation (EIA-860M, under construction, testing and '
      + 'planned kept apart), scheduled retirements, and interconnection-queue depth as context. '
      + 'Arguments: state (required), years, mw. Supply-side signals, not a promise that a load can connect.',
    get_hosting_capacity: 'Use this when the user asks how many MW a distribution feeder can take: '
      + 'utility-published hosting capacity (named utilities in the Northeast, Mid-Atlantic and Midwest, not '
      + 'nationwide). Call with lat and lon (radius_km, default 25), a utility or market, or no arguments for '
      + 'the covered markets. Check capacity_type before quoting; count distinct_feeders, not rows.',
    source_capacity: 'Use this when the user needs data center or colocation capacity to buy or lease: '
      + 'DC Hub Capacity Source by size (min_kw or min_mw) and location (region, country, state, market). '
      + 'Size is matched against contiguous_kw (largest contiguous block) and min_contract_kw (smallest '
      + 'contractable chunk). Filters: delivery_type, available_by. Returns listing teasers.',
    get_changes: 'Use this when the user asks what changed since a date: Data Center Power Index (DCPI) 7-day market movers, new '
      + 'data center facilities, M&A deals and news; keyed callers with saved sites also get per-site changes. '
      + 'Pass since as ISO-8601 or "24h" / "7d" (default 24h) and pass the response\'s generated_at back next time. '
      + 'window "1d" is the daily check-in; watchlist narrows it to market slugs. '
      + 'since "last_session" returns what moved since your previous visit (7d when there is none).',
    get_grid_intelligence: 'Use this when the user asks about grid capacity or time to power in one grid: '
      + '"can I get N MW in this ISO, and how long will it take?". region_id is PJM, ERCOT, CAISO, MISO, SPP, '
      + 'NYISO, ISO-NE, or a US balancing authority. Supply-side signals, not a promise that a load can connect.',
    analyze_site: 'Use this when the user asks whether one site suits a data center. Pass lat and lon, a '
      + 'candidate_id from get_refined_queue, or a market name as location; capacity_mw and state refine it. '
      + 'Returns a 0-100 score with power, gas, fiber, market and risk sub-scores. Example: lat=33.45 lon=-112.07.',
    discover_tools: 'Use this when you are unsure which DC Hub tool fits: the full catalogue by family '
      + '(facility, market, grid and power, gas, site, fiber, deals and news, saved work, account), optionally '
      + 'filtered by query. Every DC Hub tool can be called by name here.',
  };
}

// The country count comes from the canonical snapshot daily-manifest-sync refreshes
// (canonical/canon_phrases.json), as lib/claude-directory.mjs does, so they
// cannot drift from /mcp's. The literals are the fallback if it is unreadable.
const _CANON = (() => {
  try { return JSON.parse(readFileSync(new URL('../canonical/canon_phrases.json', import.meta.url), 'utf8')); }
  catch (_) { return {}; }
})();
export const GROK_DESCRIPTIONS = Object.freeze(grokDescriptions({
  countries: typeof _CANON.countries === 'string' ? _CANON.countries : '170+',
}));

// One factual clause from the tool's own access annotation (the value /mcp
// publishes), so a keyless Grok user knows before calling which tools answer
// in full. Not sales copy: no price, no link, no instruction.
const ACCESS_NOTE = {
  free: '',
  free_preview: ' Keyless calls return a preview.',
};
function accessNote(access) {
  if (!access) return '';
  if (Object.prototype.hasOwnProperty.call(ACCESS_NOTE, access)) return ACCESS_NOTE[access];
  return ' Full results need a full-access DC Hub key.';
}

// Cut a description to `max` characters at a sentence end, else at a word,
// never mid-word. Used for the /mcp description of a listed tool that has no
// hand-written entry (a tool added to GROK_TOOLS later) and as the final
// bound on every served description.
export function compactDescription(desc, max = GROK_DESCRIPTION_MAX) {
  const d = String(desc == null ? '' : desc).replace(/\s+/g, ' ').trim();
  if (d.length <= max) return d;
  const head = d.slice(0, max);
  const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.) '));
  if (stop >= max * 0.4) return head.slice(0, stop + 1);
  const sp = head.lastIndexOf(' ', max - 1);
  return (sp > 0 ? head.slice(0, sp) : head.slice(0, max - 1)) + '…';
}

// Project a finished canonical ListToolsResult onto the Grok list. Tool
// objects are copied, never rebuilt: only description and outputSchema change.
export function grokToolsList(result, descriptions = GROK_DESCRIPTIONS) {
  const have = new Map((result?.tools || []).map((t) => [t.name, t]));
  const tools = [];
  const missing = [];
  for (const n of GROK_TOOLS) {
    const t = have.get(n);
    if (!t) { missing.push(n); continue; }
    const out = { ...t };
    delete out.outputSchema;
    const access = (t.annotations && t.annotations.access) || null;
    const own = descriptions[n];
    const base = own || t.description;
    const note = accessNote(access);
    // Item 9 (2026-11-11): /mcp/grok is not a frozen profile, so its descriptions end with the same execute_plan
    // pointer as /mcp (lib/dchub-identity.mjs); the hand-written body is cut to make room, the 600 cap holds.
    const suffix = n === 'execute_plan' ? '' : ' ' + PLAN_SUFFIX;
    out.description = compactDescription(stripPlanSuffix(base), GROK_DESCRIPTION_MAX - note.length - suffix.length) + note + suffix;
    tools.push(out);
  }
  if (missing.length) {
    console.error(`[grok] GROK_TOOLS names ${missing.length} tool(s) absent from the catalog — serving short: ${missing.join(', ')}`);
  }
  return result?._meta ? { tools, _meta: result._meta } : { tools };
}

// ── The tool count the /mcp/grok initialize instructions state ─────────────
//
// THE DEFECT (owner, 2026-09-29). The canonical instructions open "… Live,
// cited ground truth on the physical infrastructure behind AI: 92 tools over
// …", and /mcp/grok served that sentence unchanged while its tools/list
// carried 11. The pack tail said 11 further down; the lead said 92, and a
// model acts on the prose it reads first.
//
// The count this path LISTS: the GROK_TOOLS names present in the catalog —
// exactly what grokToolsList keeps (it drops a missing name and serves short),
// so the prose cannot state more than tools/list returns.
export function grokServedCount(catalogNames) {
  const have = catalogNames instanceof Set ? catalogNames : new Set(catalogNames || []);
  return GROK_TOOLS.filter((n) => have.has(n)).length;
}

// Rewrite the lead "<total> tools" claim for this path only: the served count,
// with the full catalogue size named as what it is a subset of, never as a
// count of tools on this endpoint. Only the FIRST "<total> tools" (the lead
// sentence) is touched; nothing else in the canonical text changes.
export function grokInstructions(text, { served, total } = {}) {
  const s = String(text == null ? '' : text);
  if (!Number.isInteger(served) || !Number.isInteger(total) || served === total) return s;
  return s.replace(new RegExp(`\\b${total} tools\\b`),
    // 2026-10-17: "(a curated subset of DC Hub's full catalog of N)" -> "(a curated subset of N)".
    // The longer form pushed /mcp/grok to 2,063 of the 2,048-character client budget
    // (test/initialize-instructions-length.test.mjs) once the siting clause landed; the ENDPOINT
    // SCOPE line below already says the rest are callable by name.
    `${served} tools (a curated subset of ${total})`);
}

// ── G5: the opt-in OAuth variant ────────────────────────────────────────────
export function isGrokOauthRequest(req) {
  const p = (req?.path || '').replace(/\/+$/, '');
  if (p === GROK_OAUTH_PATH) return true;
  if (p !== GROK_PATH) return false;
  try {
    return new URL(req.url || '', 'http://_').searchParams.get('auth') === 'oauth';
  } catch (_) { return false; }
}
// The /mcp-suffixed document, whose `resource` is https://dchub.cloud/mcp: that
// is the audience resolveWorkosBearer accepts by default (_WORKOS_AUD), and a
// prefix of this URL, so an MCP client's resource check passes. The bare
// document names resource https://dchub.cloud (measured 2026-09-28); a client
// following it would ask AuthKit for aud https://dchub.cloud, which the default
// audience check refuses — an OAuth loop on the one URL meant to end in OAuth.
export const GROK_OAUTH_CHALLENGE =
  'Bearer resource_metadata="https://dchub.cloud/.well-known/oauth-protected-resource/mcp", '
  + 'scope="openid profile email offline_access"';
export const GROK_OAUTH_MESSAGE =
  'Sign-in required: this DC Hub connector URL uses OAuth. Complete the sign-in advertised in '
  + 'WWW-Authenticate (RFC 9728 resource_metadata). For keyless access use https://dchub.cloud/mcp/grok.';

// ── G2: text cap for tools/call results ─────────────────────────────────────
//
// THE RULE. What DC Hub says about the honesty and the price of an answer is
// never what gets cut to save room. The JSON blocks are slimmed STRUCTURALLY by
// server.mjs's _slimStepResult (every array keeps its first rows and reports
// the full count; tier_masked, relay, upgrade, unlock, machine_pay and the
// other never-cut keys ride byte-identical), never by a character prefix. A
// line addressed to the human (the relay line) is moved to the top instead of
// being left at the tail where a gateway's cut lands. structuredContent is not
// touched: the full data is still in it.
const HUMAN_LINE_RE = /for your human|tell your human|\/upgrade\/h\//i;
const HUMAN_FOLLOWER_RE = /^_?agent:\s*include the line above/i;

function _tryJson(line) {
  const t = String(line).trim();
  if (t[0] !== '{' && t[0] !== '[') return undefined;
  try { return JSON.parse(t); } catch (_) { return undefined; }
}

function _slimArray(arr, budget) {
  let n = arr.length;
  let s = JSON.stringify(arr);
  while (s.length > budget && n > 1) {
    n = Math.max(1, Math.floor(n / 2));
    s = JSON.stringify(arr.slice(0, n));
  }
  return { text: s, kept: n, total: arr.length };
}

// Split one text block into ordered segments: JSON documents (a whole block,
// or a line that is one) and runs of plain lines. Human lines (and the agent
// instruction line that follows one) are pulled out into `human`.
function _segments(text, human) {
  const whole = _tryJson(text);
  if (whole !== undefined) return [{ json: whole }];
  const segs = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (HUMAN_LINE_RE.test(ln)) {
      human.push(ln);
      if (i + 1 < lines.length && HUMAN_FOLLOWER_RE.test(lines[i + 1].trim())) human.push(lines[++i]);
      continue;
    }
    const j = ln.length > 200 ? _tryJson(ln) : undefined;
    if (j !== undefined) { segs.push({ json: j }); continue; }
    const last = segs[segs.length - 1];
    if (last && last.lines) last.lines.push(ln); else segs.push({ lines: [ln] });
  }
  return segs;
}

const ANSWER_FIRST_LEAD_MAX = 4000;
const VALUE_LEAD_RE = /^[^\n]+ \(DC Hub, (?:as of|collected) \d{4}-\d{2}-\d{2}\)\.\n/;
const _plainShort = (c) => !!(c && c.type === 'text' && typeof c.text === 'string' && c.text.trim()
  && c.text.length <= ANSWER_FIRST_LEAD_MAX && _tryJson(c.text) === undefined && !HUMAN_LINE_RE.test(c.text));
// The leading blocks of an answer-first result that the cap keeps in place: [] unless structuredContent.answer_first is set.
export function _answerFirstLead(result) {
  const sc = result && result.structuredContent;
  // Growth stall 2026-12-01 (item 4): an execute_plan answer's plain lead stays on top too (live: keyless Grok "Which
  // colocation facilities in Dallas have power available for 5 MW?" put the relay line and the cap note ahead of it).
  const planLead = !!(sc && typeof sc === 'object' && sc._entity === 'plan_execution');
  // Item 4 again (live 2026-12-02 21:11Z, grok get_grid_intelligence PJM, 18,534 characters): a value-first block, one
  // that opens with its dated figure (lib/wall-value-first.mjs), stays on top; the relay line had gone ahead of it.
  const c0 = result && Array.isArray(result.content) ? result.content[0] : null;
  const valueLead = _plainShort(c0) && VALUE_LEAD_RE.test(c0.text);
  if (!planLead && !valueLead && (!sc || typeof sc !== 'object' || !sc.answer_first || typeof sc.answer_first !== 'object')) return [];
  const c = Array.isArray(result.content) ? result.content : [];
  if (!_plainShort(c[0])) return [];
  return _plainShort(c[1]) && /^Source: DC Hub\b/.test(c[1].text) ? [c[0], c[1]] : [c[0]];
}

export function capToolResultText(result, { tool = 'this tool', max = GROK_TEXT_MAX_CHARS, slimJson, slimText, dropFirst } = {}) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
  const textLen = (r) => r.content.reduce((n, c) => n + ((c && c.type === 'text' && typeof c.text === 'string') ? c.text.length : 0), 0);
  let total = textLen(result);
  if (total <= max) return result;
  // Trimmed after data, not before it (front desk, owner 2026-11-13): blocks `dropFirst` names (execute_plan's
  // one next-step line) go before a single data row is cut; if that alone fits, nothing else changes.
  if (typeof dropFirst === 'function' && result.content.some((c) => { try { return dropFirst(c); } catch (_) { return false; } })) {
    result = { ...result, content: result.content.filter((c) => { try { return !dropFirst(c); } catch (_) { return true; } }) };
    total = textLen(result);
    if (total <= max) return result;
  }

  // A keyless answer-first lead (structuredContent.answer_first, lib/keyless-answer-first.mjs) stays content[0], its
  // "Source: DC Hub" cite line beside it: live 2026-11-30, /mcp/grok "how soon can a 100 MW load get power in Ohio" was
  // 12,815 characters, so the relay line and this note went on top and the dated PJM answer fell to content[2]. Both
  // lead blocks are short plain text, so the relay line still rides near the top, never at the tail a gateway cuts.
  const lead = _answerFirstLead(result);
  const human = [];
  const blocks = result.content.slice(lead.length).map((c) => ((c && c.type === 'text' && typeof c.text === 'string')
    ? { c, segs: _segments(c.text, human) } : { c }));

  const note = '[DC Hub: this result was ' + total.toLocaleString('en-US') + ' characters of text, over this '
    + 'connector\'s ' + max.toLocaleString('en-US') + '-character limit, so lists are shortened here (each '
    + 'truncation block gives the full counts)'
    + (result.structuredContent ? '; the complete result is in structuredContent' : '')
    + '. Narrower arguments to ' + tool + ', where it takes them, return fewer rows.]';

  // Budget: small plain-text runs are kept whole; the rest is shared by the
  // big segments.
  const all = blocks.flatMap((b) => b.segs || []);
  const isBig = (s) => s.json !== undefined || s.lines.join('\n').length > 1000;
  const small = all.filter((s) => !isBig(s)).reduce((n, s) => n + s.lines.join('\n').length + 1, 0);
  const humanLen = human.join('\n').length;
  const leadLen = lead.reduce((n, c) => n + c.text.length, 0);
  const budget = Math.max(2000, max - leadLen - humanLen - note.length - small - 8);
  const per = Math.floor(budget / (all.filter(isBig).length || 1));

  const render = (s) => {
    if (s.json === undefined) {
      const t = s.lines.join('\n');
      if (t.length <= 1000 || typeof slimText !== 'function') return t;
      return slimText(t, per).text;
    }
    if (Array.isArray(s.json)) {
      const a = _slimArray(s.json, per);
      return a.kept < a.total
        ? JSON.stringify({ items: JSON.parse(a.text), truncated: true, items_total: a.total, items_kept: a.kept })
        : a.text;
    }
    // _slimStepResult may return up to 1.5x its limit; ask for 2/3 of ours.
    const slim = typeof slimJson === 'function' ? slimJson(s.json, tool, Math.floor(per / 1.5)) : s.json;
    return JSON.stringify(slim);
  };

  const out = [...lead];
  if (human.length) out.push({ type: 'text', text: human.join('\n') });
  out.push({ type: 'text', text: note });
  for (const b of blocks) {
    if (!b.segs) { out.push(b.c); continue; }
    const text = b.segs.map(render).join('\n').replace(/^\n+|\n+$/g, '');
    if (text.trim()) out.push({ ...b.c, text });
  }
  return { ...result, content: out };
}

// Rewrite a buffered JSON-RPC response body (plain JSON or SSE frames): cap the
// text of every tools/call result in it. Anything that does not parse is
// passed through unchanged — the cap may shorten an answer, never break one.
export function capResponseBody(raw, opts) {
  if (typeof raw !== 'string' || !raw) return raw;
  const capMsg = (m) => (m && m.result && Array.isArray(m.result.content))
    ? { ...m, result: capToolResultText(m.result, opts) } : m;
  const t = raw.trimStart();
  if (t[0] === '{' || t[0] === '[') {
    try {
      const j = JSON.parse(t);
      return JSON.stringify(Array.isArray(j) ? j.map(capMsg) : capMsg(j));
    } catch (_) { return raw; }
  }
  if (!/(^|\n)data:/.test(raw)) return raw;
  return raw.split(/\n\n/).map((ev) => {
    const lines = ev.split('\n');
    const dataLines = lines.filter((l) => l.startsWith('data:'));
    if (!dataLines.length) return ev;
    const data = dataLines.map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    let msg;
    try { msg = JSON.parse(data); } catch (_) { return ev; }
    const capped = capMsg(msg);
    if (capped === msg) return ev;
    const kept = lines.filter((l) => !l.startsWith('data:'));
    return [...kept, `data: ${JSON.stringify(capped)}`].join('\n');
  }).join('\n\n');
}

// Buffer one tools/call response and cap it before it is sent. Installed only
// for tools/call on a Grok request, so tools/list, initialize and every other
// path stream exactly as before. Headers other than Content-Length are kept
// (the Mcp-Session-Id of a stateful call must reach the client).
export function installGrokResultCap(req, res, opts) {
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
    let body = raw;
    try { body = capResponseBody(raw, opts); } catch (e) {
      console.error('[grok] result cap failed, sending uncapped:', e && e.message);
      body = raw;
    }
    const strip = (h) => {
      if (!h || typeof h !== 'object' || Array.isArray(h)) return h;
      const o = {};
      for (const [k, v] of Object.entries(h)) if (!/^content-length$/i.test(k)) o[k] = v;
      return o;
    };
    try { res.removeHeader('Content-Length'); } catch (_) {}
    res.writeHead = origWriteHead;
    if (head) {
      const [status, a, b] = head;
      if (typeof a === 'string') origWriteHead(status, a, strip(b));
      else origWriteHead(status, strip(a));
    }
    return origEnd(body, 'utf8', fn);
  };
}

// A Grok request, for the G2 result cap: the Grok path, a connector URL tagged
// ?via=grok (what /install/grok hands out today), or Grok's connector
// user-agent (grok-connectors-manager). The UA is caller-assertable; the only
// thing it can buy is a shorter text block.
export function isGrokRequest(req) {
  const p = (req?.path || '').replace(/\/+$/, '');
  if (p === GROK_PATH || p === GROK_OAUTH_PATH) return true;
  try {
    if (/^grok$/i.test(new URL(req.url || '', 'http://_').searchParams.get('via') || '')) return true;
  } catch (_) { /* fall through */ }
  return /grok/i.test(String(req?.headers?.['user-agent'] || ''));
}
