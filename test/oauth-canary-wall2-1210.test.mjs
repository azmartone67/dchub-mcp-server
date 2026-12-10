// Grok -> Brain key retention 2026-12-09, fix 4 (DCHUB_OAUTH_CANARY_WALL2, default OFF; owner yes 2026-12-10): the claude.ai
// connector's tools/call after its first walled answer gets the sign-in challenge, in DCHUB_OAUTH_CANARY_WALL2_PCT
// (default 10) percent of sessions. Canonical /mcp only, never initialize, never a credentialed caller, once per session.
// CONTROL rows: every condition false on its own keeps the call served.
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import * as O from '../lib/oauth-canary-wall2.mjs';

const SRC = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const ON = { DCHUB_OAUTH_CANARY_WALL2: '1', DCHUB_OAUTH_CANARY_WALL2_PCT: '100' };
beforeEach(() => O._resetForTest());

const base = (over = {}) => ({ env: ON, path: '/mcp', method: 'tools/call', isClaudeConnector: true, hasApiKeyHeader: false,
  workosAuthed: false, authHeader: '', sessionId: 'sess-canary-1', workosEnabled: true, ...over });

describe('the share', () => {
  it('defaults to 10 percent, reads 0..100, and a session is always in or always out', () => {
    expect(O.canaryPct({})).toBe(10);
    expect(O.canaryPct({ DCHUB_OAUTH_CANARY_WALL2_PCT: '' })).toBe(10);
    expect(O.canaryPct({ DCHUB_OAUTH_CANARY_WALL2_PCT: 'abc' })).toBe(10);
    expect(O.canaryPct({ DCHUB_OAUTH_CANARY_WALL2_PCT: '250' })).toBe(100);
    expect(O.canaryPct({ DCHUB_OAUTH_CANARY_WALL2_PCT: '0' })).toBe(0);
    let inn = 0;
    for (let i = 0; i < 5000; i += 1) if (O.inCanary('s-' + i, 10)) inn += 1;
    expect(inn).toBeGreaterThan(400);
    expect(inn).toBeLessThan(600);
    expect(O.inCanary('s-7', 10)).toBe(O.inCanary('s-7', 10));
    expect(O.inCanary('s-7', 0)).toBe(false);
    expect(O.inCanary('', 100)).toBe(false);
  });
});

describe('eligibility', () => {
  it('no wall yet: served (the preview answer comes first)', () => {
    expect(O.canaryEligible(base())).toBe(false);
  });
  it('after the first walled answer: the next tools/call is challenged, once', () => {
    O.noteWallServed('sess-canary-1');
    expect(O.canaryEligible(base())).toBe(true);
    O.markChallenged('sess-canary-1');
    expect(O.canaryEligible(base())).toBe(false);
  });
  it.each([
    ['flag off', { env: { DCHUB_OAUTH_CANARY_WALL2_PCT: '100' } }],
    ['OAuth off', { workosEnabled: false }],
    ['initialize', { method: 'initialize' }],
    ['tools/list', { method: 'tools/list' }],
    ['/mcp/claude', { path: '/mcp/claude' }],
    ['/mcp/chatgpt', { path: '/mcp/chatgpt' }],
    ['/mcp/core', { path: '/mcp/core' }],
    ['/mcp/oauth', { path: '/mcp/oauth' }],
    ['not the claude.ai connector', { isClaudeConnector: false }],
    ['X-API-Key', { hasApiKeyHeader: true }],
    ['signed in', { workosAuthed: true }],
    ['a bearer', { authHeader: 'Bearer abc' }],
    ['outside the share', { env: { DCHUB_OAUTH_CANARY_WALL2: '1', DCHUB_OAUTH_CANARY_WALL2_PCT: '0' } }],
  ])('CONTROL %s: served', (_n, over) => {
    O.noteWallServed('sess-canary-1');
    expect(O.canaryEligible(base(over))).toBe(false);
  });
});

describe('the server wiring', () => {
  it('the canary runs before the Claude challenge, on directory/Claude/loopback-free requests, and issues the same challenge', () => {
    const at = SRC.indexOf('_OCW.canaryEligible({');
    const claude = SRC.indexOf('if (_workosEnabled() && !_challengeDisabled && _claudeChallengeEligible({');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(claude);
    const block = SRC.slice(SRC.lastIndexOf('if (', at), SRC.indexOf('return res.status(401)', at));
    expect(block).toMatch(/!_claudeProfile && !_claudeLoopback && !_dirProfile/);
    expect(block).toMatch(/path: _normPath\(req\)/);
    expect(block).toMatch(/_OCW\.markChallenged\(_sessionIdToken\(sessionId\) \|\| ''\)/);
    expect(block).toMatch(/sessionId: _sessionIdToken\(sessionId\) \|\| ''/);
    expect(block).toMatch(/resource_metadata=/);
    expect(block).toMatch(/_chBump\('canary_wall2'/);
  });
  it('canary_wall2 is in the closed counter set, and walled answers are counted after the wall steps', () => {
    const kinds = /const _CH_KINDS\s*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(SRC)[1];
    expect(kinds).toContain("'canary_wall2'");
    expect(SRC).toMatch(/_final = await _sessionKeyAtWallStep\(_final, name, c, \{ args \}\);\n[^\n]*\n[^\n]*\n\s*_oauthCanaryNoteWall\(_final, c\);/);
  });
});

describe('_oauthCanaryNoteWall', () => {
  const wallR = { content: [{ type: 'text', text: 'preview' }], structuredContent: { preview_only: true, upgrade_required: true,
    human_url: 'https://dchub.cloud/u/AbC123xyz', for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' } } };
  const fullR = { content: [{ type: 'text', text: 'full' }], structuredContent: { ok: true, rows: [1] } };
  it('counts a keyless walled answer only, and only with the flag on', async () => {
    process.env.DCHUB_API_BASE = 'http://127.0.0.1:1';
    const S = await import('../server.mjs');
    const c = { session_id: 'note-1', platform: 'claude-ai' };
    S._oauthCanaryNoteWall(fullR, c, ON);
    expect(O.stateOf('note-1').walls).toBe(0);
    S._oauthCanaryNoteWall(wallR, c, {});
    expect(O.stateOf('note-1').walls).toBe(0);
    S._oauthCanaryNoteWall(wallR, { ...c, api_key: 'k' }, ON);
    expect(O.stateOf('note-1').walls).toBe(0);
    S._oauthCanaryNoteWall(wallR, c, ON);
    expect(O.stateOf('note-1').walls).toBe(1);
  }, 60000);
});
