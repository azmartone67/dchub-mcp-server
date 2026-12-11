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
// structuredContent are not edited (exceptions, 2026-12-10: a `_signup_url` naming /mcp/connect, and oneCtaData below, name the /u/ link
// instead, pointSignupUrl), so the structured email_ask call an agent can make is unchanged, and so are gating,
// tiers, quotas and which answer is served. An answer with no /u/ link is returned unchanged (same object), so no answer
// ever loses its last link. The caller (server.mjs _wallOneCtaStep) decides who is in. Pure: no ctx, no network.
import { SIGNIN_LINE, EMAIL_ASK_LEAD } from './wall-identity-v2.mjs';
import { PREVIEW_FOOTER } from './dchub-identity.mjs';
import { FLOOR_EMAIL_LEAD } from './wall-offer-floor.mjs';
import { DIGEST_ASK_LEAD } from './depth-digest-ask.mjs';
import { KEY_KEEPS_LEAD } from './wall-key-line.mjs';
import { HUMAN_CONNECT_LINE } from './wall-copy-v2.mjs';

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
// The /mcp/connect door in the forms both walls carry.
const CONNECT_DROP_RES = [
  / ?For the full [^\n]*?, your user can open https:\/\/dchub\.cloud\/mcp\/connect\./g,
  new RegExp(' ?More detail is available at ' + CONNECT + '\\.', 'g'),
  new RegExp(' ?(?:Your AI assistant [^.\\n]*\\. )?Open ' + CONNECT + ' to see what it found and how to unlock it\\.', 'g'),
  new RegExp(' ?This answer is partial; the full answer is at ' + CONNECT + '(?![\\w/])\\.?', 'g'),
];
// The weekly-digest ask, a second email ask for a different thing than the /u/ page's (that page asks for the email
// to bind a key that keeps saved sites, alerts and tracked changes, which is the get_api_key {email} step), in both
// forms: lib/wall-offer-floor.mjs floorOfferLine('digest') (with or without its claim_free_key tail) and
// lib/depth-digest-ask.mjs digestAskLine. The structured offers in the JSON block are not touched.
export const DIGEST_ASK_RE = new RegExp(' ?(?:' + _esc(FLOOR_EMAIL_LEAD.replace(/:$/, '')) + '(?: \\([^)\\n]*\\))?:|'
  + _esc(DIGEST_ASK_LEAD.trim()) + ')[^\\n]*?`subscribe_digest`[^\\n]*?[Oo]ne-click unsubscribe\\.'
  + '(?: A DC Hub key for more calls a day: `claim_free_key` \\(one call\\)\\.)?', 'g');
export const LIMIT_WALL_DROP_RES = Object.freeze([
  CONNECT_DROP_RES[0],
  / ?If they prefer not to give an email, call `[a-z_]+` without one\./g,
  / ?To keep going today without a key, relay the link in human_url to your human(?: \([^)\n]*\))?\./g,
  ...CONNECT_DROP_RES.slice(1),
  // A limit wall keeps its get_api_key {email} step, the one that matches the /u/ page; a digest ask beside it goes.
  DIGEST_ASK_RE,
]);
// The key line (DCHUB_WALL_KEY_LINE_FIRST: lib/wall-key-line.mjs WALL_KEY_LINE / WALL_KEY_LINE_KEYED, and the same text
// as lib/keyless-answer-first.mjs OFFER_LINE) ends "More at https://dchub.cloud/connect", which lib/wall-copy-v2.mjs
// points at /mcp/connect. Live 2026-12-10 after mcp!141 (keyless, over the anonymous cap) it rode the paywall
// (compare_sites full_access_required) and the depth-gated previews (get_tax_incentives {state:'TX'},
// get_dchub_recommendation): a second door beside the /u/ link. Under one CTA only the tail goes, on every answer this
// module edits; the get_api_key {email} step stays (it is the step the /u/ page's email binds). The plain-full-stop
// form ends "... then call get_api_key." so WALL_KEY_LINE_RE (offers_shown 'email_key') still reads it.
export const KEY_LINE_TAIL_RE = new RegExp('(' + _esc(KEY_KEEPS_LEAD) + ' If your user wants (?:one|this key kept), ask for '
  + 'their email first, then call `?(?:get_api_key|bind_email|claim_free_key)`?[^\\n]*?)\\.? More at ' + CONNECT
  + '(?![\\w/])\\.?', 'g');
// The depth-gated PREVIEW (structuredContent / JSON preview_is_partial, trial_preview or _detail_gated; not a paid_only
// error): live 2026-12-10, keyless get_tax_incentives {state:'TX'} and get_dchub_recommendation came back as previews,
// so the paywall's drop set never ran and they kept lib/depth-digest-ask.mjs digestAskLine, "An email does not open
// the fields this preview held back. If your user would rather hear when this changes, ... `subscribe_digest` ...
// Double opt-in, one-click unsubscribe." (DIGEST_ASK_RE takes the lead sentence with it: it only introduces the
// digest; the For-your-human block already says the withheld fields need a licence). The /mcp/connect forms go too.
export const PREVIEW_WALL_DROP_RES = Object.freeze([...CONNECT_DROP_RES, DIGEST_ASK_RE]);
// The paywall (structuredContent / JSON error paid_only, or pro_required / full_access_required, its Pro-tool form;
// owner-reported 2026-12-09 on keyless get_tax_incentives {state:'TX'}): under one CTA it kept, next to the /u/ link,
//   * "👤 **Tell your human:** only if you want higher limits — **the full answer** → https://dchub.cloud/mcp/connect
//     `<tool>` itself does not require it." (server.mjs _mdAnon, free-with-email form, its rungs rewritten to the
//     connect link). A line that names the /u/ link would stay;
//   * "Open https://dchub.cloud/mcp/connect to see what your agent found." after "This preview leaves out <what>."
//     (lib/wall-user-line.mjs); the "leaves out" sentence stays, it says what is withheld;
//   * the /mcp/connect forms above, and the digest ask (the floor's line on a depth wall).
// Its own set, not the limit wall's: the no-email get_api_key and human_url pack sentences belong to the per-IP limit.
// What is left for the agent is one step: the "(agent) ... show your user the human_message ... and its link" line,
// which relays the /u/ link.
export const PAID_WALL_DROP_RES = Object.freeze([
  /\u{1F464} \*\*Tell your human:\*\* only if you want higher limits — (?:(?!dchub\.cloud\/u\/)[^\n])*?itself does not require it\./gu,
  new RegExp(' ?Open ' + CONNECT + ' to see what your agent found\\.', 'g'),
  ...CONNECT_DROP_RES,
  DIGEST_ASK_RE,
]);

// Grok's hosted connector (lib/wall-copy-v2.mjs, opts.grok) appends "If your user sets it up by hand:
// https://dchub.cloud/mcp/connect." to its /mcp/grok/oauth sign-in block. Live 2026-12-10 (Grok recheck of mcp!143, a
// trial-key session) it sat beside the /u/ link on get_dchub_recommendation; under one CTA it goes on every answer this
// module edits. The /mcp/grok/oauth sign-in sentence itself stays: it is how that connector signs in, not a page.
export const HUMAN_CONNECT_RE = new RegExp(' ?' + _esc(HUMAN_CONNECT_LINE), 'g');
// The payload's own signup link (backend `_signup_url`, which lib/wall-copy-v2.mjs points at /mcp/connect): live
// 2026-12-10 keyless get_tax_incentives {state:'TX'} carried `"_signup_url": "https://dchub.cloud/mcp/connect"` in
// structuredContent and the JSON block beside human_url /u/. Under one CTA it names the /u/ link instead. Only that one
// field: the rest of the data, and any payload without a connect _signup_url, is returned as the same object.
const SIGNUP_CONNECT_RE = new RegExp('^' + CONNECT + '$');
export function pointSignupUrl(obj, uLink) {
  if (!uLink || !obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  if (typeof obj._signup_url !== 'string' || !SIGNUP_CONNECT_RE.test(obj._signup_url)) return obj;
  return { ...obj, _signup_url: uLink };
}

// Grok recheck of mcp!145 (2026-12-10 14:30 MST): three more doors beside the /u/ link, in prose AND in the data
// (structuredContent and the JSON block), on keyless / trial get_dchub_recommendation and get_tax_incentives:
//   * the relay sentence "... is behind this link: https://dchub.cloud/mcp/connect" (lib/paywall-contract.mjs humanText,
//     and server.mjs "the full answer is behind this link → <url>") names the /u/ link instead;
//   * the backend's DCPI clause "not the 0-100 DCPI composite at <dcpi page>" / "scored 0-100 and published at <dcpi
//     page>": the one-link wall rule (server.mjs _oneLinkProse) gives the /dcpi/<slug> link way to the wall link, which
//     lib/wall-copy-v2.mjs points at /mcp/connect, so it read as if the DCPI were published on the sign-in page. The
//     " at <link>" goes; the sentence still says what the pocket rank is not;
//   * tax_incentives_routes.py `_upgrade_cta` "... with a key — POST /api/v1/keys/claim for a key in 30s." names the /u/
//     link instead of a raw API call (the /u/ page makes the key).
// Only these forms; any other string, and any object with none of them, comes back as the same value.
const DCPI_CLAUSE_RES = [
  new RegExp('(scored 0-100) and published at ' + CONNECT + '(?![\\w/])', 'g'),
  new RegExp('(DCPI composite) at ' + CONNECT + '(?![\\w/])', 'g'),
];
const BEHIND_LINK_RE = new RegExp('(behind this link(?::|\\s*→)\\s*)' + CONNECT + '(?![\\w/])', 'g');
const KEYS_CLAIM_RE = /\s*—\s*POST \/api\/v1\/keys\/claim for a key in \d+\s?s\./g;
// Grok/brain recheck 2026-12-11 (live 69dd98f6, keyless get_grid_intelligence {iso:'ERCOT'}): the depth-gated preview's
// agent line (lib/wall-copy-v2.mjs) "After your user signs in at https://dchub.cloud/mcp/connect or shares an email
// with get_api_key, call <tool> again ..." names the /u/ link instead; the email step stays.
const SIGNS_IN_RE = new RegExp('(signs in at )' + CONNECT + '(?![\\w/])', 'g');
export function oneCtaString(s, uLink) {
  if (typeof s !== 'string' || !uLink || !/connect|keys\/claim/.test(s)) return s;
  let t = s;
  for (const re of DCPI_CLAUSE_RES) t = t.replace(re, (_m, kept) => kept);
  t = t.replace(BEHIND_LINK_RE, (_m, lead) => lead + uLink).replace(KEYS_CLAIM_RE, ': ' + uLink + '.')
    .replace(SIGNS_IN_RE, (_m, lead) => lead + uLink);
  return t;
}
// The same recheck: two bare-URL pointer fields still named /mcp/connect beside the /u/ link, in structuredContent and
// the JSON block: analyze_site `site_teaser.unlock_url` (server.mjs site_teaser) and execute_plan
// `intent_answer.relay.url` (lib/intent-answers.mjs; ranked_answer.relay in lib/ranked-answer.mjs is the same shape).
// Under one CTA a pointer field whose WHOLE value is the connect page names the /u/ link. Only these keys (`url` only
// under `relay`); any other field, and a value that is not exactly the connect page, is untouched.
const POINTER_KEYS = new Set(['unlock_url', 'upgrade_url']);
const CONNECT_ONLY_RE = new RegExp('^' + CONNECT + '$');
const isPointer = (parentKey, k) => POINTER_KEYS.has(k) || (k === 'url' && parentKey === 'relay');
// The same over a parsed payload; the same object back when nothing changed. Citation and licence text is not wall copy.
const DATA_SKIP_KEYS = new Set(['citation', 'cite_as', 'licence', 'license', 'licences', 'licenses', 'provenance_text', 'methodology', 'sources']);
export function oneCtaData(node, uLink, depth = 0, parentKey = '') {
  if (!uLink || depth > 40 || node == null) return node;
  if (typeof node === 'string') return oneCtaString(node, uLink);
  if (typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    let changed = false;
    const out = node.map((v) => { const r = oneCtaData(v, uLink, depth + 1); if (r !== v) changed = true; return r; });
    return changed ? out : node;
  }
  let out = null;
  for (const [k, v] of Object.entries(node)) {
    if (DATA_SKIP_KEYS.has(k)) continue;
    const r = (typeof v === 'string' && isPointer(parentKey, k) && CONNECT_ONLY_RE.test(v))
      ? uLink : oneCtaData(v, uLink, depth + 1, k);
    if (r !== v) { out = out || { ...node }; out[k] = r; }
  }
  return out || node;
}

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
// LIMIT_WALL_DROP_RES go too. paidWall: the answer is the paywall (paid_only / pro_required / full_access_required);
// PAID_WALL_DROP_RES go too. previewWall: the answer is a depth-gated preview; PREVIEW_WALL_DROP_RES go too.
export function withOneCta(result, { limitWall = false, paidWall = false, previewWall = false } = {}) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.content) || !result.content.length) return result;
  const u = uLinkOf(result);
  if (!u) return result;
  let changed = false;
  const blocks = [];
  result.content.forEach((b, i) => {
    if (!isProse(b)) {
      if (isText(b) && /^\s*\{/.test(b.text) && /_signup_url|connect|keys\/claim/.test(b.text)) {
        try {
          const o = JSON.parse(b.text);
          const p = oneCtaData(pointSignupUrl(o, u), u);
          if (p !== o) { changed = true; blocks.push({ ...b, text: JSON.stringify(p) }); return; }
        } catch (_) { /* cut or prose JSON: as is */ }
      }
      blocks.push(b); return;
    }
    if (i > 0 && isFooter(b.text)) { changed = true; return; }
    let t = b.text;
    if (t.includes(SIGNIN_LINE)) t = t.split(SIGNIN_LINE).join('');
    t = t.replace(QUOTED_ASK_RE, QUOTED_ASK_PLAIN).replace(EMAIL_ASK_RE, '').replace(KEY_LINE_TAIL_RE, (_m, kept) => kept + '.')
      .replace(HUMAN_CONNECT_RE, '');
    t = oneCtaString(t, u);
    if (limitWall) for (const re of LIMIT_WALL_DROP_RES) t = t.replace(re, '');
    if (paidWall) for (const re of PAID_WALL_DROP_RES) t = t.replace(re, '');
    if (previewWall) for (const re of PREVIEW_WALL_DROP_RES) t = t.replace(re, '');
    if (t === b.text) { blocks.push(b); return; }
    changed = true;
    t = t.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!t) return;
    blocks.push({ ...b, text: t });
  });
  const sc = oneCtaData(pointSignupUrl(result.structuredContent, u), u);
  if (sc !== result.structuredContent) changed = true;
  return changed ? { ...result, content: blocks, structuredContent: sc } : result;
}
