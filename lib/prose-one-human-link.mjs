// lib/prose-one-human-link.mjs — an execute_plan answer's prose names ONE human link (Grok QA 2026-12-10).
//
// WHY. Live keyless execute_plan "Where can I get 100 MW of power in Dallas within 24 months?" (also Ohio, Phoenix),
// 2026-12-10: block 0 ended "See the full answer: https://dchub.cloud/u/<id>", and a later prose block carried the key
// line (lib/wall-key-line.mjs WALL_KEY_LINE), which closes "More at https://dchub.cloud/connect", rewritten to
// /mcp/connect by lib/wall-copy-v2.mjs. Two places to send the person, one after the other; the /u/ page itself asks for
// the email and explains the key.
//
// WHAT (behind DCHUB_PROSE_ONE_HUMAN_LINK, default OFF; on only for 1 / true / yes / on): once a prose block has named a
// https://dchub.cloud/u/<id> or https://dchub.cloud/upgrade/h/<id> link, every LATER "More at <connect url>" tail in
// the prose is dropped (a tail after the link inside the same block too). Only the tail goes: the rest of the sentence
// ("A DC Hub key keeps ... then call get_api_key.") stays. COPY ONLY: JSON text blocks and structuredContent are not
// edited, and nothing about gating, tiers or which fields are withheld changes. No human link in the prose, or no tail
// after it: the same object comes back. The caller (server.mjs _proseOneHumanLinkStep) decides who is in. Pure.

export const PROSE_ONE_HUMAN_LINK_FLAG = 'DCHUB_PROSE_ONE_HUMAN_LINK';
export function proseOneHumanLinkOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[PROSE_ONE_HUMAN_LINK_FLAG]) || '').trim());
}

// The person's page: the session relay (/u/<id>) or the handoff page (/upgrade/h/<id>).
export const HUMAN_LINK_RE = /https:\/\/dchub\.cloud\/(?:u|upgrade\/h)\/[A-Za-z0-9_-]+/;
// "More at <connect url>", either spelling (/connect, /mcp/connect), with or without a click tag or attribution query.
export const MORE_AT_CONNECT_RE = / ?More at (?:https:\/\/)?dchub\.cloud\/(?:mcp\/)?connect(?:\?[A-Za-z0-9_=&%.~-]*)?(?![\w/])\.?/g;

function isJsonText(t) {
  const s = String(t).trim();
  if (!/^[{[]/.test(s)) return false;
  try { JSON.parse(s); return true; } catch (_) { return false; }
}

/** The result with every "More at <connect url>" tail after the first human link removed from its prose. */
export function withOneHumanLink(result) {
  try {
    if (!result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
    let seen = false;
    let changed = false;
    const content = result.content.map((b) => {
      if (!b || b.type !== 'text' || typeof b.text !== 'string' || isJsonText(b.text)) return b;
      let text = b.text;
      if (seen) {
        text = text.replace(MORE_AT_CONNECT_RE, '');
      } else {
        const m = HUMAN_LINK_RE.exec(text);
        if (m) {
          const cut = m.index + m[0].length;
          text = text.slice(0, cut) + text.slice(cut).replace(MORE_AT_CONNECT_RE, '');
          seen = true;
        }
      }
      if (text === b.text) return b;
      changed = true;
      return { ...b, text };
    });
    return changed ? { ...result, content } : result;
  } catch (_) { return result; }
}
