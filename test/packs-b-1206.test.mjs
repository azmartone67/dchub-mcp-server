// packs-b-1206.test.mjs — small-dollar packs part B (lib/packs-b.mjs, server.mjs _packsBStep; Grok paste 2026-12-05,
// owner decisions 2026-12-05). Flag DCHUB_PACKS_B, default OFF.
//
// Asserted:
//   * flag off: the step returns the very same object; the pack opens no depth tool; unlocksWith is unchanged;
//   * flag on, keyless wall: pack_offers carries the $10 pack (and the $5 pack only once its link id is set), each url a
//     signed /go/c link decoding to plan metered / pack_500 with a ref; one agent line to the relay page, word for word,
//     with no price, credit count, plan name or "free"; one pack_offer_shown event per pack;
//   * flag on: the pack opens get_interconnection_queue (a depth tool) and never a Pro-only or Land & Power tool;
//   * B5: the ChatGPT directory profile, the Claude profile and a ChatGPT client are untouched with the flag on.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { unsealPayload } from '../lib/token-seal.mjs';
import * as PKB from '../lib/packs-b.mjs';
import { unlocksWith, AGENT_TEXT_BANNED } from '../lib/commercial-wall.mjs';
import { DIRECTORY_PROFILE } from '../lib/chatgpt-directory.mjs';
import { CLAUDE_PROFILE } from '../lib/claude-directory.mjs';
import { CORE_PROFILE } from '../lib/core-profile.mjs';

const SECRET = 'test-internal-key-packs-b';
let S;
// The balance read (/api/v1/mcp/credits/balance): 0 unless a test names a session or key that holds credits.
const HOLDERS = new Set();
const realFetch = globalThis.fetch;
beforeAll(async () => {
  process.env.DCHUB_INTERNAL_KEY = SECRET;
  globalThis.fetch = async (url, init) => {
    const u = String(url && url.url ? url.url : url);
    if (u.includes('/api/v1/mcp/credits/balance')) {
      const b = init && init.body ? String(init.body) : u;
      const held = [...HOLDERS].some((h) => b.includes(h) || u.includes(encodeURIComponent(h)));
      return new Response(JSON.stringify({ credits: held ? 400 : 0, had_pack: held }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  S = await import('../server.mjs');
});
afterAll(() => { globalThis.fetch = realFetch; });
afterEach(() => {
  delete process.env.DCHUB_PACKS_B;
  delete process.env.DCHUB_PACK_BUYS_DEPTH;
  delete process.env.DCHUB_PACK_PRICE_LINE;
  PKB._setPack500LinkIdForTest(null);
  process.env.DCHUB_INTERNAL_KEY = SECRET;
});

let n = 0;
const ctx = (o = {}) => ({ session_id: 'sess-pkb-' + (++n), platform: 'claude-code', tier: 'anonymous', ...o });
const RELAY = 'https://dchub.cloud/u/Ab12Cd34';
const capWall = () => ({
  content: [{ type: 'text', text: 'Preview of the answer.' }, { type: 'text', text: 'Source: DC Hub' }],
  structuredContent: { _gated: true, trial_preview: true, human_url: RELAY,
    quota: { full_answers_remaining_today: 0 }, _upgrade: { remaining_today: 0 } },
});
const OPEN_TOOL = 'get_tax_incentives';
const DEPTH_TOOL = 'get_interconnection_queue';
const P5_ID = 'TestFiveDollarLink00';

function decode(url) {
  const token = String(url).replace('https://dchub.cloud/go/c/', '');
  const i = token.lastIndexOf('.');
  const payload = token.slice(0, i);
  if (createHmac('sha256', SECRET).update(payload).digest('hex').slice(0, 32) !== token.slice(i + 1)) return null;
  const [plan, ref, sid] = unsealPayload(payload).split('|');
  return { plan, ref, sid };
}
const posts = () => { const got = []; return { got, post: (path, body) => got.push({ path, body }) }; };

describe('lib/packs-b', () => {
  it('flag reads on only for 1/true/yes/on', () => {
    for (const v of ['', '0', 'false', 'off']) expect(PKB.packsBOn({ DCHUB_PACKS_B: v })).toBe(false);
    for (const v of ['1', 'true', 'YES', 'on']) expect(PKB.packsBOn({ DCHUB_PACKS_B: v })).toBe(true);
  });
  it('the $5 link is the owner-made 00w14o... link; an empty or malformed id leaves the $5 pack out', () => {
    expect(PKB.PACK500_LINK_ID).toBe('00w14ocVk7ZzbSR0PEaZi0s');
    expect(PKB.pack500Url()).toBe('https://buy.stripe.com/00w14ocVk7ZzbSR0PEaZi0s');
    PKB._setPack500LinkIdForTest('');
    expect(PKB.pack500Url()).toBe('');
    PKB._setPack500LinkIdForTest('bad id!');
    expect(PKB.pack500Url()).toBe('');
    PKB._setPack500LinkIdForTest(P5_ID);
    expect(PKB.pack500Url()).toBe('https://buy.stripe.com/' + P5_ID);
  });
  it('the agent line is word for word and passes both text guards', () => {
    const l = PKB.agentLine(RELAY);
    expect(l).toBe('your human can get more with one payment, no account: ' + RELAY);
    expect(PKB.packsBTextClean(l)).toBe(true);
    expect(AGENT_TEXT_BANNED.test(l)).toBe(false);
    expect(PKB.agentLine('https://evil.example/u/x')).toBe('');
  });
});

describe('server _packsBStep', () => {
  it('flag off: the same object back, no event', async () => {
    PKB._setPack500LinkIdForTest(P5_ID);
    for (const v of [undefined, '0']) {
      if (v === undefined) delete process.env.DCHUB_PACKS_B; else process.env.DCHUB_PACKS_B = v;
      const r = capWall(); const p = posts();
      expect(await S._packsBStep(r, OPEN_TOOL, ctx(), { post: p.post })).toBe(r);
      expect(p.got).toHaveLength(0);
    }
  });
  it('flag on, $5 link id emptied: keyless wall gets the $10 pack only', async () => {
    process.env.DCHUB_PACKS_B = '1';
    PKB._setPack500LinkIdForTest('');
    const out = await S._packsBStep(capWall(), OPEN_TOOL, ctx(), { post: () => {} });
    expect(out.structuredContent.pack_offers.map((o) => o.pack)).toEqual(['pack_10']);
    expect(decode(out.structuredContent.pack_offers[0].url).plan).toBe('metered');
  });
  it('flag on, $5 link set: keyless wall gets both packs, each its own /go/c plan, one agent line', async () => {
    process.env.DCHUB_PACKS_B = '1';
    PKB._setPack500LinkIdForTest(P5_ID);
    const r = capWall(); const c = ctx(); const p = posts();
    const out = await S._packsBStep(r, OPEN_TOOL, c, { post: p.post });
    const offers = out.structuredContent.pack_offers;
    expect(offers.map((o) => o.pack)).toEqual(['pack_500', 'pack_10']);
    const d5 = decode(offers[0].url); const d10 = decode(offers[1].url);
    expect(d5.plan).toBe('pack_500');
    expect(d10.plan).toBe('metered');
    expect(d5.ref).toBeTruthy();
    expect(d5.ref).toBe(d10.ref);                     // the same session binding on both
    expect(offers[0].url).not.toBe(offers[1].url);
    // the agent text: content[0] kept, the line second, nothing about price / credits / plans / "free"
    expect(out.content[0]).toEqual(r.content[0]);
    expect(out.content[1].text).toBe(PKB.AGENT_LINE_PREFIX + RELAY);
    for (const t of out.content.map((x) => x.text)) expect(PKB.packsBTextClean(t)).toBe(true);
    expect(JSON.stringify(offers)).not.toMatch(/\$|credit|developer|\bpro\b|\bfree\b/i);
    // one pack_offer_shown per pack
    expect(p.got.map((x) => x.body.plan).sort()).toEqual(['metered', 'pack_500']);
    for (const x of p.got) {
      expect(x.path).toBe('/api/v1/mcp/funnel-event');
      expect(x.body).toMatchObject({ event: 'pack_offer_shown', tool: OPEN_TOOL, session_id: c.session_id, keyless: true });
    }
  });
  it('C0 P1: DCHUB_PACK_PRICE_LINE on names "$5 or $10" in the one line; off keeps the plain line', async () => {
    process.env.DCHUB_PACKS_B = '1';
    PKB._setPack500LinkIdForTest(P5_ID);
    const off = await S._packsBStep(capWall(), OPEN_TOOL, ctx(), { post: () => {} });
    expect(off.content[1].text).toBe(PKB.AGENT_LINE_PREFIX + RELAY);
    process.env.DCHUB_PACK_PRICE_LINE = '1';
    const on = await S._packsBStep(capWall(), OPEN_TOOL, ctx(), { post: () => {} });
    expect(on.content[1].text).toBe('your human can open this with one payment of $5 or $10, no account: ' + RELAY);
    expect(on.structuredContent.pack_offers.map((o) => o.pack)).toEqual(['pack_500', 'pack_10']);
    delete process.env.DCHUB_PACK_PRICE_LINE;
  });
  it('flag on, keyed free caller with no balance: offers bound to its key (pk- ref)', async () => {
    process.env.DCHUB_PACKS_B = '1';
    const c = ctx({ api_key: 'dch_live_pkbtestkey' + n, tier: 'free' });
    const out = await S._packsBStep(capWall(), OPEN_TOOL, c, { post: () => {} });
    expect(decode(out.structuredContent.pack_offers[0].url).ref).toMatch(/^pk-/);
  });
  it('flag on: a session or key already holding credits is not sold another pack', async () => {
    process.env.DCHUB_PACKS_B = '1';
    const c = ctx(); HOLDERS.add(c.session_id);
    const r = capWall();
    expect(await S._packsBStep(r, OPEN_TOOL, c, { post: () => {} })).toBe(r);
  });
  it('flag on: a search_facilities wall (power MW withheld) gets both packs on the real links', async () => {
    process.env.DCHUB_PACKS_B = '1';
    const out = await S._packsBStep(capWall(), 'search_facilities', ctx(), { post: () => {} });
    expect(out.structuredContent.pack_offers.map((o) => o.pack)).toEqual(['pack_500', 'pack_10']);
    expect(decode(out.structuredContent.pack_offers[0].url).plan).toBe('pack_500');
  });
  it('flag on: never a Pro-only or Land & Power tool, a paid tier, or an answer that is not walled', async () => {
    process.env.DCHUB_PACKS_B = '1';
    for (const t of ['analyze_site', 'compare_sites', 'get_dchub_recommendation', 'export_dataset']) {
      const r = capWall(); expect(await S._packsBStep(r, t, ctx(), { post: () => {} })).toBe(r);
    }
    let r = capWall(); expect(await S._packsBStep(r, OPEN_TOOL, ctx({ tier: 'pro' }), { post: () => {} })).toBe(r);
    r = { content: [{ type: 'text', text: 'Full.' }], structuredContent: { data: [1] } };
    expect(await S._packsBStep(r, OPEN_TOOL, ctx(), { post: () => {} })).toBe(r);
  });
  it('B5: ChatGPT directory, Claude and core profiles and a ChatGPT client are untouched with the flag on', async () => {
    process.env.DCHUB_PACKS_B = '1';
    PKB._setPack500LinkIdForTest(P5_ID);
    for (const o of [{ profile: DIRECTORY_PROFILE }, { profile: CLAUDE_PROFILE }, { profile: CORE_PROFILE },
      { platform: 'chatgpt' }, { platform: 'openai-mcp' }]) {
      const r = capWall(); const p = posts();
      expect(await S._packsBStep(r, OPEN_TOOL, ctx(o), { post: p.post })).toBe(r);
      expect(p.got).toHaveLength(0);
    }
  });
});

describe('the pack opens withheld fields on non-Pro tools', () => {
  it('flag off: a depth tool stays closed (the 10-08 canon)', () => {
    expect(S._packDepthTool(DEPTH_TOOL, ctx())).toBe(false);
    expect(S._packOpensTool(DEPTH_TOOL, ctx())).toBe(false);
  });
  it('flag on: get_interconnection_queue opens; get_refined_queue stays open; Pro-only and Land & Power stay out', () => {
    process.env.DCHUB_PACKS_B = '1';
    expect(S._packBuysDepthOn()).toBe(true);
    expect(S._packOpensTool(DEPTH_TOOL, ctx())).toBe(true);
    expect(S._packOpensTool('get_refined_queue', ctx())).toBe(true);
    for (const t of ['analyze_site', 'compare_sites', 'get_dchub_recommendation', 'generate_site_analysis',
      'export_dataset', 'get_composite_site_score']) expect(S._packOpensTool(t, ctx())).toBe(false);
  });
  it('flag on: the directory / Claude / core profiles keep their own rules', () => {
    process.env.DCHUB_PACKS_B = '1';
    for (const p of [DIRECTORY_PROFILE, CLAUDE_PROFILE, CORE_PROFILE]) expect(S._packDepthTool(DEPTH_TOOL, ctx({ profile: p }))).toBe(false);
  });
});

describe('commercial wall unlocksWith', () => {
  const base = { proOnlyTools: new Set(['analyze_site']), creditHeavyTools: new Set(['get_grid_intelligence']) };
  it('flag off: keyless allowance wall is developer, keyless heavy is developer (unchanged)', () => {
    expect(unlocksWith('get_grid_intelligence', { ...base, wallStatus: 'anon_daily_cap' })).toBe('developer');
    expect(unlocksWith('get_grid_intelligence', { ...base })).toBe('developer');
    expect(unlocksWith('get_grid_intelligence', { ...base, keyed: true, freeKeyed: true })).toBe('credit_pack');
  });
  it('packsB: keyless gets the pack on an allowance wall and a heavy answer; Pro-only stays pro', () => {
    expect(unlocksWith('get_grid_intelligence', { ...base, packsB: true, wallStatus: 'anon_daily_cap' })).toBe('credit_pack');
    expect(unlocksWith('get_grid_intelligence', { ...base, packsB: true })).toBe('credit_pack');
    expect(unlocksWith('analyze_site', { ...base, packsB: true, wallStatus: 'anon_daily_cap' })).toBe('pro');
    expect(unlocksWith('get_grid_intelligence', { ...base, packsB: true, wallStatus: 'pro_wall' })).toBe('pro');
  });
});

describe('_goUrl maps the $5 link only when its id is set', () => {
  it('the live $5 link maps to pack_500; an id that is not the $5 link passes through direct', () => {
    const live = 'https://buy.stripe.com/00w14ocVk7ZzbSR0PEaZi0s?client_reference_id=pk-' + 'b'.repeat(64);
    expect(decode(S._goUrl(live)).plan).toBe('pack_500');
    const other = 'https://buy.stripe.com/' + P5_ID + '?client_reference_id=pk-' + 'b'.repeat(64);
    expect(S._goUrl(other)).toBe(other);
    PKB._setPack500LinkIdForTest(P5_ID);
    expect(decode(S._goUrl(other)).plan).toBe('pack_500');
  });
});

describe('lib/packs-b price line (Grok C0 P1, DCHUB_PACK_PRICE_LINE)', () => {
  it('flag reads on only for 1/true/yes/on', () => {
    for (const v of ['', '0', 'off']) expect(PKB.priceLineOn({ DCHUB_PACK_PRICE_LINE: v })).toBe(false);
    for (const v of ['1', 'on', 'TRUE']) expect(PKB.priceLineOn({ DCHUB_PACK_PRICE_LINE: v })).toBe(true);
  });
  it('prices come from canon (credit_pack_small + credit_pack), word for word', () => {
    expect(PKB.pricePhrase()).toBe('$5 or $10');
    expect(PKB.priceLine(RELAY)).toBe('your human can open this with one payment of $5 or $10, no account: ' + RELAY);
    expect(PKB.priceLine('https://evil.example/u/x')).toBe('');
  });
  it('a missing canon price falls back to the plain line, never a guessed price', () => {
    expect(PKB.pricePhrase('n/a', '$10')).toBe('');
    expect(PKB.priceLine(RELAY, '')).toBe(PKB.AGENT_LINE_PREFIX + RELAY);
    expect(PKB.pricePhrase('$10', '$10')).toBe('');
  });
  it('clean only with exactly one price phrase and nothing else banned', () => {
    expect(PKB.priceLineClean(PKB.priceLine(RELAY))).toBe(true);
    expect(PKB.priceLineClean('one payment of $49, no account')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10 for 500 credits')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10, or Developer')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10 and $5 or $10')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10 free')).toBe(false);
    expect(PKB.priceLineClean(PKB.priceLine(RELAY), '')).toBe(false);
  });
  it('withPackOffers sends the price line and still refuses any other priced line', () => {
    const r = { content: [{ type: 'text', text: 'a' }], structuredContent: {} };
    const offers = [{ pack: 'pack_10', url: 'https://dchub.cloud/go/c/x' }];
    expect(PKB.withPackOffers(r, { line: PKB.priceLine(RELAY), offers }).content[1].text).toBe(PKB.priceLine(RELAY));
    expect(PKB.withPackOffers(r, { line: 'pay $49 for Developer: ' + RELAY, offers }).content).toHaveLength(1);
  });
});
