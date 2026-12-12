// Grok key-handover paste 2026-12-06 (owner decisions Dec 5): wall v3 rolled out to every minting wall with a 10%
// holdout; the key, connect_url and the Keep-this-key block ride the wall itself, ABOVE the footers; the identity block
// of a session-key call is not "none". Mint and posts stubbed: no network. CONTROL cases prove each guard can fail.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import * as K from '../lib/session-key-at-wall.mjs';
import * as MX from '../lib/monetization-experiments.mjs';
import { NOTE_F_WORDS } from '../lib/continuity-ask.mjs';
import { appendBeforeFooter } from '../lib/keyless-return-ask.mjs';
import { PREVIEW_FOOTER } from '../lib/dchub-identity.mjs';

let S;
const FLAGS = ['DCHUB_SESSION_KEY_AT_WALL', 'DCHUB_SEARCH_WALL_V3'];
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
beforeEach(() => { MX._resetForTests(); process.env.DCHUB_SESSION_KEY_AT_WALL = '1'; process.env.DCHUB_SEARCH_WALL_V3 = '1'; });
afterEach(() => { for (const f of FLAGS) delete process.env[f]; });

const KEY = 'dch_trial_ROLLOUT0001';
// The live shape Grok saw: data, then "Source: DC Hub" inside the last data block, then the identity footer block.
const wall = () => ({ content: [{ type: 'text', text: 'Flexential - Dallas ... and 2 more facilities shown\n\nSource: DC Hub (dchub.cloud), as of 2026-12-05' },
  { type: 'text', text: PREVIEW_FOOTER }],
  structuredContent: { preview_only: true, upgrade_required: true, human_url: 'https://dchub.cloud/u/AbC123xyz', for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' },
    identity: { credential_source: 'none', tier: 'anonymous' } } });
const text = (r) => r.content.map((b) => b.text).join('\n');
const bus = () => { const rows = []; return { rows, post: (p, b) => { rows.push(b); return Promise.resolve(null); } }; };
const mint = async () => ({ api_key: KEY });
let n = 0;
function caller(arm, extra = {}) {
  for (;;) {
    n += 1;
    const sid = 'rollout-1206-' + n + '-0123456789abcdef0123456789';
    const c = { session_id: sid, platform: 'claude-code', client_ip: `203.0.${(n >> 8) & 255}.${n & 255}`, user_agent: 'claude-code/2.0', ...extra };
    if (arm && MX.armFor(MX.identityOf({ ...c, api_key: '' }), MX.SEARCH_WALL_V3) !== arm) continue;
    S._sessionMetaForTest().set(sid, { platform: c.platform });
    return c;
  }
}

describe('A1: the key rides the first wall, above the footers', () => {
  for (const tool of ['search_facilities', 'search', 'get_interconnection_queue', 'analyze_site']) {
    it(`on ${tool}: key, connect_url, persist, keep line, identity`, async () => {
      const { rows, post } = bus();
      const r = await S._sessionKeyAtWallStep(wall(), tool, caller('treatment'), { mint, post });
      const t = text(r);
      const sk = r.structuredContent.session_key;
      expect(sk).toMatchObject({ api_key: KEY, connect_url: 'https://dchub.cloud/mcp?apiKey=' + KEY, key_origin: 'session_made' });
      expect(sk.persist).toEqual({ url: sk.connect_url, header: 'X-API-Key: ' + KEY,
        config: { mcpServers: { dchub: { url: 'https://dchub.cloud/mcp', headers: { 'X-API-Key': KEY } } } } });
      expect(t).toContain('Keep this key: URL form https://dchub.cloud/mcp?apiKey=' + KEY);
      expect(t.indexOf('DC Hub made a key for this session')).toBeLessThan(t.indexOf('Source: DC Hub'));
      expect(t.indexOf('Keep this key')).toBeLessThan(t.indexOf('Source: DC Hub'));
      expect(r.content[r.content.length - 1].text).toBe(PREVIEW_FOOTER);
      expect(r.structuredContent.identity.credential_source).toBe('session');                       // A5
      expect(rows.filter((x) => x.event === 'session_key_handed_over')).toMatchObject([{ via: 'wall', tool }]);
      expect(rows.filter((x) => x.event === 'exposure')).toHaveLength(1);                           // attributed
    });
  }
  it('a caller outside the test audience (scripted) still gets the key in the wall, with no exposure row', async () => {
    const { rows, post } = bus();
    const r = await S._sessionKeyAtWallStep(wall(), 'search_facilities', caller('', { platform: 'roi' }), { mint, post });
    expect(r.structuredContent.session_key.connect_url).toContain('/mcp?apiKey=');
    expect(rows.filter((x) => x.event === 'exposure')).toEqual([]);
  });
  it('a caller the 90/10 split held out now gets the key in the wall; CONTROL flag off: nobody does', async () => {
    let c; do { c = caller(''); } while (MX.bucketFor(MX.identityOf({ ...c, api_key: '' }), MX.SEARCH_WALL_V3) < 90);
    const { rows, post } = bus();
    const r = await S._sessionKeyAtWallStep(wall(), 'search_facilities', c, { mint, post });
    expect(r.structuredContent.session_key.api_key).toBe(KEY);
    expect(rows.filter((x) => x.event === 'exposure')).toMatchObject([{ arm: 'treatment' }]);
    process.env.DCHUB_SEARCH_WALL_V3 = '0';
    const w2 = wall();
    expect(S._sessionKeyAtWallStep(w2, 'search_facilities', caller('treatment'), { mint, post: bus().post })).toBe(w2);
  });
  it('A2: two walls in one session make one key; a second session makes its own', async () => {
    let mints = 0; const counted = async () => { mints += 1; return { api_key: KEY + mints }; };
    const c = caller('treatment');
    await S._sessionKeyAtWallStep(wall(), 'search_facilities', c, { mint: counted, post: bus().post });
    await S._sessionKeyAtWallStep(wall(), 'search_facilities', { ...c, api_key: KEY + 1 }, { mint: counted, post: bus().post });
    expect(mints).toBe(1);
    await S._sessionKeyAtWallStep(wall(), 'search_facilities', caller('treatment'), { mint: counted, post: bus().post });
    expect(mints).toBe(2);
  });
  it('A4: no price, plan name, tool count or the f-word in the added lines', () => {
    const added = K.keyLineV3(KEY, 'https://dchub.cloud/mcp?apiKey=' + KEY, 'https://dchub.cloud/u/x') + '\n' + K.keepThisKeyLine(KEY, 'https://dchub.cloud/mcp?apiKey=' + KEY)
      + '\n' + K.identityWithSessionKey({}).means;
    expect(NOTE_F_WORDS.test(added)).toBe(false);
    expect(added).not.toMatch(/\$|\bpro\b|developer|starter|\b\d+\s+tools\b|\bfree\b/i);
  });
});

describe('appendBeforeFooter', () => {
  it('puts a line above the identity footer block and above a Source line ending the data block', () => {
    const r = appendBeforeFooter(wall(), 'LINE');
    expect(r.content).toHaveLength(2);
    expect(r.content[0].text).toBe('Flexential - Dallas ... and 2 more facilities shown\n\nLINE\n\nSource: DC Hub (dchub.cloud), as of 2026-12-05');
    expect(r.content[1].text).toBe(PREVIEW_FOOTER);
  });
  it('CONTROL: a block with no footer lines gets the line at its end, as before', () => {
    const r = appendBeforeFooter({ content: [{ type: 'text', text: 'data' }] }, 'LINE');
    expect(r.content[0].text).toBe('data\n\nLINE');
  });
});

describe('A5: identity of a call that runs on the session key', () => {
  it('says session, never names the key', () => {
    const id = S._identitySource({ auth_source: 'none', api_key: KEY, tier: 'free' });
    expect(id.credential_source).toBe('session');
    expect(id.key_origin).toBe('session_made');
    expect(JSON.stringify(id)).not.toContain(KEY);
  });
  it('CONTROL: a truly keyless call is still anonymous', () => {
    expect(S._identitySource({ auth_source: 'none' }).credential_source).toBe('none');
  });
});
