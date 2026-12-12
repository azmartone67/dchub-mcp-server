// lib/wall-one-offer.mjs — one offer per wall, matched to the wall's kind (Grok upgrade-ladder spec, item 5; owner
// approved as a draft 2026-12-10).
//
// WHY. Live keyless /mcp, 2026-12-11 (QA-marked): a walled answer stacks three to six offers beside its /u/ link, in
// structuredContent, the JSON block and the prose: the get_api_key email ask (email_ask, and the key line "A DC Hub key
// keeps ... then call get_api_key"), the licence block (licence.licence_url), both credit packs (pack_offers, each a
// /go/c checkout, and the pack line "your human can ... one payment ..."), and on a Pro-only wall a key_unlock pointer
// at another tool. Each offer is true for some wall, but only one of them opens THIS wall:
//   * an email wall (an email opens the withheld fields, e.g. analyze_site unlock_kind email): the email ask;
//   * a depth wall (withheld fields on a tool that is not Pro-only; an email does not open them): the licence step;
//   * a Pro-only wall (paid_only / pro_required / full_access_required, or a Pro-only tool): full access.
//
// WHAT (behind DCHUB_WALL_ONE_OFFER, default OFF; on only for 1 / true / yes / on): the caller (server.mjs
// _wallOneOfferStep) classifies the wall and this file keeps only the offer that matches it:
//   kind 'email'   keeps email_ask (and the key line); drops licence and pack_offers, and the pack line;
//   kind 'depth'   keeps licence, and the pack line when it names the wall's /u/ page (that page sells the licence
//                  step: item 6, "$5 or $10, no account"); drops email_ask, key_unlock and the pack_offers checkout links,
//                  and the email ask sentence and the key line from the prose;
//   kind 'pro'     keeps licence (its licence_url is the full-access step); drops what 'depth' drops and the pack line
//                  (a pack does not open a Pro-only tool).
// Every kind adds structuredContent.wall_offer = { wall: <kind>, offer: <offer kind> } (the JSON block mirrors it),
// so an agent and the wall row read the one offer. The /u/ link, the "For your human" relay block, human_message,
// next_ask / next_call, citations and the data are never edited. COPY ONLY: gating, tiers, quotas, allowances and
// which answer is served are unchanged. The per-IP limit walls (capacity) are not classified here: the caller skips
// them. Pure: no ctx, no network.
import { EMAIL_ASK_RE, QUOTED_ASK_RE, QUOTED_ASK_PLAIN } from './wall-one-cta.mjs';
import { WALL_KEY_LINE_RE } from './wall-key-line.mjs';
import { AGENT_LINE_PREFIX } from './packs-b.mjs';
import { EMAIL_LAST_RE } from './wall-key-inline.mjs';

export const WALL_ONE_OFFER_FLAG = 'DCHUB_WALL_ONE_OFFER';
export function wallOneOfferOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[WALL_ONE_OFFER_FLAG]) || '').trim());
}

export const WALL_EMAIL = 'email';
export const WALL_DEPTH = 'depth';
export const WALL_PRO = 'pro';
export const WALL_KINDS = Object.freeze([WALL_EMAIL, WALL_DEPTH, WALL_PRO]);
export const OFFER_OF_WALL = Object.freeze({ [WALL_EMAIL]: 'email_unlock', [WALL_DEPTH]: 'licence', [WALL_PRO]: 'full_access' });

// Which structured fields carry which offer kind.
export const OFFER_FIELDS = Object.freeze({
  email_unlock: Object.freeze(['email_ask', 'key_unlock']),
  licence: Object.freeze(['licence']),
  credit_pack: Object.freeze(['pack_offers']),
});
// The fields each wall kind drops (everything that is not its own offer).
const DROP = Object.freeze({
  [WALL_EMAIL]: Object.freeze([...OFFER_FIELDS.licence, ...OFFER_FIELDS.credit_pack]),
  [WALL_DEPTH]: Object.freeze([...OFFER_FIELDS.email_unlock, ...OFFER_FIELDS.credit_pack]),
  [WALL_PRO]: Object.freeze([...OFFER_FIELDS.email_unlock, ...OFFER_FIELDS.credit_pack]),
});

// The pack line (lib/packs-b.mjs agentLine / priceLine), its own prose block.
export const PACK_LINE_RE = /^\s*your human can (?:get more|open this) with one payment(?: of [^,\n]*)?, no account: \S+\s*$/;
const PACK_LINE_U_RE = /no account: https:\/\/dchub\.cloud\/(?:u|upgrade\/h)\/[A-Za-z0-9._~-]+\s*$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (b) => b && b.type === 'text' && typeof b.text === 'string';
const isJsonObjText = (b) => isText(b) && /^\s*\{/.test(b.text);

/** The offer kinds a result carries, read off its structured fields and its prose. */
export function offerKindsOf(result) {
  const kinds = new Set();
  const sc = isObj(result && result.structuredContent) ? result.structuredContent : {};
  const objs = [sc];
  for (const b of Array.isArray(result && result.content) ? result.content : []) {
    if (isJsonObjText(b)) { try { const o = JSON.parse(b.text); if (isObj(o)) objs.push(o); } catch (_) { /* cut JSON */ } }
  }
  for (const o of objs) {
    for (const [kind, fields] of Object.entries(OFFER_FIELDS)) {
      if (fields.some((f) => o[f] !== undefined && o[f] !== null)) kinds.add(kind);
    }
  }
  for (const b of Array.isArray(result && result.content) ? result.content : []) {
    if (!isText(b) || isJsonObjText(b)) continue;
    // The pack line names the wall's own /u/ page, where the licence step is bought (item 6): it is the licence offer
    // in agent words. A pack line naming any other link is a separate checkout.
    if (PACK_LINE_RE.test(b.text) || b.text.includes(AGENT_LINE_PREFIX)) kinds.add(PACK_LINE_U_RE.test(b.text) ? 'licence' : 'credit_pack');
    EMAIL_ASK_RE.lastIndex = 0; WALL_KEY_LINE_RE.lastIndex = 0;
    if (EMAIL_ASK_RE.test(b.text) || WALL_KEY_LINE_RE.test(b.text)) kinds.add('email_unlock');
    EMAIL_ASK_RE.lastIndex = 0; WALL_KEY_LINE_RE.lastIndex = 0;
  }
  return kinds;
}

// A JSON block that mirrors the wall envelope (it names the human_url or an offer) gets the same edit; any other
// JSON block (an execute_plan step body, a data payload) is left as it is.
const isEnvelope = (o) => isObj(o) && (typeof o.human_url === 'string'
  || Object.values(OFFER_FIELDS).some((fs) => fs.some((f) => o[f] !== undefined)));
function dropFields(o, fields, wall) {
  if (!isObj(o)) return o;
  const out = {};
  for (const [k, v] of Object.entries(o)) if (!fields.includes(k)) out[k] = v;
  out.wall_offer = { wall, offer: OFFER_OF_WALL[wall] };
  return out;
}

function prose(text, wall) {
  // The pack line: on a depth wall it is the licence step's agent line ("$5 or $10, no account" to the /u/ page), and stays
  // when it names that page; an email wall (the email opens it) and a Pro-only wall (a pack does not open it) drop it.
  if (PACK_LINE_RE.test(text)) return wall === WALL_DEPTH && PACK_LINE_U_RE.test(text) ? text : '';
  if (wall === WALL_EMAIL) return text;
  let t = text.replace(QUOTED_ASK_RE, QUOTED_ASK_PLAIN).replace(EMAIL_ASK_RE, '').replace(WALL_KEY_LINE_RE, '')
    .replace(EMAIL_LAST_RE, '');   // an inline wall key's "add an email" line: a second offer on this wall
  if (t === text) return text;
  return t.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The result carrying only the offer that matches `wall` ('email' | 'depth' | 'pro'); unchanged for any other wall. */
export function withOneOffer(result, wall) {
  try {
    if (!WALL_KINDS.includes(wall) || !result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
    const drop = DROP[wall];
    const content = [];
    for (const b of result.content) {
      if (!isText(b)) { content.push(b); continue; }
      if (isJsonObjText(b)) {
        try {
          const o = JSON.parse(b.text);
          if (isEnvelope(o)) { content.push({ ...b, text: JSON.stringify(dropFields(o, drop, wall)) }); continue; }
        } catch (_) { /* cut JSON: as is */ }
        content.push(b); continue;
      }
      const t = prose(b.text, wall);
      if (!t) continue;
      content.push(t === b.text ? b : { ...b, text: t });
    }
    const sc = isObj(result.structuredContent) ? dropFields(result.structuredContent, drop, wall) : result.structuredContent;
    return { ...result, content, ...(sc !== undefined ? { structuredContent: sc } : {}) };
  } catch (_) { return result; }
}
