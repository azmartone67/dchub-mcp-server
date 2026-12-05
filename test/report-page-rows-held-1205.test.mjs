// report-page-rows-held-1205.test.mjs -- Grok 2026-12-05: a keyless /mcp/claude execute_plan, the day's first full
// answer, cut the Midland pipeline step to 1 of 2 rows (rows_shown 1, rows_total 2). Its /r/a/ page named both projects
// with MW, twice, from the answer composed over the full rows. A cut step is said on the page as its count line only.
import { describe, it, expect } from 'vitest';
import * as PR from '../lib/plan-report.mjs';
import { compactFirstPlan } from '../lib/keyless-first-full.mjs';
import { readFileSync } from 'node:fs';

const Q = 'What data center projects are planned in Midland-Odessa, Texas?';
const row = (name, mw) => ({ project: name, company: name.split(' — ')[0], capacity: mw, status: 'announced', as_of: '2026-12-03' });
const PIPE = [row('Vistra — Midland, Texas', 486), row('New Era — Ector County, Texas', 250)];
const full = { _entity: 'pipeline', success: true, count: 2, total_count: 2, pipeline: PIPE, as_of: '2026-12-04' };
const composed = { intent: Q, answer: { headline: 'Vistra 486 MW and New Era 250 MW are planned.',
  facts: [{ text: 'Vistra — Midland, Texas 486 MW; New Era — Ector County, Texas 250 MW', tool: 'get_pipeline' }] } };
const NAMES = ['Vistra', 'New Era', '486', '250'];

// The keyless first full answer exactly as compactFirstPlan cuts it (budget forces one row per step).
function firstFull() {
  const entry = { step: 1, tool: 'get_pipeline', args: { market: 'midland-tx' }, status: 'executed', result: full };
  const out = { _entity: 'plan_execution', ok: true, intent: Q, intent_class: 'project_list', executed: [entry] };
  const sc = compactFirstPlan(out, new Map([[entry, full]]), { cap: 1, budget: 10 });
  return { content: [{ type: 'text', text: JSON.stringify(sc) }], structuredContent: sc };
}

describe('report page of an answer cut to its first rows', () => {
  it('the fixture is the shape Grok saw: first full answer 1/1, rows_shown 1 of 2', () => {
    const sc = firstFull().structuredContent;
    expect(sc.first_full_answer).toMatchObject({ used: 1, limit: 1 });
    expect(sc.executed[0].figures).toMatchObject({ rows_shown: 1, rows_total: 2 });
  });
  it('shows the count line, says figures were held back, and names no project', () => {
    const r = firstFull();
    const before = JSON.stringify(r);
    const p = PR.buildReportPayload(r, { composed });
    const blob = JSON.stringify(p);
    for (const t of NAMES) expect(blob, t).not.toContain(t);
    expect(p.headline).toBeUndefined();
    expect(p.held_back).toBe(true);
    expect(p.facts.map((f) => f.text)).toEqual(['get_pipeline: the answer showed 1 of 2 rows. Names and figures held back at this access level.']);
    expect(PR.reportSaysSomething(p)).toBe(true);
    expect(JSON.stringify(r)).toBe(before);
  });
  it('the same on a full result carrying rows_shown < rows_total, with or without a composed answer', () => {
    const cut = { ...full, pipeline: PIPE.slice(0, 1), rows_shown: 1, rows_total: 2, rows_field: 'pipeline' };
    const r = { content: [{ type: 'text', text: '{}' }], structuredContent: { _entity: 'plan_execution', ok: true, intent: Q,
      executed: [{ step: 1, tool: 'get_pipeline', args: { market: 'midland-tx' }, status: 'executed', result: cut }] } };
    for (const opt of [{ composed }, {}]) {
      const blob = JSON.stringify(PR.buildReportPayload(r, opt));
      for (const t of NAMES) expect(blob, t).not.toContain(t);
      expect(blob).toContain('the answer showed 1 of 2 rows');
    }
  });
  it('an uncut step keeps its composed answer (all rows shown)', () => {
    const r = { content: [{ type: 'text', text: '{}' }], structuredContent: { _entity: 'plan_execution', ok: true, intent: Q,
      executed: [{ step: 1, tool: 'get_pipeline', args: {}, status: 'executed', result: { ...full, rows_shown: 2, rows_total: 2 } }] } };
    expect(PR.buildReportPayload(r, { composed }).headline).toBe(composed.answer.headline);
  });
  it('/mcp: its own headline, facts, fact header and lead give way to the count line when a step was cut', () => {
    const entry = { step: 1, tool: 'get_pipeline', args: { market: 'midland-tx' }, status: 'executed', result: full };
    const ia = { headline: 'Vistra 486 MW and New Era 250 MW are planned.', as_of: '2026-12-04',
      facts: [{ text: 'Vistra — Midland, Texas 486 MW', tool: 'get_pipeline' }, { text: 'ERCOT queue 461 GW', tool: 'get_grid_intelligence' }] };
    const out = { _entity: 'plan_execution', ok: true, intent: Q, intent_class: 'project_list', intent_answer: ia,
      facts: [{ text: 'New Era — Ector County, Texas 250 MW', tool: 'get_pipeline' }],
      fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-12-04\nSUMMARY: Vistra 486 MW | New Era 250 MW', executed: [entry] };
    const sc = compactFirstPlan(out, new Map([[entry, full]]), { cap: 1, budget: 10 });
    sc.facts = out.facts; sc.fact_header = out.fact_header;
    const r = { content: [{ type: 'text', text: 'Vistra 486 MW and New Era 250 MW are planned in Midland-Odessa.' }], structuredContent: sc };
    const p = PR.buildReportPayload(r, { composed });
    const blob = JSON.stringify(p);
    for (const t of NAMES) expect(blob, t).not.toContain(t);
    expect(p.headline).toBeUndefined();
    expect(p.lead).toBeUndefined();
    expect(p.facts.map((f) => f.text)).toEqual(['ERCOT queue 461 GW',
      'get_pipeline: the answer showed 1 of 2 rows. Names and figures held back at this access level.']);
    expect(p.held_back).toBe(true);
  });
  it('/mcp: an uncut answer keeps its own headline, facts and lead', () => {
    const r = { content: [{ type: 'text', text: 'Vistra 486 MW is planned.' }], structuredContent: { _entity: 'plan_execution', ok: true,
      intent: Q, intent_answer: { headline: 'Vistra 486 MW.' }, executed: [{ step: 1, tool: 'get_pipeline', status: 'executed', result: full }] } };
    const p = PR.buildReportPayload(r);
    expect(p.headline).toBe('Vistra 486 MW.');
    expect(p.lead).toBe('Vistra 486 MW is planned.');
  });
  // Grok 2026-12-05 after mcp!74: https://dchub.cloud/r/a/xamQNBgHWfmCPzYBQij55SPO (08:00:41Z, /mcp, keyless preview,
  // "1 project shown in this preview (the full count is withheld)") named New Era in the headline and facts. A preview step
  // carries no rows_shown / rows_total. The step body below is the live preview get_pipeline step of 2026-12-05.
  const PREVIEW_STEP = JSON.parse(readFileSync(new URL('./fixtures/preview-pipeline-step-1205.json', import.meta.url), 'utf8'));
  const previewPlan = (step = PREVIEW_STEP) => ({
    content: [{ type: 'text', text: 'Named Midland–Odessa projects: New Era — Ector County, Texas (announced).' }],
    structuredContent: { _entity: 'plan_execution', ok: true, intent: Q, intent_class: 'project_list', executed: [step],
      intent_answer: { headline: 'Named Midland–Odessa data-center projects planned or announced: New Era — Ector County, Texas (New Era, announced).',
        facts: [{ text: 'Named Midland–Odessa data-center projects planned or announced: New Era — Ector County, Texas.', tool: 'get_pipeline' },
          { text: 'Midland–Odessa data-center pipeline: 1 project shown in this preview (the full count is withheld).', tool: 'get_pipeline' }] },
      fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-12-05\nSUMMARY: New Era — Ector County, Texas' } });
  it('/mcp: a keyless preview step with rows is cut: count line only, no headline, lead or name', () => {
    expect(PREVIEW_STEP.depth).toBe('preview');
    expect(PREVIEW_STEP.result.rows_shown).toBeUndefined();
    const p = PR.buildReportPayload(previewPlan(), { composed });
    const blob = JSON.stringify(p);
    for (const t of ['New Era', 'Ector', 'Vistra']) expect(blob, t).not.toContain(t);
    expect(p.headline).toBeUndefined();
    expect(p.lead).toBeUndefined();
    expect(p.facts.map((f) => f.text)).toEqual(['get_pipeline: the answer showed 1 row; the full count is withheld. Names and figures held back at this access level.']);
    expect(p.held_back).toBe(true);
  });
  it('/mcp/claude: the same preview with no answer of its own gets the same count line', () => {
    const r = previewPlan(); delete r.structuredContent.intent_answer; delete r.structuredContent.fact_header;
    r.content[0].text = '{"_entity":"plan_execution"}';
    const p = PR.buildReportPayload(r, { composed });
    for (const t of ['New Era', 'Ector', 'Vistra']) expect(JSON.stringify(p), t).not.toContain(t);
    expect(p.facts.map((f) => f.text)).toEqual(['get_pipeline: the answer showed 1 row; the full count is withheld. Names and figures held back at this access level.']);
  });
  it('a full (not preview) step that kept every row is not cut', () => {
    const step = { ...PREVIEW_STEP, depth: undefined, result: { ...PREVIEW_STEP.result, truncated: false, preview_is_partial: false } };
    const p = PR.buildReportPayload(previewPlan(step));
    expect(p.headline).toContain('New Era');
  });
  // Peer session 2026-12-05 after mcp!77: a PAID /mcp/claude answer ("Who are the colocation providers in Dallas?") keeps
  // its first rows to fit the size budget, not by access level. Its page lost the headline and read "held back at this
  // access level". A paid caller's page is never cut.
  it('a paid caller: rows cut for size are not held back; headline, lead and facts stay', async () => {
    const r = { content: [{ type: 'text', text: 'Colocation providers on record in Dallas-Fort Worth: Equinix, Digital Realty.' }],
      structuredContent: { _entity: 'plan_execution', ok: true, intent: Q, executed: [
        { step: 1, tool: 'search_facilities', args: { city: 'Dallas' }, status: 'executed', result: { data: [{ name: 'Equinix DA1' }], rows_shown: 1, rows_total: 10, rows_field: 'data' } }],
        intent_answer: { headline: 'Colocation providers on record in Dallas-Fort Worth: Equinix, Digital Realty.',
          facts: [{ text: 'Equinix DA1', tool: 'search_facilities' }] } } };
    const paid = PR.buildReportPayload(r, { composed, callerClass: 'paid' });
    expect(paid.headline).toBe('Colocation providers on record in Dallas-Fort Worth: Equinix, Digital Realty.');
    expect(paid.lead).toBe('Colocation providers on record in Dallas-Fort Worth: Equinix, Digital Realty.');
    expect(paid.held_back).toBe(false);
    expect(JSON.stringify(paid)).not.toContain('held back at this access level');
    for (const cls of ['keyless', 'keyed', null]) {
      const p = PR.buildReportPayload(r, { composed, callerClass: cls });
      expect(p.headline, String(cls)).toBeUndefined();
      expect(JSON.stringify(p), String(cls)).toContain('the answer showed 1 of 10 rows');
    }
    let body = null;
    await PR.planReportStep(r, 'execute_plan', { env: { DCHUB_PLAN_REPORT_LINK: '1' }, callerClass: 'paid',
      mint: async (b) => { body = b; return { report_url: 'https://dchub.cloud/r/a/' + b.id }; } });
    expect(body.payload.headline).toContain('Dallas-Fort Worth');
    expect(body.caller_class).toBe('paid');
  });
});
