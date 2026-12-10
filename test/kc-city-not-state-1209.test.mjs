// kc-city-not-state-1209.test.mjs — KC finding #119456 (Grok 2026-12-09).
// "250 MW near Kansas City, Missouri within 36 months" named Kansas and Missouri, so the plan fanned out to both
// states: the answer led with Wichita / Olathe / Overland Park and the Sedgwick County moratorium, then said no verdict.
// "<State> City" is a city's name when the text names another state, so the plan reads Missouri around Kansas City.
import { describe, it, expect } from 'vitest';
import { _planNamedStates, _planQuery } from '../server.mjs';

describe('"Kansas City, Missouri" is one state, not two', () => {
  it('Kansas City, Missouri -> MO only', () => {
    expect(_planNamedStates('250 MW near Kansas City, Missouri within 36 months')).toEqual(['MO']);
    expect(_planNamedStates('a site near Oklahoma City, Texas border')).toEqual(['TX']);
  });
  it('a state named as itself still counts, and a lone "<State> City" is unchanged', () => {
    expect(_planNamedStates('Kansas or Missouri for 250 MW')).toEqual(['KS', 'MO']);
    expect(_planNamedStates('Kansas City, Kansas and Missouri')).toEqual(['KS', 'MO']);
    expect(_planNamedStates('Iowa City data centers')).toEqual(['IA']);
  });
  it('the plan no longer fans out to Kansas', () => {
    const p = _planQuery('250 MW near Kansas City, Missouri within 36 months', {});
    const s = JSON.stringify(p.recommended_sequence || p);
    expect(s).not.toMatch(/"state":"KS"|"region":"KS"/);
  });
});
