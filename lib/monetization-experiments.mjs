// lib/monetization-experiments.mjs — the Nov 22 monetization tests with holdouts (owner relay from Grok's funnel
// review, 2026-11-22). DRAFT: every flag defaults OFF; a test goes live only on the owner's word.
//
// SHARED (both sides compute the same arm; dchub-backend routes/monetization_experiments.py is the other copy):
//   bucket  = first 16 hex of sha256(identity + test_name), as an integer, % 100
//   arm     = bucket below the test's treatment share 'treatment', else 'holdout' (80/20 by default;
//             exp_email_ask_ab is 50/50, TREATMENT_BUCKETS_BY_TEST)
//   identity = 'pk-' + sha256(api key) when the caller has a key, else the canonical keyless identity
//              (lib/keyless-wall.mjs capWallIdentity: 'ip-' + sha256(ip), else the session hash 'sk-...').
// Exposure and outcome rows go to POST /api/v1/mcp/experiments/exposure (internal key), fire-and-forget; the backend
// recomputes the arm and refuses a mismatch. Readout: GET /api/v1/mcp/funnel/experiments.
//
// TESTS ON THIS SERVER
//   exp_upgrade_block    DCHUB_EXP_UPGRADE_BLOCK. Slot reserved here (name, flag, arm); its treatment is the
//                        commercial wall `access` block built by the "Agent handoff" work, which imports this module.
//   exp_save_key_prompt  DCHUB_EXP_SAVE_KEY_PROMPT (lib/save-key-prompt.mjs + server.mjs _expSaveKeyStep).
//   exp_email_ask_ab     DCHUB_EMAIL_ASK_AB (F4, lib/email-ask-ab.mjs + server.mjs _emailAskAbStep). 50/50, not 80/20:
//                        treatment = arm B (the unlock ask names the call's market or ISO), holdout = arm A (today's
//                        copy). Outcome email_captured: a successful email entry by an exposed identity within 24 h.
//   exp_next_ask_v2      DCHUB_NEXT_ASK_V2 (Grok spec item 5, lib/next-ask-v2.mjs + server.mjs _nextAskV2Step). 50/50:
//                        treatment = one followable next_call {tool, arguments, why} chosen from the question and the
//                        answer; holdout = today's next_ask. Outcomes (both arms, same definitions):
//                        next_ask_followed  the session's later call took the next_ask the answer served (_via_next_ask)
//                        workflow_saved     a successful save (save_site, save_to_shortlist, set_*_alert,
//                                           register_standing_intent) by the exposed identity within 24 h
//                        session_3_calls    the exposure's session made 3 more calls after it (calls-per-session read)
//   exp_search_wall_v3   DCHUB_SEARCH_WALL_V3 (2026-12-04, lib/session-key-at-wall.mjs + server.mjs _sessionKeyAtWallStep).
//                        50/50, on a keyless session's first search / search_facilities wall: treatment = the session's key
//                        rides that wall with its connector URL; holdout = today (the key on the next answer). Exposure
//                        once per session, both arms. Outcomes: tool_call (one row per later call within 24 h), continued,
//                        key_minted, email_captured.
//
// OUTCOMES (the tracker below; in-memory per replica, so a restart forgets exposures: it loses outcomes in BOTH arms
// alike, which keeps the comparison fair but undercounts both):
//   continued          a later tool call in the session of an exposure (Test A guardrail)
//   returned_next_day  a call by an exposed identity on the UTC day after its exposure (Test B guardrail)
//   key_minted         a keyless caller minted a key (claim_free_key); posted for every client test whose flag is on,
//                      the backend keeps it only after an exposure of that identity in the last 24 h
// /mcp/chatgpt is excluded from every test (the callers' own surface checks; nothing here runs there).
import { createHash } from 'node:crypto';
import { capWallIdentity } from './keyless-wall.mjs';

export const UPGRADE_BLOCK = 'exp_upgrade_block';
export const SAVE_KEY_PROMPT = 'exp_save_key_prompt';
export const EMAIL_ASK_AB = 'exp_email_ask_ab';
// Item 8 (2026-11-24, lib/generic-light-list.mjs): the light list for unnamed clients on bare /mcp. 50/50. The test name
// is the hash salt the spec names: sha256(identity + 'generic_light_list') % 100.
export const GENERIC_LIGHT_LIST = 'generic_light_list';
export const NEXT_ASK_V2 = 'exp_next_ask_v2';
// Fix 1 (2026-11-28, lib/keyless-answer-first.mjs): the keyless answer-first holdout stage. 50/50; the hash salt is
// the test name, sha256(identity + 'keyless_answer_first') % 100. Assigned on this server only (no exposure rows).
export const KEYLESS_ANSWER_FIRST = 'keyless_answer_first';
export const SEARCH_WALL_V3 = 'exp_search_wall_v3';
export const CLIENT_TESTS = Object.freeze([UPGRADE_BLOCK, SAVE_KEY_PROMPT, EMAIL_ASK_AB, NEXT_ASK_V2, GENERIC_LIGHT_LIST, SEARCH_WALL_V3]);
export const FLAGS = Object.freeze({ [UPGRADE_BLOCK]: 'DCHUB_EXP_UPGRADE_BLOCK', [SAVE_KEY_PROMPT]: 'DCHUB_EXP_SAVE_KEY_PROMPT',
  [EMAIL_ASK_AB]: 'DCHUB_EMAIL_ASK_AB', [NEXT_ASK_V2]: 'DCHUB_NEXT_ASK_V2', [GENERIC_LIGHT_LIST]: 'DCHUB_GENERIC_LIGHT_LIST',
  [SEARCH_WALL_V3]: 'DCHUB_SEARCH_WALL_V3' });
export const TREATMENT = 'treatment';
export const HOLDOUT = 'holdout';
export const TREATMENT_BUCKETS = 80;
// Per-test treatment share (buckets 0..n-1 are treatment). dchub-backend TREATMENT_BUCKETS_BY_TEST is the other copy.
export const TREATMENT_BUCKETS_BY_TEST = Object.freeze({ [EMAIL_ASK_AB]: 50, [NEXT_ASK_V2]: 50, [GENERIC_LIGHT_LIST]: 50,
  [KEYLESS_ANSWER_FIRST]: 50, [SEARCH_WALL_V3]: 100 });
// exp_search_wall_v3 went 50/50 -> 90/10 on 2026-12-06 (owner, Dec 5: "roll wall v3 out to all identities with a 10%
// holdout"): at ~3 exposures a day the 50/50 test could never conclude. Same hash salt, so every holdout identity of the
// 90/10 split was already a holdout before; 40% of old holdouts moved to treatment. dchub-backend keeps the other copy.
// 100 since 2026-12-12 (owner, Dec 11): the holdout ended once srm_check named no assignment bug; everyone gets arm B.
export const EMAIL_CAPTURED = 'email_captured';
export const NEXT_ASK_FOLLOWED = 'next_ask_followed';
export const WORKFLOW_SAVED = 'workflow_saved';
export const SESSION_3_CALLS = 'session_3_calls';
export const SESSION_DEPTH_CALLS = 3;
// The save tools whose success completes a workflow (dchub-backend completed_workflows_30d uses the same list).
export const SAVE_TOOLS = Object.freeze(new Set(['save_site', 'save_to_shortlist', 'register_standing_intent',
  'set_site_alert', 'set_market_alert', 'set_shortlist_alert']));
export const EXPOSURE_PATH = '/api/v1/mcp/experiments/exposure';
export const DECIDE_PATH = '/api/v1/mcp/experiments/decide';

export function expOn(test, env = process.env) {
  const f = FLAGS[test];
  return !!f && /^(1|true|yes|on)$/i.test(String((env && env[f]) || '').trim());
}

// The exact string the arm is hashed from. Every exposure row carries it as `hash_input` (Grok fix 6, 2026-12-11), so
// dchub-backend srm_check can hold what this server hashed against identity + test. Hex identity + test name: no IP, key
// or email.
export const hashInputOf = (identity, test) => String(identity) + String(test);
export function bucketFor(identity, test) {
  const h = createHash('sha256').update(hashInputOf(identity, test)).digest('hex');
  return Number(BigInt('0x' + h.slice(0, 16)) % 100n);
}
export function armFor(identity, test) {
  const n = Object.prototype.hasOwnProperty.call(TREATMENT_BUCKETS_BY_TEST, test) ? TREATMENT_BUCKETS_BY_TEST[test] : TREATMENT_BUCKETS;
  return bucketFor(identity, test) < n ? TREATMENT : HOLDOUT;
}

export function keyRef(apiKey) {
  return 'pk-' + createHash('sha256').update(String(apiKey)).digest('hex');
}
// '' when there is nothing stable to key on (no arm, nothing recorded).
export function identityOf(c) {
  const x = (c && typeof c === 'object') ? c : {};
  if (x.api_key) return keyRef(x.api_key);
  try { return capWallIdentity(x) || ''; } catch (_) { return ''; }
}

// One row to the backend, never awaited by an answer. `post(path, body)` is server.mjs's internal-key POST.
export function postRow(post, body) {
  try {
    if (typeof post !== 'function' || !body || !CLIENT_TESTS.includes(body.test) || !body.identity) return false;
    const p = post(EXPOSURE_PATH, { ...body, arm: armFor(body.identity, body.test),
      ...(body.event === 'exposure' ? { hash_input: hashInputOf(body.identity, body.test) } : {}) });
    if (p && typeof p.catch === 'function') p.catch(() => {});
    return true;
  } catch (_) { return false; }
}

// ── outcome tracker ──────────────────────────────────────────────────────────────────────────────────────────────────
const MAX = 20000;
const DAY_MS = 86400000;
const _exposures = new Map();   // identity -> [{test, session, day, ts, continued, returned}]

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
function _bounded(map) {
  if (map.size < MAX) return;
  let i = 0; const drop = MAX / 10;
  for (const k of map.keys()) { map.delete(k); if (++i >= drop) break; }
}

// Called by a test when it records an exposure (either arm). Posts the exposure row and remembers it for outcomes.
export function noteExposure(post, { test, identity, tool = '', session_id = '', platform = '', now = Date.now() } = {}) {
  if (!CLIENT_TESTS.includes(test) || !identity) return false;
  const list = (_exposures.get(identity) || []).filter((e) => now - e.ts < 2 * DAY_MS);
  list.push({ test, session: String(session_id || ''), day: utcDay(now), ts: now, continued: false, returned: false,
    calls: 0, deep: false, followed: false, saved: false });
  _bounded(_exposures);
  _exposures.set(identity, list);
  return postRow(post, { test, identity, event: 'exposure', tool, session_id, platform });
}
// The exposure is recorded by the backend's decide call (Test B): remember it here for outcomes, post nothing.
export function rememberExposure({ test, identity, session_id = '', now = Date.now() } = {}) {
  if (!CLIENT_TESTS.includes(test) || !identity) return false;
  const list = (_exposures.get(identity) || []).filter((e) => now - e.ts < 2 * DAY_MS);
  list.push({ test, session: String(session_id || ''), day: utcDay(now), ts: now, continued: false, returned: false });
  _bounded(_exposures);
  _exposures.set(identity, list);
  return true;
}

// Every tool call (after the answer is built): the session's first later call after an exposure = continued; the
// identity's first call on the next UTC day = returned_next_day. Returns the rows posted (for tests).
export function noteCall(post, { identity, session_id = '', tool = '', now = Date.now(), exposureCall = false } = {}) {
  const out = [];
  if (!identity || exposureCall) return out;
  const list = _exposures.get(identity);
  if (!list || !list.length) return out;
  const today = utcDay(now);
  // exp_search_wall_v3: one row per call within 24 h of an exposure, however many sessions exposed this identity.
  if (list.some((e) => e.test === SEARCH_WALL_V3 && now > e.ts && now - e.ts <= DAY_MS)) {
    out.push({ test: SEARCH_WALL_V3, identity, event: 'tool_call', tool, session_id });
  }
  for (const e of list) {
    if (now - e.ts > DAY_MS * 2) continue;
    if (!e.continued && e.session && e.session === String(session_id || '') && now > e.ts) {
      e.continued = true;
      out.push({ test: e.test, identity, event: 'continued', tool, session_id });
    }
    if (!e.returned && today === utcDay(e.ts + DAY_MS)) {
      e.returned = true;
      out.push({ test: e.test, identity, event: 'returned_next_day', tool, session_id });
    }
    // exp_next_ask_v2: calls per session, read as "the exposure's session made 3 more calls".
    if (e.test === NEXT_ASK_V2 && e.session && e.session === String(session_id || '') && now > e.ts && !e.deep) {
      e.calls = (e.calls || 0) + 1;
      if (e.calls >= SESSION_DEPTH_CALLS) {
        e.deep = true;
        out.push({ test: e.test, identity, event: SESSION_3_CALLS, tool, session_id });
      }
    }
  }
  for (const r of out) postRow(post, r);
  return out;
}

// The key a claim_free_key answer handed out, or ''. Reads structuredContent first, then the JSON / text blocks.
const KEY_RE = /\bdch_(?:live|trial|test|free)_[A-Za-z0-9_-]{8,}\b/;
export function mintedKeyOf(result) {
  try {
    if (!result || result.isError) return '';
    const sc = result.structuredContent;
    for (const f of ['api_key', 'key']) if (sc && typeof sc[f] === 'string' && KEY_RE.test(sc[f])) return sc[f].match(KEY_RE)[0];
    for (const b of (Array.isArray(result.content) ? result.content : [])) {
      const m = b && typeof b.text === 'string' ? b.text.match(KEY_RE) : null;
      if (m) return m[0];
    }
  } catch (_) { /* no key */ }
  return '';
}
// A keyless caller minted a key: one key_minted row per client test whose flag is on (the backend keeps it only
// after that identity's exposure in the last 24 h). ref = pk-sha256(new key); the raw key never leaves.
export function noteMint(post, { identity, result, tool = 'claim_free_key', session_id = '', env = process.env } = {}) {
  const k = mintedKeyOf(result);
  if (!identity || !k) return [];
  const rows = CLIENT_TESTS.filter((t) => expOn(t, env))
    .map((test) => ({ test, identity, event: 'key_minted', tool, session_id, ref: keyRef(k) }));
  for (const r of rows) postRow(post, r);
  return rows;
}

// F4 (DCHUB_EMAIL_ASK_AB): a successful email entry (bind_email, claim_free_key with an email, subscribe_digest) by
// the caller. One email_captured row per identity given (the keyless identity and, when different, the keyed one); the
// backend keeps a row only after an exp_email_ask_ab exposure of that identity in the last 24 h, in either arm. No
// email, key or IP in the row.
export function noteEmailCaptured(post, { identities = [], tool = '', session_id = '', env = process.env } = {}) {
  // Item 8: generic_light_list reads email_captured too (its walls -> identities guardrail), same backend 24 h rule.
  const tests = [EMAIL_ASK_AB, GENERIC_LIGHT_LIST, SEARCH_WALL_V3].filter((t) => expOn(t, env));
  if (!tests.length) return [];
  const rows = tests.flatMap((test) => [...new Set((identities || []).filter(Boolean))]
    .map((identity) => ({ test, identity, event: EMAIL_CAPTURED, tool, session_id })));
  for (const r of rows) postRow(post, r);
  return rows;
}

// Item 8 (generic_light_list): the per-session outcomes, posted for a session that was exposed at initialize (either
// arm). One `tool_call` row per call (calls per session), one `first_tool_call` row per session carrying the first
// tool's name (sessions with a tool call per initialize; execute_plan-first rate), and one `walled` row per session
// whose call met a wall (the walls -> identities guardrail, read against key_minted / email_captured). Returns the rows.
const _GLL_SEEN = new Map();   // session_id -> {first: bool, walled: bool}
export function noteGenericCall(post, { identity, session_id = '', tool = '', walled = false, platform = '' } = {}) {
  const out = [];
  const sid = String(session_id || '');
  if (!identity || !sid || !tool) return out;
  if (_GLL_SEEN.size >= MAX) _GLL_SEEN.clear();   // bounded; a clear can only re-post a first/walled row
  const st = _GLL_SEEN.get(sid) || { first: false, walled: false };
  const base = { test: GENERIC_LIGHT_LIST, identity, tool, session_id: sid, platform };
  if (!st.first) { st.first = true; out.push({ ...base, event: 'first_tool_call' }); }
  out.push({ ...base, event: 'tool_call' });
  if (walled && !st.walled) { st.walled = true; out.push({ ...base, event: 'walled' }); }
  _GLL_SEEN.set(sid, st);
  for (const r of out) postRow(post, r);
  return out;
}

// exp_next_ask_v2 outcomes, after a tool call by an exposed identity (either arm; flag on only).
//   followed  this call took the next_ask the session's previous answer served (same session as the exposure)
//   saved     this call was a successful save (any session, within 24 h of the exposure)
// One row per exposure per event; the backend keeps one per identity per 7 days. Returns the rows posted.
export function noteNextAskOutcome(post, { identity, session_id = '', tool = '', followed = false, saved = false,
  now = Date.now(), env = process.env } = {}) {
  const out = [];
  if (!identity || !expOn(NEXT_ASK_V2, env) || (!followed && !saved)) return out;
  const list = _exposures.get(identity);
  if (!list || !list.length) return out;
  for (const e of list) {
    if (e.test !== NEXT_ASK_V2 || now - e.ts > DAY_MS || now < e.ts) continue;
    if (followed && !e.followed && e.session && e.session === String(session_id || '')) {
      e.followed = true;
      out.push({ test: NEXT_ASK_V2, identity, event: NEXT_ASK_FOLLOWED, tool, session_id });
    }
    if (saved && !e.saved) {
      e.saved = true;
      out.push({ test: NEXT_ASK_V2, identity, event: WORKFLOW_SAVED, tool, session_id });
    }
  }
  for (const r of out) postRow(post, r);
  return out;
}

export function _resetForTests() { _exposures.clear(); _GLL_SEEN.clear(); }
