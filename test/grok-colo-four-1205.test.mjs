// grok-colo-four-1205.test.mjs — Grok 2026-12-05 follow-up on planner 5.88 (Phoenix / US-wide / Frankfurt / Dallas).
//   * US-wide: 'Facilities on record for "the search"'; a search with no place, read over the whole directory, listing an
//     undisclosed operator's site and a lab's own campus as colocation.
//   * Dallas: "Who are the colocation providers in Dallas?" led with "155 facilities match Dallas" and named no provider.
//   * Frankfurt: "What data center capacity is in Frankfurt?" led with 1 article-sourced project, "full count withheld",
//     while the facility search held to Frankfurt counted 226 rows; "projects planned in Frankfurt" dropped the place.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { buildCapacitySidesAnswer } from '../lib/pipeline-status.mjs';
import { leasableRows } from '../lib/self-build.mjs';
import { coloSignals, colocationSequence } from '../lib/colocation-plan.mjs';
import { _planQuery } from '../server.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const row = (provider, name, extra = {}) => ({ provider, name, city: 'Dallas', state: 'TX', as_of: '2026-12-04', slug: name.toLowerCase().replace(/\W+/g, '-'), ...extra });

describe('US-wide leasable colocation', () => {
  const Q = 'Which colocation providers have leasable capacity across the US?';
  it('the search is held to the US, 25 rows', () => {
    const cs = coloSignals(Q, {});
    expect(cs.us_wide).toBe(true);
    const seq = colocationSequence({ __colo: cs });
    expect(seq[0].tool).toBe('search_facilities');
    expect(seq[0].args_hint).toEqual({ country: 'US', limit: 25 });
  });
  it('a question that names no country is not held to the US', () => {
    expect(coloSignals('Which colocation providers have leasable capacity?', {}).us_wide).toBe(false);
  });
  const rows = [row('Undisclosed operator', 'Dean Lakes Data Center (MSP 4)'), row('Anthropic', 'Anthropic Texas AI Campus'),
    row('Equinix', 'Equinix DA11'), row('Switch', 'Switch Las Vegas 7'), row('DataBank', 'DataBank Denver (DEN4)'),
    row('Fluidstack', 'Fluidstack Wythe County Campus', { developer: 'Undisclosed developer', status: 'Planned' })];
  const a = buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro: null, metros: [], kw: null, today: '2026-12-05' },
    [ex(1, 'search_facilities', { country: 'US', limit: 25 }, { data: rows })], null);
  const text = JSON.stringify(a);
  it('never says "the search" and names the US', () => {
    expect(text).not.toContain('the search');
    expect(a.headline).toContain('across the US');
  });
  it('leads with the providers, without undisclosed rows or a lab campus', () => {
    expect(a.headline.startsWith('Colocation providers on record across the US: Equinix, Switch, DataBank')).toBe(true);
    for (const t of ['Undisclosed', 'Dean Lakes', 'Anthropic', 'Fluidstack']) expect(a.headline, t).not.toContain(t);
  });
  it('a search with no place at all says so in words, never "the search"', () => {
    const b = buildColocationAnswer({ intent: 'Which colocation providers have leasable capacity?', intent_class: 'colocation', metro: null, metros: [], kw: null, today: '2026-12-05' },
      [ex(1, 'search_facilities', { limit: 10 }, { data: rows })], null);
    expect(JSON.stringify(b)).not.toContain('the search');
    expect(b.headline).toContain("in DC Hub's directory (no place named)");
  });
  it('leasableRows drops an undisclosed operator or developer', () => {
    expect(leasableRows(rows).map((r) => r.provider)).toEqual(['Equinix', 'Switch', 'DataBank']);
  });
  it('a joint provider led by a lab is its own campus, not colocation', () => {
    const j = row('Anthropic / Fluidstack', 'Anthropic Texas AI Campus', { status: 'Planned' });
    expect(leasableRows([j, row('Flexential', 'Flexential Dallas')]).map((r) => r.provider)).toEqual(['Flexential']);
    expect(leasableRows([row('Digital Realty / Brookfield', 'DLR JV'), row('Flexential', 'Flexential Dallas')]).length).toBe(2);
  });
  it('an operating site keeps its row whatever its developer field says', () => {
    const op = row('Equinix', 'Equinix DA6', { developer: 'unknown', status: 'Operational' });
    expect(leasableRows([op, row('Switch', 'Switch LV7')]).map((r) => r.name)).toEqual(['Equinix DA6', 'Switch LV7']);
  });
});

describe('Dallas providers', () => {
  const Q = 'Who are the colocation providers in Dallas?';
  const metro = { label: 'Dallas', dcpi_slug: 'dallas', query: 'Dallas', state: 'TX', iso: 'ERCOT' };
  const rows = [row('Aligned', 'Aligned DFW Campus'), row('Compass', 'Compass DFW Campus'), row('DataBank', 'DataBank DFW')];
  const build = (dcpi) => buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro, metros: [metro], kw: null, today: '2026-12-05' },
    [...(dcpi ? [ex(1, 'get_market_dcpi_rank', { market_slug: 'dallas' }, { verdict: 'CAUTION', composite_score: 43.9, computed_at: '2026-12-04T23:23:00Z' })] : []),
      ex(2, 'search_facilities', { query: 'Dallas', state: 'TX', limit: 10 }, { total_matching: 155, data: rows })], null);
  it('keyless (no verdict): the providers lead, not the facility count', () => {
    const a = build(false);
    expect(a.headline.startsWith('Colocation providers on record in Dallas: Aligned, Compass, DataBank')).toBe(true);
    expect(a.headline).not.toMatch(/155 facilities match/);
  });
  it('with a verdict: providers first, then the verdict', () => {
    const a = build(true);
    expect(a.headline.startsWith('Colocation providers on record in Dallas: Aligned, Compass, DataBank')).toBe(true);
    expect(a.headline).toContain('CAUTION');
  });
  it('a question that asks no providers keeps the verdict lead', () => {
    const a = buildColocationAnswer({ intent: 'Colocation in Dallas', intent_class: 'colocation', metro, metros: [metro], kw: null, today: '2026-12-05' },
      [ex(1, 'get_market_dcpi_rank', { market_slug: 'dallas' }, { verdict: 'CAUTION', composite_score: 43.9 }),
        ex(2, 'search_facilities', { query: 'Dallas', state: 'TX', limit: 10 }, { total_matching: 155, data: rows })], null);
    expect(a.headline.startsWith('Data Center Power Index')).toBe(true);
  });
});

describe('Frankfurt capacity', () => {
  const FAC = { total_matching: 226, data: [{ provider: 'Equinix', name: 'Equinix FR4 - Frankfurt, West', city: 'Frankfurt', as_of: '2026-12-05' }] };
  const PIPE = { preview_is_partial: true, count: null, total_count: null, scope: { market: 'Frankfurt' },
    data: [{ project: 'firstcolo — Frankfurt, Germany', company: 'firstcolo', confidence: 'reported', capacity: null, market: 'Frankfurt, Germany' }] };
  const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' },
    [ex(1, 'get_pipeline', { market: 'frankfurt' }, PIPE), ex(3, 'search_facilities', { country: 'DE', city: 'Frankfurt', limit: 25 }, FAC)], new Map());
  it('leads with the facility count on record in Frankfurt', () => {
    expect(a.headline.startsWith('Operational: ')).toBe(true);
    expect(a.headline).toMatch(/226/);
    expect(a.headline).not.toContain('no market brief was read');
    expect(a.facts.some((f) => f.tool === 'search_facilities' && /226/.test(f.text))).toBe(true);
  });
  it('a project list in Frankfurt is held to Frankfurt', () => {
    const p = _planQuery('What data center projects are planned in Frankfurt?', {});
    expect(p.intent_class).toBe('project_list');
    expect(p.recommended_sequence[0].args_hint.market).toBe('frankfurt');
  });
  it('a US state project list keeps its state scope', () => {
    const p = _planQuery('What data center projects are planned in Texas?', {});
    expect(p.recommended_sequence[0].args_hint).toMatchObject({ state: 'TX' });
    expect(p.recommended_sequence[0].args_hint.market).toBeUndefined();
  });
});
