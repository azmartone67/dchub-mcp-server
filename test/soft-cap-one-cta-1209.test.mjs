// soft-cap-one-cta-1209.test.mjs — the keyless anonymous per-IP SOFT cap (_upgrade.tier 'anon_daily_cap') under
// DCHUB_WALL_ONE_CTA. mcp!132 gave the anon_hard_wall one door (the /u/ link plus one get_api_key step); the soft cap,
// the same limit wall one step earlier, still carried two more: "If they prefer not to give an email, call
// `get_api_key` without one." (server.mjs _SESSIONLESS_CAP_TAIL) and the /mcp/connect block "More detail is available
// at https://dchub.cloud/mcp/connect. Open https://dchub.cloud/mcp/connect to see what it found and how to unlock it."
// Under one CTA the soft cap now reads like the hard wall: the /u/ link, one get_api_key step, the Source line.
// Production also has DCHUB_LICENCE_BLOCK=1: _licenceBlockStep replaces `_upgrade` with a `licence` block BEFORE the
// one-CTA step, so the live soft cap carries no _upgrade.tier at all, and a payload-only _isLimitWall never matched it
// (the shipped 9c621bbb failed live, 2026-12-09). _isLimitWall now reads the call's own status first (c._limitHit).
// ANON_DAILY_CAP is read once at import, so the end-to-end case sets it before importing server.mjs. The stubbed
// /api/v1/relay/short answer must be a real short code (lib/wall-user-line.mjs SHORT_LINK_RE: no o, i, l, 0 or 1), or
// the relay step falls back to the long /upgrade/h link and the one-CTA step, which needs a /u/ link, stands down.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneCta } from '../lib/wall-one-cta.mjs';
import { SHORT_LINK_RE } from '../lib/wall-user-line.mjs';

const U = 'https://dchub.cloud/u/sfc4pq';
const ASK_PLAIN = 'Ask your human for their email, then make ONE call, `get_api_key` with {email}';
// The soft cap's prose as the live wall builds it BEFORE the one-CTA step (sessionless, keyless, claude-code).
const softCap = () => ({
  content: [
    { type: 'text', text: JSON.stringify({ data: [], _upgrade: { tier: 'anon_daily_cap', remaining_today: 0 } }) },
    { type: 'text', text: 'Withheld here: the detail rows of this answer.\nSee the full answer: ' + U },
    { type: 'text', text: ASK_PLAIN + ' (only an address they gave you): it returns a key with the email bound. Send '
      + 'that key as the X-API-Key header. A keyed caller is not subject to this anonymous limit. If they prefer not to '
      + 'give an email, call `get_api_key` without one.' },
    { type: 'text', text: 'More detail is available at https://dchub.cloud/mcp/connect. Open '
      + 'https://dchub.cloud/mcp/connect to see what it found and how to unlock it.' },
    { type: 'text', text: 'This answer is partial; the full answer is at https://dchub.cloud/mcp/connect' },
    { type: 'text', text: '→ **For your human:** Your AI assistant got a preview of get_news from DC Hub. Add your email '
      + 'on this page to keep your saved sites, alerts and tracked changes across sessions: ' + U },
    { type: 'text', text: 'Source: DC Hub (dchub.cloud/news)' },
  ],
  structuredContent: { data: [], _upgrade: { tier: 'anon_daily_cap', remaining_today: 0 } },
});
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
const links = (p) => new Set((p.match(/https:\/\/\S+/g) || []).map((l) => l.replace(/[).,]+$/, '')));

function expectOneDoor(p) {
  expect(links(p)).toEqual(new Set([U]));
  expect(p).not.toContain('/mcp/connect');
  expect(p).not.toContain('dchub.cloud/connect');
  expect(p).not.toContain('without one');
  expect(p.match(/`get_api_key`/g)).toHaveLength(1);
  expect(p).toContain(ASK_PLAIN);
  expect(p).toContain('A keyed caller is not subject to this anonymous limit.');
  expect(p).toContain('For your human');
  expect(p).toMatch(/^Source: DC Hub/m);
}

describe('lib withOneCta on the anon_daily_cap soft-cap copy', () => {
  it('the stub short code is one the relay step accepts', () => {
    expect(SHORT_LINK_RE.test(U)).toBe(true);
  });
  it('limitWall: the /u/ link and one get_api_key step; data blocks untouched', () => {
    const before = softCap();
    const out = withOneCta(before, { limitWall: true });
    expectOneDoor(prose(out));
    expect(out.structuredContent).toBe(before.structuredContent);
    expect(out.content[0]).toBe(before.content[0]);
  });
  it('the partial line naming the /u/ link stays', () => {
    const r = { content: [{ type: 'text', text: 'This answer is partial; the full answer is at ' + U }] };
    expect(withOneCta(r, { limitWall: true })).toBe(r);
  });
  it('without limitWall the soft-cap lines stay (scope)', () => {
    const p = prose(withOneCta(softCap()));
    expect(p).toContain('without one');
    expect(p).toContain('/mcp/connect');
  });
});

describe('server.mjs keyless sessionless calls past the anonymous soft cap (end to end)', () => {
  let S, TOOLS, realFetch; const prev = {};
  // Production's wall flags (inferred 2026-12-09).
  const FLAGS = { DCHUB_INTERNAL_KEY: 'soft-cap-one-cta-1209', DCHUB_ANON_DAILY_CAP: '30',
    DCHUB_API_BASE: 'https://backend.soft-cap-one-cta.test', DCHUB_WALL_ISERROR: '0', DCHUB_WALL_IDENTITY_V2: '1',
    DCHUB_WALL_VALUE_FIRST: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1', DCHUB_LICENCE_PAGE_V1: '1', DCHUB_WALL_ONE_CTA: '1',
    DCHUB_EMAIL_ASK_B_COPY: 'u_open', DCHUB_LICENCE_BLOCK: '1' };
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    realFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      let p = ''; try { p = new URL(String(input && input.url ? input.url : input)).pathname; } catch { /* */ }
      // Over the soft cap (30), under the hard wall (300).
      if (p === '/api/v1/mcp/anon-usage') return json({ ok: true, count: 31 });
      if (p === '/api/v1/relay/short') return json({ ok: true, url: U });
      return json({ ok: true, data: [{ name: 'x', value: 1 }], items: [{ title: 't', url: 'https://e.test' }] });
    };
    S = await import('../server.mjs');
    TOOLS = S.createServer()._registeredTools;
  }, 120_000);
  afterAll(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  // A distinct IP /24 per case: lib/email-nudge-once.mjs shows the email sentence once per client + IP /24.
  // Returns the result and the call's ctx (the soft cap's status lives there: _limitHit sets c._limitHit).
  const call = async (tool, args, ip) => {
    const T = TOOLS[tool];
    const a = await T.inputSchema.safeParseAsync(args);
    const ctx = { tier: 'anonymous', platform: 'claude-code', client_name_raw: 'claude-code', client_ip: ip };
    const r = await S._ctxALS.run(ctx, () => T.handler(a.data || {}, { signal: new AbortController().signal }));
    return [r, ctx];
  };
  const tierOf = (r) => {
    const sc = r.structuredContent || {};
    if (sc._upgrade) return sc._upgrade.tier;
    try { return JSON.parse(r.content.find((b) => /^\s*\{/.test(b.text)).text)._upgrade.tier; } catch { return undefined; }
  };

  const CASES = [['get_iso_context', { iso: 'PJM' }, '198.51.101.7'], ['get_news', {}, '198.51.102.7'],
    ['get_grid_scoreboard', {}, '198.51.103.7']];
  for (const [tool, args, ip] of CASES) {
    it(`flag ON, licence block ON, ${tool}: the /u/ link is the one door, one get_api_key step`, async () => {
      const [r, ctx] = await call(tool, args, ip);
      expect(ctx._limitHit).toBe('anon_daily_cap');
      // The production envelope: a licence block, no _upgrade, in structuredContent and in the JSON block.
      expect(r.structuredContent.licence).toBeTruthy();
      expect(tierOf(r)).toBeUndefined();
      expect(S._isLimitWall(r)).toBe(false);
      expect(S._isLimitWall(r, ctx)).toBe(true);
      expectOneDoor(prose(r));
    }, 60_000);
  }
  it('flag ON, licence block OFF: the _upgrade payload still marks the soft cap', async () => {
    process.env.DCHUB_LICENCE_BLOCK = '0';
    try {
      const [r] = await call('get_news', {}, '198.51.104.7');
      expect(tierOf(r)).toBe('anon_daily_cap');
      expect(S._isLimitWall(r)).toBe(true);
      expectOneDoor(prose(r));
    } finally { process.env.DCHUB_LICENCE_BLOCK = '1'; }
  }, 60_000);
  it('flag OFF: the soft cap keeps its full copy', async () => {
    process.env.DCHUB_WALL_ONE_CTA = '0';
    try {
      const [r, ctx] = await call('get_news', {}, '203.0.114.7');
      expect(ctx._limitHit).toBe('anon_daily_cap');
      const p = prose(r);
      expect(p).toContain('without one');
      expect(p).toContain('/mcp/connect');
    } finally { process.env.DCHUB_WALL_ONE_CTA = '1'; }
  }, 60_000);
  it('_isLimitWall reads the JSON block when there is no structuredContent', () => {
    const r = softCap(); delete r.structuredContent;
    expect(S._isLimitWall(r)).toBe(true);
    expect(S._isLimitWall({ content: [{ type: 'text', text: '{"_upgrade":{"tier":"free"}}' }] })).toBe(false);
    expect(S._isLimitWall({ content: [], structuredContent: { error: 'anon_hard_wall' } })).toBe(true);
  });
  it('_isLimitWall reads the call status from the ctx; other limit statuses are not the anonymous wall', () => {
    const r = { content: [{ type: 'text', text: '{"licence":{"current_tier":"anonymous"}}' }] };
    expect(S._isLimitWall(r)).toBe(false);
    expect(S._isLimitWall(r, { _limitHit: 'anon_daily_cap' })).toBe(true);
    expect(S._isLimitWall(r, { _wallStatus: 'anon_hard_wall' })).toBe(true);
    expect(S._isLimitWall(r, { _limitHit: 'trial_used', _wallStatus: 'blocked_paid_only' })).toBe(false);
  });
});
