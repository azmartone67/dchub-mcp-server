// Owner 2026-11-30 ("rename tier_required values in call results too"): the tools/list annotation already reads a
// neutral word (lib/wall-to-key.mjs neutralTierRequired, mcp#1882). A tools/call result still said
// `tier_required: "identified"` (get_gas_intelligence's mask), `"free_key"` (save_site's guided 401) and, on surfaces
// the plan-name scrub does not cover, plan words. This rewrites the VALUE of every `tier_required` /
// `<prefix>_tier_required` key in the result the agent receives, to the same neutral words:
//   none | key | key_with_email | full_access_key      (an unknown value never passes through: full_access_key)
// Where:
//   * structuredContent, at any depth (object keys), and every string in it (escaped JSON inside step text);
//   * each text block, in place: `"tier_required": "x"` and `\"tier_required\":\"x\"`, so a block's formatting and
//     the prose after its JSON stay byte for byte.
// Only the returned result: the paywall signal bodies the server posts to the backend (mcp_analytics, which stores
// tier_required) are built elsewhere and keep their values. Kill switch DCHUB_TIER_REQUIRED_RESULT=0.
import { neutralTierRequired } from './wall-to-key.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const TIER_KEY = /^(?:[a-z0-9]+_)*tier_required$/i;
const MAX_DEPTH = 14;

export function tierRequiredResultOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_TIER_REQUIRED_RESULT) || '').trim());
}

// `"k": "v"` and its escaped form `\"k\": \"v\"` (JSON inside a JSON string). k ends in tier_required; v is a token.
const PLAIN = /("(?:[A-Za-z0-9]+_)*tier_required"\s*:\s*")([A-Za-z0-9_-]+)(")/g;
const ESCAPED = /(\\"(?:[A-Za-z0-9]+_)*tier_required\\"\s*:\s*\\")([A-Za-z0-9_-]+)(\\")/g;
export function neutralTierText(text) {
  if (typeof text !== 'string' || text.indexOf('tier_required') < 0) return text;
  const swap = (m, a, v, b) => { const n = neutralTierRequired(v); return n === v ? m : a + n + b; };
  return text.replace(PLAIN, swap).replace(ESCAPED, swap);
}

export function neutralTierDeep(v, depth = 0) {
  if (depth > MAX_DEPTH) return v;
  if (typeof v === 'string') return neutralTierText(v);
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => { const y = neutralTierDeep(x, depth + 1); if (y !== x) changed = true; return y; });
    return changed ? out : v;
  }
  if (!isObj(v)) return v;
  let out = null;
  for (const [k, x] of Object.entries(v)) {
    let y;
    if (TIER_KEY.test(k) && typeof x === 'string') { const n = neutralTierRequired(x); y = (n === undefined || n === '') ? x : n; }
    else y = neutralTierDeep(x, depth + 1);
    if (y !== x) { if (!out) out = { ...v }; out[k] = y; }
  }
  return out || v;
}

export function neutralTierResult(result) {
  if (!isObj(result)) return result;
  let out = result;
  if (isObj(result.structuredContent)) {
    const sc = neutralTierDeep(result.structuredContent);
    if (sc !== result.structuredContent) out = { ...out, structuredContent: sc };
  }
  if (Array.isArray(result.content)) {
    let changed = false;
    const content = result.content.map((b) => {
      if (!b || b.type !== 'text') return b;
      const t = neutralTierText(b.text);
      if (t === b.text) return b;
      changed = true;
      return { ...b, text: t };
    });
    if (changed) out = { ...out, content };
  }
  return out;
}
