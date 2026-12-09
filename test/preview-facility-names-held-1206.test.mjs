// Owner 2026-12-06 ("hold names in facility-search previews too"): a keyless search_facilities preview whose total is
// withheld names no facility: not in the rows, not in the direct tool's first line, not in a plan's step facts or the
// colocation answer. A keyed (full) read and a preview that shows its whole known count still name the rows.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  FACILITY_NAMES_HELD, facilityPreviewNamesHeld, redactPreviewFacilityResult, redactPreviewFacilityToolResult,
  redactPreviewFacilitySteps,
} from '../lib/facility-preview-names.mjs';
import { headlineOf } from '../lib/wall-value-first.mjs';
import { searchFacilitiesFacts } from '../lib/plan-step-facts.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
// The names hold is off by default since owner 2026-12-08 ("Show names, keep DCPI"); this file pins the hold itself,
// which DCHUB_PREVIEW_NAMES_HOLD=1 still restores (lib/facility-preview-names.mjs previewNamesHoldOn).
process.env.DCHUB_PREVIEW_NAMES_HOLD = '1';

// Live keyless search_facilities {city: Frankfurt}, 2026-12-06: 3 of 5 shown.
const PREVIEW = JSON.parse(readFileSync(new URL('./fixtures/preview-facility-search-frankfurt-1206.json', import.meta.url), 'utf8'));
const NAMES = ['Equinix', 'Cogent', 'FR4', 'FR2.6'];
const named = (s) => NAMES.filter((n) => String(s).includes(n));
// A keyed read: no preview marker (live: completeness "unrestricted", no total sibling).
const asFull = (p) => {
  const { note: _n, _data_total_available: _t, preview_scope: _ps, citation: _c, provenance: _p, ...rest } = p;
  return { ...rest, citation: { completeness: 'unrestricted' } };
};
const split = (text) => {
  const i = text.indexOf('{');
  if (i < 0) return null;
  try { return { head: text.slice(0, i), json: JSON.parse(text.slice(i)), rest: '' }; } catch (_e) { return null; }
};

describe('facilityPreviewNamesHeld', () => {
  it('holds the live keyless preview (3 of 5)', () => {
    expect(PREVIEW.data.length).toBe(3);
    expect(facilityPreviewNamesHeld(PREVIEW)).toBe(true);
  });
  it('never holds a keyed read', () => {
    expect(facilityPreviewNamesHeld(asFull(PREVIEW))).toBe(false);
  });
  it('does not hold a preview that shows its whole known count', () => {
    expect(facilityPreviewNamesHeld({ ...PREVIEW, _data_total_available: 3, preview_scope: { ...PREVIEW.preview_scope, total: 3 } })).toBe(false);
  });
  it('holds a preview with no total (the count is withheld)', () => {
    const { _data_total_available: _t, preview_scope: _ps, ...p } = PREVIEW;
    expect(facilityPreviewNamesHeld(p)).toBe(true);
  });
  it('holds on the preview note alone', () => {
    expect(facilityPreviewNamesHeld({ data: PREVIEW.data, note: PREVIEW.note })).toBe(true);
  });
  it('holds on the total sibling alone (the field name the preview trim sets before it is renamed)', () => {
    expect(facilityPreviewNamesHeld({ data: PREVIEW.data, _data_total_in_pro: 5 })).toBe(true);
    expect(facilityPreviewNamesHeld({ data: PREVIEW.data, _data_total_available: 5 })).toBe(true);
  });
  it('holds a body already redacted (a plan step that looped back)', () => {
    expect(facilityPreviewNamesHeld({ data: [{ city: 'Frankfurt' }], names_withheld: 'Preview: x.' })).toBe(true);
  });
});

describe('redaction', () => {
  it('drops name, operator, slug and id, keeps place and date', () => {
    const r = redactPreviewFacilityResult(PREVIEW);
    expect(named(JSON.stringify(r))).toEqual([]);
    expect(r.data).toHaveLength(3);
    expect(r.data[0].city).toBe('Frankfurt');
    expect(r.data[0].as_of).toBe(PREVIEW.data[0].as_of);
    expect(r.data[0].slug).toBeUndefined();
    expect(r.data[0].id).toBeUndefined();
    expect(r.names_withheld).toContain(FACILITY_NAMES_HELD);
    expect(PREVIEW.data[0].name).toContain('Equinix');   // the input is not mutated
  });
  it('a held structuredContent also holds a JSON block that carries no preview marker', () => {
    const block = JSON.stringify({ data: PREVIEW.data });
    const out = redactPreviewFacilityToolResult({ content: [{ type: 'text', text: block }], structuredContent: PREVIEW }, split);
    expect(named(JSON.stringify(out))).toEqual([]);
    expect(out.structuredContent.names_withheld).toContain(FACILITY_NAMES_HELD);
  });
  it('leaves a keyed tool result alone', () => {
    const full = asFull(PREVIEW);
    const res = { content: [{ type: 'text', text: JSON.stringify(full) }], structuredContent: full };
    expect(redactPreviewFacilityToolResult(res, split)).toBe(res);
  });
  it('redacts a plan step body, object or string', () => {
    const ex = [{ tool: 'search_facilities', result: PREVIEW }, { tool: 'search_facilities', result: JSON.stringify(PREVIEW) },
      { tool: 'search_facilities', result: asFull(PREVIEW) }];
    redactPreviewFacilitySteps(ex);
    expect(named(JSON.stringify(ex[0].result))).toEqual([]);
    expect(named(ex[1].result)).toEqual([]);
    expect(named(JSON.stringify(ex[2].result)).length).toBeGreaterThan(0);
  });
});

describe('answers built from a held preview', () => {
  const held = redactPreviewFacilityResult(PREVIEW);
  it('the direct tool leads with the count and the withheld line', () => {
    const h = headlineOf({ ...held, _entity: 'facility' });
    expect(h.text).toContain('3 of 5 facilities shown in this preview');
    expect(h.text).toContain(FACILITY_NAMES_HELD);
    expect(named(h.text)).toEqual([]);
    expect(headlineOf({ ...asFull(PREVIEW), _entity: 'facility' }).text).toContain('Equinix FR4');
  });
  it('a plan step fact counts and names none', () => {
    const f = searchFacilitiesFacts(held, { city: 'Frankfurt' })[0];
    expect(f.text).toContain(FACILITY_NAMES_HELD);
    expect(named(f.text)).toEqual([]);
    const full = searchFacilitiesFacts(asFull(PREVIEW), { city: 'Frankfurt' })[0];
    expect(named(full.text).length).toBeGreaterThan(0);
  });
  const ctx = { intent_class: 'colocation', intent: '5 MW of colocation available in Frankfurt', kw: 5000, metros: [], today: '2026-12-06' };
  const step = (result) => [{ step: 1, tool: 'search_facilities', status: 'gated_preview', args: { query: 'Frankfurt', min_capacity_mw: 5 }, result }];
  it('the colocation answer says the count and the withheld line, and names no facility', () => {
    const ia = buildColocationAnswer(ctx, step(held), null);
    const all = JSON.stringify(ia);
    expect(ia.headline).toContain(FACILITY_NAMES_HELD);
    expect(ia.headline).toContain('Facilities on record for "Frankfurt": 3 of 5 facilities shown in this preview');
    expect(named(all)).toEqual([]);
  });
  it('a full read still lists the facilities', () => {
    const ia = buildColocationAnswer(ctx, step(asFull(PREVIEW)), null);
    expect(named(ia.headline).length).toBeGreaterThan(0);
    expect(ia.headline).not.toContain(FACILITY_NAMES_HELD);
  });
});
