// lib/wall-one-cta.mjs — a keyless wall sends the person to ONE place: its /u/ link (Grok QA 2026-12-04, P3; owner
// 2026-12-07: build now, hold until the Dec 11-12 wall readings are taken).
//
// WHY. Live 2026-12-07, a keyless analyze_site answer on /mcp carried four calls to action: the /u/ link (the value-first
// lead, the unlock line and the "For your human" block all name it), "Reconnect with https://dchub.cloud/mcp/oauth ...
// If your user sets it up by hand: https://dchub.cloud/mcp/connect", "Share an email with get_api_key to keep this
// answer ...", and the identity footer pointing at /mcp/connect. The /u/ page itself asks for the email and offers the
// sign-in, so the other three only split the agent's one relay.
//
// WHAT (behind DCHUB_WALL_ONE_CTA, default OFF; on only for 1 / true / yes / on): on a keyless answer whose prose names a
// https://dchub.cloud/u/<id> link, the prose loses the sign-in line (lib/wall-identity-v2.mjs SIGNIN_LINE), the email
// ask sentence (EMAIL_ASK_LEAD, every market form) and the identity footer (lib/dchub-identity.mjs PREVIEW_FOOTER, as
// built or after the v2 connect rewrite). Every line that names the /u/ link stays. COPY ONLY: the JSON block and
// structuredContent are not edited, so the structured email_ask call an agent can make is unchanged, and so are gating,
// tiers, quotas and which answer is served. An answer with no /u/ link is returned unchanged (same object), so no answer
// ever loses its last link. The caller (server.mjs _wallOneCtaStep) decides who is in. Pure: no ctx, no network.
import { SIGNIN_LINE, EMAIL_ASK_LEAD } from './wall-identity-v2.mjs';
import { PREVIEW_FOOTER } from './dchub-identity.mjs';

export const WALL_ONE_CTA_FLAG = 'DCHUB_WALL_ONE_CTA';
export function wallOneCtaOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[WALL_ONE_CTA_FLAG]) || '').trim());
}

export const U_LINK_RE = /https:\/\/dchub\.cloud\/u\/[A-Za-z0-9_-]+/;

const _esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The email ask in every form emailAskLine builds (with or without a market), with one leading space.
export const EMAIL_ASK_RE = new RegExp(' ?' + _esc(EMAIL_ASK_LEAD) + '[^.\\n"\\\\]*\\.', 'g');

// The same sentence as the quoted question of the agent's one-call line (lib/daily-habit.mjs dailyClaimAgentText, after
// lib/wall-identity-v2.mjs withEmailAsk swapped in EMAIL_ASK_LEAD): `Ask your human: "<sentence>" Then make ONE call, ...`.
// Stripping only the sentence left `Ask your human: "" Then make ONE call` (live, keyless anon_hard_wall analyze_site,
// 2026-12-09). The quoted form is rewritten to the plain ask FIRST, the way lib/email-nudge-once.mjs QUOTED_NUDGE_RE does;
// an ask some earlier step already emptied reads the same plain form.
export const QUOTED_ASK_RE = new RegExp('Ask your human: "(?:' + _esc(EMAIL_ASK_LEAD) + '[^.\\n"\\\\]*\\.)?"\\s*Then make', 'g');
export const QUOTED_ASK_PLAIN = 'Ask your human for their email, then make';

// anon_hard_wall (Grok QA P3 recheck 2026-12-09): the per-IP limit wall's prose carries more doors than the generic
// wall. Under one CTA it keeps the /u/ link (the value-first lead and the "For your human" block) and ONE agent step
// (the email-bound get_api_key call); these go:
//   * the person's line "For the full <what>, your user can open https://dchub.cloud/mcp/connect." (lib/wall-user-line.mjs
//     userLineText, its link rewritten to /mcp/connect by lib/wall-copy-v2.mjs);
//   * the no-email alternative "If they prefer not to give an email, call `get_api_key` without one." (server.mjs
//     _SESSIONLESS_CAP_TAIL);
//   * "To keep going today without a key, relay the link in human_url to your human (...)." (the hard wall's pack line;
//     the "(agent) ... show your user the human_message ... and its link" line already says to relay the /u/ link).
// The soft cap (_upgrade.tier anon_daily_cap, the same limit wall below the hard one; 2026-12-09) also carries the
// /mcp/connect door in these forms, which go too:
//   * "More detail is available at https://dchub.cloud/mcp/connect." (lib/neutral-connect.mjs NEUTRAL_CONNECT_LINE,
//     its link rewritten to /mcp/connect by lib/wall-copy-v2.mjs);
//   * "[<lead>.] Open https://dchub.cloud/mcp/connect to see what it found and how to unlock it." (the relay line,
//     server.mjs _relayLead, its link rewritten the same way);
//   * "This answer is partial; the full answer is at https://dchub.cloud/mcp/connect" (lib/lean-response.mjs humanLine
//     with human_url on /mcp/connect). The same line naming the /u/ link stays.
// Either spelling, with or without the click tag (lib/wall-connect-tag.mjs ?via=mcp-wall&wall=connect).
const CONNECT = '(?:https:\\/\\/)?dchub\\.cloud\\/(?:mcp\\/)?connect(?:\\?[A-Za-z0-9_=&-]*)?';
export const LIMIT_WALL_DROP_RES = Object.freeze([
  / ?For the full [^\n]*?, your user can open https:\/\/dchub\.cloud\/mcp\/connect\./g,
  / ?If they prefer not to give an email, call `[a-z_]+` without one\./g,
  / ?To keep going today without a key, relay the link in human_url to your human(?: \([^)\n]*\))?\./g,
  new RegExp(' ?More detail is available at ' + CONNECT + '\\.', 'g'),
  new RegExp(' ?(?:Your AI assistant [^.\\n]*\\. )?Open ' + CONNECT + ' to see what it found and how to unlock it\\.', 'g'),
  new RegExp(' ?This answer is partial; the full answer is at ' + CONNECT + '(?![\\w/])\\.?', 'g'),
]);

const isText = (b) => b && b.type === 'text' && typeof b.text === 'string';
// Prose only: a JSON block (the answer's data) is never edited.
const isProse = (b) => isText(b) && !/^\s*[{[]/.test(b.text);
const FOOTER_HEAD = PREVIEW_FOOTER.split(' — ')[0] + ' — ';
const isFooter = (t) => t.trim() === PREVIEW_FOOTER || t.trim().startsWith(FOOTER_HEAD);

// The /u/ link the answer's prose names, or ''.
export function uLinkOf(result) {
  if (!result || !Array.isArray(result.content)) return '';
  for (const b of result.content) {
    if (!isProse(b)) continue;
    const m = b.text.match(U_LINK_RE);
    if (m) return m[0];
  }
  return '';
}

// limitWall: the answer is the anonymous per-IP limit wall (anon_hard_wall, or the anon_daily_cap soft cap);
// LIMIT_WALL_DROP_RES go too.
export function withOneCta(result, { limitWall = false } = {}) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.content) || !result.content.length) return result;
  if (!uLinkOf(result)) return result;
  let changed = false;
  const blocks = [];
  result.content.forEach((b, i) => {
    if (!isProse(b)) { blocks.push(b); return; }
    if (i > 0 && isFooter(b.text)) { changed = true; return; }
    let t = b.text;
    if (t.includes(SIGNIN_LINE)) t = t.split(SIGNIN_LINE).join('');
    t = t.replace(QUOTED_ASK_RE, QUOTED_ASK_PLAIN).replace(EMAIL_ASK_RE, '');
    if (limitWall) for (const re of LIMIT_WALL_DROP_RES) t = t.replace(re, '');
    if (t === b.text) { blocks.push(b); return; }
    changed = true;
    t = t.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!t) return;
    blocks.push({ ...b, text: t });
  });
  return changed ? { ...result, content: blocks } : result;
}
