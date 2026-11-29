// bench-figure-as-of-1129.test.mjs — QA answer bench 2026-11-29, check `figure_as_of`: a lead that states figures must
// date them before "Source: DC Hub" (lib/engine-grade.mjs reads the lead up to that line).
import { describe, it, expect } from 'vitest';
import { datedHead, planLeadText } from '../lib/plan-lead-text.mjs';

describe('datedHead', () => {
  it('closes the first sentence of a figure headline with the as-of day', () => {
    expect(datedHead('DC Hub answer for ASHBURN (market): DCPI 20/100 | Tracked 11,313 MW. More follows.', '2026-11-28'))
      .toBe('DC Hub answer for ASHBURN (market): DCPI 20/100 | Tracked 11,313 MW (as of 2026-11-28). More follows.');
  });
  it('a headline with no sentence end gets the date appended', () => {
    expect(datedHead('Tracked 11,313 MW', '2026-11-28')).toBe('Tracked 11,313 MW (as of 2026-11-28)');
  });
  it('a headline that already names a date is left alone', () => {
    const h = 'PJM queue 290 GW (as of 2026-10-31).';
    expect(datedHead(h, '2026-11-28')).toBe(h);
  });
  it('a headline whose only digits are a /100 scale is not a figure', () => {
    expect(datedHead('Rated BUILD at /100.', '2026-11-28')).toBe('Rated BUILD at /100.');
  });
  it('no figure, or no ISO day to give: unchanged', () => {
    expect(datedHead('No DC Hub answer here.', '2026-11-28')).toBe('No DC Hub answer here.');
    expect(datedHead('Tracked 11,313 MW.', '')).toBe('Tracked 11,313 MW.');
    expect(datedHead('Tracked 11,313 MW.', 'yesterday')).toBe('Tracked 11,313 MW.');
  });
  it('a number copied from the question is not a figure (no date added, so the evidence line keeps its room)', () => {
    const h = 'Time to 300 MW of power near Dallas (ERCOT), DCPI verdict CAUTION: Dallas DCPI time-to-power is withheld at this access level.';
    expect(datedHead(h, '2026-11-20', 'where in Dallas can I site 300 MW and how fast can I get power')).toBe(h);
    expect(datedHead(h, '2026-11-20', '')).toContain('(as of 2026-11-20).');
  });
  it('an abbreviation is not a sentence end', () => {
    expect(datedHead('St. Louis: 12 facilities tracked. Next.', '2026-11-28')).toBe('St. Louis: 12 facilities tracked (as of 2026-11-28). Next.');
    expect(datedHead('The U.S. market tracks 5,400 facilities.', '2026-11-28')).toBe('The U.S. market tracks 5,400 facilities (as of 2026-11-28).');
    expect(datedHead('Dallas vs. Phoenix: 367 and 246 facilities.', '2026-11-28')).toBe('Dallas vs. Phoenix: 367 and 246 facilities (as of 2026-11-28).');
  });
  it('a decimal point is not a sentence end', () => {
    expect(datedHead('PJM retail 12.68 cents/kWh. Next.', '2026-11-28')).toBe('PJM retail 12.68 cents/kWh (as of 2026-11-28). Next.');
  });
});

describe('planLeadText dates a figure headline before the Source line (the part the grader reads)', () => {
  const plan = (intent) => ({ _entity: 'plan_execution', intent, intent_class: 'market_outlook', executed: [],
    fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-11-28\nENTITY: ASHBURN (market)\nSUMMARY: DCPI 20/100 | Tracked 11,313 MW' });
  it('the SUMMARY headline carries the as-of day ahead of "Source: DC Hub"', () => {
    const lead = planLeadText(plan('Is Ashburn a good market?'));
    const before = lead.slice(0, lead.indexOf('Source: DC Hub'));
    expect(before).toContain('Tracked 11,313 MW (as of 2026-11-28).');
  });
});
