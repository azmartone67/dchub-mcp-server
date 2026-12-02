// Item 2 acceptance 2026-12-02 (2 MCP replicas): the session's key is handed over on the next call that runs on it or
// on no key (a stateless call on the other replica carries no session key in ctx). A call presenting a DIFFERENT key
// keeps the hand-over for later instead of spending it silently (the probe got its key at call 9, not call 3).
// The one-key-per-session mint itself is the backend's job (X-MCP-Session reuse in routes/auto_trial.py).
import { describe, it, expect, beforeAll, afterEach } from 'vitest';

let S;
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
afterEach(() => { delete process.env.DCHUB_SESSION_KEY_AT_WALL; });

const ON = { DCHUB_SESSION_KEY_AT_WALL: '1' };
const KEY = 'dch_trial_REPLICAKEY0001';
const wall = () => ({ content: [{ type: 'text', text: 'preview' }, { type: 'text', text: 'Source: DC Hub (dchub.cloud)' }],
  structuredContent: { preview_only: true, upgrade_required: true, for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' } } });
let n = 0;
async function minted() {
  process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
  const sid = 'skw-rep-' + (++n) + '-0123456789abcdef0123456789';
  S._sessionMetaForTest().set(sid, { platform: 'claude-code' });
  const c = { session_id: sid, platform: 'claude-code', client_ip: '203.0.113.' + n, user_agent: 'claude-code/2.0' };
  S._sessionKeyAtWallStep(wall(), 'search', c, { mint: async () => ({ ok: true, api_key: KEY }), env: ON });
  await new Promise((r) => setTimeout(r, 5));
  expect(S._sessionMetaForTest().get(sid).skw_key).toBe(KEY);
  return c;
}
const text = (r) => r.content.map((b) => b.text).join('\n');

describe('hand-over across replicas', () => {
  it('a call carrying no key (stateless, other replica) gets the key line', async () => {
    const c = await minted();
    const r = S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: null }, { env: ON });
    expect(text(r)).toContain('DC Hub made a key for this session: ' + KEY);
    expect(r.structuredContent.session_key.api_key).toBe(KEY);
    const again = S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: null }, { env: ON });
    expect(text(again)).not.toContain('made a key');
  });
  it('a call presenting a different key does not spend the hand-over; the next keyless call gets it', async () => {
    const c = await minted();
    const other = S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: 'dch_live_SOMEONEELSE' }, { env: ON });
    expect(JSON.stringify(other)).not.toContain(KEY);
    const r = S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: KEY }, { env: ON });
    expect(text(r)).toContain('DC Hub made a key for this session: ' + KEY);
  });
});
