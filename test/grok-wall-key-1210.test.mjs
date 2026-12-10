// Grok -> Brain key retention 2026-12-09, fix 3 (DCHUB_SESSION_KEY_GROK, default OFF; owner yes 2026-12-10): a Grok wall
// carries a minted session key in the wall itself, on the session's first wall only, at most one mint per Grok wall
// answer. The mint is marked for the backend's HARD daily cap (dchub-backend routes/grok_wall_cap). Mint and posts are
// stubbed: no network. CONTROL: flag off, Grok mints nothing (G3) and the wall is today's.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import * as K from '../lib/session-key-at-wall.mjs';
import { PREVIEW_FOOTER } from '../lib/dchub-identity.mjs';

let S;
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
afterEach(() => { delete process.env.DCHUB_SESSION_KEY_GROK; });

const KEY = 'dch_trial_GROKWALL01';
const ON = { DCHUB_SESSION_KEY_AT_WALL: '1', DCHUB_SESSION_KEY_GROK: '1' };
const OFF = { DCHUB_SESSION_KEY_AT_WALL: '1' };
const wall = () => ({ content: [{ type: 'text', text: 'preview\n\nSource: DC Hub (dchub.cloud), as of 2026-12-10' }, { type: 'text', text: PREVIEW_FOOTER }],
  structuredContent: { preview_only: true, upgrade_required: true, human_url: 'https://dchub.cloud/u/AbC123xyz', for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' },
    identity: { credential_source: 'none', tier: 'anonymous' } } });
const text = (r) => r.content.map((b) => b.text).join('\n');
const bus = () => { const rows = []; return { rows, post: (p, b) => { rows.push(b); return Promise.resolve(null); } }; };
let n = 0;
function grok() {
  n += 1;
  const sid = 'grokwall-1210-' + n + '-0123456789abcdef0123456789';
  const c = { session_id: sid, platform: 'grok', client_ip: `203.0.113.${n & 255}`, user_agent: 'grok/1.0' };
  S._sessionMetaForTest().set(sid, { platform: c.platform });
  return c;
}
function minter(key = KEY) {
  const calls = [];
  return { calls, mint: async (name, opts) => { calls.push(opts); return key ? { api_key: key } : null; } };
}

describe('the flag', () => {
  it('reads on/off and defaults OFF', () => {
    expect(K.grokKeyOn({})).toBe(false);
    expect(K.grokKeyOn({ DCHUB_SESSION_KEY_GROK: '0' })).toBe(false);
    expect(K.grokKeyOn({ DCHUB_SESSION_KEY_GROK: '1' })).toBe(true);
    expect(K.GROK_MAX_TRIES).toBe(1);
  });
});

describe('the server step', () => {
  it('flag on: the Grok wall carries the key and the person-sentence, and the mint is marked grokWall', async () => {
    const { rows, post } = bus();
    const m = minter();
    const r = await S._sessionKeyAtWallStep(wall(), 'analyze_site', grok(), { mint: m.mint, post, env: ON });
    expect(m.calls).toEqual([{ force: true, grokWall: true }]);
    expect(r.structuredContent.session_key.api_key).toBe(KEY);
    expect(text(r)).toContain('https://dchub.cloud/mcp?apiKey=' + KEY);
    expect(text(r)).toContain('For your user, word for word');
    expect(rows.filter((x) => x.event === 'session_key_handed_over')).toMatchObject([{ via: 'wall' }]);
  });
  it('one try per session: a refused mint is never retried on the next Grok wall', async () => {
    const m = minter(null);
    const c = grok();
    await S._sessionKeyAtWallStep(wall(), 'analyze_site', c, { mint: m.mint, post: bus().post, env: ON, waitMs: 50 });
    const r2 = await S._sessionKeyAtWallStep(wall(), 'analyze_site', c, { mint: m.mint, post: bus().post, env: ON, waitMs: 50 });
    expect(m.calls.length).toBe(1);
    expect(r2.structuredContent.session_key).toBeUndefined();
  });
  it('CONTROL flag off: a Grok wall asks for no grokWall mint and carries no key in the wall', async () => {
    const m = minter();
    const r = await S._sessionKeyAtWallStep(wall(), 'analyze_site', grok(), { mint: m.mint, post: bus().post, env: OFF, waitMs: 50 });
    expect(m.calls.every((o) => !o.grokWall)).toBe(true);
    expect(r.structuredContent.session_key).toBeUndefined();
  });
});

describe('mintAutoTrial', () => {
  const ctx = { platform: 'grok', session_id: 'g-mint-1210', client_ip: '203.0.113.9', user_agent: 'grok/1.0', api_key: null };
  async function run(opts) {
    const seen = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => { seen.push({ url: String(url), headers: { ...(init && init.headers) } });
      return { ok: true, json: async () => ({ ok: true, api_key: KEY }) }; };
    try { return { r: await S._ctxALS.run({ ...ctx }, () => S.mintAutoTrial('analyze_site', opts)), seen }; }
    finally { globalThis.fetch = realFetch; }
  }
  it('flag on + grokWall: Grok mints, and the request carries X-DCHub-Grok-Wall for the backend cap', async () => {
    process.env.DCHUB_SESSION_KEY_GROK = '1';
    const { r, seen } = await run({ force: true, grokWall: true });
    expect(r && r.api_key).toBe(KEY);
    expect(seen.length).toBe(1);
    expect(seen[0].headers['X-DCHub-Grok-Wall']).toBe('1');
  });
  it('CONTROL flag off: the same Grok-wall mint is refused (G3), no fetch', async () => {
    const { r, seen } = await run({ force: true, grokWall: true });
    expect(r).toBeNull();
    expect(seen.length).toBe(0);
  });
  it('CONTROL flag on but an ordinary forced mint: Grok is still refused (G3), no fetch', async () => {
    process.env.DCHUB_SESSION_KEY_GROK = '1';
    const { r, seen } = await run({ force: true });
    expect(r).toBeNull();
    expect(seen.length).toBe(0);
  });
});
