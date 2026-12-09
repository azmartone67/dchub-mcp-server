// Grok 2026-12-08 (mcp!115 keyless recheck): keyless facility_rows had name and operator but no per-row city or slug.
// Each row now carries city ("City, ST") and slug beside the link, at every access level.
import { describe, it, expect } from 'vitest';
import { facilityRowsTable } from '../lib/colocation-answer.mjs';

// The shape a keyless search_facilities row has live (2026-12-08, Ashburn).
const KEYLESS = [
  { as_of: null, city: 'Ashburn', country: '', id: '01877e0e97fff472', name: 'Digital Realty IAD41 (Building P)',
    provider: 'Digital Realty', slug: 'digital-realty-digital-realty-iad41-building-p-79fd98d9', state: 'VA', v: 'tracked' },
  { as_of: '2026-12-08', city: 'Ashburn', country: 'US', name: 'RagingWire VA3 - NTT', provider: 'RagingWire Data Centers - NTT',
    slug: 'ragingwire-data-centers-ntt-ragingwire-va3-ntt-a138f6f0', state: 'VA' },
  { name: 'No Place Row', provider: 'X', slug: 'bad slug!' },
];

describe('keyless facility_rows carry city and slug', () => {
  const t = facilityRowsTable(KEYLESS, { city: 'Ashburn' });
  it('every row with a city and a clean slug carries both', () => {
    for (const r of t.slice(0, 2)) {
      expect(r.city).toBe('Ashburn, VA');
      expect(r.slug).toMatch(/^[a-z0-9-]+$/);
      expect(r.url.endsWith(r.slug)).toBe(true);
    }
  });
  it('no city or a malformed slug is left out, not invented', () => {
    const r = t.find((x) => x.operator === 'X');
    expect(r.city).toBeUndefined();
    expect(r.slug).toBeUndefined();
    expect(r.url).toBeUndefined();
  });
  it('a city that already ends in its state is not doubled', () => {
    expect(facilityRowsTable([{ name: 'A', city: 'Dallas, TX', state: 'TX', slug: 'a' }])[0].city).toBe('Dallas, TX');
    expect(facilityRowsTable([{ name: 'A', city: 'Dallas', slug: 'a' }])[0].city).toBe('Dallas');
    expect(facilityRowsTable([{ name: 'A', city: 'Pune', state: 'NE', slug: 'a' }])[0].city).toBe('Pune, NE');
  });
});
