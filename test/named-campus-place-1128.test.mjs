// Grok stay-ahead 2026-11-28, item 1: a named-campus lookup keeps the place the question named.
// Live 11-28: "Status and capacity of the Stargate data center campus in Abilene, Texas" sent
// get_pipeline/search_facilities name="Stargate" with no state, so the backend ranked every state and a
// campus elsewhere could lead. The city joins the name and the state rides as state= (dchub-backend
// util/project_lookup filters on it); same-name records outside it are named only as alternatives.
import { describe, it, expect } from 'vitest';
import { _planQuery } from '../server.mjs';
import { campusPlace, namedCampus, namedCampusSequence } from '../lib/plan-entities.mjs';
import { namedLookupFacts } from '../lib/named-project-facts.mjs';

const args = (p, tool) => p.recommended_sequence.filter((s) => s.tool === tool).map((s) => s.args_hint);

describe('campusPlace', () => {
  it.each([
    ['the Stargate data center campus in Abilene, Texas', 'Abilene', 'TX'],
    ['status of the Stargate campus in Abilene, TX', 'Abilene', 'TX'],
    ['Is there a Stargate campus in Alaska?', null, 'AK'],
    ['status of Stargate Abilene in West Virginia', null, 'WV'],
    ['Stargate in Ohio or Texas', null, null],
    ['status of Stargate Abilene', null, null],
    ['tell me about Stargate', null, null],
    ['the Stargate campus in the area, Texas', null, 'TX'],
    ['the Stargate campus in Mount Pleasant, Wisconsin', 'Mount Pleasant', 'WI'],
  ])('%s', (q, city, state) => {
    expect(campusPlace(q)).toEqual({ city, state });
  });
});

describe('the planner sends the place to both name lookups', () => {
  it('Abilene, Texas: name carries the city, state=TX', () => {
    const p = _planQuery('Status and capacity of the Stargate data center campus in Abilene, Texas', {});
    expect(p.intent_class).toBe('named_campus');
    expect(args(p, 'get_pipeline')[0]).toEqual({ name: 'Stargate Abilene', state: 'TX' });
    expect(args(p, 'search_facilities')[0]).toEqual({ name: 'Stargate Abilene', state: 'TX' });
  });
  it('a state with no such campus still asks in that state', () => {
    const p = _planQuery('Is there a Stargate campus in Alaska?', {});
    expect(args(p, 'search_facilities')[0]).toEqual({ name: 'Stargate', state: 'AK' });
  });
  it('Stargate Ohio stays Ohio (positive control)', () => {
    expect(namedCampus('status of Stargate Ohio')).toMatchObject({ name: 'Stargate Ohio', state: 'OH' });
  });
  it('no place: args unchanged', () => {
    const p = _planQuery('status of Stargate Abilene', {});
    expect(args(p, 'get_pipeline')[0]).toEqual({ name: 'Stargate Abilene' });
  });
  it('the sequence passes state only when the campus has one', () => {
    expect(namedCampusSequence({ name: 'X', market: null })[0].args_hint).toEqual({ name: 'X' });
    expect(namedCampusSequence({ name: 'X', market: null, state: 'TX' })[1].args_hint).toEqual({ name: 'X', state: 'TX' });
  });
});

describe('the answer names alternatives as alternatives', () => {
  const ALT = [{ name: 'Stargate Abilene Phase 1', state: 'TX' }, { name: 'Stargate Ohio Campus', state: 'OH' }];
  it('no record in the place: the lead says so, other states follow labelled', () => {
    const p = { name_lookup: { query: 'Stargate', matched: false, place: { state: 'AK' }, alternatives: ALT,
      message: 'No record for "Stargate" in AK in DC Hub\'s facility registry or construction pipeline. Records with the same name elsewhere are listed under alternatives; none of them is the answer for AK.' }, data: [] };
    const [f] = namedLookupFacts('search_facilities', p);
    expect(f.text.startsWith('No record for "Stargate" in AK')).toBe(true);
    expect(f.text).toContain('Alternatives outside AK, not the answer: Stargate Abilene Phase 1 (TX); Stargate Ohio Campus (OH).');
    expect(f.text.indexOf('Stargate Ohio')).toBeGreaterThan(f.text.indexOf('not the answer'));
  });
  it('a match in the place leads; outside records come after it', () => {
    const p = { name_lookup: { query: 'Stargate', matched: true, best_match_index: 0, place: { state: 'OH' },
      alternatives: [ALT[0]] }, data: [{ name: 'Stargate Ohio Campus', state: 'OH', stated_mw: null, stated_mw_withheld: true }] };
    const [f] = namedLookupFacts('search_facilities', p);
    expect(f.text).toMatch(/^"Stargate": best match Stargate Ohio Campus/);
    expect(f.text).toContain('Alternatives outside OH, not the answer: Stargate Abilene Phase 1 (TX).');
  });
  it('no place block: text unchanged', () => {
    const p = { name_lookup: { query: 'Q', matched: false, message: 'No record matches "Q".' }, data: [] };
    expect(namedLookupFacts('get_pipeline', p)[0].text).toBe('No record matches "Q" (DC Hub name lookup).');
  });
});
