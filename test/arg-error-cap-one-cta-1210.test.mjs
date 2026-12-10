// Grok QA 2026-12-10 (one-CTA sweep): a keyless call over the anonymous daily cap whose answer is the tool's own
// argument error ("iso required") carried the cap's claim line: "(without one also works)" and "More detail is
// available at dchub.cloud/connect", with no /u/ link (nothing was withheld). Under DCHUB_WALL_ONE_CTA the line
// is skipped (server.mjs _claimHandoffStep, _toolErrorAnswer); the agent fixes the call and the valid call gets
// the limit wall with its one door.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

const U = 'https://dchub.cloud/u/sfc4pq';
const FLAGS = { DCHUB_INTERNAL_KEY: 'arg-error-cap-1210', DCHUB_ANON_DAILY_CAP: '30',
  DCHUB_API_BASE: 'https://backend.arg-error-cap.test', DCHUB_WALL_ISERROR: '0', DCHUB_WALL_IDENTITY_V2: '1',
  DCHUB_WALL_VALUE_FIRST: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1', DCHUB_LICENCE_PAGE_V1: '1', DCHUB_WALL_ONE_CTA: '1',
  DCHUB_EMAIL_ASK_B_COPY: 'u_open', DCHUB_LICENCE_BLOCK: '1' };
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');

describe('over the anonymous cap, an argument-error answer under one CTA', () => {
  let S, TOOLS, realFetch; const prev = {};
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    realFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      let p = ''; try { p = new URL(String(input && input.url ? input.url : input)).pathname; } catch { /* */ }
      if (p === '/api/v1/mcp/anon-usage') return json({ ok: true, count: 31 });
      if (p === '/api/v1/relay/short') return json({ ok: true, url: U });
      return json({ ok: true });
    };
    S = await import('../server.mjs');
    TOOLS = S.createServer()._registeredTools;
  }, 120_000);
  afterAll(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  const call = async (ip) => {
    const T = TOOLS.get_iso_context;
    const a = await T.inputSchema.safeParseAsync({});
    return S._ctxALS.run({ tier: 'anonymous', platform: 'claude-code', client_name_raw: 'claude-code', client_ip: ip },
      () => T.handler(a.data || {}, { signal: new AbortController().signal }));
  };

  it('flag ON: the tool error stands alone (no cap line, no /connect, no no-email exit)', async () => {
    const r = await call('198.51.100.121');
    expect(r.content[0].text).toContain('"error":"iso required"');
    const p = prose(r);
    expect(p).not.toMatch(/anonymous allowance/);
    expect(p).not.toContain('dchub.cloud/connect');
    expect(p).not.toContain('without one');
    expect(p).toContain('Source: DC Hub');
  });
  it('flag OFF: the cap line is unchanged (scope)', async () => {
    process.env.DCHUB_WALL_ONE_CTA = '0';
    try {
      const p = prose(await call('203.0.113.122'));
      expect(p).toMatch(/anonymous allowance/);
    } finally { process.env.DCHUB_WALL_ONE_CTA = '1'; }
  });
  it('_toolErrorAnswer: a tool error yes; a wall or a data answer no', () => {
    const t = (o) => S._toolErrorAnswer({ content: [{ type: 'text', text: JSON.stringify(o) }] });
    expect(t({ error: 'iso required' })).toBe(true);
    expect(S._toolErrorAnswer({ content: [], structuredContent: { error: 'invalid_iso' } })).toBe(true);
    for (const e of ['anon_hard_wall', 'paid_only', 'pro_required', 'full_access_required']) expect(t({ error: e })).toBe(false);
    expect(t({ ok: true, iso: 'PJM', sections: [] })).toBe(false);
    expect(S._toolErrorAnswer({ content: [{ type: 'text', text: 'plain prose' }] })).toBe(false);
  });
});
