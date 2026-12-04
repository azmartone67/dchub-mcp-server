// bench-capacity-grid-1129b.test.mjs — forced answer bench #3, 2026-11-29 08:18Z (dchub-backend run 46241264355):
// four capacity_grid reds, graded here with the bench's own gradeAnswer (lib/engine-grade.mjs) and question set.
//   * x01 anon, x01 paid, x06 paid `dc_side`: no lead sentence paired a data-center word with a figure the question
//     did not state. The canvas's DCPI count was composed but never fitted (fitParts stopped at the first part that did
//     not fit, and x01 paid's finalist names filled the 300 characters);
//   * x06 anon `names_place`: the code form ("Midland–Odessa TX") won because the spelled form lost the count to the
//     withheld-headroom note, so only ERCOT and MISO read as places (3 asked).
// The step results are the live ones (test/fixtures/bench3-capacity-grid-1129.json).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { buildCrossDomainAnswer, HEADLINE_MAX } from '../lib/cross-domain-answer.mjs';
import { gradeAnswer, PASS } from '../lib/engine-grade.mjs';

const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/bench3-capacity-grid-1129.json', import.meta.url), 'utf8')).cases;
const QS = (() => { const q = JSON.parse(fs.readFileSync(new URL('../engine/questions.json', import.meta.url), 'utf8')); return Array.isArray(q) ? q : q.questions; })();
const question = (id) => QS.find((q) => q.id === id);
const CTX = { x01: { requested_mw: 50, deadline_months: 24 }, x06: { requested_mw: 200 } };
const answer = (k, intent) => {
  const c = FX[k];
  return buildCrossDomainAnswer({ intent: intent || c.intent, intent_class: 'capacity_grid', ...CTX[k.slice(0, 3)] }, c.executed, null);
};
const grade = (k, a) => gradeAnswer(question(k.startsWith('x01') ? 'x01-50mw-24mo-us' : 'x06-rank-200mw-ai'),
  { result: { content: [{ type: 'text', text: `${a.headline} Source: DC Hub (dchub.cloud).` }],
    structuredContent: { _entity: 'plan_execution', intent_class: 'capacity_grid', executed: FX[k].executed, facts: a.facts } } }).checks;
const st = (c) => (c && c.status) || c;

describe.each(['x01_anon', 'x01_paid', 'x06_anon', 'x06_paid'])('%s: the bench checks the lead is graded on', (k) => {
  const a = answer(k);
  const g = grade(k, a);
  it('dc_side passes on the DCPI count sentence', () => {
    expect(st(g.dc_side)).toBe(PASS);
    expect(JSON.stringify(g.dc_side)).toMatch(/DCPI BUILD\/CAUTION(?: within 24 months)?: \d+ of 334 scored markets/);
  });
  it('names_place, energy_side, grounded and no_contradiction pass', () => {
    for (const c of ['names_place', 'energy_side', 'grounded', 'no_contradiction']) expect([c, st(g[c])]).toEqual([c, PASS]);
  });
  it('the lead fits its 300 characters', () => { expect(a.headline.length).toBeLessThanOrEqual(HEADLINE_MAX); });
});

describe('the DCPI count says the deadline the canvas cut it by', () => {
  it('x01 (max_months 24 applied): 72 of 334 are the markets that also clear 24 months', () => {
    const a = answer('x01_anon');
    expect(a.headline).toContain('DCPI BUILD/CAUTION within 24 months: 72 of 334 scored markets.');
    expect(a.facts.map((f) => f.text)).toContain('72 of 334 DCPI-scored US data-center markets rate BUILD or CAUTION with time to power within 24 months (DC Hub site-selection canvas, DCPI verdicts read 2026-11-29).');
  });
  it('x06 (no deadline): the count is the verdict filter alone', () => {
    const a = answer('x06_anon');
    expect(a.headline).toContain('DCPI BUILD/CAUTION: 130 of 334 scored markets.');
    expect(JSON.stringify(a.facts)).not.toMatch(/within \d+ months/);
  });
});

describe('the lead is filled by priority, skipping a part that does not fit', () => {
  it('x06 paid: the served headroom line does not fit, and the shorter count after it still goes in', () => {
    const a = answer('x06_paid');
    expect(a.headline).not.toMatch(/ERCOT headroom/);
    expect(a.headline).toMatch(/MISO queue 250\.3 GW \(collected 2026-11-28\)\. DCPI BUILD\/CAUTION: 130 of 334 scored markets\.$/);
  });
  it('x06 anon: states spelled out; the withheld-headroom note (no figure) is what gives way', () => {
    const a = answer('x06_anon');
    expect(a.headline).toMatch(/^200 MW, US: Midland–Odessa, Texas \(ERCOT\), Upper Peninsula, Michigan \(MISO\), Williston, North Dakota \(MISO\)/);
    expect(a.headline).not.toMatch(/Headroom figures withheld/);
  });
  it('x01 anon: the queue (the only energy figure) goes ahead of the count', () => {
    const h = answer('x01_anon').headline;
    expect(h.indexOf('ERCOT queue 461.4 GW')).toBeGreaterThan(-1);
    expect(h.indexOf('ERCOT queue')).toBeLessThan(h.indexOf('DCPI BUILD/CAUTION'));
  });
  it('x01 paid: time to power is the energy side, so the count goes ahead of the unasked queue', () => {
    const h = answer('x01_paid').headline;
    expect(h).toMatch(/^50 MW, time to power under 24 months, US: Midland–Odessa, Texas \(ERCOT, 9\.6 mo; firm 16,796 MW\)/);
    expect(h).toMatch(/; all DCPI BUILD\. DCPI BUILD\/CAUTION within 24 months: 72 of 334 scored markets\.$/);
  });
  it('x01 paid with the queue asked: the queue keeps its place', () => {
    const h = answer('x01_paid', 'Where in the US can I get 50 MW powered within 24 months, and how deep is the interconnection queue?').headline;
    expect(h).toMatch(/Queue: ERCOT 461\.4 GW, MISO 250\.3 GW|ERCOT queue 461\.4 GW/);
  });
});
