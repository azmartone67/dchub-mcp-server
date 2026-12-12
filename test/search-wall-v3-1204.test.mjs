// Grok -> Brain funnel brief 2026-12-04, items 1 to 3: exp_search_wall_v3 (DCHUB_SEARCH_WALL_V3), the resume line
// (DCHUB_SESSION_KEY_RESUME), the measurement client, the hand-over event. Both flags default OFF. The mint and the
// backend posts are stubbed: no network. CONTROL cases prove each guard can fail.
import { createHash } from 'node:crypto';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import * as K from '../lib/session-key-at-wall.mjs';
import * as MX from '../lib/monetization-experiments.mjs';
import { NOTE_F_WORDS } from '../lib/continuity-ask.mjs';

let S;
const FLAGS = ['DCHUB_SESSION_KEY_AT_WALL', 'DCHUB_SEARCH_WALL_V3', 'DCHUB_SESSION_KEY_RESUME'];
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
beforeEach(() => { MX._resetForTests(); process.env.DCHUB_SESSION_KEY_AT_WALL = '1'; process.env.DCHUB_SEARCH_WALL_V3 = '1'; });
afterEach(() => { for (const f of FLAGS) delete process.env[f]; });

const HUMAN = 'https://dchub.cloud/u/AbC123xyz';
const KEY = 'dch_trial_SEARCHWALL0001';
const wall = () => ({ content: [{ type: 'text', text: 'preview' }, { type: 'text', text: 'Source: DC Hub (dchub.cloud)' }],
  structuredContent: { preview_only: true, upgrade_required: true, human_url: HUMAN, for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' } } });
const text = (r) => r.content.map((b) => b.text).join('\n');
let n = 0;
// A caller in the wanted arm: the arm is the hash of its keyless identity (its IP), so walk IPs until one lands there.
function caller(arm, extra = {}) {
  for (;;) {
    n += 1;
    const sid = 'swv3-test-' + n + '-0123456789abcdef0123456789';
    const c = { session_id: sid, platform: 'claude-code', client_ip: `198.51.${100 + (n >> 8)}.${n & 255}`, user_agent: 'claude-code/2.0', ...extra };
    if (arm && MX.armFor(MX.identityOf({ ...c, api_key: '' }), MX.SEARCH_WALL_V3) !== arm) continue;
    S._sessionMetaForTest().set(sid, { platform: c.platform });
    return c;
  }
}
const bus = () => { const rows = []; const post = (path, body) => { rows.push({ path, ...body }); return Promise.resolve(null); }; return { rows, post }; };
const mint = async () => ({ api_key: KEY });

describe('the test', () => {
  it('has no holdout since 2026-12-12 (90/10 from 2026-12-06, 50/50 before), default off', () => {
    expect(MX.expOn(MX.SEARCH_WALL_V3, {})).toBe(false);
    expect(MX.FLAGS[MX.SEARCH_WALL_V3]).toBe('DCHUB_SEARCH_WALL_V3');
    const ids = Array.from({ length: 2000 }, (_, i) => 'ip-' + (i * 7919).toString(16).padStart(64, '0'));
    const share = ids.filter((i) => MX.armFor(i, MX.SEARCH_WALL_V3) === 'treatment').length / ids.length;
    expect(share).toBe(1);
  });
  it('arm B: the key, its connector URL and the relayable sentence ride the wall itself', async () => {
    const { rows, post } = bus();
    const c = caller('treatment');
    const r = await S._sessionKeyAtWallStep(wall(), 'search', c, { mint, post });
    expect(text(r)).toContain(KEY);
    expect(r.structuredContent.session_key).toMatchObject({ api_key: KEY, connect_url: 'https://dchub.cloud/mcp?apiKey=' + KEY });
    expect(text(r)).toContain(`use https://dchub.cloud/mcp?apiKey=${KEY} as the DC Hub connector URL`);
    expect(text(r)).toContain(`set your DC Hub connector URL to https://dchub.cloud/mcp?apiKey=${KEY} (DCHUB_API_KEY is optional), or sign in to DC Hub once at ${HUMAN}"`);
    expect(r.content[r.content.length - 1].text).toMatch(/^Source: DC Hub/);
    expect(rows.filter((x) => x.event === 'exposure')).toHaveLength(1);
    expect(rows.filter((x) => x.event === 'session_key_handed_over')).toMatchObject([{ via: 'wall', tool: 'search', api_key: KEY }]);
    // once per session: the next wall says it no more
    const again = await S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: KEY }, { mint, post });
    expect(text(again)).not.toContain(KEY);
  });
  it('flag off is the old wall: no key in it, the next answer has one, without the connector URL', async () => {
    process.env.DCHUB_SEARCH_WALL_V3 = '0';
    const { rows, post } = bus();
    const c = caller('');
    const w = wall();
    const r = S._sessionKeyAtWallStep(w, 'search', c, { mint, post });
    expect(r).toBe(w);                                             // not even a promise
    await new Promise((x) => setTimeout(x, 5));
    const next = S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: KEY }, { mint, post });
    expect(text(next)).toContain(K.keyLine(KEY));
    expect(next.structuredContent.session_key.connect_url).toBeUndefined();
    expect(rows.filter((x) => x.event === 'exposure')).toEqual([]);   // the test is off
    expect(rows.filter((x) => x.event === 'session_key_handed_over')).toMatchObject([{ via: 'next_answer' }]);
  });
  it('a slow mint never holds the wall: it answers at the limit and the next answer hands the key over with the URL', async () => {
    const { rows, post } = bus();
    const c = caller('treatment');
    let land; const slow = () => new Promise((r) => { land = () => r({ api_key: KEY }); });
    const t0 = Date.now();
    const r = await S._sessionKeyAtWallStep(wall(), 'search', c, { mint: slow, post, waitMs: 40 });
    expect(Date.now() - t0).toBeLessThan(400);
    expect(text(r)).not.toContain(KEY);
    land(); await new Promise((x) => setTimeout(x, 5));
    const next = S._sessionKeyAtWallStep(wall(), 'search', { ...c, api_key: KEY }, { mint, post });
    expect(next.structuredContent.session_key.connect_url).toContain('/mcp?apiKey=');
    expect(rows.filter((x) => x.event === 'session_key_handed_over')).toMatchObject([{ via: 'next_answer' }]);
  });
  it('a mint that lands at 1.5 s (production p75 1.37 s, p95 1.94 s) rides the wall with the default wait (was 800 ms, 2026-12-08)', async () => {
    const { rows, post } = bus();
    const c = caller('treatment');
    const at15 = () => new Promise((r) => setTimeout(() => r({ api_key: KEY }), 1500));
    const t0 = Date.now();
    const r = await S._sessionKeyAtWallStep(wall(), 'search', c, { mint: at15, post });
    const took = Date.now() - t0;
    expect(text(r)).toContain(KEY);
    expect(took).toBeLessThan(2400);   // the wait ends when the mint lands, not at the cap
    expect(K.WALL_MINT_WAIT_MS).toBeGreaterThanOrEqual(2000);
    expect(K.WALL_MINT_WAIT_MS).toBeLessThanOrEqual(3000);
  }, 10000);
  it('a failed or refused mint leaves the wall as it was', async () => {
    for (const bad of [async () => { throw new Error('x'); }, async () => null]) {
      const w = wall();
      expect(await S._sessionKeyAtWallStep(w, 'search', caller('treatment'), { mint: bad, post: bus().post })).toBe(w);
    }
  });
  it('CONTROL: flag off, Grok, a scripted caller, QA and a keyed caller are never exposed (any walled tool is, since 2026-12-06)', async () => {
    const { rows, post } = bus();
    const run = (c, tool = 'search') => S._sessionKeyAtWallStep(wall(), tool, c, { mint, post });
    process.env.DCHUB_SEARCH_WALL_V3 = '0'; await run(caller('treatment')); process.env.DCHUB_SEARCH_WALL_V3 = '1';
    await run(caller('treatment', { platform: 'grok' }));
    await run(caller('treatment', { platform: 'roi' }));
    await run(caller('treatment', { platform: 'pipeworx' }));
    await run(caller('treatment', { qa_marker: true }));
    await run(caller('', { api_key: 'dch_live_x' }));
    expect(rows.filter((x) => x.event === 'exposure')).toEqual([]);
  });
  it('a later call by an exposed caller is one tool_call row, however many sessions exposed it', () => {
    const { rows, post } = bus();
    const identity = 'ip-' + 'a'.repeat(64);
    MX.noteExposure(post, { test: MX.SEARCH_WALL_V3, identity, session_id: 's1', now: 1000 });
    MX.noteExposure(post, { test: MX.SEARCH_WALL_V3, identity, session_id: 's2', now: 2000 });
    MX.noteCall(post, { identity, session_id: 's3', tool: 'search', now: 3000 });
    MX.noteCall(post, { identity, session_id: 's3', tool: 'search', now: 3000 + 25 * 3600e3 });
    MX.noteCall(post, { identity: 'ip-' + 'b'.repeat(64), session_id: 's4', tool: 'search', now: 3000 });
    expect(rows.filter((x) => x.event === 'tool_call')).toHaveLength(1);
  });
  it('every exposure row carries the exact string its arm was hashed from; outcome rows do not (Grok fix 6)', () => {
    const { rows, post } = bus();
    const identity = 'ip-' + 'a'.repeat(64);
    MX.noteExposure(post, { test: MX.SEARCH_WALL_V3, identity, session_id: 's1', now: 1000 });
    MX.noteCall(post, { identity, session_id: 's1', tool: 'search', now: 3000 });
    const [exp] = rows.filter((x) => x.event === 'exposure');
    expect(exp.hash_input).toBe(identity + 'exp_search_wall_v3');
    const bucket = Number(BigInt('0x' + createHash('sha256').update(exp.hash_input).digest('hex').slice(0, 16)) % 100n);
    expect(bucket).toBe(MX.bucketFor(identity, MX.SEARCH_WALL_V3));
    const later = rows.filter((x) => x.event !== 'exposure');
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((x) => !('hash_input' in x))).toBe(true);
  });
});

describe('the measurement client', () => {
  it('is known by its user agent when the other replica tags the call mcp', async () => {
    const ua = 'mcp-geo-measurement/1.0 (academic network measurement; read-only search calls)';
    for (const over of [{ platform: 'mcp', user_agent: ua }, { platform: 'mcp', client_ua: ua }, { platform: 'mcp', user_agent: 'MCPInputContractMeasurement/1.0' },
      { platform: 'mcp', user_agent: 'mcp-ad-measurement/1.0 (academic research)' }]) {
      let mints = 0;
      const { rows, post } = bus();
      const c = caller('treatment', over);
      const w = wall();
      expect(await S._sessionKeyAtWallStep(w, 'search', c, { mint: async () => { mints += 1; return { api_key: KEY }; }, post })).toBe(w);
      expect(S._sessionKeyLeadStep(w, 'search', c)).toBe(w);
      expect([mints, rows.filter((x) => x.event === 'exposure').length]).toEqual([0, 0]);
    }
    let mints = 0;                                                   // CONTROL: the same tag with another user agent gets its key
    await S._sessionKeyAtWallStep(wall(), 'search', caller('treatment', { platform: 'mcp', user_agent: 'my-mcp-geo-measurement-fan/1.0' }),
      { mint: async () => { mints += 1; return { api_key: KEY }; }, post: bus().post });
    expect(mints).toBe(1);
  });
  it('gets no session key and no key line, whatever the flags say', async () => {
    let mints = 0;
    const c = caller('', { platform: 'mcp-geo-measurement', user_agent: 'mcp-geo-measurement/1.0 (academic network measurement; read-only search calls)' });
    const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search', c, { mint: async () => { mints += 1; return { api_key: KEY }; } })).toBe(w);
    expect(S._sessionKeyLeadStep(w, 'search', c)).toBe(w);
    expect(mints).toBe(0);
    const other = caller('', { platform: 'roi' });                 // CONTROL: scripted but unproven still gets its key
    S._sessionKeyAtWallStep(wall(), 'analyze_site', other, { mint: async () => { mints += 1; return { api_key: KEY }; } });
    await new Promise((x) => setTimeout(x, 5));
    expect(mints).toBe(1);
  });
});

describe('the lead step keeps one key line', () => {
  it('moves the arm B line whole to the top, once', async () => {
    const c = caller('treatment');
    const r = S._sessionKeyLeadStep(await S._sessionKeyAtWallStep(wall(), 'search', c, { mint, post: bus().post }), 'search', c);
    // the key, its connector URL for the agent and for the person, and the Keep-this-key line (URL, header, config)
    expect(text(r).split(KEY).length - 1).toBe(6);
    expect(r.content[0].text).toMatch(new RegExp('^DC Hub made a key for this session: ' + KEY));
    expect(r.content[0].text.split('\n')[1]).toMatch(/^Keep this key: URL form https:\/\/dchub\.cloud\/mcp\?apiKey=/);
    expect(r.content[0].text).toContain('For your user, word for word');
  });
});

describe('the resume line', () => {
  const step = (c, r = wall()) => S._sessionKeyResumeStep(r, 'search', c);
  it('is off by default', () => {
    const c = caller('', { api_key: KEY, auth_source: 'header' });
    const w = wall();
    expect(step(c, w)).toBe(w);
  });
  it('says it on a new session that presents the key, once, and never names the key', () => {
    process.env.DCHUB_SESSION_KEY_RESUME = '1';
    const c = caller('', { api_key: KEY, auth_source: 'header' });
    const r = step(c);
    expect(text(r)).toContain(K.RESUME_LINE);
    expect(text(r)).not.toContain(KEY);
    expect(text(step(c))).not.toContain(K.RESUME_LINE);
  });
  it('says it on a later wall of the session that made the key', () => {
    process.env.DCHUB_SESSION_KEY_RESUME = '1';
    const c = caller('', { api_key: KEY, auth_source: 'session' });
    S._sessionMetaForTest().set(c.session_id, { platform: 'claude-code', api_key: KEY, skw_key: KEY, skw_announced: true });
    expect(text(step(c))).toContain(K.RESUME_LINE);
    expect(text(step(c))).toContain(K.RESUME_LINE);                // every later wall
    const full = { content: [{ type: 'text', text: 'answer' }], structuredContent: { completeness: { status: 'full' } } };
    expect(step(c, full)).toBe(full);
  });
  it('CONTROL: a keyless caller, a durable key, a key no request presented and QA are never told it', () => {
    process.env.DCHUB_SESSION_KEY_RESUME = '1';
    for (const x of [{}, { api_key: 'dch_live_x', auth_source: 'header' }, { api_key: KEY, auth_source: 'session' },
      { api_key: KEY, auth_source: 'header', qa_marker: true }]) {
      const w = wall();
      expect(step(caller('', x), w), JSON.stringify(x)).toBe(w);
    }
  });
});

describe('copy rules', () => {
  it('no price, plan, trial or free; DC Hub; DCHUB_API_KEY is optional', () => {
    for (const l of [K.keyLineV3('dch_x_KEY', 'https://dchub.cloud/mcp?apiKey=dch_x_KEY', HUMAN), K.RESUME_LINE]) {
      expect(NOTE_F_WORDS.test(l), l).toBe(false);
      expect(/\b(free|trial|paid|plan|credits?)\b|[$]|\d+ tools/i.test(l), l).toBe(false);
      expect(/DC\s?Hub/.test(l)).toBe(true);
    }
    expect(K.keyLineV3('k', 'u')).toContain('DCHUB_API_KEY is optional');
  });
});

describe('the sentence for the person (Grok -> Brain 12-07 item 2, 2026-12-08)', () => {
  const CU = 'https://dchub.cloud/mcp?apiKey=dch_x_KEY';
  it('is always there and carries the connector URL, with no sign-in link too', () => {
    const l = K.keyLineV3('dch_x_KEY', CU);
    expect(l).toContain('For your user, word for word: "');
    expect(l.slice(l.indexOf('For your user'))).toContain(CU);
    expect(l.slice(l.indexOf('For your user'))).toContain('DCHUB_API_KEY is optional');
  });
  it('offers the sign-in link as the other way when the wall has one', () => {
    const l = K.keyLineV3('dch_x_KEY', CU, HUMAN);
    const forUser = l.slice(l.indexOf('For your user'));
    expect(forUser).toContain(CU);
    expect(forUser).toContain(HUMAN);
    expect(forUser.endsWith('"')).toBe(true);
  });
  it('never puts a period straight after a URL, so a copied URL stays clean', () => {
    for (const l of [K.keyLineV3('dch_x_KEY', CU), K.keyLineV3('dch_x_KEY', CU, HUMAN)]) {
      expect(l, l).not.toMatch(/https:\/\/\S*[^\s]\.(\s|"|$)/);
    }
  });
  it('is one line, so withKeyLead moves it whole', () => {
    expect(K.keyLineV3('dch_x_KEY', CU, HUMAN)).not.toContain('\n');
  });
});
