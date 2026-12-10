// lib/packs-b.mjs: small-dollar packs, part B (Grok paste 2026-12-05; owner decisions 2026-12-05).
//
// WHAT. Two one-time packs, sold to the human behind a walled agent, keyless callers included:
//   pack_500  $5  = 500 credits    (Stripe Payment Link 00w14ocVk7ZzbSR0PEaZi0s: PACK500_LINK_ID below)
//   metered   $10 = 1,000 credits  (the existing link 9B69AU08y2FfbSR55UaZi0i, /go/c plan 'metered', unchanged)
// Each pack opens withheld fields on NON-Pro tools (the depth-tease and free-preview-only tools, through the
// credit cascade's _packDepthTool), plus calls. Pro-only and Land & Power tools stay out.
//
// The wall carries structuredContent.pack_offers: one entry per pack, each with its own signed /go/c url, and ONE
// agent line pointing at the wall's human relay page (/u/<code> or /upgrade/h/...), which dchub-backend renders with
// both cards. Agent-facing text and the structured entries name no price, credit count, plan name, tool count and
// never say "free" (owner rule; human pages may state prices).
//
// Flag DCHUB_PACKS_B (1 / true / yes / on), default OFF: off, nothing here runs and every answer is byte-identical.
//
// Pure apart from the env read; server.mjs builds the urls and posts the funnel events.

import { PACK_PRICE, SMALL_PACK_PRICE } from './canon.mjs';

export const PACKS_B_FLAG = 'DCHUB_PACKS_B';
export function packsBOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[PACKS_B_FLAG]) || '').trim());
}

// buy.stripe.com/<id> of the $5 = 500-credit link (owner, 2026-12-06: plink_1Uja6tJ9ey2ATcQlt5rTRoHy, $0.01 x fixed
// Qty 500, one-time). Empty would leave the $5 pack out everywhere.
export const PACK500_LINK_ID = '00w14ocVk7ZzbSR0PEaZi0s';
// Test seam: lets a test stand in a link id without editing the constant. Not read from env (a prod variable that
// can point checkout at an arbitrary link is the kind of thing this file must not grow).
let _pack500Override = null;
export function _setPack500LinkIdForTest(id) { _pack500Override = (id === null || id === undefined) ? null : String(id); }
export function pack500LinkId() {
  const id = _pack500Override !== null ? _pack500Override : PACK500_LINK_ID;
  return /^[A-Za-z0-9]{8,64}$/.test(String(id || '')) ? String(id) : '';
}
export function pack500Url() {
  const id = pack500LinkId();
  return id ? 'https://buy.stripe.com/' + id : '';
}

export const PLAN_PACK_500 = 'pack_500';
export const PLAN_PACK_10 = 'metered';
// The machine names agents see in pack_offers (never a price or credit count).
export const OFFER_PACK_500 = 'pack_500';
export const OFFER_PACK_10 = 'pack_10';

// The agent line, word for word (Grok paste B, "agent text rules").
export const AGENT_LINE_PREFIX = 'your human can get more with one payment, no account: ';
export function agentLine(humanUrl) {
  const u = String(humanUrl || '');
  return /^https:\/\/dchub\.cloud\/(u|upgrade\/h|h)\/[A-Za-z0-9._~%|?&=-]+$/.test(u) ? AGENT_LINE_PREFIX + u : '';
}

// C0 P1 (Grok ladder paste 2026-12-09; owner in chat 12-10: "Yes, merge + flip").
// Flag DCHUB_PACK_PRICE_LINE (1 / true / yes / on), default OFF; it needs DCHUB_PACKS_B on too. On, the agent line
// names the two prices and nothing else priced: no credit count, plan name, "free" or tool count. Off, AGENT_LINE_PREFIX
// above is sent byte for byte.
export const PRICE_LINE_FLAG = 'DCHUB_PACK_PRICE_LINE';
export function priceLineOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[PRICE_LINE_FLAG]) || '').trim());
}
// The two prices come from lib/canon.mjs (snapshot of GET /api/v1/tiers credit_pack_small + credit_pack): no price is
// typed here (test/canon-pack-price, copy-plan-name-and-price-ratchet). Either one missing -> '' and the plain line.
export function pricePhrase(small = SMALL_PACK_PRICE, big = PACK_PRICE) {
  const ok = (p) => /^\$\d{1,3}$/.test(String(p || ''));
  return ok(small) && ok(big) && small !== big ? `${small} or ${big}` : '';
}
export function priceLinePrefix(phrase = pricePhrase()) {
  return phrase ? `your human can open this with one payment of ${phrase}, no account: ` : '';
}
export function priceLine(humanUrl, phrase = pricePhrase()) {
  const plain = agentLine(humanUrl);
  const pre = priceLinePrefix(phrase);
  if (!plain) return '';
  return pre ? pre + plain.slice(AGENT_LINE_PREFIX.length) : plain;
}
// The price line is clean when, with its one allowed price phrase taken out, nothing banned is left.
export const priceLineClean = (s, phrase = pricePhrase()) => typeof s === 'string' && !!phrase
  && s.split(phrase).length === 2 && packsBTextClean(s.replace(phrase, ''));

// What the agent may never read in this feature's text (price, credit count, plan names, "free").
export const PACKS_B_TEXT_BANNED = /\$|\d[\d,]*\s*credits?\b|\bcredits?\b|\b(?:developer|pro|starter|enterprise|founding|metered)\b|\bfree\b|\bplans?\b|\btools?\b\s*\d|\d+\s*tools?\b/i;
export const packsBTextClean = (s) => typeof s === 'string' && !PACKS_B_TEXT_BANNED.test(s);

// pack_offers: [{pack, url}] in price order, only packs with a url. `urls` = { pack_500, pack_10 }.
export function packOffers(urls = {}) {
  const out = [];
  if (urls[OFFER_PACK_500]) out.push({ pack: OFFER_PACK_500, url: String(urls[OFFER_PACK_500]) });
  if (urls[OFFER_PACK_10]) out.push({ pack: OFFER_PACK_10, url: String(urls[OFFER_PACK_10]) });
  return out;
}
// The /go/c plan each offer checks out on, for the funnel event's plan field.
export const PLAN_OF_OFFER = Object.freeze({ [OFFER_PACK_500]: PLAN_PACK_500, [OFFER_PACK_10]: PLAN_PACK_10 });

// The result with the agent line after content[0] and structuredContent.pack_offers. Unchanged when there is no
// offer, or the answer already carries pack_offers.
export function withPackOffers(result, { line = '', offers = [] } = {}) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.content) || !result.content.length) return result;
  if (!Array.isArray(offers) || !offers.length) return result;
  const sc0 = result.structuredContent;
  if (!sc0 || typeof sc0 !== 'object' || Array.isArray(sc0) || sc0.pack_offers) return result;
  const content = line && (packsBTextClean(line) || priceLineClean(line))
    ? [result.content[0], { type: 'text', text: line }, ...result.content.slice(1)]
    : result.content;
  return { ...result, content, structuredContent: { ...sc0, pack_offers: offers } };
}

// Funnel event bodies (dchub-backend POST /api/v1/mcp/funnel-event; the backend hashes api_key).
export function packOfferShownBody({ tool = '', sessionId = '', apiKey = '', platform = '', userAgent = '', plan = '', isQa = false } = {}) {
  return { event: 'pack_offer_shown', tool: String(tool), session_id: String(sessionId || ''), api_key: String(apiKey || ''),
    platform: String(platform || ''), user_agent: String(userAgent || '').slice(0, 300), plan: String(plan), is_qa: !!isQa,
    keyless: !apiKey };
}
export function packFieldsOpenedBody({ tool = '', sessionId = '', apiKey = '', platform = '', userAgent = '', isQa = false } = {}) {
  return { event: 'pack_fields_opened', tool: String(tool), session_id: String(sessionId || ''), api_key: String(apiKey || ''),
    platform: String(platform || ''), user_agent: String(userAgent || '').slice(0, 300), is_qa: !!isQa };
}
