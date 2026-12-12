// Grok 2026-12-11 item 3: a keyless "5 MW colocation in Phoenix" lead named only rows last read 2026-03-30. The sized
// search returns the rows that publish MW, and those are the old ones; rows read this week publish no MW. The plan now
// searches the same place once more without the size, and the lead names those rows with their dates.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer, freshRowsLine } from '../lib/colocation-answer.mjs';
import { coloSignals, colocationSequence } from '../lib/colocation-plan.mjs';

const TODAY = '2026-12-12';
const ex = (step, tool, args, result, status = 'executed') => ({ step, tool, args, status, result });
const row = (name, as_of, power_mw, more = {}) => ({ name, provider: name.split(' ')[0], city: 'Phoenix', state: 'AZ', as_of, power_mw, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), ...more });
const OLD = [row('Iron Mountain AZP-2', '2026-03-30', 48), row('EdgeCore Phoenix', '2026-03-30', 36), row('Aligned Phoenix Campus', '2026-03-30', 72)];
const FRESH = [row('CyrusOne PHX8', null, null), row('Aligned Energy Data Center', '2026-12-11', null), row('Stream Data Centers - Phoenix I', '2026-12-11', null)];
const Q = '5 MW colocation in Phoenix';
const cs = coloSignals(Q, { mw: 5 });
const seq = colocationSequence({ __colo: cs });
const answer = (sized, companion, extra = {}) => {
  const args = { query: 'Phoenix', state: 'AZ', limit: 10 };
  const executed = [ex(2, 'search_facilities', { ...args, min_capacity_mw: 5 }, { data: sized, total_matching: null }, 'gated_preview'),
    ...(companion ? [ex(5, 'search_facilities', args, { data: companion, total_matching: null }, 'gated_preview')] : [])];
  return buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro: cs.metro, metros: [], kw: cs.kw, today: TODAY, ...extra }, executed, null);
};

describe('the plan', () => {
  it('a sized metro ask searches the place a second time without the size, inside the default six steps', () => {
    const fs = seq.filter((s) => s.tool === 'search_facilities');
    expect(fs).toHaveLength(2);
    expect(fs[0].args_hint.min_capacity_mw).toBe(5);
    expect(fs[1].args_hint.min_capacity_mw).toBeUndefined();
    expect(fs[1].args_hint.query).toBe(fs[0].args_hint.query);
    expect(fs[1].step).toBe(seq.length);
    expect(seq.length).toBeLessThanOrEqual(5);   // room for a buy/lease ask's source_capacity inside the six
  });
  it('an unsized ask adds no search', () => {
    const c = coloSignals('Colocation options in Phoenix', {});
    expect(colocationSequence({ __colo: c }).filter((s) => s.tool === 'search_facilities')).toHaveLength(1);
  });
});

describe('a fuller plan keeps its steps', () => {
  it('a fiber ask already fills the six steps: no second search', () => {
    const c = coloSignals('5 MW colocation in Phoenix with dark fiber', { mw: 5 });
    expect(colocationSequence({ __colo: c }).filter((s) => s.tool === 'search_facilities')).toHaveLength(1);
  });
});

describe('the lead', () => {
  it('all named rows are old: the rows read within 90 days are named with their date', () => {
    const h = answer(OLD, FRESH).headline;
    expect(h).toContain('facility rows last read 2026-03-30, over 90 days ago');
    expect(h).toMatch(/Read more recently, MW not published: .*Aligned.*; .*Stream.* \(records as of 2026-12-11\)/);
    expect(h).not.toContain('CyrusOne PHX8');   // undated
  });
  it('the second search is not a second count of the metro', () => {
    const a = answer(OLD, FRESH);
    const ev = (a.evidence || []).map((e) => (typeof e === 'string' ? e : e.text || ''));
    expect(ev.filter((t) => /"Phoenix" facility search/.test(t))).toHaveLength(1);
    expect(ev.filter((t) => /facilities matching "Phoenix"/.test(t))).toHaveLength(1);
  });
  it('a named row read within 90 days: no extra line, and mixed dates ride their rows', () => {
    const h = answer([row('Flexential Dallas', '2026-12-04', 18), ...OLD.slice(0, 2)], FRESH).headline;
    expect(h).toContain('record as of 2026-12-04');
    expect(h).not.toContain('Read more recently');
  });
  it('a fresh row ranked fourth takes the third slot', () => {
    expect(answer([...OLD, row('Flexential Phoenix', '2026-12-04', 18)], FRESH).headline).toMatch(/Flexential[^;]*record as of 2026-12-04/);
  });
  it('the sized search named nothing: the second search is the metro search', () => {
    expect(answer([], FRESH).headline).toContain('Aligned');
  });
  it('no recent row anywhere: the lead keeps the age line and adds nothing', () => {
    expect(answer(OLD, OLD).headline).not.toContain('Read more recently');
  });
});

describe('freshRowsLine', () => {
  it('a withheld MW, a published MW, a planned site and a row past the cutoff are all left out', () => {
    expect(freshRowsLine([{ ...row('Switch One', '2026-12-11', null), power_mw_withheld: true }], [], TODAY)).toBeNull();
    const noKey = row('Switch Two', '2026-12-11', null); delete noKey.power_mw;
    expect(freshRowsLine([noKey], [], TODAY)).toBeNull();
    expect(freshRowsLine([row('Switch Three', '2026-12-11', 9)], [], TODAY)).toBeNull();
    expect(freshRowsLine([row('Switch Four', '2026-12-11', null, { status: 'planned' })], [], TODAY)).toBeNull();
    expect(freshRowsLine([row('Switch Five', '2026-09-01', null)], [], TODAY)).toBeNull();
  });
  it('rows with different dates each carry their own', () => {
    const l = freshRowsLine([row('Switch One', '2026-12-11', null), row('Stack Two', '2026-12-01', null)], [], TODAY);
    expect(l).toContain('(record as of 2026-12-11)');
    expect(l).toContain('(record as of 2026-12-01)');
  });
});
