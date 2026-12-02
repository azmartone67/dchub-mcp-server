// Growth stall 2026-12-01 (Grok -> Brain, item 1): a keyless first full answer is not spent on a plan whose lead can
// state no figure. planLeadHasNoFigure reads the lead the caller would see; _kffNoFigureBlock marks the
// first_full_answer block as not counted. Each case can fail: the CONTROL plan has a figure and must read false.
import { describe, it, expect } from 'vitest';
import { planLeadHasNoFigure, planLeadText, NO_FIGURE_LEAD_RE } from '../lib/plan-lead-text.mjs';
import { NOTE_F_WORDS } from '../lib/continuity-ask.mjs';
import * as S from '../server.mjs';

const EMPTY = { _entity: 'plan_execution', intent: 'Which colocation facilities in Dallas have power available for 5 MW?',
  intent_class: 'colocation', executed: [{ step: 1, tool: 'get_market_intel', status: 'executed', args: { market: 'dallas' }, result: {} }] };
const WITH_FIGURE = { ...EMPTY, intent_answer: { headline: 'Dallas: 1,234 MW tracked across 150 facilities.' } };

describe('no-figure plans do not spend the first full answer', () => {
  it('the dead-end lead reads as no figure', () => {
    expect(NO_FIGURE_LEAD_RE.test(String(planLeadText(EMPTY)))).toBe(true);
    expect(planLeadHasNoFigure(EMPTY)).toBe(true);
  });
  it('CONTROL: a plan with a headline figure is not a no-figure plan', () => {
    expect(planLeadHasNoFigure(WITH_FIGURE)).toBe(false);
  });
  it('anything that is not a plan reads false (the seat is spent as before)', () => {
    for (const x of [null, undefined, {}, { _entity: 'other' }, 'text']) expect(planLeadHasNoFigure(x)).toBe(false);
  });
  it('the block says the answer was not counted, in block 0 and structuredContent, with no banned word', () => {
    const blk = { used: 1, limit: 1, note: 'x' };
    const r = { content: [{ type: 'text', text: JSON.stringify({ a: 1, first_full_answer: blk }) }], structuredContent: { a: 1, first_full_answer: blk } };
    S._kffNoFigureBlock(r);
    const j = JSON.parse(r.content[0].text);
    for (const o of [j, r.structuredContent]) {
      expect(o.first_full_answer.used).toBe(0);
      expect(o.first_full_answer.not_counted).toBe('no_figure');
      expect(NOTE_F_WORDS.test(o.first_full_answer.note)).toBe(false);
    }
    expect(j.a).toBe(1);
  });
  it('a result with no first_full_answer block is left alone', () => {
    const r = { content: [{ type: 'text', text: '{"a":1}' }] };
    S._kffNoFigureBlock(r);
    expect(r.content[0].text).toBe('{"a":1}');
  });
});
