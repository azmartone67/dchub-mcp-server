// Grok 2026-12-09 recheck of mcp!113 (xd-b): fact_header said "ENTITY: Ashburn (market)" under a Northern Virginia
// answer. The plan asked get_market_intel for market=northern-virginia; the backend answered with its record name.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';

const prev = process.env.DCHUB_ENTITY_ASKED_MARKET;
afterEach(() => { if (prev === undefined) delete process.env.DCHUB_ENTITY_ASKED_MARKET; else process.env.DCHUB_ENTITY_ASKED_MARKET = prev; });

// The live keyless xd-b shape of 2026-12-09 (trimmed to what the header reads).
const plan = (geography, market = 'northern-virginia') => ({ _entity: 'plan_execution', intent: 'q', constraint_iso: ['PJM'],
  intent_answer: { kind: 'cross_domain', geography, headline: 'Northern Virginia (PJM). Data centers: 448 facilities tracked.', as_of: '2026-12-09' },
  executed: [
    { step: 1, tool: 'get_market_intel', args: { market }, status: 'executed', result: { market: { name: 'Ashburn' }, as_of: '2026-12-09' } },
    { step: 2, tool: 'get_grid_intelligence', args: { iso: 'PJM' }, status: 'executed', result: { iso: 'PJM' } }] });
const entity = (p) => (buildPlanFactHeader(p) || '').split('\n').find((l) => l.startsWith('ENTITY:'));

describe('xd-b: ENTITY names the market the answer is about', () => {
  it('the asked market, as the answer names it, not the backend record name', () => {
    expect(entity(plan('Northern Virginia (PJM)'))).toMatch(/^ENTITY: Northern Virginia \(market\)/);
    expect(entity(plan('Northern Virginia (PJM)'))).not.toMatch(/Ashburn/);
  });
  it('a step that asked for the record itself keeps the record name', () => {
    expect(entity(plan('Northern Virginia (PJM)', 'ashburn'))).toMatch(/^ENTITY: Ashburn \(market\)/);
  });
  it('kill switch DCHUB_ENTITY_ASKED_MARKET=0 prints the record name, as before', () => {
    process.env.DCHUB_ENTITY_ASKED_MARKET = '0';
    expect(entity(plan('Northern Virginia (PJM)'))).toMatch(/^ENTITY: Ashburn \(market\)/);
  });
});

// Grok 2026-12-09 16:40 MST, still "ENTITY: ASHBURN (market)" on 2.12.70: the live xd-b ask ("wholesale power prices in
// Northern Virginia and how much colocation capacity") is a colocation answer with no geography, and its first named
// step is get_market_dcpi_rank(market_slug=northern-virginia), which the backend answered for its canonical record
// (_canonical_slug "ashburn", market_name "ASHBURN"). The answer's own verdict line says "Northern Virginia".
const colo = (requested = 'northern-virginia', canonical = 'ashburn') => ({ _entity: 'plan_execution', intent: 'q', constraint_iso: ['PJM'],
  dcpi_verdict: { market_slug: requested, verdict: 'AVOID', composite_score: 20.2, text: 'Data Center Power Index (DCPI): Northern Virginia: AVOID, composite 20.2/100.' },
  intent_answer: { kind: 'colocation', headline: 'DC Hub does not publish colocation pricing.' },
  executed: [
    { step: 1, tool: 'get_market_dcpi_rank', args: { market_slug: requested }, status: 'executed',
      result: { verdict: 'AVOID', composite_score: 20.2, market_name: canonical.toUpperCase(), market_slug: canonical, _canonical_slug: canonical, _requested_slug: requested } },
    { step: 2, tool: 'get_energy_prices', args: { iso: 'PJM' }, status: 'executed', result: { iso: 'PJM' } }] });

describe('xd-b live 2.12.70: a DCPI read answered for an alias record names the market the answer asked', () => {
  it('Northern Virginia, as the verdict line names it, not the record name ASHBURN', () => {
    const line = entity(colo());
    expect(line).toMatch(/^ENTITY: Northern Virginia \(market\)/);
    expect(line).not.toMatch(/ashburn/i);
  });
  it('a DCPI read of the record itself keeps its name', () => {
    expect(entity(colo('ashburn', 'ashburn'))).toMatch(/^ENTITY: ASHBURN \(market\)/);
  });
  it('kill switch DCHUB_ENTITY_ASKED_MARKET=0: the record name, as before', () => {
    process.env.DCHUB_ENTITY_ASKED_MARKET = '0';
    expect(entity(colo())).toMatch(/^ENTITY: ASHBURN \(market\)/);
  });
});
