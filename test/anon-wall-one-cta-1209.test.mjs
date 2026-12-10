// anon-wall-one-cta-1209.test.mjs — the keyless anon_hard_wall under DCHUB_WALL_ONE_CTA (live 2026-12-09, /mcp,
// analyze_site {lat: 40.51, lon: -79.20} from an IP past its anonymous daily limit).
//   1. `Ask your human: "" Then make ONE call`: lib/wall-one-cta.mjs EMAIL_ASK_RE took the get_api_key email-ask
//      sentence out of the quoted question of the agent's one-call line and left the quotes empty.
//   2. Grok QA P3: the wall still showed the /u/ link, /mcp/connect, get_api_key with an email, get_api_key without
//      one and "relay the link in human_url". Under one CTA: the /u/ link, plus one get_api_key step for the agent.
// ANON_DAILY_CAP is read once at import, so the end-to-end case sets it before importing server.mjs.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneCta, QUOTED_ASK_PLAIN } from '../lib/wall-one-cta.mjs';
import { EMAIL_ASK_LEAD } from '../lib/wall-identity-v2.mjs';

const U = 'https://dchub.cloud/u/jbt3rc';
const ASK = 'Share an email with get_api_key to keep this answer and get a daily change note.';
// The blocks the live wall had BEFORE the one-CTA step (its block 1 with the quoted ask still whole).
const hardWall = () => ({
  content: [
    { type: 'text', text: 'Withheld here: the detail rows of this answer.\nSee the full answer: ' + U },
    { type: 'text', text: 'For the full site analysis, your user can open https://dchub.cloud/mcp/connect.\n\n'
      + 'This IP has made many anonymous calls today. Anonymous access is paused for this IP until UTC midnight.\n\n'
      + 'Ask your human: "' + ASK + '" Then make ONE call, `get_api_key` with {email} (only an address they gave you): '
      + 'it returns a key with the email bound. Send that key as the X-API-Key header. A keyed caller is not subject to '
      + 'this anonymous limit. If they prefer not to give an email, call `get_api_key` without one. Save the key to your '
      + 'MCP config. To keep going today without a key, relay the link in human_url to your human (full access, no '
      + 'subscription).\n\n(agent) When a result is partial, show your user the human_message (or for_your_human) text '
      + 'and its link. Do not invent withheld numbers.' },
    { type: 'text', text: '→ **For your human:** Your AI assistant got a preview of analyze_site from DC Hub. Add your '
      + 'email on this page to keep your saved sites, alerts and tracked changes across sessions; the withheld fields '
      + 'need a DC Hub licence: ' + U },
  ],
  structuredContent: { error: 'anon_hard_wall', human_url: U },
});
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
const links = (p) => new Set((p.match(/https:\/\/\S+/g) || []).map((l) => l.replace(/[).,]+$/, '')));

function expectOneCta(p) {
  // Problem 1: the quoted ask is never emptied; it reads as the plain ask.
  expect(p).not.toContain('Ask your human: ""');
  expect(p).not.toMatch(/Ask your human: "\s*"/);
  expect(p).toContain('Ask your human for their email, then make ONE call, `get_api_key` with {email}');
  // Problem 2: one human door, the /u/ link; one agent step.
  expect(links(p)).toEqual(new Set([U]));
  expect(p).not.toContain('/mcp/connect');
  expect(p).not.toContain('without one');
  expect(p).not.toContain('relay the link in human_url');
  expect(p.match(/`get_api_key`/g)).toHaveLength(1);
  expect(p).toContain('For your human');
  expect(p).toContain('Anonymous access is paused for this IP until UTC midnight.');
}

describe('lib withOneCta on the anon_hard_wall copy', () => {
  it('the quoted email ask becomes the plain ask, never `Ask your human: ""` (every wall)', () => {
    const r = { content: [{ type: 'text', text: 'See ' + U + '.\n\nAsk your human: "' + ASK + '" Then make ONE call, `get_api_key`.' }] };
    expect(withOneCta(r).content[0].text).toBe('See ' + U + '.\n\n' + QUOTED_ASK_PLAIN + ' ONE call, `get_api_key`.');
    // An ask an earlier step already emptied reads the same plain form.
    const e = { content: [{ type: 'text', text: 'See ' + U + '. Ask your human: "" Then make ONE call.' }] };
    expect(withOneCta(e).content[0].text).toBe('See ' + U + '. ' + QUOTED_ASK_PLAIN + ' ONE call.');
    expect(ASK.startsWith(EMAIL_ASK_LEAD)).toBe(true);
  });
  it('limitWall: one human door (/u/) and one get_api_key step', () => {
    const out = withOneCta(hardWall(), { limitWall: true });
    expectOneCta(prose(out));
    expect(out.structuredContent).toEqual(hardWall().structuredContent);
  });
  it('without limitWall the other walls keep their lines (scope)', () => {
    const p = prose(withOneCta(hardWall()));
    expect(p).toContain('/mcp/connect');
    expect(p).not.toContain('Ask your human: ""');
  });
});

describe('server.mjs keyless analyze_site past the anonymous hard wall (end to end)', () => {
  let S, TOOLS, realFetch; const prev = {};
  const FLAGS = { DCHUB_INTERNAL_KEY: 'anon-wall-one-cta-1209', DCHUB_ANON_DAILY_CAP: '30',
    DCHUB_API_BASE: 'https://backend.anon-wall-one-cta.test', DCHUB_WALL_ISERROR: '0', DCHUB_WALL_IDENTITY_V2: '1',
    DCHUB_WALL_VALUE_FIRST: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1', DCHUB_LICENCE_PAGE_V1: '1', DCHUB_WALL_ONE_CTA: '1',
    DCHUB_LICENCE_BLOCK: '1' };
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    realFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      let p = ''; try { p = new URL(String(input && input.url ? input.url : input)).pathname; } catch { /* */ }
      if (p === '/api/v1/mcp/anon-usage') return json({ ok: true, count: 999 });
      if (p === '/api/v1/relay/short') return json({ ok: true, url: U });
      return json({});
    };
    S = await import('../server.mjs');
    TOOLS = S.createServer()._registeredTools;
  }, 120_000);
  afterAll(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  // A distinct IP per case: lib/email-nudge-once.mjs shows the email sentence once per client + IP /24.
  const call = async (ip) => {
    const T = TOOLS.analyze_site;
    const a = await T.inputSchema.safeParseAsync({ lat: 40.51, lon: -79.2 });
    return S._ctxALS.run({ tier: 'anonymous', platform: 'claude-code', client_name_raw: 'claude-code', client_ip: ip },
      () => T.handler(a.data || {}, { signal: new AbortController().signal }));
  };

  it('flag ON: no empty quoted ask, and the /u/ link is the one door', async () => {
    const r = await call('198.51.100.91');
    expect(r.structuredContent.error).toBe('anon_hard_wall');
    expectOneCta(prose(r));
  });
  it('flag OFF: the wall keeps its full copy (the quoted ask whole)', async () => {
    process.env.DCHUB_WALL_ONE_CTA = '0';
    try {
      const p = prose(await call('203.0.113.92'));
      expect(p).toContain('Ask your human: "' + ASK + '" Then make');
      expect(p).toContain('/mcp/connect');
    } finally { process.env.DCHUB_WALL_ONE_CTA = '1'; }
  });
});
