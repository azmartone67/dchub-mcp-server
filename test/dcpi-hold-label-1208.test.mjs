// dcpi_hold.markets lists markets only, never a facility whose name contains a held market (live 2026-12-08: the keyless
// DA11 vs DFW18 compare listed both facility slugs beside "dallas").
import { describe, it, expect } from 'vitest';
import { withKeylessHeldVerdicts } from '../lib/dcpi-hold-verdicts.mjs';

const ENV = { DCHUB_DCPI_HOLD_KEYLESS: '1' };
const result = () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: {
  answer_guide: 'Compose.',
  dcpi_verdict: { market_slug: 'dallas', verdict: 'CAUTION', composite_score: 43.9, text: 'Data Center Power Index (DCPI): Dallas: CAUTION, composite 43.9/100.' },
  intent_answer: { side_by_side: [
    { asked: 'Equinix DA11', name: 'Equinix DA11 Dallas', slug: 'equinix-equinix-da11-dallas-9f6f3154', place: 'Dallas, TX' },
    { asked: 'Digital Realty Richardson', name: 'Digital Realty DFW18 Richardson', slug: 'digital-realty-digital-realty-dfw18-richardson-a9461b3f', place: 'Richardson, TX' },
  ] },
} });

describe('dcpi_hold.markets', () => {
  it('names the held market, not the facilities that mention it', () => {
    const out = withKeylessHeldVerdicts(result(), { keyless: true, env: ENV });
    const m = out.structuredContent.dcpi_hold.markets;
    expect(m).toContain('dallas');
    expect(m.filter((x) => /equinix|digital-realty/.test(x))).toEqual([]);
  });
  it('the verdict is still removed', () => {
    const out = withKeylessHeldVerdicts(result(), { keyless: true, env: ENV });
    expect(JSON.stringify(out.structuredContent)).not.toMatch(/CAUTION|43\.9/);
  });
  it('facility names stay in the rows', () => {
    const out = withKeylessHeldVerdicts(result(), { keyless: true, env: ENV });
    expect(out.structuredContent.intent_answer.side_by_side[0].name).toBe('Equinix DA11 Dallas');
  });
});

// Grok #727 (2026-12-09, live 0f87ce34): keyless q3 "colocation in Phoenix" listed two facility_rows slugs beside
// "phoenix". facility_rows entries carry slug since 8563aae3; a slug the market catalog does not know is not a market.
describe('dcpi_hold.markets on a list question (facility_rows with slugs)', () => {
  const phx = () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: {
    answer_guide: 'Compose.',
    dcpi_verdict: { market_slug: 'phoenix', verdict: 'BUILD', composite_score: 61.2, text: 'Data Center Power Index (DCPI): Phoenix: BUILD, composite 61.2/100.' },
    intent_answer: { kind: 'colocation', facility_rows: [
      { name: 'Aligned Phoenix Campus', operator: 'Aligned', city: 'Phoenix, AZ', slug: 'aligned-aligned-phoenix-campus-ac6ab1fc',
        url: 'https://dchub.cloud/facilities/aligned-aligned-phoenix-campus-ac6ab1fc' },
      { name: 'STACK Phoenix Campus', operator: 'STACK', city: 'Phoenix, AZ', slug: 'stack-infrastructure-stack-phoenix-campus-8657d467',
        url: 'https://dchub.cloud/facilities/stack-infrastructure-stack-phoenix-campus-8657d467' },
    ] },
  } });
  it('is exactly ["phoenix"]', () => {
    const out = withKeylessHeldVerdicts(phx(), { keyless: true, env: ENV });
    expect(out.structuredContent.dcpi_hold.markets).toEqual(['phoenix']);
  });
  it('the rows keep their slugs and the verdict is removed', () => {
    const out = withKeylessHeldVerdicts(phx(), { keyless: true, env: ENV });
    expect(out.structuredContent.intent_answer.facility_rows.map((r) => r.slug)).toEqual(
      ['aligned-aligned-phoenix-campus-ac6ab1fc', 'stack-infrastructure-stack-phoenix-campus-8657d467']);
    expect(JSON.stringify(out.structuredContent)).not.toMatch(/BUILD|61\.2/);
  });
});
