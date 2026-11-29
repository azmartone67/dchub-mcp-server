// bench-c05-grounded-1129.test.mjs — forced answer bench #3, 2026-11-29 08:18Z (dchub-backend run 46241264355), c05 anon
// `grounded`: "Find 2 MW of colocation in Chicago available in 2027" led "DCPI 21.9/100; Verdict: AVOID", and no fact held
// 21.9. The siting answer's own deadline fact (get_market_dcpi_rank | Chicago) shared its tool and entity with the step's
// "Chicago DCPI verdict: AVOID (21.9)", and compactPlanObject dropped every step fact under an own fact's key, though
// the two say different figures. Same key now drops a step fact only when it says no figure the own facts lack.
import { describe, it, expect } from 'vitest';
import { compactPlanObject } from '../lib/plan-compact.mjs';

const dcpiStep = (score, extra = {}) => ({ step: 3, tool: 'get_market_dcpi_rank', args: { market_slug: 'chicago' }, status: 'executed',
  result: { verdict: 'AVOID', composite_score: score, market_slug: 'chicago', time_to_power_months: null, computed_at: '2026-11-29T08:45:18Z', ...extra } });
const deadline = { tool: 'get_market_dcpi_rank', entity: 'Chicago', as_of: '2026-11-29',
  text: 'Deadline asked: 13 months from this run (read from the question); Chicago DCPI time to power is withheld at this access level.' };
const plan = (own, executed) => ({ _entity: 'plan_execution', intent: 'Find 2 MW of colocation in Chicago available in 2027',
  fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-11-29\nENTITY: Chicago (market) | PJM (ISO)\nSUMMARY: DCPI 21.9/100 | Verdict: AVOID',
  intent_answer: { kind: 'siting', headline: 'Siting read for 2 MW, PJM (ISO): DCPI AVOID (chicago).', facts: own }, executed });
const LEAD = 'DCPI 21.9/100; Verdict: AVOID (DC Hub, as of 2026-11-29).\n\nSiting read for 2 MW, PJM (ISO): DCPI AVOID (chicago).';
const texts = (o) => o.facts.map((f) => f.text);

describe('an own fact under the same tool and entity does not drop a step fact with another figure', () => {
  it('c05: the deadline fact and the DCPI score both stay (the lead quotes 21.9)', () => {
    const out = compactPlanObject(plan([deadline], [dcpiStep(21.9)]), { lead: LEAD });
    expect(texts(out)[0]).toBe(deadline.text);
    expect(texts(out)).toContain('Chicago DCPI verdict: AVOID (21.9) (DCPI, as of 2026-11-29).');
  });
  it('the same figure said twice is still dropped (5.40 gap 4: one figure, two sentences)', () => {
    const own = { tool: 'get_market_dcpi_rank', entity: 'Chicago', as_of: '2026-11-29', text: 'Chicago: DCPI AVOID, composite 21.9 (DCPI, as of 2026-11-29).' };
    const out = compactPlanObject(plan([own], [dcpiStep(21.9)]), { lead: LEAD });
    expect(texts(out)).toEqual([own.text]);
  });
  it('a step fact with no figure under an own fact\'s key is still dropped', () => {
    const out = compactPlanObject(plan([deadline], [dcpiStep(null)]), { lead: LEAD });
    expect(texts(out)).toEqual([deadline.text]);
  });
  it('figures are compared per key: another entity\'s own figure does not cover it', () => {
    const other = { tool: 'get_market_dcpi_rank', entity: 'Dallas', as_of: '2026-11-29', text: 'Dallas DCPI verdict: CAUTION (21.9) (DCPI, as of 2026-11-29).' };
    const out = compactPlanObject(plan([deadline, other], [dcpiStep(21.9)]), { lead: LEAD });
    expect(texts(out)).toContain('Chicago DCPI verdict: AVOID (21.9) (DCPI, as of 2026-11-29).');
  });
  it('a step fact under a key no own fact has is kept, with the own facts first', () => {
    const intel = { step: 2, tool: 'get_market_intel', args: { market: 'chicago' }, status: 'executed',
      result: { as_of: '2026-11-03', market: { id: 'chicago', name: 'Chicago' }, stats: { facility_count: 246, total_power_mw: 1061, mw_reporting_count: 40 } } };
    const out = compactPlanObject(plan([deadline], [intel, dcpiStep(21.9)]), { lead: LEAD });
    expect(texts(out)[0]).toBe(deadline.text);
    expect(texts(out).some((t) => /246 facilities/.test(t))).toBe(true);
  });
  it('an own fact with no entity drops only a step fact with its exact text (as before)', () => {
    const own = { tool: 'get_market_dcpi_rank', entity: null, as_of: '2026-11-29', text: 'DCPI composite 21.9 for the market asked.' };
    const step = { ...dcpiStep(21.9), args: {}, result: { ...dcpiStep(21.9).result, market_slug: null } };
    const out = compactPlanObject(plan([own], [step]), { lead: LEAD });
    expect(texts(out)).toContain('DCPI verdict: AVOID (21.9) (DCPI, as of 2026-11-29).');
  });
  it('every own fact under a key adds its figures, in any order', () => {
    const score = { tool: 'get_market_dcpi_rank', entity: 'Chicago', as_of: '2026-11-29', text: 'Chicago: DCPI composite 21.9 (DCPI, as of 2026-11-29).' };
    for (const own of [[score, deadline], [deadline, score]]) {
      expect(texts(compactPlanObject(plan(own, [dcpiStep(21.9)]), { lead: LEAD }))).toEqual(own.map((f) => f.text));
    }
  });
});
