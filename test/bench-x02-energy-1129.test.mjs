// bench-x02-energy-1129.test.mjs — forced answer bench #3, 2026-11-29 08:18Z (dchub-backend run 46241264355), x02 anon
// `energy_side`: "For a 100 MW data center in Northern Virginia, what is the power situation in PJM, what does power cost,
// and how many data centers are already there?" composed no answer. Its class is market_outlook with no market-check
// wording, and crossDomainAsk read no grid noun in "power situation" / "power cost", so the lead fell back to the
// fact-header summary ("DCPI 20/100 | Tracked 11,313 MW"), which held no energy figure keyless. The paid seat passed
// only because its summary carried the market's time to power.
// The step results are the live ones (test/fixtures/bench3-x02-nova-1129.json); graded with the bench's gradeAnswer.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { buildCrossDomainAnswer, crossDomainAsk } from '../lib/cross-domain-answer.mjs';
import { gradeAnswer, PASS } from '../lib/engine-grade.mjs';

const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/bench3-x02-nova-1129.json', import.meta.url), 'utf8')).cases;
const QS = (() => { const q = JSON.parse(fs.readFileSync(new URL('../engine/questions.json', import.meta.url), 'utf8')); return Array.isArray(q) ? q : q.questions; })();
const X02 = QS.find((q) => q.id === 'x02-nova-100mw-pjm');
// The place the server pairs for this question (lib/plan-pairs.mjs pairPlace, checked end to end on execute_plan).
const PLACE = { label: 'Northern Virginia', state: 'VA', iso: 'PJM' };
const answer = (seat) => buildCrossDomainAnswer({ intent: FX[seat].intent, intent_class: FX[seat].intent_class, requested_mw: 100, place: PLACE },
  FX[seat].executed, null);
const grade = (seat, a) => gradeAnswer(X02, { result: { content: [{ type: 'text', text: `${a.headline} Source: DC Hub (dchub.cloud).` }],
  structuredContent: { _entity: 'plan_execution', intent_class: FX[seat].intent_class, executed: FX[seat].executed, facts: a.facts } } }).checks;
const st = (c) => (c && c.status) || c;

describe('crossDomainAsk reads "power cost" / "power situation" as the energy side', () => {
  it('x02 is a cross-domain ask', () => { expect(crossDomainAsk(X02.intent)).toBe(true); });
  it.each([
    'What does power cost for a data center in Ohio?',
    'Data center campus in Iowa: what is the power supply like?',
    'Power availability for a 50 MW data center near Reno',
    'What is the power situation for a data center campus in Ohio?',
  ])('%s', (q) => { expect(crossDomainAsk(q)).toBe(true); });
  it.each([
    'How many data centers are in Northern Virginia?',
    'What does power cost in Ohio?',
    'Data center power usage effectiveness in Phoenix',
  ])('not: %s', (q) => { expect(crossDomainAsk(q)).toBe(false); });
});

describe.each(['anon', 'paid'])('x02 %s: the place answer names both sides', (seat) => {
  it('a cross-domain answer is composed', () => {
    const a = answer(seat);
    expect(a).not.toBeNull();
    expect(a.headline).toMatch(/^Northern Virginia \(PJM\)\. Data centers: 590 facilities, 11,313 MW tracked \(as of 2026-11-03\); DCPI AVOID/);
  });
  it('every bench check the lead is graded on passes', () => {
    const a = answer(seat);
    expect(a).not.toBeNull();
    const g = grade(seat, a);
    for (const c of ['names_place', 'dc_side', 'energy_side', 'figure_as_of', 'grounded', 'no_contradiction']) expect([c, st(g[c])]).toEqual([c, PASS]);
  });
});

describe('the power side is the run\'s own read', () => {
  it('anon: headroom withheld is said, and the retail rate is the energy figure', () => {
    expect(answer('anon').headline).toMatch(/Power: PJM headroom withheld; VA retail rate 10\.64 cents\/kWh \(EIA 2026 average, as of 2026-09-30\)\.$/);
  });
  it('paid: the PJM headroom figure and the rate', () => {
    expect(answer('paid').headline).toMatch(/Power: PJM headroom: average time to power 48\.4 months \(as of 2026-11-29\); VA industrial electricity rate/);
  });
});
