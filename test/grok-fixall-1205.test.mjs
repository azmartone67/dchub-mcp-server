// grok-fixall-1205.test.mjs: planner 5.88. Each block failed on 5.87.
//   1 colocation providers: distinct operators of leasable rows; 2 the MW reporting count; 3 a keyless US-wide canvas
//   shortlist; 4 a non-US colocation supply question; 5 project names; 6 one parcel's zoning.
import { describe, it, expect } from 'vitest';
import { _planQuery, _leasableFirstFromRequest, LEASABLE_FIRST_HEADER } from '../server.mjs';
import { leasableRows, leasableFirst, recordsStorageRow, distinctOperators } from '../lib/self-build.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { buildCapacitySidesAnswer, buildPipelineStatusAnswer, coloSupplyLine } from '../lib/pipeline-status.mjs';
import { placePipelineLine } from '../lib/cross-domain-answer.mjs';
import { pipelineRows } from '../lib/named-rows-lead.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { pipelineProjectName, lookupProjectName, uniqueNames } from '../lib/project-names.mjs';
import { buildHold, keylessCanvasHoldOn, dropHeldShortlist } from '../lib/dcpi-hold-verdicts.mjs';
import { permitCheckStep } from '../lib/plan-permit-check.mjs';
import { parcelZoningAsk, parcelZoningAnswer } from '../lib/route-back.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const fac = (provider, name = `${provider} Phoenix`) => ({ provider, name, slug: name.toLowerCase().replace(/\W+/g, '-'), as_of: '2026-03-30' });
const INTEL = { market: { name: 'Phoenix' }, as_of: '2026-12-04', stats: { facility_count: 244, mw_reporting_count: 36, total_power_mw: 3291 },
  siting: { mw: { verified: { operational_mw: 1152, under_construction_mw: 557 } } } };
const PHX_Q = 'Who are the main colocation providers in Phoenix, how much capacity do they have, and how much is being added?';
const colo = (rows, intel = INTEL, city = 'Phoenix', q = PHX_Q) => buildColocationAnswer({ intent: q, intent_class: 'colocation', supply: true, metro: null, metros: [] },
  [ex(1, 'search_facilities', { query: city, limit: 10 }, { data: rows }), ex(2, 'get_market_intel', { market: city.toLowerCase() }, intel)], new Map());

describe('1 colocation providers', () => {
  it('names distinct operators: no cloud self-build, no records storage, no repeats', () => {
    const a = colo([fac('Microsoft'), fac('Vantage Data Centers'), fac('Iron Mountain', 'Iron Mountain Records Storage'), fac('QTS Realty Trust'), fac('QTS'), fac('Flexential'), fac('Unknown')]);
    expect(a.headline).toContain('rows: Vantage, QTS, Flexential.');
    expect(a.headline).not.toMatch(/Microsoft|Iron Mountain|Unknown/);
  });
  it('one operator is not a list of providers', () => {
    expect(colo([fac('Vantage Data Centers'), fac('Google')]).headline).not.toContain('Providers in the');
  });
  it('a records-storage site is dropped; an Iron Mountain data center never is', () => {
    for (const n of ['Iron Mountain Records Storage', 'Iron Mountain Data & Record Storage', 'Restore Records Management', 'Vital Records Center', 'U-Store Self Storage']) {
      expect(recordsStorageRow({ name: n }), n).toBe(true);
    }
    for (const n of ['Iron Mountain AZP-1', 'Iron Mountain FRA-1', 'Iron Mountain Data Centers PHX', 'Iron Mountain Records and Data Center', 'Data Storage Centers']) {
      expect(recordsStorageRow({ name: n, provider: 'Iron Mountain' }), n).toBe(false);
    }
    expect(leasableRows([{ name: 'Iron Mountain Records Storage', provider: 'Iron Mountain' }, { name: 'AZP-1', provider: 'Iron Mountain' }]).map((r) => r.name)).toEqual(['AZP-1']);
  });
  it('Digital Realty keeps its name, and two operators that share a first word stay two', () => {
    expect(distinctOperators([{ provider: 'Digital' }, { provider: 'Digital Realty' }, { provider: 'Aligned' }, { provider: 'Aligned Data Centers' }, { provider: 'Cyrus' }, { provider: 'Cyrus Networks' }]))
      .toEqual(['Digital', 'Digital Realty', 'Aligned', 'Cyrus', 'Cyrus Networks']);
  });
  it('leasable rows come first and none is lost', () => {
    const rows = [fac('Microsoft'), { name: 'Vital Records', provider: 'X' }, fac('Vantage'), fac('QTS')];
    expect(leasableFirst(rows).map((r) => r.provider)).toEqual(['Vantage', 'QTS', 'Microsoft', 'X']);
  });
  it('only a loopback step may ask for that order', () => {
    const rq = (ip) => ({ socket: { remoteAddress: ip }, headers: { [LEASABLE_FIRST_HEADER]: '1' } });
    expect(_leasableFirstFromRequest(rq('127.0.0.1'))).toBe(true);
    expect(_leasableFirstFromRequest(rq('203.0.113.9'))).toBe(false);
  });
});

describe('2 the MW basis says how many facilities report it', () => {
  it.each(['How much data center capacity is operational versus under construction in Dallas?', 'Dallas data center capacity', 'How many MW are operational in Dallas?'])('%s', (intent) => {
    const a = buildCapacitySidesAnswer({ intent, intent_class: 'dc_capacity' }, [ex(1, 'get_market_intel', { market: 'dallas' }, { ...INTEL, market: { name: 'Dallas' } })], new Map());
    expect(a.headline).toContain('244 facilities tracked (36 report MW), 1,152 MW operational');
  });
  it('no count in the payload, none said', () => {
    const { mw_reporting_count: _x, ...stats } = INTEL.stats;
    expect(coloSupplyLine([ex(1, 'get_market_intel', {}, { ...INTEL, stats })], new Map()).text).toMatch(/244 facilities tracked, 1,152 MW/);
  });
});

describe('3 a keyless US-wide shortlist', () => {
  const B = buildHold(); const ON = { DCHUB_DCPI_HOLD_KEYLESS: '1' };
  const row = (market, slug, state, iso) => ({ market, slug, state, iso, verdict: 'BUILD' });
  const body = { ok: true, matched: 79, inputs: { limit: 50 }, synthesis: { locked: true, message: 'shortlist above (5 markets) and the risk flags for Midland–Odessa' },
    shortlist: [row('Midland–Odessa', 'midland-tx', 'TX', 'ERCOT'), row('Phoenix', 'phoenix', 'AZ', 'WECC'), row('Cheyenne', 'cheyenne', 'WY', 'PACE'), row('Montréal', 'montreal', 'QC', 'HQ'), row('Kansas City', 'kansas-city', 'MO', 'SPP')] };
  it('keeps US markets whose verdict can be shown, and the text agrees with the rows', () => {
    const o = dropHeldShortlist(body, 5, B);
    expect(o.shortlist.map((r) => r.slug)).toEqual(['cheyenne', 'kansas-city']);
    expect(o.synthesis.message).toBe('shortlist above (2 markets) and the risk flags for Cheyenne');
    expect(o.inputs.limit).toBe(5);
    expect(JSON.stringify(o)).not.toMatch(/Midland|117162|\bhold\b/i);
  });
  it('every row held: the rows stay', () => expect(dropHeldShortlist({ shortlist: body.shortlist.slice(0, 2) }, 5, B).shortlist).toHaveLength(2));
  it('on for a keyless US-wide ask only', () => {
    for (const a of [{}, { region: 'us' }, { region: 'US', capacity_mw: 50 }]) expect(keylessCanvasHoldOn(a, true, ON, B)).toBe(true);
    for (const a of [{ region: 'TX' }, { state: 'AZ' }, { iso: 'ERCOT' }]) expect(keylessCanvasHoldOn(a, true, ON, B)).toBe(false);
    expect(keylessCanvasHoldOn({}, false, ON, B)).toBe(false);
    expect(keylessCanvasHoldOn({}, true, {}, B)).toBe(false);
  });
});

describe('4 a non-US colocation supply question', () => {
  const tools = (q) => _planQuery(q, {}).recommended_sequence.map((s) => [s.tool, s.args_hint]);
  it.each([
    ['Which colocation providers operate in Frankfurt and how much capacity do they have?', 'frankfurt', { country: 'DE', city: 'Frankfurt' }],
    ['Who are the colocation operators in Singapore and how much MW is there?', 'singapore', { country: 'SG', city: 'Singapore' }],
    ['Which colocation providers operate in London and how much capacity do they have?', 'london', { country: 'GB', city: 'London' }],
  ])('%s reads the market brief and the city', (q, market, city) => {
    const t = tools(q);
    expect(t.find((x) => x[0] === 'get_market_intel')[1]).toEqual({ market });
    expect(t.find((x) => x[0] === 'search_facilities')[1]).toMatchObject(city);
  });
  // Grok 2026-12-05 reversed this: a providers ask reads the brief for its provider list, capacity asked or not.
  it('a providers ask reads the brief once', () => expect(tools('Which colocation providers operate in Frankfurt?').map((x) => x[0]).filter((t) => t === 'get_market_intel')).toHaveLength(1));
  const FRA = { market: { name: 'Frankfurt' }, as_of: '2026-12-04' };
  it.each([[{ _facility_count_withheld: true, _mw_withheld: true }], [{ _facility_count_in_pro: true, _mw_in_pro: true }]])('withheld figures are said to be withheld', (m) => {
    const a = colo([fac('Equinix'), fac('Iron Mountain', 'Iron Mountain FRA-1'), fac('Digital Realty')], { ...FRA, ...m }, 'Frankfurt', 'Which colocation providers operate in Frankfurt and how much capacity do they have?');
    expect(a.headline).toBe('Frankfurt: the facility count and MW are withheld at this access level (DC Hub market brief, as of 2026-12-04). Providers in the Frankfurt rows: Equinix, Iron Mountain, Digital Realty.');
  });
  it('served figures are given', () => {
    const a = colo([fac('Equinix'), fac('NTT')], { ...INTEL, ...FRA }, 'Frankfurt');
    expect(a.headline).toMatch(/^Frankfurt: 244 facilities tracked \(36 report MW\), 1,152 MW operational/);
  });
});

describe('5 a project is named by its company and place', () => {
  const HEAD = { project: 'Hyperscale Data signs 20MW capacity agreement with neocloud customer at its Michigan data center Could scale up to 52MW',
    company: 'Hyperscale Data', market: 'Michigan', status: 'announced', confidence: 'reported' };
  const FRONTIER = { project: 'Frontier Campus 1.4 GW', company: 'Vantage', market: 'Texas', status: 'construction' };
  it.each([
    [HEAD, 'Hyperscale Data — Michigan'], [FRONTIER, 'Frontier Campus'],
    [{ project: 'Crusoe Expands Abilene AI Campus With Third Tenant', company: 'Crusoe', market: 'Abilene, Texas' }, 'Crusoe — Abilene, Texas'],
    [{ project: 'Dallas Campus Expansion', company: 'Aligned' }, 'Dallas Campus Expansion'],
    [{ project: 'Acme — Multiple Markets', company: 'Acme', market: 'Multiple Markets' }, 'Acme (place not in record)'],
  ])('%j', (r, want) => expect(pipelineProjectName(r)).toBe(want));
  it('a record looked up by name keeps its registered name; a headline is replaced', () => {
    expect(lookupProjectName({ project: 'Stargate Abilene Expansion +600MW', company: 'Oracle' })).toBe('Stargate Abilene Expansion +600MW');
    expect(lookupProjectName(HEAD)).toBe('Hyperscale Data — Michigan');
  });
  it('every planner line uses it, once per project', () => {
    const p = { data: [HEAD, { ...HEAD, project: 'Hyperscale Data to build in Michigan' }, FRONTIER], total_matching: 3 };
    const full = new Map();
    const lines = [placePipelineLine({ p, args: { market_slug: 'x' } }), pipelineRows(p).map((r) => r.name).join('; '),
      JSON.stringify(buildPipelineStatusAnswer({ intent: 'projects', intent_class: 'facility_search', status: 'announced' }, [ex(1, 'get_pipeline', { status: 'announced' }, p)], full)),
      coloSupplyLine([ex(1, 'get_pipeline', {}, p)], full).text, factsFromStep('get_pipeline', p, { query: 'hyperscale' }).map((f) => f.text).join(' ')].map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
    for (const l of lines) { expect(l).not.toMatch(/signs 20\s?MW|52\s?MW|1\.4 GW/); expect(l).toContain('Hyperscale Data — Michigan'); }
    expect(lines[3].match(/Hyperscale Data — Michigan/g)).toHaveLength(1);
    expect(uniqueNames(['a', '', 'a', 'b'])).toEqual(['a', 'b']);
  });
});

describe('6 one parcel\'s zoning', () => {
  const ASKS = ['What is the zoning for parcel 137-12-002 in Maricopa County?', 'How is parcel 55-123-004 zoned?', 'Is APN 137-12-002 zoned industrial?'];
  it.each(ASKS)('%s: no nationwide permitting read', (q) => {
    expect(parcelZoningAsk(q)).toBe(true);
    expect(permitCheckStep(q, [], 'site_analysis', null)).toBeNull();
    expect(permitCheckStep(q, [], 'site_analysis', 'AZ').args_hint).toEqual({ state: 'AZ' });
  });
  it('a rules question keeps its read', () => {
    for (const q of ['Which counties have zoning restrictions on data centers?', 'Is there a moratorium or zoning limit for this parcel?', 'Data center zoning rules in Ohio']) {
      expect(parcelZoningAsk(q), q).toBe(false);
      expect(permitCheckStep(q, [], 'site_analysis', null), q).not.toBeNull();
    }
  });
  it('says what is not held and who to ask, with no value', () => {
    const a = parcelZoningAnswer({ entries: [{ owned_by: ['Buildability', 'MapLedger'] }] });
    expect(a.headline).toBe("DC Hub does not hold this parcel's zoning. Ask Buildability or MapLedger (links in this answer), or the county or city planning and zoning office.");
    expect(parcelZoningAnswer(null).headline).toContain('Ask the county or city planning and zoning office.');
  });
});
