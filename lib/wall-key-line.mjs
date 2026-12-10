// wall-key-line.mjs: the free-key line ahead of the digest offer on a digest-only wall (Grok note N item 1,
// 2026-11-15).
//
// WHY. Live funnel /api/v1/mcp/funnel, quota_wall_hits.by_tool_email_ask_7d, read 2026-11-16 00:4xZ:
// get_pipeline 37 walled hits / 0 with an ask, list_transactions 36/0, get_intelligence_index 31/0,
// compare_sites 21/0, compare_isos 17/0, every one offer_kind 'digest'. Those are Depth / Pro walls
// (lib/wall-offer-floor.mjs floorOfferKind 'digest'), and an email never opens their held-back fields (owner
// 2026-11-02), so they only ever offered the weekly digest. What an email DOES get a caller with no email on file is
// its free key and the daily allowance that comes with it, and nothing said so.
//
// WHAT. On such a wall, for a caller with NO email on file (lib/wall-offers.mjs wallEntitlements bound false), one
// plain line goes AHEAD of the digest offer, in the same block, and the digest offer stays second:
//   "Add your email to get your free key (50 MCP calls/day) and keep going."
// then the tool hint (keyless: `bind_email` with their email returns an email-bound key, or `claim_free_key`;
// keyed without an email: `bind_email` with this key and their email) and "Only use an address they gave you."
// NO link: the wall's one link stays its own human_url (test/anon-top-tools-snapshot, test/spent-cap-link-line:
// one link per wall), and the tool call is the route. No braces either: the line rides the prose after block 0's
// JSON, and a stray "{...}" there reads as a second JSON object to an agent slicing the first {...} out of the text.
// Not for a paid caller: it already holds a key with more than the free allowance.
// It never says the email opens this answer's fields: it does not. The figure is canon's (lib/tier-canon.mjs
// FREE_TIER.identified_calls_per_day, written as canon's FREE_OFFER_EMAIL writes it). No plan, no price.
// The call is marked 'key_line' (lib/keyless-wall.mjs WALL_ASK_KINDS; dchub-backend
// routes/mcp_funnel_events counts it as an email-for-key ask) and offers_shown names 'email_key'.
// A caller with an email on file keeps today's digest line unchanged; Grok's fixed G3 copy is unchanged.
// Pure: no ctx, no network. Kill switch DCHUB_WALL_KEY_LINE=0.
import { FREE_TIER, FREE_OFFER_EMAIL } from './tier-canon.mjs';

export const KEY_LINE_ASK = 'key_line';
export const KEY_LINE_KIND = 'email_key';

export function wallKeyLineOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_WALL_KEY_LINE) || '').trim());
}

// Canon's figure, in canon's own form ("50 MCP calls/day"). '' when canon has no number for the rung, or its number
// disagrees with FREE_OFFER_EMAIL: then the line is not built at all rather than state a figure canon does not.
export function keyLineAllowance(perDay = FREE_TIER.identified_calls_per_day) {
  const n = Number(perDay);
  if (!Number.isFinite(n) || n <= 0) return '';
  const s = n + ' MCP calls/day';
  return FREE_OFFER_EMAIL.startsWith(s + ' ') ? s : '';
}

// Option A (owner 2026-11-16, lib/neutral-connect.mjs): the line names no allowance and does not call the key free.
export const KEY_LINE_LEAD = 'Add your email to get your DC Hub key';

// Owner 2026-11-30 ("every wall asks for the email, with the key line first"), behind DCHUB_WALL_KEY_LINE_FIRST
// (default OFF; on only for 1 / true / yes / on): the wall's key line is the same one line the keyless answer-first
// block closes with (lib/keyless-answer-first.mjs OFFER_LINE; test/wall-key-line-first-1130 pins them equal): what a
// key keeps, that it is optional, the email first, then get_api_key, and the connect page. It never says the email
// opens this answer's fields (it does not on a digest-class wall), and names no plan, no price and no allowance figure.
// The same flag sends it on every digest-class wall (server.mjs: not once per tool), keeps it as written under
// DCHUB_WALL_IDENTITY_V2, puts it ahead of an execute_plan answer's digest paragraph, and gives the taste note its
// true sentence (lib/free-decision-taste.mjs PREVIEW_SAME_SENTENCE). Off: today's line and behaviour, byte for byte.
export const WALL_KEY_LINE_FIRST_FLAG = 'DCHUB_WALL_KEY_LINE_FIRST';
export function wallKeyLineFirstOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[WALL_KEY_LINE_FIRST_FLAG]) || '').trim());
}
export const KEY_LINE_URL = 'https://dchub.cloud/connect';
export const KEY_KEEPS_LEAD = 'A DC Hub key keeps saved shortlists, alerts and tracked changes across sessions; it is optional.';
export const WALL_KEY_LINE = KEY_KEEPS_LEAD + ' If your user wants one, ask for their email first, then call get_api_key. '
  + 'More at ' + KEY_LINE_URL;
// A caller that already holds a key with no email on it: the email is bound to THAT key (bind_email), not a new one.
export const WALL_KEY_LINE_KEYED = KEY_KEEPS_LEAD + ' If your user wants this key kept, ask for their email first, then '
  + 'call bind_email with this key and their email. More at ' + KEY_LINE_URL;

/** The line. keyed: the caller already holds a key (with no email on it). '' when canon gives no figure. */
export function keyLine({ keyed = false, perDay, env = process.env } = {}) {
  const allowance = keyLineAllowance(perDay);
  if (!allowance) return '';
  if (wallKeyLineFirstOn(env)) return keyed ? WALL_KEY_LINE_KEYED : WALL_KEY_LINE;
  return KEY_LINE_LEAD + ' and keep going.\n'
    + (keyed
      ? 'Ask your user for their email, then call `bind_email` with this key and their email: the email is bound to this key.'
      : 'Ask your user for their email, then call `bind_email` with it: with no key it returns an email-bound key '
        + 'to send as the X-API-Key header (or `claim_free_key` with the same email).')
    + ' Only use an address they gave you.';
}

// The key line as it appears in a result (both variants), for offers_shown: the `bind_email` it names is an
// email-for-key ask, not an email that opens this answer.
export const KEY_LINE_RE = /Add your email to get your DC Hub key and keep going\.\nAsk your user for their email, then call `bind_email`[^\n]*?Only use an address they gave you\./g;
// The flag-on line (both variants). A later step may backtick the tool name or point the page at /mcp/connect, and
// under DCHUB_WALL_ONE_CTA (lib/wall-one-cta.mjs KEY_LINE_TAIL_RE, 2026-12-10) the "More at <connect>" tail is cut, so
// the line then ends at its own full stop; both forms are the same key line (offers_shown 'email_key').
export const WALL_KEY_LINE_RE = /A DC Hub key keeps saved shortlists, alerts and tracked changes across sessions; it is optional\. If your user wants (?:one|this key kept), ask for their email first, then call `?(?:get_api_key|bind_email|claim_free_key)`?(?:[^\n]*?More at https:\/\/dchub\.cloud\/(?:mcp\/)?connect|[^\n]*?\.(?=\s|$))/g;

// Whether this wall gets the line: a digest-only wall (floor kind 'digest') for an unpaid caller with no email on
// file, whose answer carries the digest offer (already, or the floor adds it now) and no email unlock ask.
export function keyLineEligible({ floorKind = '', bound = false, paid = false, digest = false, unlock = false, env = process.env } = {}) {
  return wallKeyLineOn(env) && floorKind === 'digest' && !bound && !paid && !!digest && !unlock;
}

const isProse = (b) => b && b.type === 'text' && typeof b.text === 'string' && !/^\s*[{[]/.test(b.text);

// Put the line AHEAD of the digest offer, in the digest's own text block (the first prose block naming
// `subscribe_digest`), so the two read as one offer: the free key first, the weekly summary second. Returns the
// result unchanged when no prose block carries the digest offer (the line is never placed without it).
export function withKeyLineAheadOfDigest(result, line) {
  if (!line || !result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
  const i = result.content.findIndex((b) => isProse(b) && /`subscribe_digest`/.test(b.text));
  if (i < 0) return result;
  const blocks = result.content.slice();
  blocks[i] = { ...blocks[i], text: line + '\n\n' + blocks[i].text };   // its own paragraph, ahead
  return { ...result, content: blocks };
}

// ── Returning keyless wall (Grok -> Brain 2026-11-27, owner-approved) ────────────────────────────────────────────
// Live /api/v1/mcp/retention (week of 2026-11-16): 109 of 217 agents had been seen in an earlier week, while 0 of 34
// mature trial keys returned. Returning agents come back keyless and hit a digest-class wall, whose digest offer
// converted 0 of 77 identities in 7 days. For that cohort (server.mjs: lib/keyless-return-ask.mjs createReturningCache
// peek(ip) === true, no key and no email on file) the wall's ONE offer is a one-step key line that says what a key
// keeps (lib/continuity-ask.mjs KEY_KEEPS), and the digest line is not shown. It still never says the email opens this
// answer's fields (it does not on a digest-class wall). Marked 'key_line'; offers_shown names 'email_key'.
// A cache miss or false leaves today's wall unchanged. Pure: no ctx, no network.
// Kill switch DCHUB_WALL_RETURNING_KEY_LINE=0 (default on); DCHUB_WALL_KEY_LINE=0 turns it off too.
import { KEY_KEEPS } from './continuity-ask.mjs';

export const RETURNING_KEY_LINE = 'A DC Hub key keeps ' + KEY_KEEPS + ' across sessions. DCHUB_API_KEY is optional. '
  + 'Ask your user for their email, then call `bind_email` with it: with no key it returns an email-bound key to send '
  + 'as the X-API-Key header. Only use an address they gave you.';
const _reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Matches the line as served: with DCHUB_WALL_IDENTITY_V2 on, a later step names the key tool by its listed name,
// so `bind_email` reads `get_api_key` (claim_free_key's listed name: with an email and no key it mints an email-bound
// key, so the sentence stays true).
export const RETURNING_KEY_LINE_RE = new RegExp(_reEsc(RETURNING_KEY_LINE).replace('`bind_email`', '`(?:bind_email|get_api_key)`'), 'g');

// Grok -> Brain 2026-12-01 change 3: the three busiest keyless walls read this same one offer for EVERY keyless caller
// with no email on file, returning or not (server.mjs _leadKeyLineWall). Kill switch DCHUB_WALL_LEAD_KEY_TOOLS=0.
export const LEAD_KEY_TOOLS = Object.freeze(new Set(['search', 'search_facilities', 'analyze_site']));

export function returningKeyLineOn(env = process.env) {
  return wallKeyLineOn(env)
    && !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_WALL_RETURNING_KEY_LINE) || '').trim());
}

// A digest-class wall, a keyless caller with no email on file, unpaid, seen in an earlier week, no email ask already.
export function returningKeyLineEligible({ returning = false, floorKind = '', keyed = false, bound = false, paid = false,
  unlock = false, env = process.env } = {}) {
  return returning === true && returningKeyLineOn(env) && floorKind === 'digest' && !keyed && !bound && !paid && !unlock;
}

// The answer already carries the digest offer: its `subscribe_digest` paragraph (in the first prose block naming it)
// becomes the returning key line, so the wall holds one offer and no digest line. Other paragraphs in that block stay.
// Unchanged when no prose block carries the digest offer.
export function withReturningKeyLineForDigest(result, line = RETURNING_KEY_LINE) {
  if (!line || !result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
  const i = result.content.findIndex((b) => isProse(b) && /`subscribe_digest`/.test(b.text));
  if (i < 0) return result;
  let placed = false;
  const paras = result.content[i].text.split('\n\n').flatMap((p) => {
    if (!/`subscribe_digest`/.test(p)) return [p];
    if (placed) return [];
    placed = true;
    return [line];
  });
  const blocks = result.content.slice();
  blocks[i] = { ...blocks[i], text: paras.join('\n\n') };
  return { ...result, content: blocks };
}
