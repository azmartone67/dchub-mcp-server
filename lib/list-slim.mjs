// list-slim.mjs - R1 (Grok MCP platform ranking plan, 2026-10-18): shrink what tools/list
// ADVERTISES on the wire without changing what the server VALIDATES or RETURNS.
//
// Measured on live /mcp 2026-10-18: 485,513 bytes = outputSchema 202,533 + inputSchema 74,153 +
// descriptions 101,634 (+ names, annotations, _meta). Glama scored conciseness 2/5.
//
// What changes, per tool (a copy is returned; the registered schemas the SDK validates against are
// never touched, so no real payload can start failing):
//   outputSchema  -> top-level keys with their primitive `type` only (nested shape, descriptions and
//                    union arms dropped). Still `type: object`, still loose, still 2020-12 clean. The seven
//                    envelope keys every tool shares (WIRE_ENVELOPE_KEYS) are omitted from this copy.
//   description   -> the lib/wire-descriptions.mjs short copy when one matches the registered text; then
//                    dated change-log sentences removed (the sentence that starts a withdrawn/restored/
//                    contract-added note), then cut at a sentence end to SLIM_DESC_MAX.
//   _meta         -> the `cloud.dchub/access` mirror dropped (byte-for-byte the same four keys already in
//                    annotations; the comment at its writer says annotations are the surface UIs read).
//   annotations   -> `access_note` dropped (one of five fixed sentences repeated on every tool; the
//                    initialize instructions already state it). Owner 2026-11-29: was `free_answer`; the old
//                    key is still dropped in case a stale tag carries it.
//   annotations   -> `upgrade_relay` dropped (P1-6: the same 205-character sentence on all 28 gated tools; the
//                    gated result carries the caller's link in its Tell the user / For your human line and
//                    the initialize instructions say so). pricing_url and connect_url stay: UIs read them.
//   annotations.title (== top-level title) and execution {taskSupport:'forbidden'} (the default) dropped.
//   inputSchema   -> property descriptions cut to SLIM_PARAM_DESC_MAX (enum legends: SLIM_PARAM_ENUM_DESC_MAX) at a sentence/word boundary.
//                    Names, types, enums, required and defaults are untouched.
// Not applied to: the directory profiles (their own projections), /mcp/grok (own profile).

import { PLAN_SUFFIX, stripPlanSuffix } from './dchub-identity.mjs';
import { wireDescriptionFor } from './wire-descriptions.mjs';
import { askFirstOn, withAskFirst } from './ask-first.mjs';

export const SLIM_DESC_MAX = 1300;
// 2026-12-05 (owner "shrink the MCP tool list so each call costs less"): 240 -> 140. A parameter whose
// schema lists fixed values (enum) keeps SLIM_PARAM_ENUM_DESC_MAX: its text is the legend for those values.
export const SLIM_PARAM_DESC_MAX = 140;
export const SLIM_PARAM_ENUM_DESC_MAX = 240;
// tool.param whose wire text keeps SLIM_PARAM_ENUM_DESC_MAX because a guard pins a clause past 140 characters
// (edit the registered text instead and the frozen /mcp/chatgpt catalog moves with it).
//   site_selection_canvas.verdict: the ALL / empty_result escape hatch (test/geography-arg-parity).
export const SLIM_PARAM_LONG = new Set(['site_selection_canvas.verdict']);

// P1-6 (2026-10-18): tools whose slimmed description ends in a pointer to the full text, served as the
// resource dchub://tool-guides/<tool> (read live from the registered description, so it cannot drift).
// Add a name here only after checking its profile pins; the pointer counts against SLIM_DESC_MAX.
export const TOOL_GUIDE_TOOLS = new Set(['plan_query', 'get_grid_scoreboard']);
export const toolGuideUri = (name) => `dchub://tool-guides/${name}`;
export const toolGuidePointer = (name) => ` Full guide: read resource ${toolGuideUri(name)}`;

const DATE = /\b20\d\d-\d\d-\d\d\b/;
const CHANGELOG = /\b(WITHDRAWN|RESTORED|CHANGELOG|r-[a-z]+(?:-[a-z]+)+|CANDIDATE CONTRACT|SCORING MECHANICS)\b/;

function cut(text, max) {
  const d = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (d.length <= max) return d;
  const head = d.slice(0, max);
  const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.) '));
  if (stop >= max * 0.5) return head.slice(0, stop + 1);
  const sp = head.lastIndexOf(' ', max - 1);
  return (sp > 0 ? head.slice(0, sp) : head.slice(0, max - 1)) + '…';
}

// Shorten a protected sentence from its marker onward: begin at `Try: ` / `Answers "` so the example survives.
function cutKeeping(part, max) {
  const m = part.search(PROTECTED);
  const from = m > 0 ? part.slice(m) : part;
  return cut(from, max);
}

// Sentences that only narrate when something changed (a date stamp next to a change-log word).
export function stripChangelog(desc) {
  const s = String(desc == null ? '' : desc).replace(/\s+/g, ' ').trim();
  const parts = s.split(/(?<=[.!?])\s+(?=[A-Z★(])/);
  if (parts.length < 2) return s;
  const kept = parts.filter((p, i) => i === 0 || !(DATE.test(p) && CHANGELOG.test(p)));
  return kept.join(' ');
}

// The two sentences an agent selects and copies from survive the cut: `Answers "..."` (WHEN to pick the
// tool, graded by the relay-closure shell) and `Try: ...` (a worked call). The body is shortened to make
// room for them rather than them being the part that falls off the end.
// A third (2026-11-29): the keyless answer-first access sentence (lib/keyless-answer-first.mjs, stage 'all' only), which
// says what a keyless caller gets. It sits near the end of get_energy_prices' long text, so in-order filling always cut
// it and the wire list never said what the gate serves. No description carries it at any other stage.
const SPLIT = /(?<=[.!?])\s+(?=[A-Z★(])/;
const PROTECTED = /Answers "|\bTry: |^Without a key you get /;
export function slimDescription(desc, max = SLIM_DESC_MAX) {
  const d = stripChangelog(desc);
  if (d.length <= max) return d;
  const parts = d.split(SPLIT);
  const keep = new Set();
  const PROT_MAX = 320;
  let room = max;
  for (let i = 0; i < parts.length; i++) {
    if (PROTECTED.test(parts[i])) {
      if (parts[i].length > PROT_MAX) parts[i] = cutKeeping(parts[i], PROT_MAX);
      keep.add(i); room -= parts[i].length + 1;
    }
  }
  if (!keep.size || room < max * 0.4) return cut(d, max);
  let used = 0;
  for (let i = 0; i < parts.length; i++) {
    if (keep.has(i)) continue;
    if (used + parts[i].length + 1 > room) break;
    keep.add(i); used += parts[i].length + 1;
  }
  return [...keep].sort((x, y) => x - y).map((i) => parts[i]).join(' ');
}

// The DC Hub envelope keys. Every tool's registered outputSchema declares all seven (server.mjs
// _ENVELOPE_SHAPE), so the wire list repeated seven bare-type stubs (`"provenance":{"type":"object"}`) on all
// 94 tools: 18.8 KB, 8% of tools/list, saying nothing a client can use beyond the key names. The registered
// schema the SDK validates against still has them, and the payloads still carry them; only this advertised
// copy omits them. They are described once in the initialize instructions and in every response. The
// tool-specific data keys stay, since those are what an outputSchema is for. Empty this list to put them back.
export const WIRE_ENVELOPE_KEYS = Object.freeze(['_entity', 'provenance', 'quota', 'citation',
  'site_evaluation_handoff', '_return_loop', '_front_door']);
const ENVELOPE = new Set(WIRE_ENVELOPE_KEYS);

export function slimOutputSchema(schema) {
  const out = { type: 'object', additionalProperties: true };
  const props = schema && typeof schema === 'object' && schema.properties;
  if (props && typeof props === 'object') {
    out.properties = {};
    for (const [k, v] of Object.entries(props)) {
      if (ENVELOPE.has(k)) continue;
      const t = v && typeof v === 'object' && typeof v.type === 'string' ? v.type : null;
      out.properties[k] = t ? { type: t } : {};
    }
  }
  return out;
}

function slimParams(schema, tool) {
  if (!schema || typeof schema !== 'object' || !schema.properties) return schema;
  const properties = {};
  for (const [k, v] of Object.entries(schema.properties)) {
    properties[k] = v && typeof v === 'object' && typeof v.description === 'string'
      ? { ...v, description: cut(v.description, (Array.isArray(v.enum) || SLIM_PARAM_LONG.has(`${tool}.${k}`)) ? SLIM_PARAM_ENUM_DESC_MAX : SLIM_PARAM_DESC_MAX) } : v;
  }
  return { ...schema, properties };
}

export function slimTool(t) {
  const guide = TOOL_GUIDE_TOOLS.has(t.name);
  const ptr = guide ? toolGuidePointer(t.name) : '';
  // Item 9 (2026-11-11): the execute_plan pointer (lib/dchub-identity.mjs PLAN_SUFFIX) stays the last sentence: the body
  // is cut to make room for it (and for a guide pointer), never the suffix itself.
  const registered = stripPlanSuffix(t.description);
  const suf = registered !== t.description ? ' ' + PLAN_SUFFIX : '';
  // 2026-12-05: the hand-shortened wire copy when one was written from this exact registered text (lib/wire-descriptions.mjs).
  const body = wireDescriptionFor(t.name, registered) ?? registered;
  // Grok spec 2026-12-11 item 9 (DCHUB_ASK_FIRST_V1, default OFF): execute_plan's /mcp wire copy opens with the
  // call-it-first sentence. The registered text, and so every hash and manifest, is unchanged.
  const body1 = t.name === 'execute_plan' && askFirstOn() ? withAskFirst(body) : body;
  const out = { ...t, description: slimDescription(body1, SLIM_DESC_MAX - ptr.length - suf.length) + ptr + suf, inputSchema: slimParams(t.inputSchema, t.name) };
  if (t._meta && 'cloud.dchub/access' in t._meta) {
    const { 'cloud.dchub/access': _a, ...rest } = t._meta;
    if (Object.keys(rest).length) out._meta = rest; else delete out._meta;
  }
  if (t.annotations && ('access_note' in t.annotations || 'free_answer' in t.annotations || 'upgrade_relay' in t.annotations || t.annotations.title === t.title)) {
    const { access_note: _n, free_answer: _f, upgrade_relay: _u, ...rest } = t.annotations;
    if (rest.title === t.title) delete rest.title;   // the top-level title says it already
    out.annotations = rest;
  }
  // taskSupport "forbidden" is the spec default; restating it on every tool is dead weight.
  if (t.execution && Object.keys(t.execution).length === 1 && t.execution.taskSupport === 'forbidden') delete out.execution;
  if (t.outputSchema) out.outputSchema = slimOutputSchema(t.outputSchema);
  return out;
}

export function slimToolsList(result) {
  if (!result || !Array.isArray(result.tools)) return result;
  return { ...result, tools: result.tools.map(slimTool) };
}
