// paid-only-one-cta-1209.test.mjs — the keyless PAYWALL (error paid_only, or pro_required / full_access_required on a
// Pro tool) under DCHUB_WALL_ONE_CTA. mcp!132 and the soft-cap fix gave the anonymous LIMIT walls one door (the /u/ link
// plus one get_api_key step). The paywall, reached under the anonymous cap (count 3 of 30), still carried, next to the
// /u/ link (reported on keyless get_tax_incentives {state:'TX'}, 2026-12-09):
//   "👤 **Tell your human:** only if you want higher limits — **the full answer** → https://dchub.cloud/mcp/connect
//    `get_tax_incentives` itself does not require it."
//   "Next step for your user (an email does not open the fields held back here): ... call `subscribe_digest` ..."
// and on other paywalled tools "For the full <what>, your user can open https://dchub.cloud/mcp/connect." or
// "This preview leaves out <what>. Open https://dchub.cloud/mcp/connect to see what your agent found. More detail is
// available at https://dchub.cloud/mcp/connect." Under one CTA the paywall keeps the /u/ link, the withheld description
// and one agent step (relay the /u/ link); the JSON block and structuredContent are untouched.
// The stubbed /api/v1/relay/short answer must be a real short code (no o, i, l, 0 or 1), or the relay falls back to the
// long /upgrade/h link and the one-CTA step, which needs a /u/ link, stands down.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneCta, DIGEST_ASK_RE } from '../lib/wall-one-cta.mjs';
import { SHORT_LINK_RE } from '../lib/wall-user-line.mjs';
import { floorOfferLine } from '../lib/wall-offer-floor.mjs';
import { digestAskLine } from '../lib/depth-digest-ask.mjs';

const U = 'https://dchub.cloud/u/sfc4pq';
const AGENT = '(agent) When a result is partial, show your user the human_message (or for_your_human) text and its link.';
const DIGEST = 'Next step for your user (an email does not open the fields held back here): "DC Hub can email you a weekly '
  + 'summary of what changed here." If they want it (only use an address they gave you), call `subscribe_digest` with '
  + 'that email and source "depth_wall"; double opt-in, one-click unsubscribe.';
// The paywall's prose as the live wall builds it BEFORE the one-CTA step (keyless get_tax_incentives, claude-code).
const paidWall = () => ({
  content: [
    { type: 'text', text: JSON.stringify({ error: 'paid_only', tool: 'get_tax_incentives', email_ask: { tool: 'subscribe_digest' } }) },
    { type: 'text', text: 'Withheld here: the detail rows of this answer.\nSee the full answer: ' + U },
    { type: 'text', text: '\u{1F464} **Tell your human:** only if you want higher limits — **the full answer** → '
      + 'https://dchub.cloud/mcp/connect `get_tax_incentives` itself does not require it.\n\n' + AGENT
      + ' Do not invent withheld numbers.' },
    { type: 'text', text: DIGEST },
    { type: 'text', text: 'This preview leaves out the full site recommendation with the scores behind it. Open '
      + 'https://dchub.cloud/mcp/connect to see what your agent found. More detail is available at '
      + 'https://dchub.cloud/mcp/connect.' },
    { type: 'text', text: 'For the full get grid data, your user can open https://dchub.cloud/mcp/connect.' },
    { type: 'text', text: '→ **For your human:** Your AI assistant got a preview of get_tax_incentives from DC Hub. Add '
      + 'your email on this page to keep your saved sites, alerts and tracked changes across sessions; the withheld '
      + 'fields need a DC Hub licence: ' + U },
    { type: 'text', text: 'Source: DC Hub (dchub.cloud/tax-incentives)' },
  ],
  structuredContent: { error: 'paid_only', tool: 'get_tax_incentives', email_ask: { tool: 'subscribe_digest' } },
});
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
const links = (p) => new Set((p.match(/https:\/\/\S+/g) || []).map((l) => l.replace(/[).,]+$/, '')));

function expectOneDoor(p) {
  expect(links(p)).toEqual(new Set([U]));
  expect(p).not.toContain('/mcp/connect');
  expect(p).not.toContain('dchub.cloud/connect');
  expect(p).not.toContain('subscribe_digest');
  expect(p).not.toContain('Tell your human');
  expect(p).not.toContain('get_api_key');
  expect(p).toContain(AGENT);
  expect(p).toContain('For your human');
  expect(p).toContain('See the full answer: ' + U);
}

describe('lib withOneCta on the paid_only paywall copy', () => {
  it('the stub short code is one the relay step accepts', () => {
    expect(SHORT_LINK_RE.test(U)).toBe(true);
  });
  it('paidWall: the /u/ link and one agent step; withheld text, Source line and data blocks stay', () => {
    const before = paidWall();
    const out = withOneCta(before, { paidWall: true });
    const p = prose(out);
    expectOneDoor(p);
    expect(p).toContain('This preview leaves out the full site recommendation with the scores behind it.');
    expect(p).toMatch(/^Source: DC Hub \(dchub\.cloud\/tax-incentives\)$/m);
    expect(out.structuredContent).toBe(before.structuredContent);
    expect(out.content[0]).toBe(before.content[0]);
  });
  it('a Tell-your-human line that names the /u/ link stays', () => {
    const r = { content: [{ type: 'text', text: '\u{1F464} **Tell your human:** only if you want higher limits — '
      + '**the full answer** → ' + U + ' `get_tax_incentives` itself does not require it.' }] };
    expect(withOneCta(r, { paidWall: true })).toBe(r);
  });
  it('without paidWall the paywall doors stay (scope)', () => {
    const p = prose(withOneCta(paidWall()));
    expect(p).toContain('subscribe_digest');
    expect(p).toContain('/mcp/connect');
    expect(p).toContain('Tell your human');
  });
  it('DIGEST_ASK_RE matches every built digest ask, and no email (bind_email) ask', () => {
    for (const line of [floorOfferLine('digest', { keyed: false }), floorOfferLine('digest', { keyed: true }),
      floorOfferLine('digest', { bound: true, depth: false }), digestAskLine('get_tax_incentives')]) {
      expect(line).toContain('subscribe_digest');
      expect(line.replace(DIGEST_ASK_RE, '')).toBe('');
    }
    const email = floorOfferLine('email', { keyed: false });
    expect(email.replace(DIGEST_ASK_RE, '')).toBe(email);
  });
  it('a limit wall offering both keeps get_api_key (the /u/ page step) and drops the digest ask', () => {
    const ask = 'Ask your human for their email, then make ONE call, `get_api_key` with {email} (only an address they '
      + 'gave you): it returns a key with the email bound.';
    const r = { content: [{ type: 'text', text: 'See the full answer: ' + U }, { type: 'text', text: ask },
      { type: 'text', text: DIGEST }] };
    const p = prose(withOneCta(r, { limitWall: true }));
    expect(p).toContain(ask);
    expect(p).not.toContain('subscribe_digest');
  });
});

describe('server.mjs keyless calls to paywalled tools under the anonymous cap (end to end)', () => {
  let S, TOOLS, realFetch; const prev = {};
  // Production's wall flags (owner, 2026-12-09), the licence block included.
  const FLAGS = { DCHUB_INTERNAL_KEY: 'paid-only-one-cta-1209', DCHUB_ANON_DAILY_CAP: '30',
    DCHUB_API_BASE: 'https://backend.paid-only-one-cta.test', DCHUB_WALL_ISERROR: '0', DCHUB_WALL_IDENTITY_V2: '1',
    DCHUB_WALL_VALUE_FIRST: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1', DCHUB_LICENCE_PAGE_V1: '1', DCHUB_WALL_ONE_CTA: '1',
    DCHUB_EMAIL_ASK_B_COPY: 'u_open', DCHUB_LICENCE_BLOCK: '1' };
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    realFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      let p = ''; try { p = new URL(String(input && input.url ? input.url : input)).pathname; } catch { /* */ }
      // Under the soft cap (30): the paywall itself, not the cap.
      if (p === '/api/v1/mcp/anon-usage') return json({ ok: true, count: 3 });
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
  const call = async (tool, args, ip) => {
    const T = TOOLS[tool];
    const a = await T.inputSchema.safeParseAsync(args);
    return S._ctxALS.run({ tier: 'anonymous', platform: 'claude-code', client_name_raw: 'claude-code', client_ip: ip },
      () => T.handler(a.data || {}, { signal: new AbortController().signal }));
  };
  const errorOf = (r) => {
    if (r.structuredContent && r.structuredContent.error) return r.structuredContent.error;
    try { return JSON.parse(r.content.find((b) => /^\s*\{/.test(b.text)).text).error; } catch { return undefined; }
  };

  // get_tax_incentives: the reported case (Tell-your-human /mcp/connect line + digest ask). get_grid_data: the
  // "For the full ..." form. get_dchub_recommendation: "Open ... to see what your agent found. More detail ...".
  // get_market_intel: the free-with-email form with no digest. compare_sites: the Pro wall (full_access_required).
  const CASES = [
    ['get_tax_incentives', { state: 'TX' }, '198.51.111.7', 'paid_only'],
    ['get_grid_data', {}, '198.51.112.7', 'paid_only'],
    ['get_dchub_recommendation', {}, '198.51.113.7', 'paid_only'],
    ['get_market_intel', {}, '198.51.114.7', 'paid_only'],
    ['compare_sites', { locations: '33.45,-112.07;39.04,-77.48' }, '198.51.115.7', 'full_access_required'],
  ];
  for (const [tool, args, ip, err] of CASES) {
    it(`flag ON, ${tool}: the /u/ link is the one door, one agent step`, async () => {
      const r = await call(tool, args, ip);
      expect(errorOf(r)).toBe(err);
      expect(S._isLimitWall(r)).toBe(false);
      expect(S._isPaidWall(r)).toBe(true);
      expectOneDoor(prose(r));
    }, 60_000);
  }
  it('flag OFF: the paywall keeps its full copy', async () => {
    process.env.DCHUB_WALL_ONE_CTA = '0';
    try {
      const r = await call('get_tax_incentives', { state: 'TX' }, '203.0.115.7');
      expect(errorOf(r)).toBe('paid_only');
      const p = prose(r);
      expect(p).toContain('subscribe_digest');
      expect(p).toContain('/mcp/connect');
    } finally { process.env.DCHUB_WALL_ONE_CTA = '1'; }
  }, 60_000);
  it('_isPaidWall reads the JSON block when there is no structuredContent', () => {
    const r = paidWall(); delete r.structuredContent;
    expect(S._isPaidWall(r)).toBe(true);
    expect(S._isPaidWall({ content: [{ type: 'text', text: '{"error":"anon_hard_wall"}' }] })).toBe(false);
    expect(S._isPaidWall({ content: [], structuredContent: { error: 'pro_required' } })).toBe(true);
  });
});
