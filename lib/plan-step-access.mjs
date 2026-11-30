// Owner 2026-11-30 ("rename the plan steps' access too"): plan_query's recommended_sequence steps carried
// `access: "free" | "paid" | "pro"` (server.mjs _planAccessClass). The tools/list did the same rename in mcp#1882
// (annotations.access -> access_level). Here a step object (one that names a `tool`) has its `access` replaced, in the
// same key position, by `access_level` with the same neutral word (lib/wall-to-key.mjs neutralAccess):
//   free -> open | free_preview -> preview | paid, pro, metered -> keyed
// Only step objects: the commercial-wall `access: { status: 'partial', ... }` block and any other `access` key are left
// alone (value must be one of the class tokens above). Applied to structuredContent and to the leading JSON of each text
// block (lib/next-ask-field.mjs leadingJsonEnd; the prose after it is kept byte for byte). Internal readers
// (_planTierPreview reads s.access) run before this. Kill switch DCHUB_PLAN_STEP_ACCESS_LEVEL=0.
// Also (owner 2026-11-30, "rename free_steps in tier_preview too"): tier_preview.free_steps -> open_steps, same key
// position, same number (the steps that answer in full at the caller's access: access_level open). Only an object that
// carries free_steps beside gated_steps (the tier_preview shape).
import { neutralAccess } from './wall-to-key.mjs';
import { leadingJsonEnd } from './next-ask-field.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const CLASSES = new Set(['free', 'free_preview', 'paid', 'pro', 'metered']);
const MAX_DEPTH = 14;

export function planStepAccessLevelOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_PLAN_STEP_ACCESS_LEVEL) || '').trim());
}

const isTierPreview = (o) => isObj(o) && Object.prototype.hasOwnProperty.call(o, 'free_steps')
  && Object.prototype.hasOwnProperty.call(o, 'gated_steps') && !Object.prototype.hasOwnProperty.call(o, 'open_steps');
function renameTierPreview(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) out[k === 'free_steps' ? 'open_steps' : k] = v;
  return out;
}
const isStep = (o) => isObj(o) && typeof o.tool === 'string' && typeof o.access === 'string' && CLASSES.has(o.access);
function renameStep(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === 'access') { if (!Object.prototype.hasOwnProperty.call(o, 'access_level')) out.access_level = neutralAccess(v); }
    else out[k] = v;
  }
  return out;
}

export function stepAccessDeep(v, depth = 0) {
  if (depth > MAX_DEPTH) return v;
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => { const y = stepAccessDeep(x, depth + 1); if (y !== x) changed = true; return y; });
    return changed ? out : v;
  }
  if (!isObj(v)) return v;
  let base = isStep(v) ? renameStep(v) : isTierPreview(v) ? renameTierPreview(v) : v;
  let out = base === v ? null : base;
  for (const [k, x] of Object.entries(base)) {
    const y = stepAccessDeep(x, depth + 1);
    if (y !== x) { if (!out) out = { ...base }; out[k] = y; }
  }
  return out || v;
}

const _HAS = /"access"\s*:\s*"(?:free|free_preview|paid|pro|metered)"|"free_steps"\s*:/;
function renameText(text) {
  if (typeof text !== 'string' || !_HAS.test(text)) return text;
  const start = text.length - text.trimStart().length;
  const end = leadingJsonEnd(text, start);
  if (end < 0) return text;
  const head = text.slice(start, end);
  let parsed;
  try { parsed = JSON.parse(head); } catch (_) { return text; }
  const next = stepAccessDeep(parsed);
  if (next === parsed) return text;
  const m = /^[{[]\r?\n([ \t]+)/.exec(head);
  return text.slice(0, start) + JSON.stringify(next, null, m ? m[1] : undefined) + text.slice(end);
}

export function planStepAccessResult(result) {
  if (!isObj(result)) return result;
  let out = result;
  if (isObj(result.structuredContent)) {
    const sc = stepAccessDeep(result.structuredContent);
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
