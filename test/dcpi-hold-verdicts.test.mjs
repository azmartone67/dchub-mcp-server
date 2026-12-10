// DCPI hold #117162 on keyless answers (owner 2026-11-30): a caller with no key gets no DCPI score or verdict for a
// held market (ERCOT, MISO, AZ). lib/dcpi-hold-verdicts.mjs. Part 1 runs the step over the shape a live keyless
// execute_plan "Dallas" answer had on 2026-11-30 (every field that carried CAUTION / 43.9 then); part 2 runs the real
// get_market_dcpi_rank handler keyless and keyed over a fixture backend, with the flag off as the non-vacuous control.
// The flag (DCHUB_DCPI_HOLD_KEYLESS=1) is default OFF, so every other suite sees origin/main.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import * as V from '../lib/dcpi-hold-verdicts.mjs';
import { ISO_DATETIME } from './helpers/relay-token.mjs';

const KILL = 'DCHUB_DCPI_HOLD_KEYLESS';
const LEAK = /CAUTION|43\.9/;

// Live 2026-11-30 keyless execute_plan "Is Dallas a good market for a 100 MW data center?" (trimmed to the fields).
function dallasPlan() {
  const sc = {
    fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-11-29T17:37-07:00 | AS_OF_BASIS: DCPI verdict\n'
      + 'ENTITY: Dallas (market) | ERCOT (ISO)\nSUMMARY: DCPI 43.9/100 | Tracked 7,302 MW | Verdict: CAUTION',
    dcpi_verdict: { market_slug: 'dallas', verdict: 'CAUTION', composite_score: 43.9,
      text: 'Data Center Power Index (DCPI): Dallas: CAUTION, composite 43.9/100.',
      instruction: 'State this verdict and its Source line first, before the supporting reads.' },
    intent_answer: {
      kind: 'market_check',
      headline: 'Dallas: DCPI CAUTION (43.9). Dallas: 367 facilities tracked, 7,302 MW across the 67 that report capacity (a floor) (DC Hub market data, as of 2026-09-26). ERCOT demand: 52,304 MW (2026-11-29).',
      verdict: { value: 'CAUTION', scope: 'market', subject: 'dallas', composite_score: 43.9 },
    },
    answer_guide: 'LEAD WITH THE VERDICT — this run returned: dallas: CAUTION (43.9). State that first, then the supporting reads. Quote concrete numbers.',
    paired_sides: { lines: ['DATA CENTER SIDE (step 1, get_market_dcpi_rank): Dallas: Data Center Power Index (DCPI) verdict CAUTION, composite score 43.9 (as of 2026-11-29).',
      'POWER SIDE (step 3, get_grid_intelligence): ERCOT demand: 52,304 MW.'] },
    facts: [
      { tool: 'get_market_dcpi_rank', as_of: '2026-11-29', entity: 'Dallas', text: 'Dallas DCPI verdict: CAUTION (43.9) (DCPI, as of 2026-11-29).' },
      { tool: 'get_market_intel', as_of: '2026-09-26', entity: 'Dallas', text: 'Dallas: 367 facilities tracked, 7,302 MW.' },
    ],
  };
  return { content: [{ type: 'text', text: sc.intent_answer.headline }, { type: 'text', text: JSON.stringify(sc) }],
    structuredContent: sc };
}

beforeEach(() => { process.env[KILL] = '1'; });
afterEach(() => { delete process.env[KILL]; V._setForTest(null); });

describe('withKeylessHeldVerdicts on the live keyless Dallas plan shape', () => {
  it('keyless: no score or verdict anywhere, the supporting reads stay, the hold is named', () => {
    const r = dallasPlan();
    const out = V.withKeylessHeldVerdicts(r, { keyless: true });
    const s = JSON.stringify(out);
    expect(JSON.stringify(r)).toMatch(LEAK);                      // non-vacuous: the input leaks
    expect(s).not.toMatch(LEAK);
    expect(s).not.toMatch(/LEAD WITH THE VERDICT|State that first/);
    const sc = out.structuredContent;
    expect(sc.dcpi_verdict).toBeUndefined();
    expect(sc.intent_answer.verdict).toBeUndefined();
    expect(sc.intent_answer.headline).toMatch(/^Dallas: 367 facilities tracked/);
    expect(out.content[0].text).toMatch(/^Dallas: 367 facilities tracked/);
    expect(sc.fact_header).toMatch(/SUMMARY: Tracked 7,302 MW$/);
    expect(sc.facts).toHaveLength(1);
    expect(sc.paired_sides.lines).toHaveLength(1);
    expect(sc.answer_guide).toBe(`Quote concrete numbers. ${V.GUIDE_HELD}`);
    expect(sc.dcpi_hold).toMatchObject({ note: V.HOLD_NOTE, markets: expect.arrayContaining(['dallas']) });
    expect(s).not.toMatch(/117162|hold_id/);
    expect(JSON.parse(out.content[1].text).dcpi_verdict).toBeUndefined();   // the JSON text block too
  });
  it('a keyed caller, the flag unset or 0, and hold_hides_verdicts:false all leave the answer as it was', () => {
    const r = dallasPlan();
    expect(V.withKeylessHeldVerdicts(r, { keyless: false })).toBe(r);
    for (const v of [undefined, '0', 'true', '']) {
      if (v === undefined) delete process.env[KILL]; else process.env[KILL] = v;
      expect(V.withKeylessHeldVerdicts(r, { keyless: true })).toBe(r);
    }
    process.env[KILL] = '1';
    V._setForTest({ hold_id: '117162', held_isos: ['ERCOT', 'MISO'], held_states: ['AZ'] }, false);
    expect(V.withKeylessHeldVerdicts(r, { keyless: true })).toBe(r);
  });
  it('markets that are not held keep their verdicts, even next to a held one', () => {
    const pjm = { content: [{ type: 'text', text: "DC Hub's DCPI rates 63 of PJM's 64 markets AVOID and 1 CAUTION (2026-11-30)." }],
      structuredContent: { dcpi_verdict: { market_slug: 'atlanta', verdict: 'BUILD', composite_score: 60.1 } } };
    expect(V.withKeylessHeldVerdicts(pjm, { keyless: true })).toBe(pjm);
    const mixed = { content: [{ type: 'text', text: 'Dallas: CAUTION (43.9); Atlanta: BUILD (60.1). Next step.' }],
      structuredContent: { rows: [{ market_slug: 'dallas', verdict: 'CAUTION', composite_score: 43.9 },
        { market_slug: 'atlanta', verdict: 'BUILD', composite_score: 60.1 }] } };
    const out = V.withKeylessHeldVerdicts(mixed, { keyless: true });
    expect(out.content[0].text).toBe('Atlanta: BUILD (60.1). Next step.');
    expect(out.structuredContent.rows[0]).toEqual({ market_slug: 'dallas' });
    expect(out.structuredContent.rows[1]).toEqual({ market_slug: 'atlanta', verdict: 'BUILD', composite_score: 60.1 });
  });
  it('a ranked table keeps every row and column; only a held row\'s verdict and composite read "held"', () => {
    const table = 'Ranked markets, Data Center Power Index (DCPI):\n\n| # | Market | DCPI verdict | Composite | As of |\n'
      + '|---|---|---|---|---|\n| 1 | Midland–Odessa, TX (midland-tx) | BUILD | 80.6 | 2026-11-30 |\n'
      + '| 2 | Atlanta, GA (atlanta) | BUILD | 60.1 | 2026-11-30 |';
    const out = V.withKeylessHeldVerdicts({ content: [{ type: 'text', text: table }] }, { keyless: true });
    const rows = out.content[0].text.split('\n');
    expect(rows[4]).toBe('| 1 | Midland–Odessa, TX (midland-tx) | held | held | 2026-11-30 |');
    expect(rows[5]).toBe('| 2 | Atlanta, GA (atlanta) | BUILD | 60.1 | 2026-11-30 |');
    expect(rows[2]).toBe('| # | Market | DCPI verdict | Composite | As of |');
  });
  it('held ISO and state counts go too (MISO, Phoenix / Arizona)', () => {
    const r = { content: [{ type: 'text', text: 'DCPI rates 12 of MISO markets AVOID. Phoenix: BUILD (61.2). Arizona water is tight.' }] };
    expect(V.withKeylessHeldVerdicts(r, { keyless: true }).content[0].text).toBe('Arizona water is tight.');
  });
});

// Part 2: the real handler, keyless and keyed, over a fixture backend that serves Dallas with its verdict.
const BASE = 'http://hold-verdicts.fixture.invalid';
const FIXTURE = { market_slug: 'dallas', name: 'Dallas', state: 'TX', iso: 'ERCOT', verdict: 'CAUTION',
  composite_score: 43.9, as_of: '2026-11-29' };
let S; let TOOLS; let realFetch;
const KEYED = { api_key: 'dch_live_hold_verdicts_test', tier: 'pro', platform: 'claude', client_name_raw: 'claude-ai',
  session_id: 'sess-hold-verdicts', client_ip: '203.0.113.9' };
const KEYLESS = { tier: 'anonymous', platform: 'claude', client_name_raw: 'claude-ai', session_id: 'sess-hold-verdicts-anon',
  client_ip: '203.0.113.10' };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeAll(async () => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input && input.url ? input.url : input);
    let p = ''; try { p = new URL(url).pathname; } catch { /* not a URL */ }
    if (p === '/api/v1/keys/validate') return json(200, { valid: true, tier: 'paid', developer_id: 'dev_hold', email: null, tier_detail: { users_plan: 'pro' } });
    if (p.startsWith('/api/')) return json(200, FIXTURE);
    return json(200, { ok: true });
  };
  const prev = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = BASE;
  S = await import('../server.mjs');
  if (prev === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prev;
  TOOLS = S.createServer()._registeredTools;
}, 60_000);
afterAll(() => { globalThis.fetch = realFetch; });

async function call(seat, name, args) {
  const T = TOOLS[name];
  const parsed = await T.inputSchema.safeParseAsync(args);
  if (!parsed.success) throw new Error(`zod rejected ${name}`);
  return S._ctxALS.run({ ...seat }, () => T.handler(parsed.data, { signal: new AbortController().signal }));
}

// The wrapper stamps the real clock (retrieved_at): "04:34:43.991Z" contains 43.9, so timestamps are dropped first.
const wire = (r) => JSON.stringify(r).replace(ISO_DATETIME, '<ts>');

describe('get_market_dcpi_rank(dallas) through the tool wrapper', () => {
  it('keyless gets no verdict; with the flag off it would (non-vacuous); keyed keeps it', async () => {
    delete process.env[KILL];
    const off = wire(await call(KEYLESS, 'get_market_dcpi_rank', { market_slug: 'dallas' }));
    process.env[KILL] = '1';
    const on = wire(await call(KEYLESS, 'get_market_dcpi_rank', { market_slug: 'dallas' }));
    const keyed = wire(await call(KEYED, 'get_market_dcpi_rank', { market_slug: 'dallas' }));
    expect(off).toMatch(LEAK);
    expect(on).not.toMatch(LEAK);
    expect(on).toContain(V.HOLD_NOTE);
    expect(on).not.toContain('117162');
    expect(keyed).toMatch(LEAK);
  });
  it('runs in the wrapper just before the held-link step, keyed off the call\'s own key', () => {
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/_final = _withKeylessHeldVerdicts\(_final, \{ keyless: !\(c && c\.api_key\)[\s\S]{0,160}\}\);\s*_final = _withHeldDcpiLinks\(_final\);\s*return _final;/);
  });
});

// Grok -> Brain 2026-12-06 item 3: live keyless get_market_dcpi_rank dallas (21:50Z) said "The verdict and composite
// score are in this answer" (access_basis) while both were null and dcpi_hold said they are held. The backend gates
// the body (_gated, _locked_fields), so the top-20 path stamps its partial basis; the hold step must correct it.
describe('a held top-20 answer does not claim its verdict is in it', () => {
  it('keyless, backend-gated Dallas: access_basis says held; flag off keeps the old stamp (non-vacuous); keyed unchanged', async () => {
    const gate = { _gated: true, _locked_fields: ['excess_power_score', 'constraint_score', 'time_to_power_months'] };
    Object.assign(FIXTURE, gate);
    try {
      delete process.env[KILL];
      const off = (await call(KEYLESS, 'get_market_dcpi_rank', { market_slug: 'dallas' })).structuredContent;
      process.env[KILL] = '1';
      const on = await call(KEYLESS, 'get_market_dcpi_rank', { market_slug: 'dallas' });
      const keyed = (await call(KEYED, 'get_market_dcpi_rank', { market_slug: 'dallas' })).structuredContent;
      expect(off.access_basis).toMatch(/verdict and composite score are in this answer/);
      expect(on.structuredContent.dcpi_hold).toBeTruthy();
      expect(on.structuredContent.access_basis).toBe(V.HELD_TOP_METRO_BASIS);
      expect(JSON.stringify(on)).not.toMatch(/verdict and composite score are in this answer/);
      expect(keyed.access_basis || '').not.toBe(V.HELD_TOP_METRO_BASIS);
    } finally {
      for (const k of Object.keys(gate)) delete FIXTURE[k];
    }
  });
});

// 2026-11-30: the keyless Dallas answer said "Dallas was not DCPI-checked in this run" once the hold took the
// verdict out of the plan's own get_market_dcpi_rank step. It was checked; the verdict is held.
describe('intent_answer says a held verdict is held, not "not DCPI-checked"', async () => {
  const { buildIntentAnswer } = await import('../lib/intent-answers.mjs');
  const NOW = Date.parse('2026-11-30T07:00:00Z');
  const step = (tool, args, p) => ({ tool, args, status: 'executed', result: p });
  const q = 'Is Dallas a good market for a 100 MW data center?';
  const ctx = { intent: q, intent_class: 'market_ranking', constraint_iso: [], resolution_gap: null, keyless: true };
  // The scrubbed step: market_slug kept, verdict and score removed.
  const scrubbed = step('get_market_dcpi_rank', { market_slug: 'dallas' }, { market_slug: 'dallas', as_of: '2026-11-30' });
  const intel = step('get_market_intel', { market: 'dallas' }, { market: 'dallas', facility_count: 120, total_mw: 7302, as_of: '2026-11-30' });
  const ON = { DCHUB_DCPI_HOLD_KEYLESS: '1' };
  const withEnv = (env, fn) => {
    const prev = process.env.DCHUB_DCPI_HOLD_KEYLESS;
    if (env.DCHUB_DCPI_HOLD_KEYLESS == null) delete process.env.DCHUB_DCPI_HOLD_KEYLESS;
    else process.env.DCHUB_DCPI_HOLD_KEYLESS = env.DCHUB_DCPI_HOLD_KEYLESS;
    try { return fn(); } finally {
      if (prev == null) delete process.env.DCHUB_DCPI_HOLD_KEYLESS; else process.env.DCHUB_DCPI_HOLD_KEYLESS = prev;
    }
  };
  it('flag on: a held market whose read lost its verdict leads with the hold', () => {
    const a = withEnv(ON, () => buildIntentAnswer(ctx, [scrubbed, intel], null, NOW));
    expect(a.headline).toMatch(/^Dallas: DCPI verdict not available for this market right now\./);
    expect(a.headline).not.toMatch(/hold #/);
    expect(a.headline).not.toMatch(/not DCPI-checked/);
    expect(a.verdict).toBe(null);
    expect(JSON.stringify(a)).not.toMatch(/\b(BUILD|CAUTION|AVOID)\b/);
    expect(a.not_established.join(' ')).toContain('Dallas: DCPI verdict not available for this market right now.');
    expect(a.not_established.join(' ')).not.toMatch(/hold #|do not state/);
    // The answer passes the final keyless scrub untouched, so the agent still reads the hold line.
    const r = { content: [{ type: 'text', text: JSON.stringify({ intent_answer: a }) }], structuredContent: { intent_answer: a } };
    const out = V.withKeylessHeldVerdicts(r, { keyless: true, env: ON });
    expect(out.structuredContent.intent_answer.headline).toBe(a.headline);
    expect(out.structuredContent.intent_answer.not_established).toEqual(a.not_established);
  });
  it('flag off: unchanged wording (control)', () => {
    const a = withEnv({}, () => buildIntentAnswer(ctx, [scrubbed, intel], null, NOW));
    expect(a.headline).toMatch(/^Dallas was not DCPI-checked/);
  });
  it('flag on, market not held (Atlanta) with no verdict: unchanged wording', () => {
    const qa = 'Is Atlanta a good market for a 100 MW data center?';
    const s = step('get_market_dcpi_rank', { market_slug: 'atlanta' }, { market_slug: 'atlanta', as_of: '2026-11-30' });
    const a = withEnv(ON, () => buildIntentAnswer({ ...ctx, intent: qa }, [s], null, NOW));
    expect(a.headline).toMatch(/^Atlanta was not DCPI-checked/);
  });
  it('flag on, held market never read: unchanged wording (no read, so not "held")', () => {
    const a = withEnv(ON, () => buildIntentAnswer(ctx, [intel], null, NOW));
    expect(a.headline).toMatch(/^Dallas was not DCPI-checked/);
  });
  it('flag on, keyed caller whose read has no verdict: unchanged wording (keyed callers keep the old answer)', () => {
    const a = withEnv(ON, () => buildIntentAnswer({ ...ctx, keyless: false }, [scrubbed, intel], null, NOW));
    expect(a.headline).toMatch(/^Dallas was not DCPI-checked/);
  });
  it('flag on, keyed read with a verdict: verdict leads as before', () => {
    const v = step('get_market_dcpi_rank', { market_slug: 'dallas' }, { market_slug: 'dallas', verdict: 'CAUTION', composite_score: 43.9, as_of: '2026-11-30' });
    const a = withEnv(ON, () => buildIntentAnswer(ctx, [v], null, NOW));
    expect(a.headline).toBe('Dallas: DCPI CAUTION (43.9).');
  });
});

// Grok #762 HOLD CHECK (2026-12-09), keyless re-probe 2026-12-10 05:20Z: the six held ERCOT/MISO markets came back
// with no `verdict` but with composite_score_band "CAUTION" and verdict_reasons naming the CAUTION floor. Shapes are
// the live keyless get_market_dcpi_rank (the-woodlands) body and an execute_plan markets-mode row, trimmed.
describe('a held market keeps no band under another key (keyless)', () => {
  const rank = () => ({ content: [{ type: 'text', text: 'The Woodlands, TX: 41 facilities tracked.' }],
    structuredContent: { market_slug: 'the-woodlands', market: 'The Woodlands', iso: 'ERCOT', state: 'TX',
      composite_score_band: 'CAUTION', excess_power_score_band: 'CAUTION', constraint_score_band: 'AVOID',
      _composite_score_withheld: true } });
  const rows = () => ({ content: [{ type: 'text', text: 'Markets ranked.' }],
    structuredContent: { markets: [
      { market: 'El Paso', slug: 'el-paso', iso: 'WECC', state: 'TX', verdict: 'BUILD', composite_score_band: 'BUILD',
        verdict_reasons: [{ affects: 'verdict', code: 'EXCESS_POWER_MEETS_BUILD_FLOOR', message: 'Excess-power score meets the 65.0 floor the BUILD band requires.' }] },
      { market: 'McAllen', slug: 'mcallen', iso: 'ERCOT', state: 'TX', composite_score_band: 'CAUTION',
        verdict_reasons: [{ affects: 'verdict', code: 'EXCESS_POWER_MEETS_CAUTION_FLOOR', message: 'Excess-power score meets the 50.0 floor the CAUTION band requires.' }] },
    ] } });
  it('get_market_dcpi_rank: band and sub-bands go keyless; keyed and flag-off keep them (non-vacuous)', () => {
    const r = rank();
    expect(JSON.stringify(r)).toMatch(/CAUTION/);
    const out = V.withKeylessHeldVerdicts(r, { keyless: true });
    expect(JSON.stringify(out)).not.toMatch(/CAUTION|AVOID/);
    expect(out.structuredContent.dcpi_hold.markets).toContain('the-woodlands');
    expect(out.structuredContent.market_slug).toBe('the-woodlands');
    expect(V.withKeylessHeldVerdicts(r, { keyless: false })).toBe(r);
    delete process.env[KILL];
    expect(V.withKeylessHeldVerdicts(r, { keyless: true })).toBe(r);
  });
  it('markets-mode rows: the held row loses band and reasons, the open row keeps both', () => {
    const out = V.withKeylessHeldVerdicts(rows(), { keyless: true }).structuredContent.markets;
    const mc = out.find((m) => m.slug === 'mcallen');
    const ep = out.find((m) => m.slug === 'el-paso');
    expect(mc.composite_score_band).toBeUndefined();
    expect(mc.verdict_reasons).toBeUndefined();
    expect(JSON.stringify(mc)).not.toMatch(/CAUTION/);
    expect(ep.composite_score_band).toBe('BUILD');
    expect(ep.verdict_reasons).toHaveLength(1);
  });
});
