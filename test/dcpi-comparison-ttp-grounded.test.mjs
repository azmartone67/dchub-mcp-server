// dcpi-comparison-ttp-grounded.test.mjs — QA c04-facility-pair, qa_key answers::paid::c04-facility-pair::grounded:
// a market_comparison lead named each market's time-to-power ("ASHBURN DCPI AVOID 20/100, time to power 71.7
// months | STERLING DCPI AVOID 20.2/100, time to power 69.6 months") but structuredContent.facts[] never carried
// those months figures: lib/plan-fact-header.mjs's comparedReads() reads time_to_power_months straight off each
// get_market_dcpi_rank step for the lead, while lib/plan-step-facts.mjs's dcpiFacts() (the one function that turns
// that same step into a fact[]) never read the field at all. dchub-mcp-server lib/engine-grade.mjs's "grounded"
// check (a lead figure of 10+ absent from every facts[] text) is RED on exactly this gap.
//
// 5.83 (agent test #2, 2026-12-04): both say the open band first and the months in brackets after it.
//
// Pure: no network, no clock. Builds the real plan shape (two executed get_market_dcpi_rank steps), runs it
// through the real header, lead and facts builders, then the real grading rubric.
import { describe, it, expect } from 'vitest';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';
import { factsFromStep, factsFromExecuted } from '../lib/plan-step-facts.mjs';
import { gradeAnswer } from '../lib/engine-grade.mjs';

const ASHBURN = { verdict: 'AVOID', composite_score: 20, market_name: 'ASHBURN', market_slug: 'ashburn', iso: 'PJM',
  time_to_power_months: 71.7, computed_at: '2026-11-28T00:49:38.980Z' };
const STERLING = { verdict: 'AVOID', composite_score: 20.2, market_name: 'STERLING', market_slug: 'sterling', iso: 'PJM',
  time_to_power_months: 69.6, computed_at: '2026-11-28T00:49:38.980Z' };

const PLAN = Object.freeze({
  _entity: 'plan_execution', ok: true, intent_class: 'market_comparison', constraint_iso: ['PJM'],
  executed: [
    { step: 1, tool: 'get_market_dcpi_rank', status: 'executed', args: { market_slug: 'ashburn' }, result: ASHBURN },
    { step: 2, tool: 'get_market_dcpi_rank', status: 'executed', args: { market_slug: 'sterling' }, result: STERLING },
  ],
  provenance: { source: 'DC Hub', as_of: '2026-11-28T00:49:38.980Z' },
});

describe('dcpiFacts carries time to power, as the comparison lead does', () => {
  it('a DCPI step with time_to_power_months puts its band and the months in the fact text', () => {
    const [f] = factsFromStep('get_market_dcpi_rank', ASHBURN, { market_slug: 'ashburn' });
    expect(f.text).toMatch(/time to power over 48 months \(modeled 71\.7\)/);
  });
  it('a DCPI step with no time_to_power_months is unchanged (no dangling clause)', () => {
    const [f] = factsFromStep('get_market_dcpi_rank', { ...ASHBURN, time_to_power_months: null }, { market_slug: 'ashburn' });
    expect(f.text).not.toMatch(/time to power/);
  });
});

describe('the market_comparison lead and facts[] agree on time-to-power figures (qa_key c04-facility-pair)', () => {
  const plan = { ...PLAN, fact_header: buildPlanFactHeader(PLAN) };
  const lead = planLeadText(plan);
  const facts = factsFromExecuted(plan.executed);

  it('the lead names both markets\' time to power, as the live QA evidence did', () => {
    expect(lead).toMatch(/ASHBURN DCPI AVOID 20\/100, time to power over 48 months \(modeled 71\.7\)/);
    expect(lead).toMatch(/STERLING DCPI AVOID 20\.2\/100, time to power over 48 months \(modeled 69\.6\)/);
  });

  it('facts[] now carries both months figures the lead quotes', () => {
    const text = facts.map((f) => f.text).join(' | ');
    expect(text).toMatch(/time to power over 48 months \(modeled 71\.7\)/);
    expect(text).toMatch(/time to power over 48 months \(modeled 69\.6\)/);
  });

  it('engine-grade\'s grounded check no longer reddens this answer', () => {
    const q = { id: 'c04-facility-pair', set: 'colocation', intent: 'Compare Equinix DC11 in Ashburn and CyrusOne Sterling for a 1 MW deployment' };
    const msg = { result: { content: [{ type: 'text', text: lead }], structuredContent: { ...plan, facts } } };
    const row = gradeAnswer(q, msg);
    expect(row.checks.grounded.status).toBe('PASS');
  });
});
