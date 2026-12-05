// A sized colocation ask ranks operating sites before planned or under-construction ones (Ashburn, 2026-12-04).
import { test, expect } from 'vitest';
import { facilityRowsTable } from '../lib/colocation-answer.mjs';

const rows = [
  { name: 'Vantage Virginia Expansion', city: 'Ashburn', status: 'Planned', power_mw: 15 },
  { name: 'CloudHQ Ashburn VA-5', city: 'Ashburn', status: 'Under Construction', power_mw: 150 },
  { name: 'Sterling One', city: 'Sterling', status: 'Operational', power_mw: 40 },
  { name: 'Vantage Ashburn VA1', city: 'Ashburn', status: 'Operational', power_mw: 206 },
  { name: 'No Status Hall', city: 'Ashburn', power_mw: 9 },
];
const names = (o) => facilityRowsTable(rows, o).map((r) => r.name);

test('a sized ask leads with built sites, the searched city first', () => {
  expect(names({ kw: 500, city: 'Ashburn' })).toEqual(
    ['Vantage Ashburn VA1', 'No Status Hall', 'Vantage Virginia Expansion', 'CloudHQ Ashburn VA-5', 'Sterling One']);
});
test('it also holds when the size filter was not applied', () => {
  expect(names({ kw: 500, notApplied: true })).toEqual(
    ['Vantage Ashburn VA1', 'Sterling One', 'No Status Hall', 'CloudHQ Ashburn VA-5', 'Vantage Virginia Expansion']);
});
test('no size asked: the order is unchanged', () => {
  expect(names({})).toEqual(rows.map((r) => r.name));
});
