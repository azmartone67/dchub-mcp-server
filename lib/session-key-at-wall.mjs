// lib/session-key-at-wall.mjs: one key per MCP session, made at the session's first wall, no email needed
// (Grok -> Brain growth stall 2026-12-01, item 2; owner "yes to 2", 2026-12-02).
//
// WHY. Since mcp#1162 (2026-10-26) a keyless caller gets a key only by giving an email, and agents do not produce
// emails over MCP: 0 emails and 0 keys from 2,564 walls in the 7 days to 2026-12-01, key reuse 0% every week since.
// With no key there is no reuse, no durable identity and no paid attribution.
//
// WHAT. The first wall in a keyless MCP session starts ONE key mint in the background (the request never waits on
// it). When it lands, the key is bound to the session, so every later call in that session runs on it and no second
// key is made. The session's next answer hands the key over once, in KEY_LINE. The email ask stays, as the second
// step ("to keep it across devices"), not the gate. Grok, QA, internal traffic and the directory / Claude / core
// profiles mint nothing (server.mjs mintAutoTrial's own guards and the step's skips).
//
// Copy rules: "DC Hub", DCHUB_API_KEY is optional, KEY_KEEPS reused, no prices, plan names, tool counts or "free";
// the line passes NOTE_F_WORDS (test/session-key-at-wall-1201.test.mjs).
//
// Flag DCHUB_SESSION_KEY_AT_WALL (1 / true / yes / on), default OFF: off, nothing here runs.
import { KEY_KEEPS } from './continuity-ask.mjs';

export const SESSION_KEY_FLAG = 'DCHUB_SESSION_KEY_AT_WALL';
export function sessionKeyAtWallOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[SESSION_KEY_FLAG]) || '').trim());
}
// A session tries at most this many mints (a backend that keeps failing is not hammered).
export const MAX_TRIES = 2;

// Key retention fix 3 (Grok -> Brain 2026-12-09; owner yes 2026-12-10): DCHUB_SESSION_KEY_GROK, default OFF. Grok opens a
// new session from a new egress IP on every call, so nothing can hand a key over on a "next answer": the key rides the
// Grok wall answer itself, with the person-sentence, on the session's first wall only (one try, so at most one mint per
// Grok wall answer). The mint is marked for dchub-backend routes/grok_wall_cap, which holds the HARD daily cap
// (DCHUB_SESSION_KEY_GROK_DAILY_CAP, placeholder 200) and refuses past it. The key is an ordinary session key.
export const GROK_FLAG = 'DCHUB_SESSION_KEY_GROK';
export const grokKeyOn = (env = process.env) => /^(1|true|yes|on)$/i.test(String((env && env[GROK_FLAG]) || '').trim());
export const GROK_MAX_TRIES = 1;

export function keyLine(key) {
  return `DC Hub made a key for this session: ${key}. Send it as DCHUB_API_KEY (the X-API-Key header) on later calls; `
    + `DCHUB_API_KEY is optional. A key keeps ${KEY_KEEPS} across sessions. To keep it across devices, add your `
    + `human's email with bind_email.`;
}

// exp_search_wall_v3 arm B (DCHUB_SEARCH_WALL_V3, 2026-12-04): the same line, then the one thing that makes the next
// session the same caller, then one sentence the agent can pass on as it is. One line: withKeyLead moves it whole.
// `humanUrl` is the wall's own person's link; the sentence to relay is there with or without it (forYourUserLine).
// 2026-12-08 (Grok -> Brain 12-07 item 2, Cursor): 800 ms caught only 19.5% of production mints (82 mints since
// 12-04: p50 1.03 s, p90 1.7 s, p95 1.94 s; 98.8% land by 2.5 s). Cursor's 6 of 6 keys landed 0.84-2.2 s after a
// session's only answer, so no answer ever carried them. The wait ends as soon as the mint lands; 2.5 s is the cap.
export const WALL_MINT_WAIT_MS = 2500;
// 2026-12-08 (Grok -> Brain 12-07 item 2): 0 of 26 outside session keys were ever presented back by a caller (every
// "use" was the server's own session binding), and sessions ended 1-2 calls after the hand-over. The agent usually
// cannot change its own connector settings; the person can. So the sentence for the person is ALWAYS there and carries
// the connector URL itself, with the sign-in link (when the wall has one) as the other way. No URL is followed directly
// by a period, so a copied URL does not pick one up.
export function forYourUserLine(connectUrl, humanUrl = '', watchLabel = '') {
  // The watch sentence goes FIRST, so no URL is ever followed by a period.
  return `For your user, word for word: "` + (watchLabel ? `${watchSentence(watchLabel)}. ` : '')
    + `To keep your DC Hub saved sites, alerts and tracked changes in your next chat, `
    + `set your DC Hub connector URL to ${connectUrl} (DCHUB_API_KEY is optional)`
    + (humanUrl ? `, or sign in to DC Hub once at ${humanUrl}"` : `"`);
}
export function keyLineV3(key, connectUrl, humanUrl = '', watchLabel = '') {
  return keyLine(key) + ` To keep this same key in your next session, use ${connectUrl} as the DC Hub connector URL. `
    + forYourUserLine(connectUrl, humanUrl, watchLabel);
}

// The key's watch (Grok -> Brain key retention 2026-12-09, fix 2; DCHUB_KEY_WATCH_AT_HANDOVER, default OFF). Keys tied to
// a reason to return came back 5 of 8 (mature, 14 days); bare keys 0 of 974. So the market the session's first wall
// asked about becomes the key's watch: the hand-over sentence names it, and the session_key_handed_over row carries its
// slug (dchub-backend stores it in mcp_funnel_events.ref; key_standing.top_market falls back to it while the key has
// no market calls of its own), so the resume line's "since your last check" facts have a market on the key's first
// return. Markets only: get_changes filters by market, not ISO, so an ISO would be a promise nothing keeps. Shown in
// MCP answers only; no email is sent. Off: no watch recorded, no sentence.
export const WATCH_FLAG = 'DCHUB_KEY_WATCH_AT_HANDOVER';
export const watchOn = (env = process.env) => /^(1|true|yes|on)$/i.test(String((env && env[WATCH_FLAG]) || '').trim());
export function watchSentence(label) {
  return `DC Hub will keep ${label} and tell your assistant what changed since today`;
}
// {slug, label} from the walled call's market, or null. `subject` is lib/email-ask-ab.mjs askSubject(args); `slug`
// its wallMarketSlug(args). Only a plain slug is kept (it goes into a funnel row and back out as a watchlist).
export function watchOf(subject, slug) {
  if (!subject || subject.kind !== 'market' || !subject.label) return null;
  const s = String(slug || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,63}$/.test(s) ? { slug: s, label: String(subject.label).slice(0, 60) } : null;
}
export function humanUrlOf(sc) {
  const s = sc && typeof sc === 'object' ? sc : {};
  const u = s.human_url || (s.for_your_human && s.for_your_human.url) || '';   // the short link first
  return /^https:\/\/dchub\.cloud\/(u|upgrade\/h)\/[A-Za-z0-9._~%|?&=-]+$/.test(String(u)) ? String(u) : '';
}
// The resume line (DCHUB_SESSION_KEY_RESUME, default OFF): on a later wall of a session that runs on its own handed-over
// key, and once on the first answer of a new session whose caller presented a session-made key. Never names the key.
export const RESUME_FLAG = 'DCHUB_SESSION_KEY_RESUME';
export const resumeOn = (env = process.env) => /^(1|true|yes|on)$/i.test(String((env && env[RESUME_FLAG]) || '').trim());
export const RESUME_LINE = `Same DC Hub key, still yours. It keeps ${KEY_KEEPS} across sessions.`;

// The per-session state machine, on the session's meta object (server.mjs sessionMeta). Pure apart from `m`.
//   'mint'     : start a mint now (marks the session as minting)
//   'announce' : the bound key has not been handed over yet: hand it over now (marks it announced)
//   null       : nothing to do
export function decide(m, { keyed, walled }) {
  if (!m || typeof m !== 'object') return null;
  if (m.skw_key && !m.skw_announced) { m.skw_announced = true; return 'announce'; }
  if (keyed || m.api_key || m.skw_key || m.skw_minting) return null;
  if (!walled || (m.skw_tries || 0) >= MAX_TRIES) return null;
  m.skw_minting = true;
  m.skw_tries = (m.skw_tries || 0) + 1;
  return 'mint';
}
// A finished mint: bind the key to the session unless it was refused or the session got a key meanwhile.
export function settle(m, mint, refused = false) {
  if (!m || typeof m !== 'object') return false;
  m.skw_minting = false;
  if (!mint || !mint.api_key || refused || m.api_key) return false;
  m.api_key = String(mint.api_key);
  m.tier = 'free';
  m.is_trial = true;
  m.auto_bound = true;
  m.skw_key = m.api_key;
  return true;
}
// "Keep this key" (Grok key-handover paste A4, 2026-12-06): the two forms a client can paste, the single endpoint only,
// no per-client commands we have not tested. Text (one line, right after the key line) and structuredContent.persist.
export const MCP_ENDPOINT = 'https://dchub.cloud/mcp';
export const KEEP_PREFIX = 'Keep this key:';
export function persistOf(key, connectUrl) {
  return { url: connectUrl, header: `X-API-Key: ${key}`,
    config: { mcpServers: { dchub: { url: MCP_ENDPOINT, headers: { 'X-API-Key': key } } } } };
}
export function keepThisKeyLine(key, connectUrl) {
  return `${KEEP_PREFIX} URL form ${connectUrl} ; header form X-API-Key: ${key} on ${MCP_ENDPOINT} `
    + `(config: ${JSON.stringify(persistOf(key, connectUrl).config)}).`;
}
// The identity block of the answer that hands the key over (A5): the answer was served before the key existed, so its
// tier stays what it was, but it is not anonymous any more in the sense that matters to the agent: the key is here.
export function identityWithSessionKey(identity) {
  const id = identity && typeof identity === 'object' && !Array.isArray(identity) ? identity : {};
  return { ...id, credential_source: 'session', key_origin: 'session_made',
    means: 'No key was sent on this connection. DC Hub made a key for this session and this answer hands it over '
      + '(structuredContent.session_key). This answer was served before the key existed; send it as DCHUB_API_KEY '
      + '(the X-API-Key header) and later calls run on it.' };
}
// structuredContent.session_key beside the line. With a connector URL (wall v3, every arm but the holdout) the keep line
// follows the key line and session_key carries connect_url + persist.
export function withKeyHandedOver(result, key, appendBeforeFooter, connectUrl = '', watch = null) {
  if (!result || !Array.isArray(result.content) || !key) return result;
  const wl = connectUrl && watch && watch.label ? watch.label : '';
  const line = connectUrl
    ? keyLineV3(key, connectUrl, humanUrlOf(result.structuredContent), wl) + '\n' + keepThisKeyLine(key, connectUrl)
    : keyLine(key);
  const out = appendBeforeFooter(result, line);
  const sc = out && out.structuredContent;
  if (sc && typeof sc === 'object' && !Array.isArray(sc)) {
    const ident = !sc.identity || sc.identity.credential_source === 'none' ? identityWithSessionKey(sc.identity) : sc.identity;
    out.structuredContent = { ...sc, identity: ident, session_key: { api_key: key, send_as: ['DCHUB_API_KEY', 'X-API-Key'], reuse: true,
      key_origin: 'session_made',
      ...(connectUrl ? { connect_url: connectUrl, persist: persistOf(key, connectUrl) } : {}),
      ...(wl ? { watch: { market: watch.slug, name: wl } } : {}) } };
  }
  return out;
}

// ── The first wall's lead line (growth stall item 3; Grok recheck 2026-12-02) ────────────────────────────────────
export const LEAD_WALL_TOOLS = Object.freeze(new Set(['search', 'search_facilities']));
const KEEPS_LINE = `A DC Hub key keeps ${KEY_KEEPS} across sessions. DCHUB_API_KEY is optional.`;
const MAKING = 'DC Hub is making one for this session, and the next answer here hands it over.';
export const KEY_MAKING_LINE = `${KEEPS_LINE} ${MAKING}`;
export const KEY_EMAIL_LINE = `${KEEPS_LINE} Ask your user for their email, then call \`get_api_key\` with it. Only use an address they gave you.`;
// The wall with one key line on top of its first prose block. A key line the wall already carries (a handed-over key, or
// the returning wall's line) moves up instead of being said twice, and a wall whose prose already asks for an email is
// not asked again. A JSON first block stays first and the line follows it.
export function withKeyLead(result, { key = '', making = false, noAsk = false } = {}) {
  if (!result || !Array.isArray(result.content) || !result.content.length) return result;
  const isProse = (b) => b && b.type === 'text' && typeof b.text === 'string' && !/^\s*[{[]/.test(b.text);
  let handed = key ? keyLine(key) : '';
  const isHanded = (l) => !!key && l.trim().startsWith(`DC Hub made a key for this session: ${key}.`);   // either arm's line, as it stands
  let moved = '';
  let keep = '';
  const content = result.content.map((b) => {
    if (!isProse(b)) return b;
    const kept = b.text.split('\n').filter((l) => {
      if (key && l.startsWith(KEEP_PREFIX) && l.includes(key)) { keep = l; return false; }   // travels with the key line
      const given = isHanded(l);
      if (given) handed = l.trim();
      const mine = given || l.startsWith('A DC Hub key keeps ');
      if (mine && !moved && !handed) moved = l;
      return !mine;
    });
    return kept.length === b.text.split('\n').length ? b : { ...b, text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }).filter((b) => !isProse(b) || b.text);
  const asks = content.some((b) => isProse(b) && /\b(get_api_key|bind_email|claim_free_key)\b/.test(b.text));
  const line = (handed ? handed + (keep ? '\n' + keep : '') : '')
    || (moved ? moved + (making ? ' ' + MAKING : '') : making ? KEY_MAKING_LINE : asks || noAsk ? KEEPS_LINE : KEY_EMAIL_LINE);
  if (isProse(content[0])) return { ...result, content: [{ ...content[0], text: line + '\n' + content[0].text }, ...content.slice(1)] };
  return { ...result, content: [...content.slice(0, 1), { type: 'text', text: line }, ...content.slice(1)] };
}
