// Grok stay-ahead pack 2026-11-28, item 2: project questions lead with named rows, not queue reads or counts
// (lib/named-rows-lead.mjs). Fixtures are trimmed from live keyless QA-marked responses on 2026-11-28.
import { describe, it, expect } from 'vitest';
import { _planQuery, KEY_REQUIRED_TOOLS } from '../server.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';
import { buildCapacitySidesAnswer } from '../lib/pipeline-status.mjs';
import {
  projectListAsk, pipelineRows, pipelineRowsFact, pipelineMwSplit, changesItems, changesTotals, changesNamedFacts,
  dropKeyOnlySteps, buildProjectListAnswer, NOT_IN_RECORD, LARGEST_FLOOR_MW, PREVIEW_NAMES_HELD,
} from '../lib/named-rows-lead.mjs';

const OH_PREVIEW = {
  success: true, preview_is_partial: true, count: null, total_count: null, last_updated: '2026-11-29T01:16:54.722309',
  confidence_coverage: { curated_count: null, reported_count: null },
  data: [
    { capacity: null, company: 'Meta', confidence: 'curated', project: 'Ohio AI Cluster', source_url: null, status: 'construction', market: 'Ohio' },
    { capacity: null, company: 'Oracle/OpenAI', confidence: 'curated', project: 'Stargate Ohio', source_url: null, status: 'construction', market: 'Ohio' },
    { as_of: '2026-11-16', capacity: null, company: 'Amazon', confidence: 'reported', project: 'Amazon — Trenton, Ohio',
      source_url: 'https://news.example.com/trenton', status: 'construction', market: 'Trenton, Ohio' },
  ],
};
const KEYED = {
  success: true, count: 3, total_count: 3, last_updated: '2026-11-28T10:00:00',
  data: [
    { capacity: 1400, company: 'Vantage', confidence: 'curated', project: 'Frontier', status: 'construction', source_url: null },
    { capacity: 600, company: 'Oracle/OpenAI', confidence: 'curated', project: 'Stargate Abilene', status: 'construction',
      source_url: 'https://news.example.com/a', as_of: '2026-09-02' },
    { capacity: 2670, company: 'Microsoft', confidence: 'reported', project: 'Microsoft — Texas', status: 'announced',
      source_url: 'https://news.example.com/m', as_of: '2026-08-30' },
  ],
};
const CHANGES = {
  since: '2026-11-22T01:16:55.067058+00:00', generated_at: '2026-11-29T01:16:55.462209+00:00',
  counts: { facilities_new: 25, news_new: 25, pipeline_new: 25, transactions_new: 15 },
  counts_at_limit: ['facilities_new', 'news_new', 'pipeline_new'],
  diff: {
    facilities_new: [{ name: 'Polar DC HER01 (Herøya)', discovered_at: '2026-11-27T06:33:05+00:00', source_url: 'https://www.polardc.example/her01' }],
    news_new: [{ title: 'Grid upgrades for data centers', published_date: '2026-11-28T22:19:09+00:00', url: 'https://news.example.com/n1' }],
    pipeline_new: [
      { operator: 'Digital Realty', market: null, status: 'announced', first_seen: '2026-11-28T15:35:35+00:00', source_url: 'https://news.example.com/p1' },
      { operator: 'Safaricom', market: 'Kenya', status: 'expansion', first_seen: '2026-11-27T10:00:00+00:00', source_url: null,
        headline: 'Vodafone to triple Safaricom data center footprint' },
    ],
    transactions_new: [{ acquirer: 'Nvidia', target: null, deal_type: 'Debt', announced_date: '2026-11-28' }],
  },
};

describe('routing: list-of-projects questions read the pipeline by name', () => {
  const plan = (q) => _planQuery(q);
  it('Texas over 500 MW planned: get_pipeline with the floor and stage, no queue or siting step', () => {
    const sc = plan('Which data center projects over 500 MW are planned in Texas?');
    expect(sc.intent_class).toBe('project_list');
    expect(sc.recommended_sequence.map((s) => s.tool)).toEqual(['get_pipeline']);
    expect(sc.recommended_sequence[0].args_hint).toMatchObject({ state: 'TX', status: 'announced', min_capacity_mw: 500 });
  });
  it('Ohio pipeline keeps dc_capacity (both sides), whose answer names the rows', () => {
    const sc = plan('Data center pipeline in Ohio');
    expect(sc.intent_class).toBe('dc_capacity');
    expect(sc.recommended_sequence[0]).toMatchObject({ tool: 'get_pipeline', args_hint: { state: 'OH' } });
  });
  it('largest Virginia campuses under construction: the 100 MW house floor, largest first, no "Largest" town search', () => {
    const sc = plan('Largest Virginia data center campuses under construction');
    expect(sc.intent_class).toBe('project_list');
    expect(sc.recommended_sequence.map((s) => s.tool)).toEqual(['get_pipeline']);
    expect(sc.recommended_sequence[0].args_hint).toMatchObject({ state: 'VA', status: 'construction', min_capacity_mw: LARGEST_FLOOR_MW });
  });
  it('leaves other classes alone', () => {
    expect(plan('What changed this week in data center projects?').intent_class).toBe('changes_delta');
    expect(plan('Stargate Abilene status').intent_class).toBe('named_campus');
    expect(plan('find 100 MW of buildable capacity near Ashburn').intent_class).toBe('capacity_search');
    expect(plan('What data center capacity is under construction in Dallas?').intent_class).toBe('dc_capacity');
    expect(plan('Texas data center market: which are the largest campuses, and how much is operational versus under construction?').intent_class).toBe('dc_capacity');
  });
  it('projectListAsk reads GW and "or more"', () => {
    expect(projectListAsk('data center projects of 1 GW or more in Ohio')).toMatchObject({ min_mw: 1000 });
    expect(projectListAsk('data center projects above 1.5 GW')).toMatchObject({ min_mw: 1500 });
    expect(projectListAsk('where should I build a data center campus')).toBeNull();
  });
});

describe('pipeline rows: named, with MW or why not, source_url and as_of or "not in record"', () => {
  it('every row carries every field, never an invented MW', () => {
    const rows = pipelineRows(OH_PREVIEW);
    expect(rows.map((r) => r.name)).toEqual(['Ohio AI Cluster', 'Stargate Ohio', 'Amazon — Trenton, Ohio']);
    for (const r of rows) {
      expect(r.mw).toBe('withheld');
      expect(typeof r.source_url).toBe('string');
      expect(typeof r.as_of).toBe('string');
    }
    expect(rows[0].source_url).toBe(NOT_IN_RECORD);
    expect(rows[0].as_of).toBe(NOT_IN_RECORD);
    expect(rows[2]).toMatchObject({ source_url: 'https://news.example.com/trenton', as_of: '2026-11-16' });
  });
  // Grok 2026-12-05 (5:10 PM, item 1) replaces this for previews: a preview whose total is withheld gives the count
  // only (test/preview-pipeline-names-held-1206). The named-first order holds for the same rows read in full.
  it('the project_list answer leads with the named line, then the count line', () => {
    const FULL = { ...OH_PREVIEW, preview_is_partial: false, count: 3, total_count: 3 };
    const ex = [{ step: 1, tool: 'get_pipeline', status: 'executed', args: { state: 'OH', country: 'US' }, result: FULL }];
    const a = buildProjectListAnswer({ intent_class: 'project_list' }, ex, null,
      { countFact: (p, args) => factsFromStep('get_pipeline', p, args)[0] || null });
    expect(a.headline).toMatch(/^Named OH data-center projects \(3 on record\): Ohio AI Cluster \(Meta, construction, MW not in record, source and date not in record\); Stargate Ohio/);
    expect(a.headline).toContain('OH data-center pipeline: ');
    expect(a.headline.indexOf('Named OH')).toBeLessThan(a.headline.indexOf('OH data-center pipeline: '));
    expect(a.named_rows).toHaveLength(3);
    expect(buildProjectListAnswer({ intent_class: 'dc_capacity' }, ex, null)).toBeNull();
  });
  it('the same rows as a preview with the total withheld: the count line, then names held (Grok 2026-12-05)', () => {
    const ex = [{ step: 1, tool: 'get_pipeline', status: 'executed', args: { state: 'OH', country: 'US' }, result: OH_PREVIEW }];
    const a = buildProjectListAnswer({ intent_class: 'project_list' }, ex, null,
      { countFact: (p, args) => factsFromStep('get_pipeline', p, args)[0] || null });
    expect(a.headline).toMatch(/^OH data-center pipeline: /);
    expect(a.headline).toContain(PREVIEW_NAMES_HELD);
    for (const n of ['Ohio AI Cluster', 'Stargate Ohio', 'Meta', 'Amazon', 'news.example.com']) expect(JSON.stringify(a)).not.toContain(n);
    expect(a.named_rows).toBeUndefined();
  });
  it('a dc_capacity answer with no market brief leads with the named build side, not "no market brief"', () => {
    const FULL = { ...OH_PREVIEW, preview_is_partial: false, count: 3, total_count: 3 };
    const ex = [{ step: 1, tool: 'get_pipeline', status: 'executed', args: { state: 'OH', country: 'US' }, result: FULL }];
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity', state: 'OH' }, ex, null);
    expect(a.headline).toMatch(/^Named OH data-center projects \(3 on record\): Ohio AI Cluster/);
    expect(a.headline).toContain('Operational: no market brief');
  });
  it('the same dc_capacity preview with its total withheld: the count, then names held (Grok 2026-12-05)', () => {
    const ex = [{ step: 1, tool: 'get_pipeline', status: 'executed', args: { state: 'OH', country: 'US' }, result: OH_PREVIEW }];
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity', state: 'OH' }, ex, null);
    expect(a.headline).toMatch(/^In the pipeline in OH: 3 projects in this preview; /);
    expect(a.headline.match(/withheld/g)).toHaveLength(1);
    expect(a.headline).toContain(PREVIEW_NAMES_HELD);
    expect(a.headline).toContain('Operational: no market brief');
    for (const n of ['Ohio AI Cluster', 'Stargate Ohio', 'Meta', 'Amazon', 'news.example.com']) expect(JSON.stringify(a)).not.toContain(n);
  });
  it('a keyed row says its MW and basis; stated and article-reported MW are split, never summed, none estimated', () => {
    const rows = pipelineRows(KEYED);
    expect(rows[0]).toMatchObject({ mw: 1400, mw_basis: 'stated' });
    expect(rows[2]).toMatchObject({ mw: 2670, mw_basis: 'reported_in_source' });
    expect(pipelineMwSplit(KEYED)).toMatchObject({ stated_mw: 2000, stated_rows: 2, reported_mw: 2670, reported_rows: 1, estimated_mw: null });
    const f = pipelineRowsFact(KEYED, { state: 'TX', min_capacity_mw: 500 });
    expect(f.text).toContain('Named TX data-center projects of 500 MW or more (3 on record), largest first: Frontier (Vantage, construction, 1,400 MW');
    expect(f.text).toContain('MW split: stated 2,000 MW (2), article-reported 2,670 MW (1, not summed with stated), estimated none.');
  });
  it('zero rows on a scoped read: "no named project in record", not a queue answer', () => {
    const f = pipelineRowsFact({ success: true, data: [], pipeline: [], count: 0, total_count: 0 },
      { state: 'TX', status: 'announced', min_capacity_mw: 500 });
    expect(f.text).toMatch(/^No named project in record: no TX data-center project of 500 MW or more, planned or announced, is in DC Hub's pipeline/);
    expect(f.text).not.toMatch(/queue/i);
  });
  it('a withheld row list is not said as empty', () => {
    expect(pipelineRowsFact({ success: true, data: [], total_count: 7 }, { state: 'TX' })).toBeNull();
    expect(pipelineRowsFact({ success: true, data: [], _locked_fields: ['data'] }, { state: 'TX' })).toBeNull();
  });
});

describe('change feed: named, dated items first, true totals after', () => {
  it('names projects first, then news, deals and facility records, each with a date and a link or "not in record"', () => {
    const items = changesItems(CHANGES);
    expect(items.map((i) => i.kind)).toEqual(['pipeline_project', 'pipeline_project', 'news', 'deal', 'facility_record']);
    expect(items[1].name).toBe('Vodafone to triple Safaricom data center footprint');   // the headline names the operator already
    expect(items[1].url).toBe(NOT_IN_RECORD);
    for (const i of items) expect(i.date).toMatch(/^\d{4}-\d{2}-\d{2}$|^not in record$/);
  });
  it('the lead line is named items, and totals never come from a full page', () => {
    const f = factsFromStep('get_changes', CHANGES, { since: '7d' });
    expect(f[0].text).toMatch(/^Named changes since 2026-11-22: 2026-11-28: Digital Realty \(announced\) \[news\.example\.com\]/);
    expect(f[1].text).toContain('at least 25 pipeline projects');
    expect(f[1].text).toContain('15 deals');
    expect(f.map((x) => x.text).join(' ')).not.toMatch(/\bfacilit(?:y|ies)\b.*\d|\d+\s+(?:new\s+)?facilit/i);
  });
  it('reads totals_in_window as exact when the feed serves it', () => {
    const t = changesTotals({ ...CHANGES, totals_in_window: { pipeline_new: 137, news_new: 412, transactions_new: 15 } });
    expect(t.pipeline_new).toEqual({ n: 137, exact: true });
    const f = changesNamedFacts({ ...CHANGES, totals_in_window: { pipeline_new: 137, news_new: 412, transactions_new: 15 } });
    expect(f[1].text).toMatch(/^In the window: 137 pipeline projects, 412 news items, 15 deals \(DC Hub change feed\)\.$/);
  });
  it('the plan lead opens on the named items, not a count', () => {
    const plan = { _entity: 'plan_execution', intent: 'What changed this week in data center projects?',
      executed: [{ step: 1, tool: 'get_changes', status: 'executed', args: { since: '7d' }, result: CHANGES }] };
    expect(planLeadText(plan)).toMatch(/^Named changes since 2026-11-22: /);
  });
});

describe('keyless plans carry no key-only step', () => {
  it('drops list_saved_sites from the steps, waves, replay and notes; keyed plans keep it', () => {
    const sc = _planQuery('What changed this week in data center projects?');
    const keyed = JSON.parse(JSON.stringify(sc));
    expect(dropKeyOnlySteps(sc, false, KEY_REQUIRED_TOOLS)).toEqual(['list_saved_sites']);
    const { keyless_steps_dropped: dropped, ...rest } = sc;
    expect(dropped.tools).toEqual(['list_saved_sites']);
    expect(JSON.stringify(rest)).not.toContain('list_saved_sites');
    expect(sc.recommended_sequence.map((s) => s.tool)).toEqual(['get_changes']);
    expect(dropKeyOnlySteps(keyed, true, KEY_REQUIRED_TOOLS)).toEqual([]);
    expect(keyed.recommended_sequence.map((s) => s.tool)).toContain('list_saved_sites');
  });
});
