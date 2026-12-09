// grok-frankfurt-once-1206.test.mjs: planner 5.92 (Grok 2026-12-06, Frankfurt "exactly once"). Each failed on 5.91.
//   1 under a withheld ranked provider list no evidence line names a row, a step fact's ", e.g." list included;
//   2 a preview's block 0 says its headline once: the lines on top, the plan lead under them without it;
//   3 a headline already dated to the day gets no second "(DC Hub, as of ...)" tag.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { valueFirstLines, withValueFirst, withoutHeadline } from '../lib/wall-value-first.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const FRA_HELD = { market: { id: 'frankfurt-de', name: 'Frankfurt' }, as_of: '2026-12-04T10:00:00+00:00',
  _top_providers_withheld: true, _facility_count_withheld: true, _total_power_mw_withheld: true, _mw_withheld: true };
const STEP_FACT = '3 facilities in Frankfurt in this read (the total matching was not served); the rows sit in Frankfurt and Frankfurt am Main, Frankfurt metro, e.g. Equinix FR4 - Frankfurt, West, Cogent Frankfurt, Equinix FR2.6 (DC Hub, row as_of 2026-12-06).';

const ROWS = [{ name: 'Equinix FR4 - Frankfurt, West', provider: 'Equinix', city: 'Frankfurt am Main', as_of: '2026-11-20' },
  { name: 'Cogent Frankfurt', provider: 'Cogent Communications', city: 'Frankfurt', as_of: '2026-12-06' },
  { name: 'Equinix FR2.6', provider: 'Equinix', city: 'Frankfurt', as_of: '2026-12-06' }];

describe('1 evidence names no row under a withheld list', () => {
  for (const flag of ['', '1']) {
    it(`the step fact keeps its count and date and loses its names (facility lead flag "${flag}")`, () => {
      const prev = process.env.DCHUB_PLAN_FACILITY_LEAD_V1;
      process.env.DCHUB_PLAN_FACILITY_LEAD_V1 = flag;
      try {
        const a = buildColocationAnswer({ intent: 'colocation providers in Frankfurt', intent_class: 'colocation', metro: null, providers: true },
          [ex(1, 'get_market_intel', { market: 'frankfurt' }, FRA_HELD), ex(2, 'search_facilities', { country: 'DE', city: 'Frankfurt', limit: 25 }, { data: ROWS })], new Map());
        expect(JSON.stringify([a.headline, a.evidence])).not.toMatch(/Equinix|Cogent/);
        const fact = a.evidence.find((e) => /^3 facilities in Frankfurt/.test(e));
        // Grok 2026-12-08 FIBER item 6: rows of different dates are stamped as a range (oldest first).
        expect(fact).toMatch(/\(DC Hub, rows as of 2026-11-20 to 2026-12-06\)\.$/);
      } finally { if (prev === undefined) delete process.env.DCHUB_PLAN_FACILITY_LEAD_V1; else process.env.DCHUB_PLAN_FACILITY_LEAD_V1 = prev; }
    });
  }
  it('a shown list keeps the rows names in evidence', () => {
    const SHOWN = { market: { name: 'Frankfurt' }, as_of: '2026-12-04T10:00:00+00:00', top_providers: [{ name: 'Equinix', facilities: 9 }, { name: 'Digital Realty', facilities: 7 }] };
    const a = buildColocationAnswer({ intent: 'colocation providers in Frankfurt', intent_class: 'colocation', metro: null, providers: true },
      [ex(1, 'get_market_intel', { market: 'frankfurt' }, SHOWN), ex(2, 'search_facilities', { country: 'DE', city: 'Frankfurt', limit: 25 }, { data: ROWS })], new Map());
    expect(JSON.stringify(a.evidence)).toMatch(/e\.g\. .*Cogent/);
  });
});

const HEAD = 'Frankfurt: the ranked provider list, facility count and MW are withheld at this access level (DC Hub market brief, as of 2026-12-05)';
const PLAN_LEAD = "Germany is outside DC Hub's US grid and queue coverage: grid headroom, interconnection queues and time-to-power are not covered there. "
  + HEAD + '. Source: DC Hub (dchub.cloud), as of 2026-12-05.';
const RESULT = { content: [{ type: 'text', text: PLAN_LEAD }, { type: 'text', text: '{"planner_version":"5.92"}' }] };

describe('2 block 0 says the headline once', () => {
  it('the lines lead; the plan lead under them drops the same sentence', () => {
    const lines = valueFirstLines({ headline: { text: HEAD, when: 'as of 2026-12-05' }, fields: [], link: 'https://dchub.cloud/u/abc' });
    const out = withValueFirst(RESULT, lines);
    const b0 = out.content[0].text;
    expect(b0.startsWith(HEAD + '.')).toBe(true);
    expect(b0.split('withheld at this access level').length - 1).toBe(1);
    expect(b0).toContain("Germany is outside DC Hub's US grid and queue coverage");
    expect(b0).toContain('Source: DC Hub (dchub.cloud), as of 2026-12-05.');
    expect(out.content[1].text).toBe('{"planner_version":"5.92"}');
  });
  it('cuts nothing for a short or non-headline first line, or when the cut would leave nothing', () => {
    expect(withoutHeadline(PLAN_LEAD, 'Withheld here: top providers.')).toBe(PLAN_LEAD);
    expect(withoutHeadline(PLAN_LEAD, 'Frankfurt.')).toBe(PLAN_LEAD);
    expect(withoutHeadline(HEAD + '.', HEAD + '.')).toBe(HEAD + '.');
    const spaced = 'Intro line.\n  - indented   item\n' + HEAD + '. Tail.';
    expect(withoutHeadline(spaced, HEAD + '.')).toBe('Intro line.\n  - indented   item\nTail.');
  });
});

describe('3 no second date tag on a dated headline', () => {
  it('a headline dated to the same day is printed as it is', () => {
    expect(valueFirstLines({ headline: { text: HEAD, when: 'as of 2026-12-05' } })[0]).toBe(HEAD + '.');
  });
  it('an undated headline still gets the tag', () => {
    expect(valueFirstLines({ headline: { text: 'Dallas DCPI 61/100', when: 'as of 2026-12-05' } })[0]).toBe('Dallas DCPI 61/100 (DC Hub, as of 2026-12-05).');
  });
});
