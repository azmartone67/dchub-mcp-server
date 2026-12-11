// Grok findings #117594 / #116860 (dchub-anon-probe, get_market_intel market=northern-virginia, re-tested live
// 2026-12-11): the keyless answer is a preview (`_gated: true`, `access: "partial"`, "Withheld here: the detail rows
// of this answer", human_url to open the full answer), yet provenance.completeness and citation.completeness said
// "unknown" ("no gating marker in this response"). Every other surface (source line, one-CTA wall, withheld copy,
// paywall contract) already reads `_gated: true` as a preview; detectGating did not. A `_gated: true` payload is
// now a partial preview; `_gated: false` and a hard wall keep their readings.
import { describe, it, expect } from 'vitest';
import { buildProvenance, detectGating } from '../lib/attribution.mjs';

const marketIntelPreview = {
  success: true,
  _gated: true,
  access: 'partial',
  market: { id: 'northern-virginia', name: 'Northern Virginia' },
  by_status: { Operational: 151, Planned: 2 },
  top_providers: [{ name: 'Equinix', facilities: 25, power_mw: null }],
};

describe('a _gated:true preview is labelled partial, not unknown', () => {
  it('keyless get_market_intel preview reads partial_preview', () => {
    const p = buildProvenance(marketIntelPreview, { tier: 'anonymous', toolName: 'get_market_intel' });
    expect(p.completeness).toBe('partial_preview');
    expect(p.completeness_basis || '').not.toMatch(/no gating marker/);
  });
  it('detectGating proves the withholding from the flag', () => {
    const g = detectGating(marketIntelPreview);
    expect(g).not.toBeNull();
    expect(g.withholding_proven).toBe(true);
  });
  it('_gated:false (a full answer) is not a preview', () => {
    const p = buildProvenance({ ...marketIntelPreview, _gated: false, access: 'full' }, { tier: 'anonymous', toolName: 'get_market_intel' });
    expect(p.completeness).toBe('unknown');
  });
  it('a hard wall still reads walled', () => {
    const wall = { ok: true, error: 'pro_required', _gated: true, _wall: true, message: 'Pro only' };
    expect(buildProvenance(wall, { tier: 'anonymous', toolName: 'analyze_site' }).completeness).toBe('walled');
  });
});
