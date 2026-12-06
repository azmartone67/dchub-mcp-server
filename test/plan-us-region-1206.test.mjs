// Routing eval #34 (2026-12-06): "Recommend a low-water-risk site for a 100MW data center in the US Southwest."
// The planner had no US-region map, so execute_plan bound no geography: water, climate and disaster all skipped
// and the one step that ran was a national retirement scan (a California plant). The model then called
// get_water_risk ~9 times and get_composite_site_score ~6 times by hand (15-20 calls, ~$3.70 a run).
import { describe, it, expect } from 'vitest';
import { _planQuery, _planUsRegion } from '../server.mjs';

const seq = (q) => _planQuery(q).recommended_sequence;
const tools = (q) => seq(q).map((s) => s.tool);

describe('a US region reads as its states', () => {
  it('maps region phrases to states, largest data-center states first', () => {
    expect(_planUsRegion('a site in the US Southwest').states).toEqual(['AZ', 'NV', 'NM', 'UT']);
    expect(_planUsRegion('the desert Southwest').key).toBe('southwest');
    expect(_planUsRegion('across the Pacific Northwest').states).toEqual(['WA', 'OR', 'ID']);
    expect(_planUsRegion('Which Midwest states are best?').key).toBe('midwest');
    expect(_planUsRegion('in the Mid-Atlantic').key).toBe('mid-atlantic');
  });
  it('never reads a grid, a company, a direction or part of one state as a region', () => {
    for (const q of ['Southwest Power Pool queue', 'in the Midwest ISO', 'Southwest Gas tariffs', 'southwest of Phoenix',
      'the southeast corner of the parcel', 'the southwestern edge of the lot', 'in southwest Ohio', 'in the southeastern Pennsylvania area', 'water risk in Phoenix']) {
      expect(_planUsRegion(q), q).toBeNull();
    }
  });
  it('#34 fans get_water_risk out across the Southwest and lists the state it did not plan', () => {
    const p = _planQuery('Recommend a low-water-risk site for a 100MW data center in the US Southwest.');
    expect(p.intent_class).toBe('water_climate');
    const water = p.recommended_sequence.filter((s) => s.tool === 'get_water_risk').map((s) => s.args_hint.state);
    expect(water).toEqual(['AZ', 'NV', 'NM']);
    expect(JSON.stringify(p)).toMatch(/names the US Southwest, read here as 4 US states \(AZ, NV, NM, UT\)/);
    expect(JSON.stringify(p)).toMatch(/UT is not planned/);
  });
  it('#34 drops the unscoped national retirement scan the runner-up class added', () => {
    expect(tools('Recommend a low-water-risk site for a 100MW data center in the US Southwest.')).not.toContain('get_retirement_headroom');
    expect(tools('Where should I build 100 MW in the Southeast?')).not.toContain('get_retirement_headroom');
  });
  it('a named state, city or grid still wins over a region word, and a scoped capacity search keeps its retirement read', () => {
    expect(seq('water risk in southwest Ohio').find((s) => s.tool === 'get_water_risk').args_hint).toEqual({ state: 'OH' });
    expect(seq('What is the water risk in Phoenix?').find((s) => s.tool === 'get_water_risk').args_hint).toEqual({ location: 'phoenix' });
    expect(tools('find 100 MW of capacity in Texas')).toContain('get_retirement_headroom');
  });
});
