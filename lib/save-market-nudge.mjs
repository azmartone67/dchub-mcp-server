// lib/save-market-nudge.mjs -- "save this market" line (owner 2026-11-30, return-reason item 1).
//
// WHY. save_to_shortlist, set_market_alert, get_shortlist, get_changes and subscribe_digest all exist, but few callers
// use them. Nothing in a market answer says they exist, so an
// agent that just answered "what about Dallas" has no reason to keep Dallas for next time.
//
// WHAT. When execute_plan or a market / site tool answers in full for a named market, the result gains ONE extra text
// item, the line below. The existing items and structuredContent are the same objects, in the same order.
//   - keyed caller: once per (session, market). A second market in the same session gets its own line.
//   - keyless caller: at most once per session, whatever the market.
// Never on an error, a wall or a preview (lib/agent-feedback-ask.mjs isFullAnswer, plus server.mjs's own gated test),
// never without a market, never on the key / account / saving tools themselves.
//
// Once-tracking reuses the email nudge's mechanism (lib/email-nudge-once.mjs): identity = the MCP session id, or with
// none the client name + IP /24 for 30 minutes; the replica's own memo answers first, and an identity this replica has
// not seen asks the backend's shared daily counter (POST /api/v1/mcp/full-cap/consume, bucket SAVE_MARKET_BUCKET, cap 1)
// so the replicas agree. The counter is per UTC day, as for the email nudge. When the counter does not answer, the line
// is NOT shown (fail closed, as the feedback ask): a repeat is worse than a miss for a hint.
//
// Copy rule: no prices, plan names, allowances or the word "free" (NOTE_F_WORDS, lib/continuity-ask.mjs); under 200
// characters. Behind DCHUB_SAVE_MARKET_NUDGE, default OFF (1 / true / yes / on turns it on). Pure: no ctx, no network.
import { createHash } from 'node:crypto';
import { normMarketSlug } from './daily-habit.mjs';
import { isFullAnswer } from './agent-feedback-ask.mjs';

export const SAVE_MARKET_FLAG = 'DCHUB_SAVE_MARKET_NUDGE';
export const SAVE_MARKET_BUCKET = 'save_market_nudge';
export const SAVE_MARKET_LINE = 'To track this market across sessions, call save_to_shortlist (or set_market_alert) '
  + '— needs a key; ask your user first.';
export const SAVE_MARKET_MARKER = 'To track this market across sessions';

export function saveMarketNudgeOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[SAVE_MARKET_FLAG]) || '').trim());
}

// execute_plan and the tools that answer for one market or site.
export const SAVE_MARKET_TOOLS = Object.freeze(new Set([
  'execute_plan',
  'get_market_intel', 'get_market_dcpi_rank', 'get_market_context', 'predict_market_trajectory',
  'analyze_site', 'get_site_context', 'generate_site_analysis', 'find_sites', 'rank_sites', 'compare_sites',
  'get_composite_site_score', 'source_capacity',
]));

// The market this answer was for: the call's own market argument, else the planner's resolved market(s), else the
// answer's market_slug. '' when none is a market slug.
export function marketOf(args, resolved, sc) {
  const a = (args && typeof args === 'object' && !Array.isArray(args)) ? args : {};
  for (const k of ['market', 'metro', 'market_slug', 'slug']) {
    const m = normMarketSlug(typeof a[k] === 'string' ? a[k] : '');
    if (m) return m;
  }
  for (const r of (Array.isArray(resolved) ? resolved : [resolved])) {
    const m = normMarketSlug(typeof r === 'string' ? r : '');
    if (m) return m;
  }
  const s = (sc && typeof sc === 'object' && !Array.isArray(sc)) ? sc : {};
  return normMarketSlug(typeof s.market_slug === 'string' ? s.market_slug : '');
}

// The once-identity: keyed = per (identity, market); keyless = per identity.
export function onceKey(identity, { keyed = false, market = '' } = {}) {
  if (!identity) return '';
  return keyed ? identity + '|m:' + market : identity;
}

// The shared counter key: hashed (the counter stores identities as given); a pair identity carries its 30-minute
// window, exactly as lib/email-nudge-once.mjs sharedNudgeKey.
export const PAIR_WINDOW_MS = 30 * 60_000;
export function sharedKey(key, now = Date.now()) {
  if (!key) return '';
  const win = key.startsWith('pair:') ? ':w' + Math.floor(now / PAIR_WINDOW_MS) : '';
  return 'smn:' + createHash('sha256').update(key).digest('hex').slice(0, 32) + win;
}

export function appendSaveMarketLine(result) {
  return { ...result, content: [...result.content, { type: 'text', text: SAVE_MARKET_LINE }] };
}

// opts: { env, memo (lib/email-nudge-once.mjs createNudgeMemo), consume(key) -> Promise<n|null>, identity, keyed,
//         market, gated, skip, now }. Returns { result, shown }.
export async function saveMarketNudgeStep(result, tool, opts = {}) {
  const o = opts || {};
  try {
    if (!saveMarketNudgeOn(o.env || process.env)) return { result, shown: false };
    if (!tool || !SAVE_MARKET_TOOLS.has(tool)) return { result, shown: false };
    if (o.skip || o.gated) return { result, shown: false };
    const market = normMarketSlug(typeof o.market === 'string' ? o.market : '');
    if (!market || !o.identity || !o.memo) return { result, shown: false };
    if (!isFullAnswer(result)) return { result, shown: false };
    if (result.content.some((b) => b && typeof b.text === 'string' && b.text.includes(SAVE_MARKET_MARKER))) return { result, shown: false };
    const key = onceKey(o.identity, { keyed: !!o.keyed, market });
    if (o.memo.seen(key)) return { result, shown: false };
    if (typeof o.consume !== 'function') return { result, shown: false };
    let n = null;
    try { n = await o.consume(sharedKey(key, o.now || Date.now())); } catch (_) { n = null; }
    if (!Number.isInteger(n) || n > 1) return { result, shown: false };   // fail closed; or another replica showed it
    return { result: appendSaveMarketLine(result), shown: true };
  } catch (_) { return { result, shown: false }; }
}
