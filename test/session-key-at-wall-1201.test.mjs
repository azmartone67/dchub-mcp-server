// Growth stall 2026-12-01 item 2 (owner yes 2026-12-02): one key per MCP session, minted in the background at its first
// wall, bound to the session, handed over once. Flag DCHUB_SESSION_KEY_AT_WALL (default OFF). The mint is stubbed: no
// network. Each case can fail: the CONTROL cases (flag off, Grok, QA, a keyed session) must mint nothing.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import * as K from '../lib/session-key-at-wall.mjs';
import { NOTE_F_WORDS, KEY_KEEPS } from '../lib/continuity-ask.mjs';

let S;
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
afterEach(() => { delete process.env.DCHUB_SESSION_KEY_AT_WALL; });

const ON = { DCHUB_SESSION_KEY_AT_WALL: '1' };
const wall = () => ({ content: [{ type: 'text', text: 'preview' }, { type: 'text', text: 'Source: DC Hub (dchub.cloud)' }],
  structuredContent: { preview_only: true, upgrade_required: true, for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' } } });
const full = () => ({ content: [{ type: 'text', text: 'answer' }], structuredContent: { completeness: { status: 'full' } } });
let n = 0;
function session(extra = {}) {
  const sid = 'skw-test-' + (++n) + '-0123456789abcdef0123456789';
  S._sessionMetaForTest().set(sid, { platform: 'claude-code', ...extra });
  return { sid, c: { session_id: sid, platform: 'claude-code', client_ip: '203.0.113.' + n, user_agent: 'claude-code/2.0', ...extra } };
}
const flush = () => new Promise((r) => setTimeout(r, 5));

describe('the line and the state machine', () => {
  it('the key line names the key, KEY_KEEPS and DCHUB_API_KEY, and passes NOTE_F_WORDS', () => {
    const l = K.keyLine('dch_trial_abc123');
    expect(l).toContain('dch_trial_abc123');
    expect(l).toContain(KEY_KEEPS);
    expect(l).toContain('DCHUB_API_KEY is optional');
    expect(NOTE_F_WORDS.test(l)).toBe(false);
  });
  it('mints once, stops at MAX_TRIES, never with a key', () => {
    const m = {};
    expect(K.decide(m, { walled: true })).toBe('mint');
    expect(K.decide(m, { walled: true }), 'while minting').toBe(null);
    K.settle(m, null);
    expect(K.decide(m, { walled: true })).toBe('mint');
    K.settle(m, null);
    expect(K.decide(m, { walled: true }), 'tries spent').toBe(null);
    expect(K.decide({}, { walled: false }), 'no wall').toBe(null);
    expect(K.decide({}, { walled: true, keyed: true }), 'keyed').toBe(null);
  });
  it('a refused mint binds nothing', () => {
    const m = { skw_minting: true };
    expect(K.settle(m, { api_key: 'dch_trial_x' }, true)).toBe(false);
    expect(m.api_key).toBeUndefined();
  });
});

describe('the server step', () => {
  it('three walls in one session mint ONE key; the next answer hands it over once', async () => {
    process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
    let mints = 0;
    const mint = async () => { mints += 1; return { ok: true, api_key: 'dch_trial_SESSIONKEY0001' }; };
    const { sid, c } = session();
    const r1 = S._sessionKeyAtWallStep(wall(), 'search', c, { mint, env: ON });
    expect(JSON.stringify(r1)).not.toContain('dch_trial_');           // the request never waits on the mint
    await flush();
    expect(mints).toBe(1);
    const m = S._sessionMetaForTest().get(sid);
    expect(m.api_key).toBe('dch_trial_SESSIONKEY0001');
    // The next calls in the session run on the bound key (ctx carries it).
    const c2 = { ...c, api_key: m.api_key };
    const r2 = S._sessionKeyAtWallStep(wall(), 'search', c2, { mint, env: ON });
    expect(r2.content.map((b) => b.text).join('\n')).toContain('DC Hub made a key for this session: dch_trial_SESSIONKEY0001');
    expect(r2.content[r2.content.length - 1].text).toMatch(/^Source: DC Hub/);   // the footer stays last
    expect(r2.structuredContent.session_key.api_key).toBe('dch_trial_SESSIONKEY0001');
    const r3 = S._sessionKeyAtWallStep(wall(), 'search', c2, { mint, env: ON });
    expect(JSON.stringify(r3)).not.toContain('made a key');           // once
    await flush();
    expect(mints).toBe(1);
  });
  it('a new session mints its own key', async () => {
    process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
    let mints = 0;
    const mint = async () => { mints += 1; return { api_key: 'dch_trial_K' + mints }; };
    S._sessionKeyAtWallStep(wall(), 'search', session().c, { mint, env: ON });
    S._sessionKeyAtWallStep(wall(), 'search', session().c, { mint, env: ON });
    await flush();
    expect(mints).toBe(2);
  });
  it('CONTROL: flag off, a full answer, a keyed session, Grok, QA, ChatGPT, a plan step mint nothing', async () => {
    let mints = 0;
    const mint = async () => { mints += 1; return { api_key: 'dch_trial_NO' }; };
    S._sessionKeyAtWallStep(wall(), 'search', session().c, { mint, env: {} });
    process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
    S._sessionKeyAtWallStep(full(), 'search', session().c, { mint, env: ON });
    S._sessionKeyAtWallStep(wall(), 'search', session({ api_key: 'dch_live_x' }).c, { mint, env: ON });
    S._sessionKeyAtWallStep(wall(), 'search', { ...session().c, platform: 'chatgpt' }, { mint, env: ON });
    S._sessionKeyAtWallStep(wall(), 'search', { ...session().c, qa_marker: true }, { mint, env: ON });
    S._sessionKeyAtWallStep(wall(), 'search', { ...session().c, loopback_step: true }, { mint, env: ON });
    await flush();
    expect(mints).toBe(0);
  });
  it('the mint passes force (mintAutoTrial keeps every guard; Grok is refused inside it)', async () => {
    process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
    let seen = null;
    S._sessionKeyAtWallStep(wall(), 'search', session().c, { mint: async (t, o) => { seen = o; return null; }, env: ON });
    await flush();
    expect(seen).toEqual({ force: true });
  });
});
