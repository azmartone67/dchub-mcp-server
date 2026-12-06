// preview-pipeline-names-held-1206.test.mjs -- Grok 2026-12-05 (5:10 PM), items 1 and 3. A keyless PREVIEW of
// get_pipeline whose total is withheld ("2 projects shown in this preview (the full count is withheld)") named every
// project, company and source URL in the /mcp lead and named_rows, and its /mcp/claude step body carried the article
// headline "... to power 250MW data center ..." beside "MW withheld". The preview now answers with the count only, and
// the step body keeps stage, place and dates. Built from the live preview step of 2026-12-05 (the mcp!77 fixture).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as NR from '../lib/named-rows-lead.mjs';
import { buildPipelineStatusAnswer, coloSupplyLine, buildCapacitySidesAnswer } from '../lib/pipeline-status.mjs';
import { splitLeadingJson } from '../lib/facility-location.mjs';

const ENTRY = JSON.parse(readFileSync(new URL('./fixtures/preview-pipeline-step-1205.json', import.meta.url), 'utf8'));
const LEAKS = ['New Era', 'Vistra', 'datacenterdynamics', 'powermag', '250MW', '250 MW', '486'];
const clone = (o) => JSON.parse(JSON.stringify(o));
// The same step read in full: no preview flags, no partial_preview completeness, its whole count known.
const asFull = (e) => { const f = clone(e); delete f.depth; const r = f.result; delete r.preview_is_partial; delete r.trial_preview;
  delete r.citation; delete r.provenance; r.total_count = r.data.length; return f; };
const countFact = () => ({ tool: 'get_pipeline', text: 'Midland–Odessa data-center pipeline: 1 project shown in this preview (the full count is withheld).' });
const answer = (entry) => NR.buildProjectListAnswer({ intent: 'list data center projects in Midland-Odessa', intent_class: 'project_list' },
  [entry], new Map(), { countFact, asOf: '2026-12-05' });

describe('a names-held pipeline preview', () => {
  it('is a preview with named rows and a withheld total', () => {
    expect(NR.pipelinePreviewNamesHeld(ENTRY.result, ENTRY)).toBe(true);
  });
  it('is not one when the preview shows its whole known count, or the read is full', () => {
    const r = clone(ENTRY.result); r.total_count = r.data.length;
    expect(NR.pipelinePreviewNamesHeld(r, ENTRY)).toBe(false);
    const full = asFull(ENTRY);
    expect(NR.pipelinePreviewNamesHeld(full.result, full)).toBe(false);
  });
});

describe('item 1: the /mcp project_list answer gives the count only', () => {
  it('names no project, company, source or headline MW, and has no named_rows', () => {
    const a = answer(clone(ENTRY));
    expect(a && a.kind).toBe('project_list');
    const text = JSON.stringify(a);
    for (const s of LEAKS) expect(text).not.toContain(s);
    expect(a.named_rows).toBeUndefined();
    expect(a.headline).toContain(NR.PREVIEW_NAMES_HELD);
    expect(a.headline.indexOf('1 project shown')).toBeLessThan(a.headline.indexOf(NR.PREVIEW_NAMES_HELD));
  });
  it('a full read still names its projects', () => {
    const a = answer(asFull(ENTRY));
    expect(JSON.stringify(a)).toContain('New Era');
    expect(Array.isArray(a.named_rows) && a.named_rows.length).toBeTruthy();
  });
});

describe('item 3: the /mcp/claude step body carries no names, sources or headline MW', () => {
  it('redacts the preview body and leaves the read it was copied from untouched', () => {
    const e = clone(ENTRY); const before = e.result;
    expect(NR.redactPreviewPipelineSteps([e])).toBe(1);
    const body = JSON.stringify(e.result);
    for (const s of LEAKS) expect(body).not.toContain(s);
    expect(e.result.names_withheld).toContain('withheld at this access level');
    expect(e.result.data[0].status).toBeTruthy();
    expect(JSON.stringify(before)).toContain('New Era');   // the full read the composers use is a different object
  });
  it('leaves a full step and other tools alone', () => {
    const full = asFull(ENTRY);
    const other = { ...clone(ENTRY), tool: 'search_facilities' };
    expect(NR.redactPreviewPipelineSteps([full, other])).toBe(0);
    expect(JSON.stringify(full.result)).toContain('New Era');
  });
});

describe('owner follow-up: the direct get_pipeline tool and the other pipeline answers hold names too', () => {
  const step = () => clone(ENTRY);
  const noLeak = (o) => { const t = JSON.stringify(o); for (const n of LEAKS) expect(t).not.toContain(n); };
  it('a direct keyless get_pipeline preview: the JSON block and structuredContent lose names, sources and headlines', () => {
    const p = { ...clone(ENTRY.result), preview_is_partial: true };
    const res = { content: [{ type: 'text', text: 'Withheld here: the detail rows of this answer.' },
      { type: 'text', text: JSON.stringify(p) }], structuredContent: clone(p) };
    const out = NR.redactPreviewPipelineToolResult(res, splitLeadingJson);
    noLeak(out);
    expect(out.content[0].text).toBe('Withheld here: the detail rows of this answer.');
    expect(JSON.parse(out.content[1].text).names_withheld).toContain('withheld at this access level');
    expect(out.structuredContent.data[0].status).toBeTruthy();
    noLeak(NR.redactPreviewPipelineToolResult(res, splitLeadingJson).structuredContent);
  });
  it('a full get_pipeline result is returned as it was', () => {
    const p = asFull(ENTRY).result;
    const res = { content: [{ type: 'text', text: JSON.stringify(p) }], structuredContent: p };
    expect(NR.redactPreviewPipelineToolResult(res, splitLeadingJson)).toBe(res);
  });
  it('the dc_capacity answer over the live preview step names no project', () => {
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' }, [step()], new Map());
    expect(a).toBeTruthy(); noLeak(a);
    expect(a.headline).toContain(NR.PREVIEW_NAMES_HELD);
  });
  it('a status answer ("under construction in ...") over the preview gives the count only', () => {
    const a = buildPipelineStatusAnswer({ intent_class: 'facility_search', status: 'announced' }, [step()], new Map());
    expect(a).toBeTruthy(); noLeak(a);
    expect(a.headline).toContain(NR.PREVIEW_NAMES_HELD);
  });
  it('the colo supply line over the preview gives the count only', () => {
    const l = coloSupplyLine([step()], new Map());
    expect(l).toBeTruthy(); noLeak(l);
    expect(l.text).toContain(NR.PREVIEW_NAMES_HELD);
  });
});

describe('live 2026-12-06 follow-up: the shapes the deployed chain actually carries', () => {
  it('a JSON block marked a preview only by citation / provenance completeness is redacted', () => {
    const p = clone(ENTRY.result); delete p.preview_is_partial; delete p.trial_preview;
    p.citation = { completeness: 'partial_preview' };
    const res = { content: [{ type: 'text', text: JSON.stringify(p) }], structuredContent: { ...clone(p) } };
    const out = NR.redactPreviewPipelineToolResult(res, splitLeadingJson);
    for (const n of LEAKS) expect(out.content[0].text).not.toContain(n);
    const q = clone(ENTRY.result); delete q.preview_is_partial; delete q.trial_preview; q.provenance = { completeness: 'partial_preview' };
    expect(NR.pipelinePreviewNamesHeld(q)).toBe(true);
  });
  it('a plan step already redacted by the tool chain still gets the count-only answer, never "Named ... Undisclosed"', () => {
    const e = clone(ENTRY); e.result = NR.redactPreviewPipelineResult(e.result);
    const a = answer(e);
    expect(a.headline).toContain(NR.PREVIEW_NAMES_HELD);
    expect(a.headline).not.toMatch(/Named|Undisclosed|not in record/);
    expect(a.named_rows).toBeUndefined();
    const c = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' }, [e], new Map());
    expect(c.headline).toContain(NR.PREVIEW_NAMES_HELD);
    expect(c.headline).not.toMatch(/Named|Undisclosed/);
  });
});

describe('live 2026-12-06 (after mcp!91): the JSON block has no preview marker yet at the seam', () => {
  it('a held structuredContent holds the JSON block rows too, even when the block itself carries no preview marker', () => {
    const block = asFull(ENTRY).result; block.total_count = null; block.count = null;   // no flags, no completeness
    const sc = { ...clone(ENTRY.result), preview_is_partial: true };
    const res = { content: [{ type: 'text', text: 'Withheld here: the detail rows of this answer.' },
      { type: 'text', text: JSON.stringify(block) }], structuredContent: sc };
    const out = NR.redactPreviewPipelineToolResult(res, splitLeadingJson);
    for (const n of LEAKS) expect(out.content[1].text).not.toContain(n);
    for (const n of LEAKS) expect(JSON.stringify(out.structuredContent)).not.toContain(n);
  });
});
