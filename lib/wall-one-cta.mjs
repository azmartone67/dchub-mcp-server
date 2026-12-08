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

export function withOneCta(result) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.content) || !result.content.length) return result;
  if (!uLinkOf(result)) return result;
  let changed = false;
  const blocks = [];
  result.content.forEach((b, i) => {
    if (!isProse(b)) { blocks.push(b); return; }
    if (i > 0 && isFooter(b.text)) { changed = true; return; }
    let t = b.text;
    if (t.includes(SIGNIN_LINE)) t = t.split(SIGNIN_LINE).join('');
    t = t.replace(EMAIL_ASK_RE, '');
    if (t === b.text) { blocks.push(b); return; }
    changed = true;
    t = t.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!t) return;
    blocks.push({ ...b, text: t });
  });
  return changed ? { ...result, content: blocks } : result;
}
