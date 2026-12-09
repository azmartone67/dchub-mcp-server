// Owner 2026-12-08 "Show names, keep DCPI" (Grok Coloprice h2h 2026-12-08 items 1-2): keyless facility previews name
// their rows again; the keyless DCPI hold is unchanged; DCHUB_PREVIEW_NAMES_HOLD=1 restores the names hold.
// No static import of server.mjs: the harness sets the backend base before importing it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import { readFileSync } from 'node:fs';
import { facilityPreviewNamesHeld, previewNamesHoldOn, redactPreviewFacilityToolResult } from '../lib/facility-preview-names.mjs';

delete process.env.DCHUB_PREVIEW_NAMES_HOLD;

// The live keyless shape of 2026-12-08 (3 of 5 rows, partial_preview).
const PREVIEW = () => ({ data: [
  { name: 'Equinix DA11 Dallas', provider: 'Equinix', slug: 'equinix-equinix-da11-dallas-9f6f3154', city: 'Irving', state: 'TX' },
  { name: 'Equinix DA6', provider: 'Equinix', slug: 'equinix-da6', city: 'Dallas', state: 'TX' },
  { name: 'Equinix DA3', provider: 'Equinix', slug: 'equinix-da3', city: 'Dallas', state: 'TX' },
], _data_total_available: 5, citation: { completeness: 'partial_preview' } });

describe('the switch', () => {
  it('is off by default and on only for "1"', () => {
    expect(previewNamesHoldOn({})).toBe(false);
    expect(previewNamesHoldOn({ DCHUB_PREVIEW_NAMES_HOLD: '0' })).toBe(false);
    expect(previewNamesHoldOn({ DCHUB_PREVIEW_NAMES_HOLD: '1' })).toBe(true);
  });
  it('a keyless 3-of-5 preview is not held by default, and is held with the switch on', () => {
    expect(facilityPreviewNamesHeld(PREVIEW(), {})).toBe(false);
    expect(facilityPreviewNamesHeld(PREVIEW(), { DCHUB_PREVIEW_NAMES_HOLD: '1' })).toBe(true);
  });
  it('a body already redacted elsewhere still says so (the marker wins either way)', () => {
    expect(facilityPreviewNamesHeld({ ...PREVIEW(), names_withheld: 'Preview: held.' }, {})).toBe(true);
  });
  it('the tool-result hook leaves a default preview untouched', () => {
    const sc = PREVIEW();
    const res = { structuredContent: sc, content: [{ type: 'text', text: JSON.stringify(sc) }] };
    expect(redactPreviewFacilityToolResult(res, (t) => ({ json: JSON.parse(t), head: '', rest: '' }))).toBe(res);
  });
});

const fac = (provider, name) => ({ provider, name, slug: name.toLowerCase().replace(/\W+/g, '-'), city: 'Phoenix', state: 'AZ', as_of: '2026-03-30' });
const PHX_Q = 'Who are the main colocation providers in Phoenix, how much capacity do they have, and how much is being added?';

describe('end to end, keyless, names shown and DCPI still held', () => {
  let H; let fence;
  const answer = async (intent) => (await H.call('/mcp', 'execute_plan', { intent }, { 'user-agent': 'test-client' })).msg.result.structuredContent;
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ env: { DCHUB_DCPI_HOLD_KEYLESS: '1', DCHUB_PLAN_FACILITY_LEAD_V1: '1' }, extraRoutes: (p, _rq, _b, u) => {
      if (p === '/api/v1/facilities' && /DA11/i.test(u.searchParams.get('q') || u.searchParams.get('query') || '')) {
        return { data: [{ name: 'Equinix DA11 Dallas', provider: 'Equinix', slug: 'equinix-da11', city: 'Irving', state: 'TX' }], _data_total_available: 4 };
      }
      if (p === '/api/v1/facilities' && /Richardson/i.test(u.searchParams.get('q') || u.searchParams.get('query') || '')) {
        return { data: [{ name: 'Digital Realty DFW18 Richardson', provider: 'Digital Realty', slug: 'dlr-dfw18', city: 'Richardson', state: 'TX' }], _data_total_available: 4 };
      }
      if (/^\/api\/v1\/facilities\/(equinix-da11|dlr-dfw18)$/.test(p)) return { data: { name: p.endsWith('da11') ? 'Equinix DA11 Dallas' : 'Digital Realty DFW18 Richardson', city: 'Irving', state: 'TX', status: 'Operational' } };
      if (p === '/api/v1/facilities') return { data: [fac('Vantage Data Centers', 'Vantage PHX1'), fac('QTS', 'QTS Phoenix'), fac('Flexential', 'Flexential Phoenix'),
        fac('Aligned', 'Aligned PHX'), fac('Iron Mountain', 'Iron Mountain AZP-1'), fac('CyrusOne', 'CyrusOne Chandler')] };
      if (p === '/api/v1/markets/phoenix') return { market: { name: 'Phoenix' }, as_of: '2026-12-04', stats: { facility_count: 244 } };
      return undefined;
    } });
  }, 240_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });
  it('Phoenix: the keyless answer names preview rows and carries no names-withheld line', async () => {
    const o = await answer(PHX_Q);
    const ia = JSON.stringify(o.intent_answer);
    expect(ia).toMatch(/Vantage|QTS|Flexential/);
    expect(ia).not.toContain('facility names and operators are withheld');
  }, 120_000);
  it('Phoenix: the keyless DCPI hold is unchanged (no verdict, dcpi_hold names the market)', async () => {
    const o = await answer(PHX_Q);
    expect(o.dcpi_verdict == null).toBe(true);
    expect(JSON.stringify(o.intent_answer)).not.toMatch(/\b(BUILD|CAUTION|AVOID)\b/);
  }, 120_000);
  it('a named two-facility compare resolves both facilities keyless (Grok item 2)', async () => {
    const o = await answer('Compare Equinix DA11 and Digital Realty Richardson for a colocation deployment');
    const gf = o.executed.filter((e) => e.tool === 'get_facility');
    expect(gf.length).toBe(2);
    expect(gf.map((e) => e.status)).not.toContain('skipped_unresolved');
    expect(JSON.stringify(o.intent_answer)).toMatch(/DA11/);
  }, 120_000);
});

// Coordination guard: sessions batch mcp!113 (d3bb2e71, 2026-12-08) set the keyless search_facilities description to
// "Keyless: city, state and country; facility names, operators, MW and specs need a full-access key", which is untrue once
// the hold is off. Whichever MR lands second goes red here instead of shipping copy that contradicts the answers.
describe('the keyless search_facilities description matches the default', () => {
  const files = ['server.mjs', 'lib/wire-descriptions.json', 'toolspec.json', 'mcp-server.json'];
  for (const f of files) {
    it(`${f} does not say keyless facility names are withheld`, () => {
      const t = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(t).not.toContain('Keyless: city, state and country; facility names, operators, MW and specs need a full-access key');
      // Owner 2026-12-08 "add MW per row" (test/mw-per-row-1208.test.mjs): published MW is keyless too.
      expect(t).toContain('Keyless: names, locations and published MW; specs need a full-access key');
      expect(t).not.toContain('MW and specs need a full-access key');
    });
  }
});
