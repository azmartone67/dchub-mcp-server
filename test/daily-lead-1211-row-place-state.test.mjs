// Daily lead 2026-12-11, item 4: the facilities fact said "the rows sit in Dallas, Irving and Richardson, Dallas
// metro": the metro read as a place beside its own city. Each place now carries its row's state ("Dallas, TX /
// Richardson, TX"), and the metro is named only when it is not one of those places. Kill: DCHUB_ROW_PLACE_STATE=0.
import { describe, it, expect, afterEach } from 'vitest';
import { honestCountText } from '../lib/plan-facility-lead.mjs';

const rows = [
  { name: 'Flexential - Dallas/Downtown (DAL01)', city: 'Dallas', state: 'TX', market: 'Dallas' },
  { name: 'QTS Irving - Dallas Data Center Campus', city: 'Irving', state: 'TX', market: 'Dallas' },
  { name: 'DataBank Dallas (DFW2)', city: 'Richardson', state: 'TX', market: 'Dallas' },
];
const text = () => honestCountText({ n: 3, returned: 3, total: 5, scopeTxt: ' matching "Dallas"', rows, place: 'Dallas', scoped: false });

describe('rows sit in: city, state from the row', () => {
  afterEach(() => { delete process.env.DCHUB_ROW_PLACE_STATE; });
  it('says Dallas, TX / Irving, TX / Richardson, TX and no "Dallas metro"', () => {
    const t = text();
    expect(t).toContain('the rows sit in Dallas, TX / Irving, TX / Richardson, TX');
    expect(t).not.toMatch(/Dallas metro/);
  });
  it('a metro that is not one of the places is kept in parentheses', () => {
    const r2 = [{ name: 'A', city: 'Richardson', state: 'TX', market: 'Dallas' }, { name: 'B', city: 'Plano', state: 'TX', market: 'Dallas' }];
    expect(honestCountText({ n: 2, returned: 2, total: 2, scopeTxt: ' matching "x"', rows: r2, place: 'Digital Realty DFW (Richardson)', scoped: false }))
      .toContain('the rows sit in Richardson, TX / Plano, TX (Dallas metro)');
  });
  it('kill switch DCHUB_ROW_PLACE_STATE=0 keeps the old clause', () => {
    process.env.DCHUB_ROW_PLACE_STATE = '0';
    expect(text()).toContain('the rows sit in Dallas, Irving and Richardson, Dallas metro');
  });
});
