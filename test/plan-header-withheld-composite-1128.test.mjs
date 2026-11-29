// Grok 2026-11-28: a keyless execute_plan ranking answer led the block after the table with
// "DCPI 80.6/100" while the table and "Withheld here:" listed composite score as withheld.
// The fact-header SUMMARY (lib/plan-fact-header.mjs metricsOf) is what that block reads
// (lib/wall-value-first.mjs headlineOf). Drop the numeric Data Center Power Index (DCPI)
// score line when the ranking preview withheld composite.
import { describe, it, expect } from 'vitest';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';

const canvasPlan = {
  _entity: 'plan_execution',
  ok: true,
  intent_class: 'market_ranking',
  dcpi_verdict: { market_slug: 'atlanta', verdict: 'BUILD', composite_score: 80.6 },
  constraint_iso: ['SERC'],
  executed: [
    {
      tool: 'site_selection_canvas', status: 'gated_preview',
      args: { region: 'GA', capacity_mw: 200 },
      result: {
        shortlist: [
          {
            market: 'Atlanta', slug: 'atlanta', state: 'GA', verdict: 'BUILD',
            composite_score: null, _composite_score_withheld: true,
            time_to_power_months: null, _time_to_power_months_withheld: true,
          },
        ],
      },
    },
    {
      tool: 'get_market_dcpi_rank', status: 'executed',
      args: { market_slug: 'atlanta' },
      result: {
        verdict: 'BUILD', composite_score: 80.6, market_name: 'Atlanta',
        market_slug: 'atlanta', computed_at: '2026-11-28T08:45:21Z',
      },
    },
  ],
  provenance: { source: 'DC Hub', as_of: '2026-11-28' },
};

describe('fact header drops the numeric DCPI score when composite is withheld', () => {
  it('canvas preview withheld composite: SUMMARY has no DCPI N/100, even when a DCPI card has the score', () => {
    const h = buildPlanFactHeader(canvasPlan);
    expect(h).not.toMatch(/DCPI\s+80\.6\/100/);
    expect(h).not.toMatch(/DCPI\s+\d/);
    expect(h).toMatch(/Verdict: BUILD/);
    expect(h).toContain('SOURCE: DC Hub (dchub.cloud)');
  });

  it('control: the same plan without the withheld flag still prints the score', () => {
    const p = JSON.parse(JSON.stringify(canvasPlan));
    p.executed[0].result.shortlist[0]._composite_score_withheld = false;
    p.executed[0].result.shortlist[0].composite_score = 80.6;
    const h = buildPlanFactHeader(p);
    expect(h).toContain('DCPI 80.6/100');
    expect(h).toMatch(/Verdict: BUILD/);
  });

  it('rank_markets preview that holds the score in Pro also drops the numeric line', () => {
    const p = {
      _entity: 'plan_execution',
      ok: true,
      intent_class: 'market_ranking',
      dcpi_verdict: { market_slug: 'atlanta', verdict: 'CAUTION', composite_score: 44.1 },
      executed: [
        {
          tool: 'rank_markets', status: 'gated_preview',
          args: { criteria: 'ai_ready' },
          result: {
            results: [
              {
                market: 'Atlanta', slug: 'atlanta', state: 'GA', dcpi_verdict: 'CAUTION',
                score: null, _score_in_pro: true,
              },
            ],
          },
        },
        {
          tool: 'get_market_dcpi_rank', status: 'executed',
          args: { market_slug: 'atlanta' },
          result: { verdict: 'CAUTION', composite_score: 44.1, market_name: 'Atlanta' },
        },
      ],
      provenance: { source: 'DC Hub', as_of: '2026-11-28' },
    };
    const h = buildPlanFactHeader(p);
    expect(h).not.toMatch(/DCPI\s+44\.1\/100/);
    expect(h).not.toMatch(/DCPI\s+\d/);
    expect(h).toMatch(/Verdict: CAUTION/);
  });

  it('preview_scope.withheld_fields naming composite score also drops the line', () => {
    const p = {
      _entity: 'plan_execution',
      ok: true,
      intent_class: 'market_outlook',
      dcpi_verdict: { market_slug: 'atlanta', verdict: 'BUILD', composite_score: 80.6 },
      preview_scope: { withheld_fields: ['composite score', 'time to power'] },
      executed: [
        {
          tool: 'get_market_dcpi_rank', status: 'executed',
          args: { market_slug: 'atlanta' },
          result: { verdict: 'BUILD', composite_score: 80.6, market_name: 'Atlanta' },
        },
      ],
      provenance: { source: 'DC Hub', as_of: '2026-11-28' },
    };
    const h = buildPlanFactHeader(p);
    expect(h).not.toMatch(/DCPI\s+80\.6\/100/);
    expect(h).toMatch(/Verdict: BUILD/);
  });
});
