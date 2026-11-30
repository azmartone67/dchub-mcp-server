// Owner 2026-11-30 ("rename free_key_unlock in analyze_site too"): the structured block that points a keyless caller at
// the key tool was named `free_key_unlock` (server.mjs _withSiteFreeKeyRoute on analyze_site, the compare tools'
// walls, lib/keyless-wall.mjs cap wall). It leaves the server as `key_unlock`, same key position, same value. Every
// internal reader (lib/gated-preview.mjs sc0, lib/answer-shape.mjs tail order) runs before this late step.
// Applied to structuredContent and to the leading JSON of each text block (lib/next-ask-field.mjs leadingJsonEnd; the
// prose after it is kept byte for byte). Kill switch DCHUB_KEY_UNLOCK_RENAME=0.
import { leadingJsonEnd } from './next-ask-field.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const OLD = 'free_key_unlock';
const NEW = 'key_unlock';
const MAX_DEPTH = 14;

export function keyUnlockRenameOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_KEY_UNLOCK_RENAME) || '').trim());
}

export function keyUnlockDeep(v, depth = 0) {
  if (depth > MAX_DEPTH) return v;
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => { const y = keyUnlockDeep(x, depth + 1); if (y !== x) changed = true; return y; });
    return changed ? out : v;
  }
  if (!isObj(v)) return v;
  let out = null;
  const has = Object.prototype.hasOwnProperty.call(v, OLD) && !Object.prototype.hasOwnProperty.call(v, NEW);
  if (has) {
    out = {};
    for (const [k, x] of Object.entries(v)) out[k === OLD ? NEW : k] = x;
  }
  const base = out || v;
  for (const [k, x] of Object.entries(base)) {
    const y = keyUnlockDeep(x, depth + 1);
    if (y !== x) { if (!out) out = { ...base }; out[k] = y; }
  }
  return out || v;
}

const _HAS = /"free_key_unlock"\s*:/;
function renameText(text) {
  if (typeof text !== 'string' || !_HAS.test(text)) return text;
  const start = text.length - text.trimStart().length;
  const end = leadingJsonEnd(text, start);
  if (end < 0) return text;
  const head = text.slice(start, end);
  let parsed;
  try { parsed = JSON.parse(head); } catch (_) { return text; }
  const next = keyUnlockDeep(parsed);
  if (next === parsed) return text;
  const m = /^[{[]\r?\n([ \t]+)/.exec(head);
  return text.slice(0, start) + JSON.stringify(next, null, m ? m[1] : undefined) + text.slice(end);
}

export function keyUnlockResult(result) {
  if (!isObj(result)) return result;
  let out = result;
  if (isObj(result.structuredContent)) {
    const sc = keyUnlockDeep(result.structuredContent);
    if (sc !== result.structuredContent) out = { ...out, structuredContent: sc };
  }
  if (Array.isArray(result.content)) {
    let changed = false;
    const content = result.content.map((b) => {
      if (!b || b.type !== 'text') return b;
      const t = renameText(b.text);
      if (t === b.text) return b;
      changed = true;
      return { ...b, text: t };
    });
    if (changed) out = { ...out, content };
  }
  return out;
}
