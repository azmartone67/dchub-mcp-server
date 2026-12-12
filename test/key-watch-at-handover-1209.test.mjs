// Grok -> Brain key retention 2026-12-09, fix 2 (DCHUB_KEY_WATCH_AT_HANDOVER, default OFF): the market the session's first
// wall asked about becomes the key's watch. The person-sentence names it and the session_key_handed_over row carries its
// slug (dchub-backend stores it; key_standing.top_market falls back to it). Mint and posts stubbed: no network.
// CONTROL cases (flag off, no market, an ISO, the holdout form) must carry no watch.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import * as K from '../lib/session-key-at-wall.mjs';
import * as MX from '../lib/monetization-experiments.mjs';
import { NOTE_F_WORDS } from '../lib/continuity-ask.mjs';
import { PREVIEW_FOOTER } from '../lib/dchub-identity.mjs';

let S;
const FLAGS = ['DCHUB_SESSION_KEY_AT_WALL', 'DCHUB_SEARCH_WALL_V3', 'DCHUB_KEY_WATCH_AT_HANDOVER'];
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
beforeEach(() => { MX._resetForTests(); process.env.DCHUB_SESSION_KEY_AT_WALL = '1'; process.env.DCHUB_SEARCH_WALL_V3 = '1'; });
afterEach(() => { for (const f of FLAGS) delete process.env[f]; });

const KEY = 'dch_trial_WATCH0001';
const WATCH_ON = { DCHUB_SESSION_KEY_AT_WALL: '1', DCHUB_SEARCH_WALL_V3: '1', DCHUB_KEY_WATCH_AT_HANDOVER: '1' };
const WATCH_OFF = { DCHUB_SESSION_KEY_AT_WALL: '1', DCHUB_SEARCH_WALL_V3: '1' };
const wall = () => ({ content: [{ type: 'text', text: 'preview\n\nSource: DC Hub (dchub.cloud), as of 2026-12-09' }, { type: 'text', text: PREVIEW_FOOTER }],
  structuredContent: { preview_only: true, upgrade_required: true, human_url: 'https://dchub.cloud/u/AbC123xyz', for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' },
    identity: { credential_source: 'none', tier: 'anonymous' } } });
const text = (r) => r.content.map((b) => b.text).join('\n');
const bus = () => { const rows = []; return { rows, post: (p, b) => { rows.push(b); return Promise.resolve(null); } }; };
const mint = async () => ({ api_key: KEY });
let n = 0;
function caller(arm) {
  for (;;) {
    n += 1;
    const sid = 'watch-1209-' + n + '-0123456789abcdef0123456789';
    const c = { session_id: sid, platform: 'claude-code', client_ip: `198.51.${(n >> 8) & 255}.${n & 255}`, user_agent: 'claude-code/2.0' };
    if (arm && MX.armFor(MX.identityOf({ ...c, api_key: '' }), MX.SEARCH_WALL_V3) !== arm) continue;
    S._sessionMetaForTest().set(sid, { platform: c.platform });
    return c;
  }
}
const handed = (rows) => rows.filter((x) => x.event === 'session_key_handed_over');

describe('the copy', () => {
  it('names the market, keeps every URL off a trailing period, and passes NOTE_F_WORDS', () => {
    const l = K.forYourUserLine('https://dchub.cloud/mcp?apiKey=k', 'https://dchub.cloud/u/x', 'Phoenix');
    expect(l).toContain('"DC Hub will keep Phoenix and tell your assistant what changed since today. To keep your DC Hub');
    expect(l).not.toMatch(/https:\/\/\S*\.(\s|"|$)/);
    expect(NOTE_F_WORDS.test(l)).toBe(false);
    expect(l).toContain('DCHUB_API_KEY is optional');
  });
  it('with no watch the sentence is exactly today\'s', () => {
    expect(K.forYourUserLine('U', 'H')).toBe('For your user, word for word: "To keep your DC Hub saved sites, alerts and tracked changes in your next chat, set your DC Hub connector URL to U (DCHUB_API_KEY is optional), or sign in to DC Hub once at H"');
    expect(K.forYourUserLine('U')).toBe('For your user, word for word: "To keep your DC Hub saved sites, alerts and tracked changes in your next chat, set your DC Hub connector URL to U (DCHUB_API_KEY is optional)"');
  });
  it('watchOf keeps markets with a plain slug only', () => {
    expect(K.watchOf({ kind: 'market', label: 'Phoenix' }, 'phoenix')).toEqual({ slug: 'phoenix', label: 'Phoenix' });
    expect(K.watchOf({ kind: 'iso', label: 'PJM' }, '')).toBeNull();
    expect(K.watchOf(null, 'phoenix')).toBeNull();
    expect(K.watchOf({ kind: 'market', label: 'X' }, 'bad slug;drop')).toBeNull();
  });
});

describe('the server step', () => {
  it('flag on, market call, key in the wall: the sentence names it, structuredContent and the row carry the slug', async () => {
    const { rows, post } = bus();
    const r = await S._sessionKeyAtWallStep(wall(), 'analyze_site', caller('treatment'), { mint, post, env: WATCH_ON, args: { market: 'Phoenix' } });
    expect(text(r)).toContain('DC Hub will keep Phoenix and tell your assistant what changed since today');
    expect(r.structuredContent.session_key.watch).toEqual({ market: 'phoenix', name: 'Phoenix' });
    expect(handed(rows)).toMatchObject([{ via: 'wall', watch_market: 'phoenix' }]);
  });
  it('CONTROL flag off: no sentence, no watch, no slug on the row', async () => {
    const { rows, post } = bus();
    const r = await S._sessionKeyAtWallStep(wall(), 'analyze_site', caller('treatment'), { mint, post, env: WATCH_OFF, args: { market: 'Phoenix' } });
    expect(r.structuredContent.session_key.api_key).toBe(KEY);
    expect(text(r)).not.toContain('DC Hub will keep');
    expect(r.structuredContent.session_key.watch).toBeUndefined();
    expect(handed(rows)[0].watch_market).toBeUndefined();
  });
  it('CONTROL an ISO-only call names nothing', async () => {
    const { rows, post } = bus();
    const r = await S._sessionKeyAtWallStep(wall(), 'get_interconnection_queue', caller('treatment'), { mint, post, env: WATCH_ON, args: { iso: 'PJM' } });
    expect(text(r)).not.toContain('DC Hub will keep');
    expect(handed(rows)[0].watch_market).toBeUndefined();
  });
  it('CONTROL wall v3 off (key on the next answer, no connector URL): no sentence, no slug', async () => {
    const { rows, post } = bus();
    const off = { ...WATCH_ON, DCHUB_SEARCH_WALL_V3: '0' };
    const c = caller('');
    const sid = c.session_id;
    S._sessionKeyAtWallStep(wall(), 'analyze_site', c, { mint, post, env: off, args: { market: 'Phoenix' } });
    await new Promise((r) => setTimeout(r, 5));
    const m = S._sessionMetaForTest().get(sid);
    const r2 = await S._sessionKeyAtWallStep(wall(), 'analyze_site', { ...c, api_key: m.api_key }, { mint, post, env: off, args: {} });
    expect(r2.structuredContent.session_key.api_key).toBe(KEY);
    expect(text(r2)).not.toContain('DC Hub will keep');
    expect(handed(rows)[0].watch_market).toBeUndefined();
  });
});
