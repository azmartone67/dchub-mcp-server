// wire-descriptions.mjs — 2026-12-05 (owner "rewrite the long tool descriptions for a bigger cut").
//
// A shorter description for the /mcp wire list (lib/list-slim.mjs), per tool. tools/list is resent on every
// model turn, so its length is paid on every step of every call. The REGISTERED description is not touched:
// the frozen directory catalogs (/mcp/chatgpt, /mcp/claude, /mcp/core), /mcp/grok, the light list and the
// dchub://tool-guides resources keep reading it.
//
// Each entry pins `of`: the first 12 hex of sha256 over the registered description it was written from
// (execute_plan suffix stripped, whitespace collapsed). When someone edits the registered text the hash no
// longer matches and the wire list falls back to that new registered text (slimmed as before), so the wire copy
// can go stale only by being longer, never by saying something the tool no longer does. The CI guard
// test/wire-descriptions-1205.test.mjs fails on a stale entry so the short copy gets rewritten.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { KEY_TOOL_LISTED, KEY_TOOL_REGISTERED } from './key-tool-name.mjs';

const DATA = JSON.parse(readFileSync(new URL('./wire-descriptions.json', import.meta.url), 'utf8'));
export const WIRE_DESCRIPTIONS = Object.freeze(DATA);

// The /mcp list renames the key tool inside description text (claim_free_key -> get_api_key, lib/key-tool-name.mjs)
// before list-slim sees it, while server.mjs registers the old name. Both names are the same tool, so the hash reads
// them as one; otherwise every copy naming the key tool would miss in production (8 did on 2026-12-05).
const KEY_LISTED_RE = new RegExp(`\\b${KEY_TOOL_LISTED}\\b`, 'g');
export function descriptionHash(body) {
  const d = String(body == null ? '' : body).replace(KEY_LISTED_RE, KEY_TOOL_REGISTERED).replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(d).digest('hex').slice(0, 12);
}

// The short wire text for `name`, or null when there is none or it was written from a different registered text.
export function wireDescriptionFor(name, registeredBody) {
  const w = Object.prototype.hasOwnProperty.call(DATA, name) ? DATA[name] : null;
  if (!w || typeof w.text !== 'string' || !w.text.trim()) return null;
  return w.of === descriptionHash(registeredBody) ? w.text : null;
}
