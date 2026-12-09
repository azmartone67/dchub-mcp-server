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
