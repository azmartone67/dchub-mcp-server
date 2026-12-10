// Key retention fix 4 (Grok -> Brain 2026-12-09; owner yes 2026-12-10): DCHUB_OAUTH_CANARY_WALL2, default OFF.
// A sign-in canary for the claude.ai connector: in a share of its sessions (DCHUB_OAUTH_CANARY_WALL2_PCT, default 10),
// the tools/call AFTER the session's first walled answer is answered 401 + WWW-Authenticate, the same challenge the
// Claude connector already gets, so the host can offer the sign-in. The preview answer has always been given first.
// Never on initialize, never off the canonical /mcp path (so never /mcp/claude, /mcp/muse, /mcp/chatgpt, /mcp/core,
// /mcp/oauth or any plugin or registry path), never to a caller with any credential, at most once per session.
// Turn it off (unset the flag) if the host shows an error instead of a sign-in.
import { createHash } from 'node:crypto';

export const FLAG = 'DCHUB_OAUTH_CANARY_WALL2';
export const PCT_ENV = 'DCHUB_OAUTH_CANARY_WALL2_PCT';
export const DEFAULT_PCT = 10;
export const CANONICAL_PATH = '/mcp';
const MAX_SESSIONS = 20000;

export const canaryOn = (env = process.env) => /^(1|true|yes|on)$/i.test(String((env && env[FLAG]) || '').trim());

export function canaryPct(env = process.env) {
  const t = String((env && env[PCT_ENV]) ?? '').trim();
  if (!/^\d+$/.test(t)) return DEFAULT_PCT;
  return Math.min(100, Number(t));
}

// Stable per session: the same session is always in or always out.
export function inCanary(sessionId, pct) {
  const sid = String(sessionId || '');
  if (!sid || !(pct > 0)) return false;
  const n = createHash('sha256').update('oauth-canary-wall2:' + sid).digest().readUInt32BE(0) % 100;
  return n < pct;
}

// Per-replica session state: { walls, challenged }. A session bounced to another replica is under-challenged,
// never over-challenged.
const _state = new Map();
function _get(sid) {
  let s = _state.get(sid);
  if (!s) {
    if (_state.size >= MAX_SESSIONS) _state.delete(_state.keys().next().value);
    s = { walls: 0, challenged: false };
    _state.set(sid, s);
  }
  return s;
}
export function noteWallServed(sessionId) {
  const sid = String(sessionId || '');
  if (sid) _get(sid).walls += 1;
}
export function markChallenged(sessionId) {
  const sid = String(sessionId || '');
  if (sid) _get(sid).challenged = true;
}
export function stateOf(sessionId) {
  const s = _state.get(String(sessionId || ''));
  return s ? { ...s } : { walls: 0, challenged: false };
}
export function _resetForTest() { _state.clear(); }

export function canaryEligible({ env = process.env, path, method, isClaudeConnector, hasApiKeyHeader, workosAuthed,
  authHeader, sessionId, workosEnabled }) {
  if (!canaryOn(env) || !workosEnabled) return false;
  if (path !== CANONICAL_PATH) return false;
  if (method !== 'tools/call') return false;                 // never on initialize
  if (!isClaudeConnector) return false;
  if (hasApiKeyHeader || workosAuthed || /^Bearer\s+\S/i.test(String(authHeader || ''))) return false;
  if (!inCanary(sessionId, canaryPct(env))) return false;
  const s = stateOf(sessionId);
  return s.walls >= 1 && !s.challenged;                      // the call after the first walled answer, once
}
