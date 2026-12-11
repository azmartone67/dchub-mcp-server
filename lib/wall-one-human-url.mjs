// lib/wall-one-human-url.mjs — a keyless wall names ONE human link: its own human_url (Grok upgrade-ladder spec, item 2;
// owner approved as a draft 2026-12-10).
//
// WHY. Live keyless /mcp, 2026-12-11 (QA-marked, 10 tools): with one CTA on (lib/wall-one-cta.mjs), three answers still
// sent the person to https://dchub.cloud/mcp/connect beside their own /u/<id> human_url:
//   * analyze_site: structuredContent.site_teaser.unlock_url (server.mjs site teaser, before lib/wall-copy-v2.mjs
//     points its relay link at /mcp/connect);
//   * execute_plan: intent_answer.relay.url, in structuredContent and the plan's JSON block (lib/wall-relay-everywhere.mjs
//     relay, rewritten to /mcp/connect by the v2 copy);
//   * get_grid_intelligence: the prose "After your user signs in at https://dchub.cloud/mcp/connect or shares an email
//     with get_api_key, call ... again" (lib/wall-copy-v2.mjs REWRITES).
// Two human pages for one wall. The /u/ page itself offers the sign-in (its "Sign in" link stays on /mcp/connect) and the
// email step, so the answer only needs to name it.
//
// WHAT (behind DCHUB_WALL_ONE_HUMAN_URL, default OFF; on only for 1 / true / yes / on): on an answer that carries a
// human_url (https://dchub.cloud/u/<id> or /upgrade/h/<id>; structuredContent.human_url or for_your_human.url, else the
// first /u/ link in its prose), every https://dchub.cloud/mcp/connect link (with or without a query string) in its
// prose, its JSON blocks and its structuredContent becomes that human_url. Citation and licence text is not edited.
// COPY ONLY: no field is added or removed, and gating, tiers, quotas and which answer is served are unchanged. An answer
// with no human_url, or with no /mcp/connect link, comes back as the same object. The caller (server.mjs
// _wallOneHumanUrlStep) decides who is in. Pure: no ctx, no network.

export const WALL_ONE_HUMAN_URL_FLAG = 'DCHUB_WALL_ONE_HUMAN_URL';
export function wallOneHumanUrlOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[WALL_ONE_HUMAN_URL_FLAG]) || '').trim());
}

// The person's page for this answer. Same shape lib/session-key-at-wall.mjs humanUrlOf accepts, minus characters that
// could break a JSON string or a sentence (no quote, backslash or space).
const HUMAN_URL_RE = /^https:\/\/dchub\.cloud\/(?:u|upgrade\/h)\/[A-Za-z0-9._~%-]+(?:\?[A-Za-z0-9._~%=&|-]*)?$/;
const PROSE_U_RE = /https:\/\/dchub\.cloud\/u\/[A-Za-z0-9_-]+/;
// /mcp/connect in either spelling, with an optional query string; not a longer path (/mcp/connect/x) or word.
export const MCP_CONNECT_RE = /(?:https?:\/\/)?(?:www\.)?dchub\.cloud\/mcp\/connect(?:\?[A-Za-z0-9_=&%.~-]*[A-Za-z0-9_=&%~-])?(?![\w/])/g;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (b) => b && b.type === 'text' && typeof b.text === 'string';

export function humanUrlOfResult(result) {
  if (!result || typeof result !== 'object') return '';
  const sc = isObj(result.structuredContent) ? result.structuredContent : {};
  for (const u of [sc.human_url, isObj(sc.for_your_human) ? sc.for_your_human.url : '']) {
    if (typeof u === 'string' && HUMAN_URL_RE.test(u)) return u;
  }
  for (const b of Array.isArray(result.content) ? result.content : []) {
    if (!isText(b) || /^\s*[{[]/.test(b.text)) continue;
    const m = b.text.match(PROSE_U_RE);
    if (m) return m[0];
  }
  return '';
}

export function pointString(s, url) {
  if (typeof s !== 'string' || !url || !s.includes('mcp/connect')) return s;
  MCP_CONNECT_RE.lastIndex = 0;
  return s.replace(MCP_CONNECT_RE, url);
}

const SKIP_KEYS = new Set(['citation', 'cite_as', 'licence', 'license', 'licences', 'licenses', 'provenance_text', 'methodology', 'sources']);
export function pointData(node, url, depth = 0) {
  if (!url || depth > 40 || node == null) return node;
  if (typeof node === 'string') return pointString(node, url);
  if (typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    let changed = false;
    const out = node.map((v) => { const r = pointData(v, url, depth + 1); if (r !== v) changed = true; return r; });
    return changed ? out : node;
  }
  let out = null;
  for (const [k, v] of Object.entries(node)) {
    if (SKIP_KEYS.has(k)) continue;
    const r = pointData(v, url, depth + 1);
    if (r !== v) { out = out || { ...node }; out[k] = r; }
  }
  return out || node;
}

/** The result with every /mcp/connect link pointed at its own human_url; the same object when nothing changes. */
export function withOneHumanUrl(result) {
  try {
    if (!result || typeof result !== 'object' || !Array.isArray(result.content)) return result;
    const url = humanUrlOfResult(result);
    if (!url) return result;
    let changed = false;
    const content = result.content.map((b) => {
      if (!isText(b) || !b.text.includes('mcp/connect')) return b;
      let text;
      if (/^\s*\{/.test(b.text)) {
        try {
          const o = JSON.parse(b.text);
          const p = pointData(o, url);
          text = p === o ? b.text : JSON.stringify(p);
        } catch (_) { text = pointString(b.text, url); }   // cut JSON: in place (the url holds no quote or backslash)
      } else {
        text = pointString(b.text, url);
      }
      if (text === b.text) return b;
      changed = true;
      return { ...b, text };
    });
    const sc = pointData(result.structuredContent, url);
    if (sc !== result.structuredContent) changed = true;
    return changed ? { ...result, content, ...(sc !== undefined ? { structuredContent: sc } : {}) } : result;
  } catch (_) { return result; }
}
