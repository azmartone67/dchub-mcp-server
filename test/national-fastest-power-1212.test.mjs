// national-fastest-power-1212.test.mjs: the national "fastest time to power" question names markets (Grok -> Brain
// 2026-12-11, tool-call drop item 3; lib/national-fastest-power.mjs). Before: keyless, it answered with one ISO-wide SPP
// average, no market and no evidence. The real server on loopback, backend stubbed, network fenced.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import { fastestPowerRankingAsk, multiFactorRankingAsk } from '../lib/plan-quality-1127.mjs';
import { nationalFastestAsk, buildNationalFastestAnswer, RANKING_UNAVAILABLE } from '../lib/national-fastest-power.mjs';
import { buildRankedTableLead, TABLE_MARKER } from '../lib/ranked-table-lead.mjs';

const INTENT = 'Which US markets have the fastest time to power for a 50 MW data center?';
const MONTHS = 17.3;          // planted: the exact months no keyless answer may say
const SUBSCORE = 93.7;        // planted: a sub-score no keyless answer may say
// Keyed as live rank_markets rows are (2026-12-12): `market` + `metro_slug`, no `slug`. A fixture with `slug` hid the
// lost join to the DCPI cards, and production said no band in the headline.
const ROWS = [
  { rank: 1, market: 'north-kansas-city', metro_slug: 'north-kansas-city', city: 'North Kansas City', state: 'MO', iso: 'SPP', dcpi_verdict: 'BUILD', score: 71.6, as_of: '2026-12-12' },
  { rank: 2, market: 'kansas-city', metro_slug: 'kansas-city', city: 'Kansas City', state: 'MO', iso: 'SPP', dcpi_verdict: 'BUILD', score: 69, as_of: '2026-12-11' },
  { rank: 3, market: 'la-vista', metro_slug: 'la-vista', city: 'La Vista', state: 'NE', iso: 'SPP', dcpi_verdict: 'BUILD', score: 68.2, as_of: '2026-12-12' },
];
const CARD = (slug) => ({ ok: true, market_slug: slug, iso: 'SPP', as_of: '2026-12-12', computed_at: '2026-12-12T12:00:00Z', verdict: 'BUILD',
  composite_score: 70, time_to_power_band: 'under_24_months',
  // As live 2026-12-12: for a showcase metro (Kansas City) the backend itself nulls a keyless caller's held fields; for the
  // rest this server withholds them, so the planted figures ride those cards.
  ...(slug === 'kansas-city' ? { excess_power_score: null, time_to_power_months: null, _gated: true, _locked_fields: ['excess_power_score', 'time_to_power_months'] }
    : { excess_power_score: SUBSCORE, time_to_power_months: MONTHS }) });
const exec = (cards = true) => [
  { step: 1, tool: 'rank_markets', args: {}, status: 'executed', result: { results: ROWS } },
  ...(cards ? ROWS.map((r) => ({ step: 2, tool: 'get_market_dcpi_rank', args: { market_slug: r.metro_slug }, status: 'executed',
    result: { verdict: 'BUILD', as_of: '2026-12-12', _time_to_power_months_withheld: true, time_to_power_band: 'under_24_months' } })) : []),
];
const env = (k, v) => { const p = process.env[k]; process.env[k] = v; return () => { if (p === undefined) delete process.env[k]; else process.env[k] = p; }; };

describe('routing', () => {
  it('"which US markets" is the ranking ask, like "which markets"', () => {
    for (const q of [INTENT, 'What U.S. metros have the shortest time to power?', 'Which markets have the fastest time to power?']) {
      expect(fastestPowerRankingAsk(q, {}), q).toBe(true);
    }
  });
  it('a named place, a deadline, a fiber or tax factor, and a non-speed ask keep their own class', () => {
    expect(fastestPowerRankingAsk(INTENT, { state: 'TX' })).toBe(false);
    expect(fastestPowerRankingAsk(INTENT, { deadline: { months: 24 } })).toBe(false);
    expect(fastestPowerRankingAsk('Which US cities get power from nuclear plants?', {})).toBe(false);
    const multi = 'Which US markets have the fastest time to power, dense fiber and tax incentives?';
    expect(fastestPowerRankingAsk(multi, {})).toBe(false);
    expect(multiFactorRankingAsk(multi, {})).toBe(true);
  });
  it('the national lead is for a question with no place', () => {
    expect(nationalFastestAsk({ __fastestPower: true })).toBe(true);
    for (const s of [{ iso: 'ERCOT' }, { state: 'TX' }, { market: 'dallas' }, { coords: {} }, { states: ['TX'] }, { __usRegion: 'midwest' }]) {
      expect(nationalFastestAsk({ __fastestPower: true, ...s })).toBe(false);
    }
  });
});

describe('the answer', () => {
  it('names three markets, each with its open band, in DCPI order, dated by the oldest row', () => {
    const a = buildNationalFastestAnswer(exec());
    expect(a.headline).toBe('Top US markets to get power, in Data Center Power Index (DCPI) order, as of 2026-12-11: '
      + 'North Kansas City, MO (BUILD, time to power under 24 months); Kansas City, MO (BUILD, time to power under 24 months); La Vista, NE (BUILD, time to power under 24 months).');
    expect(a.markets.map((m) => m.time_to_power_band)).toEqual(Array(3).fill('under_24_months'));
  });
  it('a band or verdict the steps did not return is left out, and months never become a band', () => {
    const steps = exec(false);
    steps[0] = { ...steps[0], result: { results: [{ slug: 'x', city: 'Xville', state: 'TX' }] } };
    steps.push({ tool: 'get_market_dcpi_rank', args: { market_slug: 'x' }, status: 'executed', result: { time_to_power_months: 12 } });
    const a = buildNationalFastestAnswer(steps);
    expect(a.headline).toContain(': Xville, TX.');
    expect(a.markets[0]).toEqual({ market: 'Xville, TX', slug: 'x' });
  });
  it('a ranking that failed, timed out or returned no rows says so; no ranking step is not this answer', () => {
    for (const e of [{ status: 'failed' }, { status: 'timed_out' }, { status: 'executed', result: { results: [] } }]) {
      expect(buildNationalFastestAnswer([{ tool: 'rank_markets', ...e }]).headline).toBe(RANKING_UNAVAILABLE);
    }
    expect(buildNationalFastestAnswer([{ tool: 'get_grid_intelligence', status: 'executed', result: {} }])).toBe(null);
  });
  it('the table adds the band to a held cell only when asked', () => {
    const md = (o) => buildRankedTableLead('market_ranking', exec(), undefined, o).markdown;
    expect(md({ bands: true })).toContain('| withheld (band: under 24 months) |');
    expect(md()).toContain('| withheld |');
    expect(md()).not.toContain('band:');
  });
});

describe('execute_plan, keyless (real server)', () => {
  let H, fence, rankDown = false, restoreEnv;
  const parse = (raw) => JSON.parse((raw.split('\n').find((l) => l.startsWith('data:')) || raw).replace(/^data:\s*/, '')).result;
  const UA = { 'user-agent': 'brain-acc/1.0' };
  const run = async (args = {}) => {
    const init = await H.init('/mcp', 'brain-acc', UA);
    return parse((await H.call('/mcp', 'execute_plan', { intent: INTENT, ...args }, { ...UA, 'mcp-session-id': init.headers.get('mcp-session-id') })).raw);
  };
  beforeAll(async () => {
    restoreEnv = env('DCHUB_KEYLESS_FIRST_FULL', '0');
    fence = fenceNetwork();
    H = await startHarness({ extraRoutes: (p) => {
      if (p === '/api/v1/mcp/tools/rank_markets') return rankDown ? { status: 503, body: { error: 'unavailable' } } : { criteria: 'ai_ready', region: 'us', count: 3, results: ROWS };
      const m = /^\/api\/v1\/dcpi\/scores\/([^/]+)$/.exec(p);
      if (m) return CARD(m[1]);
      return undefined;
    } });
  }, 120_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); if (restoreEnv) restoreEnv(); });

  it('leads with at least three markets, each with a coarse band and a date, and no exact months or sub-scores', async () => {
    const r = await run();
    const sc = r.structuredContent;
    expect(sc.intent_class).toBe('market_ranking');
    expect(sc.intent_answer.markets.map((m) => m.slug)).toEqual(ROWS.map((x) => x.metro_slug));
    expect(sc.intent_answer.markets.every((m) => m.time_to_power_band === 'under_24_months' && m.as_of)).toBe(true);
    expect(sc.intent_answer.headline.match(/time to power under 24 months/g)).toHaveLength(3);
    const first = r.content[0].text;
    expect(first).toContain(TABLE_MARKER);
    for (const x of ROWS) expect(first).toContain(`${x.city}, ${x.state}`);
    expect(first.match(/band: under 24 months/g)).toHaveLength(3);
    expect(first).toMatch(/as of 2026-12-1\d/);
    const prose = r.content.map((x) => x.text || '').join('\n');
    expect(prose).toContain(sc.intent_answer.headline);
    const all = JSON.stringify(r);
    expect(all).not.toContain(String(MONTHS));
    expect(all).not.toContain(String(SUBSCORE));
    expect(sc.executed.filter((e) => e.tool === 'get_market_dcpi_rank')).toHaveLength(3);
    expect(sc.executed.some((e) => e.status === 'not_run')).toBe(false);
  }, 60_000);
  it('max_fanout the caller set is kept', async () => {
    const sc = (await run({ max_fanout: 1 })).structuredContent;
    expect(sc.executed.filter((e) => e.tool === 'get_market_dcpi_rank')).toHaveLength(1);
  }, 60_000);
  it('a ranking that cannot be built says so, and no grid average stands in', async () => {
    rankDown = true;
    try {
      const r = await run({ capacity_mw: 51 });
      expect(r.structuredContent.intent_answer.headline).toBe(RANKING_UNAVAILABLE);
      const prose = r.content.map((x) => x.text || '').filter((t) => !t.startsWith('{')).join('\n');
      expect(prose).toContain('is unavailable right now');
      expect(prose).not.toMatch(/\bSPP\b/);
    } finally { rankDown = false; }
  }, 60_000);
  it('kill switch DCHUB_NATIONAL_FASTEST_POWER=0 is the old routing (the control: these checks can fail)', async () => {
    const off = env('DCHUB_NATIONAL_FASTEST_POWER', '0');
    try {
      const sc = (await run()).structuredContent;
      expect(sc.intent_class).toBe('grid_headroom');
      expect(sc.intent_answer && sc.intent_answer.kind).not.toBe('fastest_power_markets');
    } finally { off(); }
  }, 60_000);
});
