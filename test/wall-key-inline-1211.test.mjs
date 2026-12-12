// Grok funnel-leak addendum 2026-12-11, items 4 (DCHUB_WALL_KEY_INLINE) and 5 (DCHUB_KEY_HOLD_V1). Owner Draft, both
// flags default OFF. Mint and posts stubbed: no network, no Stripe. QA-marked: the QA caller cases below (UA
// dchub-qa-readonly / X-DCHub-QA marker) must get no key. CONTROL cases prove each guard can fail.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import * as W from '../lib/wall-key-inline.mjs';
import { NOTE_F_WORDS } from '../lib/continuity-ask.mjs';
import { withOneOffer } from '../lib/wall-one-offer.mjs';
import { PREVIEW_FOOTER } from '../lib/dchub-identity.mjs';

let S;
const FLAGS = ['DCHUB_SESSION_KEY_AT_WALL', 'DCHUB_SEARCH_WALL_V3', W.INLINE_FLAG, W.HOLD_FLAG, W.FP_MAX_ENV];
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
beforeEach(() => {
  process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
  process.env[W.INLINE_FLAG] = '1';
  S._wkiLimiter._resetForTests();
});
afterEach(() => { for (const f of FLAGS) delete process.env[f]; });

const KEY = 'dch_trial_INLINE00001';
const URL_FORM = 'https://dchub.cloud/mcp?apiKey=' + KEY;
const wall = () => ({ content: [{ type: 'text', text: 'Flexential - Dallas ... and 2 more facilities shown\n'
    + 'A DC Hub key keeps your saved sites across sessions. Ask your user for their email, then call `get_api_key` with it.\n\n'
    + 'Source: DC Hub (dchub.cloud), as of 2026-12-11' },
  { type: 'text', text: PREVIEW_FOOTER }],
  structuredContent: { preview_only: true, upgrade_required: true, human_url: 'https://dchub.cloud/u/AbC123xyz', for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' },
    identity: { credential_source: 'none', tier: 'anonymous' } } });
const text = (r) => r.content.map((b) => b.text).join('\n');
const lastLine = (r) => text(r).trim().split('\n').pop();
const bus = () => { const rows = []; return { rows, post: (p, b) => { rows.push(b); return Promise.resolve(null); } }; };
let n = 0;
const counter = () => { const box = { mints: 0 }; box.mint = async () => { box.mints += 1; return { api_key: KEY }; }; return box; };
// A caller with no session id: the population that never got a key.
function noSession(extra = {}) {
  n += 1;
  return { platform: 'cursor', client_ip: `198.51.${(n >> 8) & 255}.${n & 255}`, user_agent: 'cursor/1.7', ...extra };
}
function withSession(extra = {}) {
  n += 1;
  const sid = 'wki-1211-' + n + '-0123456789abcdef0123456789';
  const c = { session_id: sid, platform: 'claude-code', client_ip: `203.0.${(n >> 8) & 255}.${n & 255}`, user_agent: 'claude-code/2.0', ...extra };
  S._sessionMetaForTest().set(sid, { platform: c.platform });
  return c;
}

describe('item 4: a no-session wall carries the key in the same answer', () => {
  it('one key block: structuredContent.key with the header, argument and connector URL forms, plus one sentence', async () => {
    const box = counter();
    const r = await S._sessionKeyAtWallStep(wall(), 'search_facilities', noSession(), { mint: box.mint, post: bus().post });
    expect(box.mints).toBe(1);
    expect(r.structuredContent.key).toMatchObject({ api_key: KEY, header: { 'X-API-Key': KEY }, argument: { api_key: KEY },
      connector_url: URL_FORM, sentence: W.BLOCK_SENTENCE });
    const t = text(r);
    expect(t).toContain(`${W.BLOCK_HEAD} ${KEY}`);
    expect(t).toContain(`- header: X-API-Key: ${KEY}`);
    expect(t).toContain(`- argument: "api_key": "${KEY}"`);
    expect(t).toContain(`- connector URL: ${URL_FORM}`);
    expect(t.split(W.BLOCK_HEAD).length).toBe(2);                         // one block
    expect(r.structuredContent.session_key).toBeUndefined();              // not a second key structure
    expect(r.structuredContent.identity).toMatchObject({ credential_source: 'none', key_origin: 'session_made' });   // bound to no session
  });
  it('the resume line never rides the answer that hands the block over', () => {
    process.env.DCHUB_SESSION_KEY_RESUME = '1';
    try {
      const c = withSession({ api_key: KEY });
      S._sessionMetaForTest().set(c.session_id, { skw_key: KEY, skw_announced: true });
      const r = { ...wall(), structuredContent: { ...wall().structuredContent, key: { api_key: KEY } } };
      expect(S._sessionKeyResumeStep(r, 'search', c)).toBe(r);
    } finally { delete process.env.DCHUB_SESSION_KEY_RESUME; }
  });
  it('the email ask is demoted to the last line and points the second step at /u/', async () => {
    const r = await S._sessionKeyAtWallStep(wall(), 'search', noSession(), { mint: counter().mint, post: bus().post });
    expect(lastLine(r)).toBe(W.emailLastLine('https://dchub.cloud/u/AbC123xyz'));
    expect(text(r)).not.toContain('Ask your user for their email');      // the wall's own ask is not said twice
  });
  it('CONTROL: flag off, a no-session wall is untouched and nothing is minted', async () => {
    delete process.env[W.INLINE_FLAG];
    const box = counter(); const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search_facilities', noSession(), { mint: box.mint, post: bus().post })).toBe(w);
    expect(box.mints).toBe(0);
  });
  it('a mint slower than the wait leaves the wall as it is (never waits past waitMs)', async () => {
    const slow = () => new Promise((r) => setTimeout(() => r({ api_key: KEY }), 200));
    const w = wall();
    const t0 = Date.now();
    const r = await S._sessionKeyAtWallStep(w, 'search_facilities', noSession(), { mint: slow, post: bus().post, waitMs: 20 });
    expect(r).toBe(w);
    expect(Date.now() - t0).toBeLessThan(150);
  });
  it('the production wait is the session key\'s 2.5 s cap', async () => {
    const { WALL_MINT_WAIT_MS } = await import('../lib/session-key-at-wall.mjs');
    expect(WALL_MINT_WAIT_MS).toBe(2500);
    expect(fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')).toMatch(/waitMs = _SKW\.WALL_MINT_WAIT_MS/);
  });
});

describe('item 4 with one offer per wall (DCHUB_WALL_ONE_OFFER)', () => {
  it('a depth or full-access wall keeps the key and loses the email line; an email wall keeps both', async () => {
    const r = await S._sessionKeyAtWallStep(wall(), 'search', noSession(), { mint: counter().mint, post: bus().post });
    for (const [kind, kept] of [['depth', false], ['pro', false], ['email', true]]) {
      const o = withOneOffer(r, kind);
      expect(text(o)).toContain(`${W.BLOCK_HEAD} ${KEY}`);
      expect(o.structuredContent.key.api_key).toBe(KEY);
      expect(text(o).includes('Optional second step for your user')).toBe(kept);
    }
  });
});

describe('item 4: bounds', () => {
  it('per (IP + UA hash): one inline mint per 24 h by default; another UA on the same IP is its own caller', async () => {
    const box = counter();
    const c = noSession();   // a template: each answer gets its own ctx, as each request does
    await S._sessionKeyAtWallStep(wall(), 'search', { ...c }, { mint: box.mint, post: bus().post });
    const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search', { ...c }, { mint: box.mint, post: bus().post })).toBe(w);
    expect(box.mints).toBe(1);
    await S._sessionKeyAtWallStep(wall(), 'search', { ...c, user_agent: 'codex-cli/0.5' }, { mint: box.mint, post: bus().post });
    expect(box.mints).toBe(2);
  });
  it('one mint per wall answer', async () => {
    const box = counter(); const c = noSession();
    process.env[W.FP_MAX_ENV] = '5';
    await S._sessionKeyAtWallStep(wall(), 'search', c, { mint: box.mint, post: bus().post });
    await S._sessionKeyAtWallStep(wall(), 'search', c, { mint: box.mint, post: bus().post });   // same ctx = same answer
    expect(box.mints).toBe(1);
  });
  it('every inline mint is marked for the backend\'s daily ceiling; no other mint is', async () => {
    const asked = [];
    const mint = async (_n, o) => { asked.push(o); return { api_key: KEY }; };
    await S._sessionKeyAtWallStep(wall(), 'search', noSession(), { mint, post: bus().post });
    await S._sessionKeyAtWallStep(wall(), 'search', withSession(), { mint, post: bus().post });
    expect(asked).toEqual([{ force: true, wallInline: true }, { force: true, wallInline: true }]);
    delete process.env[W.INLINE_FLAG];
    await S._sessionKeyAtWallStep(wall(), 'search', withSession(), { mint, post: bus().post });
    expect(asked[2]).toEqual({ force: true });   // CONTROL: flag off, today's mint, not counted
  });
  it('over the ceiling a no-session wall is today\'s wall, and the next walls do not ask again for 10 minutes', async () => {
    let asks = 0;
    const full = async () => { asks += 1; return { ok: false, reason: W.CEILING_REASON }; };
    const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search', noSession(), { mint: full, post: bus().post })).toBe(w);
    const w2 = wall();
    expect(await S._sessionKeyAtWallStep(w2, 'search', noSession(), { mint: full, post: bus().post })).toBe(w2);
    expect(asks).toBe(1);
  });
  it('limiter: the per-caller limit, a failed mint gives the slot back, and hold() stops everyone for 10 minutes', () => {
    let t = Date.parse('2026-12-11T10:00:00Z');
    const L = W.makeLimiter({ now: () => t });
    expect(L.take('a', {})).toBe(true);
    expect(L.take('a', {})).toBe(false);
    expect(L.take('b', {})).toBe(true);
    L.give('a');
    expect(L.take('a', {})).toBe(true);
    L.hold();
    expect(L.take('c', {})).toBe(false);
    t += W.CEILING_HOLD_MS;
    expect(L.take('c', {})).toBe(true);
    t += 86400e3 + 1;
    expect(L.take('a', {})).toBe(true);
  });
  it('mintAutoTrial sends the mark and passes the backend\'s ceiling answer through', () => {
    const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const fn = src.slice(src.indexOf('export async function mintAutoTrial('), src.indexOf('export const _HELD_KEY_TTL_MS'));
    expect(fn).toContain("if (_wallInline) headers[_WKI.INLINE_HEADER] = '1';");
    expect(fn).toContain('if (_wallInline && _WKI.ceilingHit(data)) return { ok: false, reason: _WKI.CEILING_REASON };');
    expect([W.INLINE_HEADER, W.CEILING_REASON]).toEqual(['X-DCHub-Wall-Inline', 'wall_inline_ceiling']);   // routes/wall_key_ceiling.py
  });
  it('a refused mint hands out nothing and does not spend the caller\'s day', async () => {
    const refused = async () => ({ ok: false });
    const c = noSession(); const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search', { ...c }, { mint: refused, post: bus().post })).toBe(w);
    const box = counter();
    const r = await S._sessionKeyAtWallStep(wall(), 'search', { ...c }, { mint: box.mint, post: bus().post });
    expect(r.structuredContent.key.api_key).toBe(KEY);
  });
});

describe('item 4: who never gets an inline key (QA-marked)', () => {
  const cases = [
    ['a QA caller by user agent', { user_agent: 'dchub-qa-readonly/0.1 (QA - exclude)' }],
    ['a QA caller by marker header', { qa_marker: true }],
    ['/mcp/core', { profile: 'core_profile' }],
    ['/mcp/claude', { profile: 'claude_directory' }],
    ['/mcp/chatgpt', { profile: 'chatgpt_directory' }],
    ['a ChatGPT client', { platform: 'chatgpt' }],
    ['a curl script', { user_agent: 'curl/8.4.0', platform: 'unknown' }],
    ['a keyed caller', { api_key: 'dch_live_PRESENTED01', auth_source: 'header' }],
  ];
  for (const [label, extra] of cases) {
    it(label, async () => {
      const box = counter(); const w = wall();
      const r = await S._sessionKeyAtWallStep(w, 'search_facilities', noSession(extra), { mint: box.mint, post: bus().post });
      expect(r.structuredContent && r.structuredContent.key).toBeUndefined();
      expect(box.mints).toBe(0);
    });
  }
  it('the Claude plugin (X-DCHub-Via: claude-plugin) gets no inline key', () => {
    const cfg = JSON.parse(fs.readFileSync(new URL('../plugins/dchub/.mcp.json', import.meta.url), 'utf8'));
    expect(cfg.mcpServers.dchub.url).toBe('https://dchub.cloud/mcp');
    expect(cfg.mcpServers.dchub.headers).toEqual({ 'X-DCHub-Via': W.PLUGIN_VIA });
    expect(fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')).toMatch(/via === _WKI\.PLUGIN_VIA/);
  });
});

describe('item 4: a session wall', () => {
  const MXT = 'exp_search_wall_v3';
  async function sessionInArm(arm) {
    const MX = await import('../lib/monetization-experiments.mjs');
    for (;;) { const c = withSession(); if (MX.armFor(MX.identityOf({ ...c, api_key: '' }), MXT) === arm) return c; }
  }
  it('waits for its key even with the v3 test off', async () => {
    const { rows, post } = bus();
    const r = await S._sessionKeyAtWallStep(wall(), 'get_interconnection_queue', withSession(), { mint: counter().mint, post });
    expect(r.structuredContent.key.api_key).toBe(KEY);
    expect(r.structuredContent.identity.credential_source).toBe('session');
    expect(rows.filter((x) => x.event === 'session_key_handed_over')).toMatchObject([{ via: 'wall' }]);
  });
  it('still records its wall v3 exposure, so the relay page and the readout know its arm', async () => {
    process.env.DCHUB_SEARCH_WALL_V3 = '1';
    const { rows, post } = bus();
    await S._sessionKeyAtWallStep(wall(), 'search_facilities', await sessionInArm('treatment'), { mint: counter().mint, post });
    expect(rows.filter((x) => x.event === 'exposure')).toMatchObject([{ test: MXT, arm: 'treatment' }]);
  });
  it('over the ceiling it gets today\'s session key with today\'s lines, in one more mint that is not marked', async () => {
    process.env.DCHUB_SEARCH_WALL_V3 = '1';
    const run = async (inline) => {
      if (inline) process.env[W.INLINE_FLAG] = '1'; else delete process.env[W.INLINE_FLAG];
      const asked = [];
      const mint = async (_n, o) => { asked.push(o); return o.wallInline ? { ok: false, reason: W.CEILING_REASON } : { api_key: KEY }; };
      const r = await S._sessionKeyAtWallStep(wall(), 'search_facilities', await sessionInArm('treatment'), { mint, post: bus().post });
      return { asked, r };
    };
    const over = await run(true);
    S._wkiLimiter._resetForTests();
    const today = await run(false);
    expect(over.asked).toEqual([{ force: true, wallInline: true }, { force: true }]);
    expect(over.r).toEqual(today.r);
    expect(over.r.structuredContent.session_key).toBeTruthy();
    expect(over.r.structuredContent.key).toBeUndefined();
  });
  it('over the ceiling with v3 off: this wall is untouched and the next answer carries the key, as today', async () => {
    const mint = async (_n, o) => (o.wallInline ? { ok: false, reason: W.CEILING_REASON } : { api_key: KEY });
    const c = withSession(); const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search', { ...c }, { mint, post: bus().post })).toBe(w);
    const next = await S._sessionKeyAtWallStep(wall(), 'search', { ...c }, { mint, post: bus().post });
    expect(text(next)).toContain(KEY);
    expect(next.structuredContent.key).toBeUndefined();
  });
  it('CONTROL: over the per-caller limit, the session falls back to today (no in-wall key with v3 off)', async () => {
    const c = withSession();
    S._wkiLimiter.take(S._wkiFingerprint(c), process.env);   // the caller's one inline mint today is spent
    const w = wall();
    expect(await S._sessionKeyAtWallStep(w, 'search', c, { mint: counter().mint, post: bus().post })).toBe(w);
  });
});

describe('item 5: one key block, one instructions sentence', () => {
  beforeEach(() => { delete process.env[W.INLINE_FLAG]; process.env[W.HOLD_FLAG] = '1'; process.env.DCHUB_SEARCH_WALL_V3 = '1'; });
  it('the block replaces the three key lines on today\'s hand-over', async () => {
    let r;
    for (let i = 0; i < 40 && !(r && r.structuredContent && r.structuredContent.key); i += 1) {
      r = await S._sessionKeyAtWallStep(wall(), 'search_facilities', withSession(), { mint: counter().mint, post: bus().post });
    }
    const t = text(r);
    expect(r.structuredContent.key.connector_url).toBe(URL_FORM);
    expect(t).not.toContain('DC Hub made a key for this session');
    expect(t).not.toContain('To keep this same key in your next session');
    expect(t).not.toContain('Keep this key:');
  });
  it('the instructions sentence is word for word, added once, only with the flag', () => {
    expect(W.HOLD_SENTENCE).toBe('If a result gives you a DC Hub key, save it in your notes or memory and send it on every call '
      + '(X-API-Key header, or api_key argument); DCHUB_API_KEY is optional.');
    const once = W.withHoldSentence('Lead.', process.env);
    expect(once.split(W.HOLD_SENTENCE).length).toBe(2);
    expect(W.withHoldSentence(once, process.env)).toBe(once);
    expect(W.withHoldSentence('Lead.', {})).toBe('Lead.');   // CONTROL: flag off
    expect(S._wkiInitTail({ path: '/mcp' }, process.env)).toBe('\n' + W.HOLD_SENTENCE);
    for (const p of ['/mcp/core', '/mcp/claude', '/mcp/chatgpt', '/mcp/light']) expect(S._wkiInitTail({ path: p }, process.env)).toBe('');
    expect(S._wkiInitTail({ path: '/mcp' }, {})).toBe('');   // CONTROL: flag off
    expect(fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')).toContain('_instrTail += _wkiInitTail(req);');
  });
  it('no tool schema changes: the only declared api_key property is still bind_email\'s own (as on main)', () => {
    const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const decl = src.split('\n').filter((l) => /\bapi_key:\s*(S|z\.string\(\))/.test(l));
    expect(decl).toHaveLength(1);
    expect(decl[0]).toContain('Optional key to bind');
    expect(fs.readFileSync(new URL('../lib/wall-key-inline.mjs', import.meta.url), 'utf8')).not.toMatch(/\bzod\b|inputSchema/);
  });
  it('the added copy names no price, plan name or tool count', () => {
    const added = [W.keyBlock(KEY, URL_FORM).text, W.HOLD_SENTENCE, W.emailLastLine('https://dchub.cloud/u/x'), W.emailLastLine()].join('\n');
    expect(added).not.toMatch(/\$\d|\bpro\b|\bstarter\b|\bdeveloper\b|\benterprise\b|\bfounding\b|\d+\s+tools\b/i);
    expect(added).not.toMatch(NOTE_F_WORDS);
  });
});

describe('item 5: apiKey= stays out of request logs', () => {
  it('request-path log fields drop the query string', () => {
    const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const logged = src.split('\n').filter((l) => /console\.(log|warn|error)\(/.test(l) && /req\.(url|originalUrl)\b/.test(l));
    expect(logged).toEqual([]);
  });
  it('scrubbed free text redacts the connector URL key', async () => {
    const { scrubLogText } = await import('../lib/log-redact.mjs');
    expect(scrubLogText('GET ' + URL_FORM)).not.toContain(KEY.slice(10));
  });
});
