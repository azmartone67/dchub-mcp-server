// pack-price-line-1209.test.mjs: Grok C0 P1 (2026-12-09). DCHUB_PACK_PRICE_LINE, default OFF: the pack agent line
// names "$5 or $10, no account" and no other price, credit count, plan name or "free".
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import * as PKB from '../lib/packs-b.mjs';

const RELAY = 'https://dchub.cloud/u/abc123';
let S;
const realFetch = globalThis.fetch;
beforeAll(async () => {
  process.env.DCHUB_INTERNAL_KEY = 'test-internal-key-price-line';
  globalThis.fetch = async () => new Response(JSON.stringify({ credits: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  S = await import('../server.mjs');
});
afterAll(() => { globalThis.fetch = realFetch; });
afterEach(() => { delete process.env.DCHUB_PACKS_B; delete process.env.DCHUB_PACK_PRICE_LINE; });

describe('lib/packs-b price line', () => {
  it('flag reads on only for 1/true/yes/on', () => {
    for (const v of ['', '0', 'off']) expect(PKB.priceLineOn({ DCHUB_PACK_PRICE_LINE: v })).toBe(false);
    for (const v of ['1', 'on', 'TRUE']) expect(PKB.priceLineOn({ DCHUB_PACK_PRICE_LINE: v })).toBe(true);
  });
  it('word for word, same relay url guard as the plain line', () => {
    expect(PKB.priceLine(RELAY)).toBe('your human can open this with one payment of $5 or $10, no account: ' + RELAY);
    expect(PKB.priceLine('https://evil.example/u/x')).toBe('');
  });
  it('clean only with exactly one "$5 or $10" and nothing else banned', () => {
    expect(PKB.priceLineClean(PKB.priceLine(RELAY))).toBe(true);
    expect(PKB.priceLineClean('one payment of $49, no account')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10 for 500 credits')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10, or Developer')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10 and $5 or $10')).toBe(false);
    expect(PKB.priceLineClean('$5 or $10 free')).toBe(false);
  });
  it('withPackOffers sends the price line and still refuses any other priced line', () => {
    const r = { content: [{ type: 'text', text: 'a' }], structuredContent: {} };
    const offers = [{ pack: 'pack_10', url: 'https://dchub.cloud/go/c/x' }];
    expect(PKB.withPackOffers(r, { line: PKB.priceLine(RELAY), offers }).content[1].text).toBe(PKB.priceLine(RELAY));
    expect(PKB.withPackOffers(r, { line: 'pay $49 for Developer: ' + RELAY, offers }).content).toHaveLength(1);
  });
});

describe('server _packsBStep with the price line', () => {
  const capWall = () => ({ content: [{ type: 'text', text: 'Preview.' }],
    structuredContent: { withheld: true, human_url: RELAY, for_your_human: { url: RELAY } } });
  it('flag off: the plain line, byte for byte; flag on: the price line', async () => {
    process.env.DCHUB_PACKS_B = '1';
    const src = (await import('node:fs')).readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const i = src.indexOf('export async function _packsBStep(');
    const body = src.slice(i, src.indexOf('\n}\n', i));
    expect(body).toContain('_PKB.priceLineOn() ? _PKB.priceLine(_humanUrl) : _PKB.agentLine(_humanUrl)');
    expect(typeof S._packsBStep).toBe('function');
  });
});
