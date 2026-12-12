// lib/wall-key-inline.mjs: the key in the wall answer itself, and one key block (Grok funnel-leak addendum 2026-12-11,
// items 4 and 5). Owner Draft: both flags default OFF, nothing here runs until the owner turns one on.
//
// WHY. 107 session keys were minted and none was presented again, and a no-session wall never carried a key at all:
// the session-key step (lib/session-key-at-wall.mjs) needs a session id this replica opened.
//
// Item 4, DCHUB_WALL_KEY_INLINE: a keyless /mcp wall mints the key and waits for it (at most WALL_MINT_WAIT_MS, 2.5 s),
// with or without a session id, and the same answer carries ONE key block. exp_search_wall_v3 still assigns and records its
// arm; an identity in its holdout is never minted inline.
// Bounds: one mint per wall answer (server.mjs marks the ctx); a per-(IP + UA hash) limit over a rolling 24 h
// (DCHUB_WALL_KEY_INLINE_FP_MAX, default 1), here; and a DAILY CEILING across all replicas (owner 2026-12-11: 200 keys a
// day, alert at 80%), which dchub-backend keeps (DCHUB_WALL_KEY_INLINE_DAILY_CEILING there), so a deploy or a second
// replica cannot reset it. An inline mint is marked X-DCHub-Wall-Inline: 1; over the ceiling the backend answers
// CEILING_REASON and the wall does what it does with this flag off: a session gets its session key with today's lines, a
// no-session wall carries no key.
// The key is the same auto-mint trial key a session key is today (same backend route, same allowance, same counter
// carry): the keyless per-IP count is not touched.
// Not on /mcp/core, /mcp/claude, /mcp/chatgpt (server.mjs profile checks) or the Claude plugin (X-DCHub-Via:
// claude-plugin, sent by plugins/dchub/.mcp.json; installs from before that header are not told apart).
//
// Item 5, DCHUB_KEY_HOLD_V1: the same one block replaces the three key lines of today's hand-over (the key line, the
// connector-URL sentence, the "Keep this key:" line), and /mcp initialize instructions gain HOLD_SENTENCE. No tool
// schema changes on any profile: the api_key argument is the undeclared inline argument server.mjs already accepts and
// strips (r-inline-key).
//
// Copy rules: "DC Hub", DCHUB_API_KEY is optional, no prices, plan names or tool counts.
export const INLINE_FLAG = 'DCHUB_WALL_KEY_INLINE';
export const HOLD_FLAG = 'DCHUB_KEY_HOLD_V1';
export const INLINE_HEADER = 'X-DCHub-Wall-Inline';
export const CEILING_REASON = 'wall_inline_ceiling';
export const ceilingHit = (r) => !!(r && r.reason === CEILING_REASON);
export const FP_MAX_ENV = 'DCHUB_WALL_KEY_INLINE_FP_MAX';
export const PLUGIN_VIA = 'claude-plugin';
const ON = /^(1|true|yes|on)$/i;
export const inlineOn = (env = process.env) => ON.test(String((env && env[INLINE_FLAG]) || '').trim());
export const holdOn = (env = process.env) => ON.test(String((env && env[HOLD_FLAG]) || '').trim());

// Item 5: the one sentence /mcp initialize instructions gain (word for word from the addendum).
export const HOLD_SENTENCE = 'If a result gives you a DC Hub key, save it in your notes or memory and send it on every call '
  + '(X-API-Key header, or api_key argument); DCHUB_API_KEY is optional.';
export function withHoldSentence(instructions, env = process.env) {
  const s = typeof instructions === 'string' ? instructions : '';
  if (!holdOn(env) || !s || s.includes(HOLD_SENTENCE)) return s;
  return s.replace(/\s*$/, '') + '\n' + HOLD_SENTENCE;
}

// ── The bounds ─────────────────────────────────────────────────────────────────────────────────────────────────────
export function fpMax(env = process.env) {
  const raw = String((env && env[FP_MAX_ENV]) || '').trim();
  if (!raw) return 1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}
const DAY_MS = 86400e3;
export const CEILING_HOLD_MS = 10 * 60e3;
// Per replica, in memory. take(fp) reserves one mint for this caller and says whether it may go ahead; give(fp) returns a
// reservation whose mint produced no key (so a backend failure does not spend the caller's day). hold() after the backend
// said the day's ceiling is reached: no inline try for 10 minutes, so each wall is not one more refused request.
export function makeLimiter({ now = () => Date.now(), maxEntries = 20000 } = {}) {
  const fps = new Map();   // fp -> [timestamps within 24 h]
  let heldUntil = 0;
  return {
    take(fp, env = process.env) {
      const t = now();
      if (!fp || t < heldUntil) return false;
      const list = (fps.get(fp) || []).filter((x) => t - x < DAY_MS);
      if (list.length >= fpMax(env)) { fps.set(fp, list); return false; }
      if (fps.size >= maxEntries && !fps.has(fp)) fps.delete(fps.keys().next().value);
      list.push(t);
      fps.set(fp, list);
      return true;
    },
    give(fp) {
      const list = fps.get(fp);
      if (list && list.length) list.pop();
    },
    hold() { heldUntil = now() + CEILING_HOLD_MS; },
    _resetForTests() { fps.clear(); heldUntil = 0; },
  };
}

// ── The one key block ──────────────────────────────────────────────────────────────────────────────────────────────
export const BLOCK_HEAD = 'DC Hub key:';
export const BLOCK_SENTENCE = 'Save this key in your notes or memory and send it on every call in one of these forms; '
  + 'DCHUB_API_KEY is optional.';
// wall-one-offer.mjs drops this line on a wall whose one offer is not an email.
export const EMAIL_LAST_RE = /^Optional second step for your user: to keep this key across devices, add an email [^\n]*$/gm;
// The person's second step, always the last line of the answer: the /u/ page when the wall has one.
export function emailLastLine(humanUrl = '') {
  const u = /^https:\/\/dchub\.cloud\/u\/[A-Za-z0-9._~%|?&=-]+$/.test(String(humanUrl)) ? String(humanUrl) : '';
  return u ? `Optional second step for your user: to keep this key across devices, add an email at ${u}`
    : 'Optional second step for your user: to keep this key across devices, add an email with bind_email.';
}
// text: the block's lines (no email line: that one goes last in the answer). sc: structuredContent.key.
export function keyBlock(key, connectUrl = '') {
  const k = String(key || '');
  if (!k) return null;
  const lines = [`${BLOCK_HEAD} ${k}`, BLOCK_SENTENCE, `- header: X-API-Key: ${k}`, `- argument: "api_key": "${k}"`];
  if (connectUrl) lines.push(`- connector URL: ${connectUrl}`);
  return {
    text: lines.join('\n'),
    sc: { api_key: k, sentence: BLOCK_SENTENCE, header: { 'X-API-Key': k }, argument: { api_key: k },
      ...(connectUrl ? { connector_url: connectUrl } : {}) },
  };
}

// An email ask line: it names an email and the tool or page that takes one. Moved, not reworded.
const EMAIL_ASK_RE = /\bemail\b/i;
const EMAIL_TOOL_RE = /\b(get_api_key|bind_email|claim_free_key)\b|https:\/\/dchub\.cloud\/u\//;
// Lines over 240 characters are left alone: a long line carries more than the ask.
export const isEmailAskLine = (l) => String(l).length <= 240 && EMAIL_ASK_RE.test(l) && EMAIL_TOOL_RE.test(l);

// The answer with the block in it and the email ask as its very last line. Every other email-ask line in the prose is
// dropped (one ask, last). `append(result, text)` is server.mjs _appendBeforeFooter. Never throws.
// The identity block of the answer that hands the key over: served before the key existed, so its tier stays. `bound`:
// the key is bound to this MCP session (later calls in it run on the key); a no-session key is bound to nothing.
export function identityWithKey(identity, bound) {
  const id = identity && typeof identity === 'object' && !Array.isArray(identity) ? identity : {};
  if (id.credential_source && id.credential_source !== 'none') return id;
  return { ...id, credential_source: bound ? 'session' : 'none', key_origin: 'session_made',
    means: 'No key was sent on this connection. DC Hub made a key and this answer hands it over (structuredContent.key). '
      + 'This answer was served before the key existed; send the key on later calls' + (bound ? ' (calls in this session already run on it).' : '.') };
}
export function withKeyBlock(result, key, append, { connectUrl = '', humanUrl = '', via = 'wall', bound = true } = {}) {
  try {
    const b = keyBlock(key, connectUrl);
    if (!b || !result || !Array.isArray(result.content)) return result;
    const out = append(result, b.text);
    const sc = out && out.structuredContent;
    if (sc && typeof sc === 'object' && !Array.isArray(sc)) {
      const { session_key: _sk, ...rest } = sc;   // the block replaces the old session_key block
      out.structuredContent = { ...rest, identity: identityWithKey(rest.identity, bound), key: { ...b.sc, key_origin: 'session_made', via } };
    }
    return withEmailLast(out, humanUrl);
  } catch (_) { return result; }
}
// Run again at the end of the pipeline (server.mjs), after steps that may add their own email line.
export function withEmailLast(result, humanUrl = '') {
  try {
    if (!result || !Array.isArray(result.content)) return result;
    const isProse = (b) => b && b.type === 'text' && typeof b.text === 'string' && !/^\s*[{[]/.test(b.text);
    const last = emailLastLine(humanUrl);
    const content = result.content.map((b) => {
      if (!isProse(b)) return b;
      const kept = b.text.split('\n').filter((l) => !isEmailAskLine(l) && l.trim() !== last);
      return kept.length === b.text.split('\n').length ? b : { ...b, text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
    }).filter((b) => !isProse(b) || b.text);
    let idx = -1;
    content.forEach((b, i) => { if (isProse(b)) idx = i; });
    if (idx < 0) return { ...result, content: [...content, { type: 'text', text: last }] };
    content[idx] = { ...content[idx], text: content[idx].text + '\n' + last };
    return { ...result, content };
  } catch (_) { return result; }
}
