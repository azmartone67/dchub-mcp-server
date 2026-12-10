// keyline-depth-one-cta-1210.test.mjs — the last two extra doors on keyless walls under DCHUB_WALL_ONE_CTA (live
// 2026-12-10 after mcp!141, keyless, over the anonymous cap):
//  1. the key line (DCHUB_WALL_KEY_LINE_FIRST, lib/wall-key-line.mjs WALL_KEY_LINE) on the paywall (compare_sites
//     full_access_required) and the depth-gated previews (get_tax_incentives {state:'TX'}, get_dchub_recommendation)
//     ended "More at https://dchub.cloud/mcp/connect", a door beside the /u/ link. Under one CTA the tail goes; the
//     get_api_key {email} step stays.
//  2. the depth previews (preview_is_partial / trial_preview, not a paid_only error, so _isPaidWall missed them) kept
//     lib/depth-digest-ask.mjs digestAskLine ("An email does not open the fields this preview held back. ...
//     `subscribe_digest` ... one-click unsubscribe."). Under one CTA it goes, as on the limit and paid walls.
// The earlier repros ran 8 inferred flags with tier 'anonymous' and no session id, which serves get_tax_incentives as
// paid_only. Production serves keyless callers tier 'free' with an Mcp-Session-Id, and trial-check then serves the
// preview; FLAGS below is the full non-secret DCHUB_* set read from production on 2026-12-10, plus
// DCHUB_WALL_KEY_LINE_FIRST, which that read did not list but the live key line can only come from.
// The stubbed /api/v1/relay/short answer must be a real short code (no o, i, l, 0 or 1), or the relay falls back to the
// long /upgrade/h link and the one-CTA step, which needs a /u/ link, stands down.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneCta, KEY_LINE_TAIL_RE, DIGEST_ASK_RE } from '../lib/wall-one-cta.mjs';
import { WALL_KEY_LINE, WALL_KEY_LINE_KEYED, WALL_KEY_LINE_RE } from '../lib/wall-key-line.mjs';
import { OFFER_LINE } from '../lib/keyless-answer-first.mjs';
import { digestAskLine } from '../lib/depth-digest-ask.mjs';
import { SHORT_LINK_RE } from '../lib/wall-user-line.mjs';

const U = 'https://dchub.cloud/u/sfc4pq';
const CONNECT_KEY_LINE = WALL_KEY_LINE.replace('https://dchub.cloud/connect', 'https://dchub.cloud/mcp/connect');
const KEY_LINE_CUT = 'A DC Hub key keeps saved shortlists, alerts and tracked changes across sessions; it is optional. '
  + 'If your user wants one, ask for their email first, then call get_api_key.';
const DIGEST = digestAskLine('get_tax_incentives');
const FOR_HUMAN = '→ **For your human:** Your AI assistant got a preview of get_tax_incentives from DC Hub. Add your '
  + 'email on this page to keep your saved sites, alerts and tracked changes across sessions; the withheld fields need '
  + 'a DC Hub licence: ' + U;
// A depth-gated preview's prose as the live answer carried it BEFORE the one-CTA step.
const preview = () => ({
  content: [
    { type: 'text', text: 'Withheld here: the detail rows of this answer.\nSee the full answer: ' + U },
    { type: 'text', text: 'your human can open this with one payment of $5 or $10, no account: ' + U },
    { type: 'text', text: JSON.stringify({ ok: true, data: [{ name: 'x' }], preview_is_partial: true }) },
    { type: 'text', text: CONNECT_KEY_LINE + '\n' + DIGEST },
    { type: 'text', text: FOR_HUMAN },
    { type: 'text', text: 'Source: DC Hub (dchub.cloud/tax-incentives)' },
  ],
  structuredContent: { ok: true, preview_is_partial: true, trial_preview: true, tool: 'get_tax_incentives' },
});
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
const links = (p) => new Set((p.match(/https:\/\/\S+/g) || []).map((l) => l.replace(/[).,]+$/, '')));

describe('lib: the key line tail and the depth digest ask under one CTA', () => {
  it('the stub short code is one the relay step accepts', () => {
    expect(SHORT_LINK_RE.test(U)).toBe(true);
  });
  it('KEY_LINE_TAIL_RE cuts only the More-at tail, in every built form', () => {
    for (const l of [WALL_KEY_LINE, CONNECT_KEY_LINE, OFFER_LINE, CONNECT_KEY_LINE.replace('call get_api_key', 'call `get_api_key`'),
      CONNECT_KEY_LINE.replace('/mcp/connect', '/mcp/connect?via=mcp-wall&wall=connect')]) {
      const cut = l.replace(new RegExp(KEY_LINE_TAIL_RE.source, 'g'), '$1.');
      expect(cut).not.toMatch(/More at|connect/);
      expect(cut).toMatch(/then call `?get_api_key`?\.$/);
    }
    const keyed = WALL_KEY_LINE_KEYED.replace(new RegExp(KEY_LINE_TAIL_RE.source, 'g'), '$1.');
    expect(keyed).toMatch(/then call bind_email with this key and their email\.$/);
    expect(keyed).not.toContain('More at');
  });
  it('WALL_KEY_LINE_RE (offers_shown email_key) reads the cut line as the same key line', () => {
    for (const l of [KEY_LINE_CUT, CONNECT_KEY_LINE, WALL_KEY_LINE,
      WALL_KEY_LINE_KEYED.replace(/ More at \S+$/, '')]) {
      const m = (l + '\nnext line').match(new RegExp(WALL_KEY_LINE_RE.source, 'g'));
      expect(m).toHaveLength(1);
      expect('next line' + (l + '\nnext line').replace(new RegExp(WALL_KEY_LINE_RE.source, 'g'), '')).toBe('next line\nnext line');
    }
  });
  it('previewWall: the /u/ link and the get_api_key step; digest ask, its lead sentence and the tail go', () => {
    const before = preview();
    const out = withOneCta(before, { previewWall: true });
    const p = prose(out);
    expect(links(p)).toEqual(new Set([U]));
    expect(p).not.toContain('subscribe_digest');
    expect(p).not.toContain('An email does not open');
    expect(p).not.toContain('connect');
    expect(p).toContain(KEY_LINE_CUT);
    expect(p).toContain(FOR_HUMAN);
    expect(p).toContain('your human can open this with one payment of $5 or $10, no account: ' + U);
    expect(p).toMatch(/^Source: DC Hub \(dchub\.cloud\/tax-incentives\)$/m);
    expect(out.structuredContent).toBe(before.structuredContent);
    expect(out.content[2]).toBe(before.content[2]);
  });
  it('without previewWall the digest ask stays (scope); the key line tail goes on any one-CTA answer', () => {
    const p = prose(withOneCta(preview()));
    expect(p).toContain(DIGEST);
    expect(p).toContain(KEY_LINE_CUT);
    expect(p).not.toContain('/mcp/connect');
  });
  it('an answer with no /u/ link keeps every line (same object)', () => {
    const r = { content: [{ type: 'text', text: 'Answer.' }, { type: 'text', text: CONNECT_KEY_LINE + '\n' + DIGEST }] };
    expect(withOneCta(r, { previewWall: true })).toBe(r);
  });
  it('DIGEST_ASK_RE takes the whole digest ask, lead sentence included', () => {
    expect(DIGEST.replace(DIGEST_ASK_RE, '')).toBe('');
  });
});

describe('server.mjs keyless calls over the anonymous cap, full production flag set (end to end)', () => {
  let S, TOOLS, realFetch; const prev = {};
  const FLAGS = {
    DCHUB_ACCESS_STATUS_TOOL: '1', DCHUB_AGENT_HANDOFF_RESOLVE: '1', DCHUB_ANON_DAILY_CAP: '30', DCHUB_ASK_PAGES: '1',
    DCHUB_B2_SITE_HEADLINE: '0', DCHUB_BIND_RECEIPT_ARM: '1', DCHUB_CHALLENGE_AFTER_N: '1',
    DCHUB_CHATGPT_FIRST_FULL: '1', DCHUB_CHECKOUT_PREFILL_EMAIL: '0.', DCHUB_CLI_STARTER: '1',
    DCHUB_COMMERCIAL_WALL_CLIENTS: 'all', DCHUB_COOKBOOK_HINT: '1', DCHUB_EMAIL_ASK_AB: '1',
    DCHUB_EMAIL_ASK_B_COPY: 'u_open', DCHUB_EMAIL_DECISION_TOOL_DAILY_FULL: '10', DCHUB_EMAIL_HINT_V1: '1',
    DCHUB_EXP_UPGRADE_BLOCK: '1', DCHUB_GRID_HEADROOM_TIER: '1', DCHUB_HANDOFF_ELICIT: '1',
    DCHUB_HANDOFF_OVER_DIGEST: '1', DCHUB_INCONTEXT_CLAIM: '1', DCHUB_LEAN_LIST_DEFAULT: '1',
    DCHUB_LEAN_ON_REGISTRY_PATHS: '1', DCHUB_LICENCE_BLOCK: '1', DCHUB_LICENCE_PAGE_V1: '1',
    DCHUB_LIGHT_LIST_INSTRUCTIONS_V2: '1', DCHUB_LIGHT_ON_SOURCE_PATHS: '1', DCHUB_MCP_GET_SITE_CONTEXT: '1',
    DCHUB_MCP_RESOURCE: 'https://dchub.cloud/mcp', DCHUB_PACKS_B: '1', DCHUB_PACK_BUYS_DEPTH: '1',
    DCHUB_PACK_PRICE_LINE: '1', DCHUB_PAID_SELL_LINE: '1', DCHUB_PAYWALL_CONTRACT: 'ab',
    DCHUB_PER_PLATFORM_DESC_DISABLE: '0', DCHUB_PLANNER_DCPI_CLASSIFY_FIX: '1', DCHUB_PLAN_FACILITY_LEAD_V1: '1',
    DCHUB_PLAN_REPORT_LINK: '1', DCHUB_PLAN_REPORT_LINK_PROFILES: 'claude,chatgpt', DCHUB_PLAN_TIMEOUT_RETRY: '1',
    DCHUB_POTENTIAL_LAND: 'on', DCHUB_PREVIEW_ISERROR: '0', DCHUB_PROMPTS_LEAN_V1: '1', DCHUB_PRO_TRIAL_OFFER: '1',
    DCHUB_PRO_TRIAL_OFFER_PRO_WALL: '1', DCHUB_QUEUE_MOAT: '1', DCHUB_QUOTA_HINT: '1',
    DCHUB_RETENTION_PITCH_ENABLED: '1', DCHUB_RETURN_NUDGE: '1', DCHUB_RETURN_REWARD: '1',
    DCHUB_SAVE_MARKET_NUDGE: '1', DCHUB_SEARCH_WALL_V3: '1', DCHUB_SITE_FLOOD_V2: '1', DCHUB_SLIM_PROFILE_TEST: '1',
    DCHUB_STALE_SESSION_NOTIFY_ACCEPT: '1', DCHUB_STALE_SESSION_SERVE: '1', DCHUB_TRIAL_TOOL_DAILY_FULL: '2',
    DCHUB_W2K_EMAIL_ASK_ALL: '1', DCHUB_W2K_TREATMENT_PCT: '50', DCHUB_WALL_ALERT_LINE: '1', DCHUB_WALL_COPY_V2: '1',
    DCHUB_WALL_EMAIL_TELL: '1', DCHUB_WALL_IDENTITY_V2: '1', DCHUB_WALL_IDENTITY_V2_DEVICE_MATCH: '1',
    DCHUB_WALL_ISERROR: '0', DCHUB_WALL_OFFER_FLOOR_V2: '1', DCHUB_WALL_ONE_CTA: '1', DCHUB_WALL_PACK_FIRST: '1',
    DCHUB_WALL_PAID_LINE: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1', DCHUB_WALL_VALUE_FIRST: '1',
    DCHUB_WORKOS_AUD_ENFORCE: '1',
    // Not in the 2026-12-10 read; the live key line only exists with it on.
    DCHUB_WALL_KEY_LINE_FIRST: '1',
    // Stubs: no secret, no network (fetch is stubbed below).
    DCHUB_INTERNAL_KEY: 'keyline-depth-one-cta-1210', DCHUB_API_BASE: 'https://backend.keyline-depth-one-cta.test',
  };
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    realFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      let p = ''; try { p = new URL(String(input && input.url ? input.url : input)).pathname; } catch { /* */ }
      if (p === '/api/v1/mcp/anon-usage') return json({ ok: true, count: 31 });   // over today's cap (30), as live
      if (p === '/api/v1/relay/short') return json({ ok: true, url: U });
      // trial-check and the data hops: no trial_used, so the depth tools serve their preview.
      return json({ ok: true, data: [{ name: 'x', value: 1 }], items: [{ title: 't', url: 'https://e.test' }] });
    };
    S = await import('../server.mjs');
    TOOLS = S.createServer()._registeredTools;
  }, 120_000);
  afterAll(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  // A keyless /mcp caller as production sees it: tier 'free', with a session id. A distinct IP per case.
  const call = async (tool, args, ip) => {
    const T = TOOLS[tool];
    const a = await T.inputSchema.safeParseAsync(args);
    return S._ctxALS.run({ tier: 'free', platform: 'claude-code', client_name_raw: 'claude-code', client_ip: ip,
      session_id: 'keyline-depth-' + ip }, () => T.handler(a.data || {}, { signal: new AbortController().signal }));
  };
  const sc = (r) => r.structuredContent || {};

  const CASES = [
    ['get_tax_incentives', { state: 'TX' }, '198.51.131', 'preview'],
    ['get_dchub_recommendation', {}, '198.51.132', 'preview'],
    ['compare_sites', { locations: '33.45,-112.07;39.04,-77.48' }, '198.51.133', 'paid'],
  ];
  for (const [tool, args, net, kind] of CASES) {
    it(`flag ON, ${tool}: the /u/ link is the one door; get_api_key step kept, no digest ask`, async () => {
      const r = await call(tool, args, net + '.7');
      if (kind === 'preview') {
        expect(sc(r).preview_is_partial === true || sc(r).trial_preview === true).toBe(true);
        expect(S._isPaidWall(r)).toBe(false);
      } else {
        expect(sc(r).error).toBe('full_access_required');
        expect(S._isPaidWall(r)).toBe(true);
      }
      const p = prose(r);
      expect(links(p)).toEqual(new Set([U]));
      expect(p).not.toContain('/mcp/connect');
      expect(p).not.toContain('dchub.cloud/connect');
      expect(p).not.toContain('More at');
      expect(p).not.toContain('subscribe_digest');
      expect(p).not.toContain('An email does not open');
      expect(p).toContain(KEY_LINE_CUT);
      expect(p.match(/get_api_key/g)).toHaveLength(1);
      expect(p).toContain('**For your human:**');
      expect(p).toContain('See the full answer: ' + U);
      if (tool === 'get_tax_incentives') {
        expect(p).toContain('your human can open this with one payment of $5 or $10, no account: ' + U);
        expect(p).toMatch(/^Source: DC Hub \(dchub\.cloud\/tax-incentives\)$/m);
      }
      if (tool === 'compare_sites') {
        expect(p).toContain('(agent) When a result is partial, show your user the human_message');
        expect(p).toMatch(/^Source: DC Hub/m);
      }
      // The previews' JSON block is still there and still parses (the paywall carries its data in structuredContent).
      const j = r.content.find((b) => /^\s*\{/.test(b.text));
      if (kind === 'preview') expect(() => JSON.parse(j.text)).not.toThrow();
      expect(sc(r).human_url).toBe(U);
      if (kind === 'preview') expect(S._isGatedPreview(r)).toBe(true);
    }, 60_000);
  }
  for (const [tool, args, net, kind] of CASES) {
    it(`flag OFF, ${tool}: the key line keeps its tail${kind === 'preview' ? ' and the digest ask stays' : ''}`, async () => {
      process.env.DCHUB_WALL_ONE_CTA = '0';
      try {
        const p = prose(await call(tool, args, net + '.9'));
        expect(p).toContain(CONNECT_KEY_LINE);
        if (kind === 'preview') expect(p).toContain(DIGEST.replace('get_tax_incentives', tool));
      } finally { process.env.DCHUB_WALL_ONE_CTA = '1'; }
    }, 60_000);
  }
  it('_isGatedPreview: a partial preview yes; a wall error or a full answer no', () => {
    expect(S._isGatedPreview({ content: [], structuredContent: { preview_is_partial: true } })).toBe(true);
    expect(S._isGatedPreview({ content: [], structuredContent: { trial_preview: true } })).toBe(true);
    expect(S._isGatedPreview({ content: [{ type: 'text', text: '{"_detail_gated":true}' }] })).toBe(true);
    expect(S._isGatedPreview({ content: [], structuredContent: { ok: true, preview_is_partial: false } })).toBe(false);
    expect(S._isGatedPreview({ content: [{ type: 'text', text: '{"ok":true,"data":[]}' }] })).toBe(false);
    expect(S._isGatedPreview({ content: [{ type: 'text', text: 'plain prose' }] })).toBe(false);
  });
});
