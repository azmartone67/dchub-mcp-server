// next-ask-field.mjs -- next_ask.free renamed to next_ask.callable_now on the served answer (owner 2026-11-29,
// "rename next_ask.free"; open since the copy-rules pass, mcp#1863, which left it because a rename moves frozen output).
//
// WHY. next_ask.free = true says "the next step can be called now and returns an answer at this access level"
// (lib/short-wall-link.mjs wallFreeNext / emailNextAsk). As a structured field name it reads as an allowance word, which
// the copy rules keep out of what an agent is handed.
//
// HOW. The setters keep writing `free: true` and every internal reader (lib/next-call.mjs buildNextCall, the plan's step
// reads) keeps reading it; only the answer that leaves the server is renamed, by one step at the end of the result
// pipeline (server.mjs _nextAskFieldStep). The value is unchanged (true), the key moves to the same position.
// lib/wall-copy-v2.mjs already drops the field on v2 walls; there is then nothing to rename.
//
// NOT ON (the caller skips these, so their bytes do not move): /mcp/chatgpt and ChatGPT clients (frozen, in OpenAI
// review), the legacy wall copy, Grok platforms (G3 contract), the directory / Claude (/mcp/claude, /mcp/muse) / core
// profiles, and loopback plan steps (execute_plan reads its steps' fields). Kill switch DCHUB_NEXT_ASK_RENAME=0.
export const OLD_FIELD = 'free';
export const NEW_FIELD = 'callable_now';

export function nextAskRenameOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_NEXT_ASK_RENAME) || '').trim());
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// One next_ask object -> the same keys in the same order, `free` renamed. Returns the input when there is nothing to do.
export function renameAsk(ask) {
  if (!isObj(ask) || !Object.prototype.hasOwnProperty.call(ask, OLD_FIELD)) return ask;
  const out = {};
  for (const [k, v] of Object.entries(ask)) {
    if (k === OLD_FIELD) { if (!Object.prototype.hasOwnProperty.call(ask, NEW_FIELD)) out[NEW_FIELD] = v; }
    else out[k] = v;
  }
  return out;
}

// Every next_ask object anywhere in v (a plan's steps carry their own). Untouched branches keep their identity.
export function renameDeep(v, depth = 0) {
  if (depth > 12) return v;
  if (Array.isArray(v)) {
    let changed = false;
    const arr = v.map((x) => { const y = renameDeep(x, depth + 1); if (y !== x) changed = true; return y; });
    return changed ? arr : v;
  }
  if (!isObj(v)) return v;
  let changed = false;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    let y = k === 'next_ask' ? renameAsk(x) : x;
    y = renameDeep(y, depth + 1);
    if (y !== x) changed = true;
    out[k] = y;
  }
  return changed ? out : v;
}

const _HAS = /"next_ask"\s*:/;
// The end (exclusive) of the JSON value that opens `text` at index `start`, or -1. String-aware bracket matching: a
// wall's text block is one JSON object followed by prose lines ("{...}\n\nTell the user ..."), which JSON.parse refuses.
export function leadingJsonEnd(text, start = 0) {
  const open = text[start];
  if (open !== '{' && open !== '[') return -1;
  let depth = 0; let inStr = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') { depth -= 1; if (depth === 0) return i + 1; }
  }
  return -1;
}
// The leading JSON value of a text block is re-serialized only when it carried the field, with the indent it was
// written with; any prose after it is kept byte for byte.
function renameText(text) {
  if (typeof text !== 'string' || !_HAS.test(text) || !/"free"\s*:/.test(text)) return text;
  const start = text.length - text.trimStart().length;
  const end = leadingJsonEnd(text, start);
  if (end < 0) return text;
  const head = text.slice(start, end);
  let parsed;
  try { parsed = JSON.parse(head); } catch (_) { return text; }
  const next = renameDeep(parsed);
  if (next === parsed) return text;
  const m = /^[{[]\r?\n([ \t]+)/.exec(head);
  return text.slice(0, start) + JSON.stringify(next, null, m ? m[1] : undefined) + text.slice(end);
}

export function renameNextAskField(result) {
  if (!isObj(result)) return result;
  let out = result;
  if (isObj(result.structuredContent)) {
    const sc = renameDeep(result.structuredContent);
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
