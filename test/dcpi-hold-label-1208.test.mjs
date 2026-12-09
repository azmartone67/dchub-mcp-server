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
