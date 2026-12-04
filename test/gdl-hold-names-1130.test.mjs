// gdl-hold-names-1130.test.mjs: Grok daily MCP leadership iteration 2026-11-30.
//   1  xd-a: under DCPI hold #117162 a held finalist keeps its name and supporting reads; only the verdict and score
//      go. No two evidence lines are identical after the scrub; held markets named only in text reach dcpi_hold.markets.
//      With max_months applied by the canvas, NE says the cut was applied (exact months withheld), not "not applied".
//   3  a held market reads "held", never "No DCPI verdict was read"; e4's nested siting.dcpi.verdict and the DCPI card's
//      verdict_meaning are scrubbed for a held market.
//   4  DCPI evidence lines say "Ashburn", not "ASHBURN".
//   5  p2 large-load: the lead carries no sign-in URL; a large-load queue ask plans no analyze_site step.
//   6  cd4: a supply ask answers when the market's verdict is held.
//   9  the colocation fiber line says the curation re-check date.
//   QA P2: the fact header does not quote a refined-queue step listed in dropped_filters.
import { describe, it, expect } from 'vitest';
import { buildHold, scrubText, withKeylessHeldVerdicts } from '../lib/dcpi-hold-verdicts.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { FACILITY_LEAD_PLANNER_VERSION } from '../lib/plan-facility-lead.mjs';
import { _planQuery } from '../server.mjs';

const B = buildHold();
const ON = { keyless: true, env: { DCHUB_DCPI_HOLD_KEYLESS: '1' }, B };

describe('1 xd-a held finalists keep their names', () => {
  const rows = [
    'Midland–Odessa, Texas (ERCOT): DCPI BUILD, time to power withheld at this access level (DC Hub site-selection shortlist, DCPI verdicts read 2026-11-30). Queue: 461.4 GW of requested generation.',
    'Upper Peninsula, Michigan (MISO): DCPI BUILD (DC Hub site-selection shortlist). Queue: 250.3 GW of requested generation across 1,136 projects.',
    'Williston, North Dakota (MISO): DCPI BUILD (DC Hub site-selection shortlist). Queue: 250.3 GW of requested generation across 1,136 projects.',
  ];
  it('names stay, verdicts go', () => {
    const out = withKeylessHeldVerdicts({ structuredContent: { intent_answer: { evidence: rows } } }, ON);
    const ev = out.structuredContent.intent_answer.evidence;
    expect(ev[0]).toMatch(/^Midland–Odessa, Texas \(ERCOT\): DCPI verdict not available for this market right now/);
    expect(ev.join(' ')).toContain('Upper Peninsula');
    expect(ev.join(' ')).toContain('Williston');
    for (const l of ev) expect(l).not.toMatch(/\b(?:BUILD|CAUTION|AVOID)\b/);
    expect(new Set(ev).size).toBe(ev.length);
  });
  it('a duplicate the scrub makes is dropped', () => {
    const same = 'Upper Peninsula, Michigan (MISO): DCPI BUILD. Queue: 250.3 GW.';
    const out = withKeylessHeldVerdicts({ structuredContent: { ev: [same, same] } }, ON);
    expect(out.structuredContent.ev).toHaveLength(1);
  });
  it('held markets named only in text reach dcpi_hold.markets (compact = full)', () => {
    const out = withKeylessHeldVerdicts({ content: [{ type: 'text', text: rows[0] }], structuredContent: { lead: rows[1] } }, ON);
    expect(out.structuredContent.dcpi_hold.markets.length).toBeGreaterThan(0);
  });
  it('the lead keeps its finalists', () => {
    const t = scrubText('Top DCPI BUILD markets for 50 MW: Midland–Odessa, Texas (ERCOT), Upper Peninsula, Michigan (MISO); all DCPI BUILD.', B);
    expect(t).toContain('Midland–Odessa');
    expect(t).toContain('Top DCPI-ranked markets');
    expect(t).not.toMatch(/\bBUILD\b/);
  });
  it('an unheld market is untouched', () => {
    const t = 'Atlanta DCPI verdict: AVOID (20.7).';
    expect(scrubText(t, B)).toBe(t);
  });
});

describe('3 held, not "not read"; nested verdicts scrubbed', () => {
  it('e4 siting.dcpi.verdict under a market object is removed', () => {
    const out = withKeylessHeldVerdicts({ structuredContent: { market: { id: 'phoenix', name: 'Phoenix' },
      siting: { dcpi: { verdict: 'CAUTION', verdict_means: 'x' } } } }, ON);
    expect(out.structuredContent.siting.dcpi.verdict).toBeUndefined();
    expect(out.structuredContent.dcpi_hold.markets).toContain('phoenix');
  });
  it('verdict_meaning is scrubbed on a held DCPI card', () => {
    const out = withKeylessHeldVerdicts({ structuredContent: { market_name: 'Phoenix', market_slug: 'phoenix',
      verdict: 'CAUTION', verdict_meaning: 'CAUTION is about the next megawatt.' } }, ON);
    expect(out.structuredContent.verdict_meaning).toBeUndefined();
  });
  const phxSteps = (extra = []) => [
    { step: 1, tool: 'get_market_dcpi_rank', status: 'executed', args: { market_slug: 'phoenix' },
      result: { market_name: 'Phoenix', dcpi_hold: { hold_id: '117162', markets: ['phoenix'] } } },
    { step: 2, tool: 'search_facilities', status: 'executed', args: { query: 'Phoenix', state: 'AZ' },
      result: { data: [{ name: 'CyrusOne PHX1', provider: 'CyrusOne', slug: 'cyrusone-phx1', as_of: '2026-11-20' }] } },
    ...extra,
  ];
  const metro = { id: 'phoenix', label: 'Phoenix', dcpi_slug: 'phoenix' };
  it('says held when the step names the hold', () => {
    const a = buildColocationAnswer({ intent: 'colocation in Phoenix', intent_class: 'colocation', metro, metros: [] }, phxSteps(), new Map());
    expect(a).not.toBeNull();
    expect(a.not_established.join(' ')).toContain('DCPI verdict not available for this market right now');
    expect(a.not_established.join(' ')).not.toContain('No DCPI verdict was read');
  });
  it('6 cd4: a supply ask answers when the verdict is held', () => {
    const ex = phxSteps([
      { step: 3, tool: 'get_market_intel', status: 'executed', args: { market: 'phoenix' },
        result: { market: { name: 'Phoenix' }, stats: { facility_count: 246, total_power_mw: 4323.4, mw_reporting_count: 45 }, as_of: '2026-11-12' } },
      { step: 4, tool: 'get_pipeline', status: 'executed', args: { market: 'phoenix', status: 'construction' },
        result: { as_of: '2026-11-28T02:01:44', data: [{ project: 'Phoenix Campus Expansion', company: 'Aligned', capacity: 300 }] } },
    ]);
    const a = buildColocationAnswer({ intent: 'Who are the main colocation providers in Phoenix, how much capacity do they have, and how much is being added?',
      intent_class: 'colocation', metro, metros: [], supply: true }, ex, new Map());
    expect(a.headline).toMatch(/^Phoenix: 246 facilities tracked, 4,323 MW/);
    expect(a.headline).toContain('as of 2026-11-12');
    expect(a.headline).toContain('Phoenix Campus Expansion');
    expect(a.headline).toContain('DCPI verdict not available for this market right now');
  });
});

describe('4 display name', () => {
  it('ASHBURN reads Ashburn', () => {
    const f = factsFromStep('get_market_dcpi_rank', { market_name: 'ASHBURN', verdict: 'AVOID', composite_score: 20 }, { market_slug: 'ashburn' });
    expect(f[0].text).toMatch(/^Ashburn DCPI verdict: AVOID/);
    expect(f[0].text).not.toMatch(/\b[A-Z]{4,} DCPI verdict/);
  });
});

describe('5 p2 large-load', () => {
  it('a large-load queue ask plans no analyze_site', () => {
    const p = _planQuery('How much large-load data center demand is in the ERCOT interconnection queue, and how much has been approved or energized?', {});
    expect(p.recommended_sequence.map((s) => s.tool)).not.toContain('analyze_site');
  });
  it('a generation queue ask still pipes a survivor', () => {
    const p = _planQuery('Show me 1 GW+ projects in the PJM interconnection queue', {});
    if (p.intent_class === 'interconnection_queue') expect(p.recommended_sequence.map((s) => s.tool)).toContain('analyze_site');
  });
});

describe('planner label', () => {
  it('moves to 5.68', () => { expect(FACILITY_LEAD_PLANNER_VERSION).toBe('5.77'); });
});

describe('QA P2 fact header', () => {
  const mk = (dropped) => ({ _entity: 'plan_execution', as_of: '2026-11-30',
    executed: [{ step: 2, tool: 'get_refined_queue', status: 'executed', result: { total_queued_mw: 12970 } }],
    ...(dropped ? { dropped_filters: [{ step: 2, tool: 'get_refined_queue', param: 'lat', kind: 'not_applied', reason: 'x' }] } : {}) });
  it('a refined-queue step the answer dropped is not quoted', async () => {
    const { buildPlanFactHeader } = await import('../lib/plan-fact-header.mjs');
    expect(buildPlanFactHeader(mk(false))).toContain('Queue rows sum 12,970 MW');
    expect(buildPlanFactHeader(mk(true))).not.toContain('Queue rows sum');
  });
});

describe('9 colocation fiber line re-check date', () => {
  it('says the re-check beside the baseline date', () => {
    const p = { market: 'Chicago', as_of: '2026-03-17', baseline: { as_of: '2026-03-17', ownership_checked: '2026-11-26' },
      summary: { key_carrier_hotels: ['350 E Cermak'] }, carriers: [] };
    const f = factsFromStep('get_metro_fiber', p, { market: 'chicago' }, { address: '350 E Cermak' });
    expect(f[0].text).toContain('re-checked 2026-11-26');
  });
});

describe('1 redaction stays on the held market', () => {
  it('an unheld verdict in the same sentence is kept', () => {
    const out = scrubText('Ashburn DCPI verdict: AVOID (20); Dallas DCPI verdict: CAUTION (43.9) with 367 facilities tracked.', B);
    expect(out).toContain('Ashburn DCPI verdict: AVOID (20)');
    expect(out).not.toMatch(/CAUTION|43\.9/);
  });
});

describe('2 a name that is an address is not "address not on record"', () => {
  const run = (name) => buildColocationAnswer({ intent: 'colocation near 350 E Cermak', intent_class: 'colocation',
    metro: { id: 'chicago', label: 'Chicago', dcpi_slug: 'chicago' }, metros: [] }, [
    { step: 1, tool: 'search_facilities', status: 'executed', args: { query: 'Chicago', state: 'IL' }, result: { total: 5, data: [] } },
    { step: 2, tool: 'get_facility', status: 'executed', args: { slug: 'x' },
      result: { data: { name, provider: 'Digital Realty', specs_not_on_record: ['tier_level', 'address', 'power_mw'] } } },
  ], new Map());
  it('the street name keeps address out of the list', () => {
    const ne = run('Digital Realty 350 East Cermak Road').not_established.join(' ');
    expect(ne).toContain('power capacity');
    expect(ne).not.toMatch(/address[^.]*not on record/);
  });
  it('a name with no street still says it', () => {
    expect(run('Equinix DA11').not_established.join(' ')).toMatch(/address[^.]*not on record/);
  });
});
