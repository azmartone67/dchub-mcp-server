// Daily lead 2026-12-11, item 3: "time to power for 100 MW in Phoenix" (grid_headroom) opened on the facility tally
// ("SUMMARY: 1,397 MW operational and 814 MW under construction (verified sites)"). A power question now opens on a
// power figure (time to power, the queue, else the state's dated queue context) and the tally follows.
// Kill: DCHUB_POWER_LEAD_FIRST=0.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';

const timeline = { step: 1, tool: 'get_power_availability_timeline', status: 'executed', args: { state: 'AZ' },
  result: { state: 'AZ', iso_context: ['WECC'], queue_context: { active_projects: 24, as_of: '2026-12-11T05:57:28Z',
    by_iso: [{ iso: 'CAISO', active_projects: 24 }] } } };
const intel = { step: 3, tool: 'get_market_intel', status: 'executed', args: { market: 'phoenix' },
  result: { market: 'Phoenix', as_of: '2026-12-11', siting: { mw: { verified: { operational_mw: 1397, under_construction_mw: 814 } } } } };
const plan = (cls) => ({ _entity: 'plan_execution', intent: 'time to power for 100 MW in Phoenix', intent_class: cls,
  executed: [timeline, { step: 2, tool: 'get_refined_queue', status: 'executed', args: { state: 'AZ' }, result: {} }, intel] });
const summary = (p) => (buildPlanFactHeader(p) || '').split('\n').find((l) => l.startsWith('SUMMARY: ')) || '';

describe('a power question opens on a power figure', () => {
  afterEach(() => { delete process.env.DCHUB_POWER_LEAD_FIRST; });
  it('Phoenix grid_headroom: SUMMARY leads with the AZ queue context, dated, before any tally', () => {
    const s = summary(plan('grid_headroom'));
    expect(s).toMatch(/^SUMMARY: 24 active queue requests in the CAISO file located in AZ, not the local operators' queue \(collected 2026-12-1\d\)/);
  });
  it('a facility tally, when present, never comes first', () => {
    const s = summary(plan('grid_headroom'));
    expect(s).not.toMatch(/^SUMMARY: [\d,]+ MW operational/);
    expect(s).toMatch(/\| 1,397 MW operational and 814 MW under construction \(verified sites\)$/);
  });
  it('kill switch DCHUB_POWER_LEAD_FIRST=0: the old order (tally first)', () => {
    process.env.DCHUB_POWER_LEAD_FIRST = '0';
    expect(summary(plan('grid_headroom'))).toMatch(/^SUMMARY: 1,397 MW operational/);
  });
  it('a market_outlook plan keeps its order', () => {
    const s = summary(plan('market_outlook'));
    expect(s).not.toMatch(/^SUMMARY: 24 active queue requests/);
  });
});
