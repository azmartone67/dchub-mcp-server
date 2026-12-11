// Grok 2026-12-07 (POWER daily, run 5:38 PM Phoenix, planner 5.93), NEW 1-5. Each block went red on main first.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { facilityHeldCount, previewTotal } from '../lib/facility-preview-names.mjs';
import { searchFacilitiesFacts } from '../lib/plan-step-facts.mjs';
import { honestCountText, totalAvailable } from '../lib/plan-facility-lead.mjs';
import { pipelineProjectName } from '../lib/project-names.mjs';
import { redactPreviewPipelineResult } from '../lib/named-rows-lead.mjs';
import { dedupeShortlistByMetro, shortlistRows, noRtoReason } from '../lib/cross-domain-answer.mjs';
import { buildPowerSupplyAnswer, eia860mPeriod } from '../lib/power-rotation-1123.mjs';

// A keyless search_facilities step as execute_plan reads it back (live 2026-12-07, "Equinix DC11"): names held,
// total 5 stated as _data_total_available, total_matching null.
const heldSearch = (city) => ({
  citation: { completeness: 'partial_preview' }, count: null, total_matching: null, _data_total_available: 5,
  names_withheld: 'Preview: facility names and operators are withheld at this access level.',
  data: [{ as_of: '2026-03-30', city, state: 'VA', country: 'US' }, { as_of: null, city: 'Vienna', state: 'VA' }, { as_of: '2026-12-07', city: 'Melbourne', state: 'VIC' }],
});
const pairRun = () => {
  const executed = [
    { step: 1, tool: 'search_facilities', status: 'gated_preview', args: { query: 'Equinix DC11' }, result: heldSearch('Ashburn') },
    { step: 2, tool: 'search_facilities', status: 'gated_preview', args: { query: 'Digital Realty ACC10' }, result: heldSearch('Ashburn') },
    { step: 3, tool: 'get_facility', status: 'skipped_unresolved', args: {} },
  ];
  return buildColocationAnswer({ intent: 'Compare Equinix DC11 and Digital Realty ACC10 in Ashburn', intent_class: 'colocation',
    metro: null, metros: [], pair: { a: 'Equinix DC11', b: 'Digital Realty ACC10' } }, executed, null);
};

describe('NEW 1: a held two-facility compare is not "did not resolve"', () => {
  it('says each side was matched, with its city and status, and no unresolved or no-slug line', () => {
    const a = pairRun();
    const all = [...a.evidence, ...a.not_established].join('\n');
    expect(all).not.toMatch(/did not resolve/);
    expect(all).not.toMatch(/no facility slug/);
    for (const q of ['Equinix DC11', 'Digital Realty ACC10']) {
      const line = a.evidence.find((t) => t.startsWith(`"${q}": the facility search matched rows`));
      expect(line).toMatch(/top match sits in Ashburn, VA \(status not shown at this access level\)/);
      expect(line).toMatch(/its name, operator and profile are withheld at this access level/);
    }
    expect(a.side_by_side.every((x) => x.held === true && x.place === 'Ashburn, VA')).toBe(true);
  });
});

describe('NEW 2: one count wording per held preview', () => {
  it('the count line reads the preview total the held line reads', () => {
    const p = heldSearch('Ashburn');
    expect(previewTotal(p)).toBe(5);
    expect(totalAvailable({ ...p, _data_total_available: undefined, preview_scope: { total: 5 } })).toBe(5);
    const a = pairRun();
    const all = [...a.evidence, ...a.not_established].join('\n');
    expect(all).toMatch(/3 of 5 facilities shown in this preview/);
    expect(all).not.toMatch(/total matching was not served/);
    expect(all).not.toMatch(/number of matching facilities is not in this answer/);
  });
  it('honestCountText with the preview total says N of M, never "not served"', () => {
    const t = honestCountText({ n: 3, returned: 3, total: totalAvailable(heldSearch('Ashburn')), scopeTxt: ' matching "Equinix DC11"', rows: [], place: 'Equinix DC11', scoped: false });
    expect(t).toMatch(/^3 of 5 matching rows shown \(preview\)/);
  });
  it('no total at all: "N rows shown in this preview (total withheld)"', () => {
    expect(facilityHeldCount({ names_withheld: 'x', data: [{ city: 'A' }, { city: 'B' }, { city: 'C' }] })).toBe('3 rows shown in this preview (total withheld)');
  });
});

describe('NEW 3: a held pipeline row is "developer withheld", never "Undisclosed developer"', () => {
  it('redacted rows carry the marker and are named by place', () => {
    const red = redactPreviewPipelineResult({ data: [{ company: 'Tallgrass', market: 'Cheyenne, WY', status: 'announced' }] });
    expect(red.data[0].company).toBeUndefined();
    expect(pipelineProjectName(red.data[0])).toBe('Project in Cheyenne, WY (developer withheld at this access level)');
  });
  it('a row with no developer on record still says Undisclosed developer', () => {
    expect(pipelineProjectName({ market: 'Cheyenne, WY' })).toBe('Undisclosed developer — Cheyenne, WY');
  });
});

describe('NEW 4: three distinct metros, and a non-RTO pick says why it has no queue line', () => {
  it('North Kansas City and Kansas City are one metro; the next distinct market fills the slot', () => {
    const rows = dedupeShortlistByMetro([{ market: 'Cheyenne', state: 'WY', iso: 'PACE' }, { market: 'North Kansas City', state: 'MO' },
      { market: 'Kansas City', state: 'MO' }, { market: 'Columbus', state: 'OH' }]);
    expect(rows.map((r) => r.market)).toEqual(['Cheyenne', 'North Kansas City', 'Columbus']);
    expect(shortlistRows({ p: { shortlist: [{ market: 'Kansas City' }, { market: 'North Kansas City' }, { market: 'South Bend' }, { market: 'Bend' }] } })
      .map((r) => r.market)).toEqual(['Kansas City', 'South Bend', 'Bend']);
  });
  it('PACE: one line naming why and the reads that cover it', () => {
    // Daily lead 2026-12-11: the line says the reads in words, never a raw tool call.
    expect(noRtoReason({ iso: 'PACE', state: 'WY' })).toBe('PACE is a utility balancing authority, not an RTO, so it has no ISO queue or headroom read; its power side rests on the DCPI band; the WY queue slice was not read in this run.');
    expect(noRtoReason({ iso: 'MISO' })).toBe('MISO: queue and headroom not read in this run.');
  });
});

describe('NEW 5: EIA-860M is dated by its report month, not the read day', () => {
  const run = (p) => buildPowerSupplyAnswer({ intent_class: 'power_supply', state: 'GA' },
    [{ step: 1, tool: 'get_power_pipeline', status: 'executed', args: { state: 'GA' }, result: { count: 27, total_planned_mw: 6814, ...p } }], null);
  it('with report_period the date is the month, the same on any day', () => {
    expect(eia860mPeriod({ report_period: '2026-10' })).toEqual({ as_of: '2026-10', label: 'October 2026' });
    const a = run({ as_of: '2026-12-07 08:29:20+00:00', report_period: '2026-10' });
    const b = run({ as_of: '2026-12-08 08:29:20+00:00', report_period: '2026-10' });
    const txt = (x) => JSON.stringify(x);
    expect(txt(a)).toMatch(/EIA-860M October 2026 file/);
    expect(txt(a)).not.toMatch(/as of 2026-12-07/);
    expect(txt(a).replace(/2026-12-0[78][^"]*/g, '')).toBe(txt(b).replace(/2026-12-0[78][^"]*/g, ''));
  });
  it('without it the day is said as a load date, not an as_of', () => {
    const a = run({ as_of: '2026-12-07 08:29:20+00:00' });
    expect(JSON.stringify(a)).toMatch(/EIA-860M, file loaded 2026-12-07/);
    expect(JSON.stringify(a)).not.toMatch(/EIA-860M, as of 2026-12-07/);
  });
});
