// December plan 2026-12-01 (owner): operator / owner / developer from one source of truth, the ownership lead, the
// newest evidence item per row, and the stage-by-state rollup. Fixtures are the live rows of 2026-12-01 (QA probe,
// keyless): get_pipeline and search_facilities name="Stargate Abilene", get_facility stargate-abilene-phase-1.
import { describe, it, expect } from 'vitest';
import { reconcileOwnership, reconcileOwnershipRow, ownershipAsk, ownershipLines, newestEvidence, evidenceText,
  stageStateRollup, WITHHELD } from '../lib/ownership-trio.mjs';
import { buildNamedCampusAnswer, namedLookupFacts } from '../lib/named-project-facts.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';
import { buildProjectListAnswer } from '../lib/named-rows-lead.mjs';

const BASIS = 'operator is the provider on DC Hub\'s row, cited by that row\'s source; developer and owner appear only where DC Hub holds a developer or owner record with its own source.';
const NIR = { value: null, status: 'not_in_record', source_url: null, as_of: null };
const own = (op, url, d) => ({ basis: BASIS, operator: { value: op, status: 'in_record', source_url: url, as_of: d }, owner: { ...NIR }, developer: { ...NIR } });
const EXP_URL = 'https://openai.com/index/five-new-stargate-sites/';
const SG_URL = 'https://openai.com/index/announcing-the-stargate-project/';
const rows = () => [
  { record_type: 'pipeline_project', record_id: 9, name: 'Stargate Abilene Expansion +600MW', developer: 'Oracle/OpenAI',
    market: 'Abilene, TX', city: null, county: null, state: 'TX', status: 'Under Construction', stated_mw_withheld: true,
    expected_cod_withheld: true, source_url: EXP_URL, as_of: '2026-02-10', ownership: own('Oracle/OpenAI', EXP_URL, '2026-02-10') },
  { record_type: 'facility', record_id: 11377, slug: 'stargate-abilene-phase-1', name: 'Stargate Abilene Phase 1',
    developer: 'Stargate (OpenAI/SoftBank/Oracle)', city: 'Abilene', state: 'TX', source_url: SG_URL, as_of: '2026-03-30',
    ownership: own('Stargate (OpenAI/SoftBank/Oracle)', SG_URL, '2026-03-30') },
];
const lookup = () => ({ success: true, name_lookup: { query: 'Stargate Abilene', matched: true, best_match_index: 0 }, data: rows() });

describe('one source of truth: top-level developer agrees with ownership.developer', () => {
  it('a legacy developer that is really the operator becomes not in record, the operator stays in ownership', () => {
    const r = reconcileOwnershipRow(rows()[0]);
    expect(r.developer).toBeNull();
    expect(r.developer_status).toBe('not_in_record');
    expect(r.developer_basis).toMatch(/"Oracle\/OpenAI" on this row is its operator/);
    expect(r.ownership.operator.value).toBe('Oracle/OpenAI');
    expect(r.ownership.owner.status).toBe('not_in_record');
  });
  it('a developer record with its own source is the top-level developer, same value, source and as_of', () => {
    const row = rows()[0];
    row.ownership.developer = { value: 'Crusoe', status: 'in_record', source_url: 'https://example.org/crusoe', as_of: '2026-01-05' };
    reconcileOwnershipRow(row);
    expect([row.developer, row.developer_source_url, row.developer_as_of]).toEqual(['Crusoe', 'https://example.org/crusoe', '2026-01-05']);
  });
  it('search_facilities, get_pipeline and get_facility payloads give the same trio for the same campus', () => {
    const sf = reconcileOwnership(lookup());
    const gp = reconcileOwnership(lookup());
    const gf = reconcileOwnership({ data: { name: 'Stargate Abilene Phase 1', provider: 'Stargate (OpenAI/SoftBank/Oracle)', city: 'Abilene', state: 'TX',
      source_url: SG_URL, ownership: own('Stargate (OpenAI/SoftBank/Oracle)', SG_URL, '2026-03-30') } });
    const trio = (r) => ownershipLines(r).join(' | ');
    expect(trio(sf.data[1])).toBe(trio(gp.data[1]));
    expect(trio(gf.data)).toBe(trio(sf.data[1]));
    for (const r of [sf.data[0], sf.data[1], gf.data]) expect(r.developer ?? null).toBeNull();
  });
  it('a row with no ownership block is left as it is', () => {
    const r = { name: 'X', developer: 'Meta' };
    expect(reconcileOwnershipRow(r).developer).toBe('Meta');
  });
});

describe('ownership lead', () => {
  const ctx = { intent: 'Who operates, who owns, and who is developing Stargate Abilene?', intent_class: 'named_campus', campus: 'Stargate Abilene' };
  const exec = () => [{ step: 1, tool: 'get_pipeline', status: 'gated_preview', args: { name: 'Stargate Abilene' }, result: JSON.stringify(lookup()) }];
  it('recognises who owns / operates / develops', () => {
    expect(ownershipAsk(ctx.intent)).toBe(true);
    expect(ownershipAsk('Who is the owner of QTS Atlanta?')).toBe(true);
    expect(ownershipAsk('status and power plan of the Stargate Abilene campus')).toBe(false);
  });
  it('leads with the campus in Abilene, TX and three labelled lines; never copies operator into owner or developer', () => {
    const a = buildNamedCampusAnswer(ctx, exec(), null);
    expect(a.headline_lines.slice(0, 4)).toEqual([
      '"Stargate Abilene": Stargate Abilene Expansion +600MW, Abilene, TX (best match, DC Hub name lookup, record as of 2026-02-10)',
      `operator: Oracle/OpenAI (source ${EXP_URL}, as of 2026-02-10)`,
      'owner: not in record',
      'developer: not in record',
    ]);
    expect(a.headline_lines[4]).toBe(`newest evidence: pipeline project record, 2026-02-10, openai.com, ${EXP_URL}`);
    expect(a.headline).not.toMatch(/developer Oracle/);
    const lead = planLeadText({ _entity: 'plan_execution', intent: ctx.intent, intent_answer: a, executed: [] });
    expect(lead.split('\n').slice(1, 4)).toEqual([`operator: Oracle/OpenAI (source ${EXP_URL}, as of 2026-02-10).`, 'owner: not in record.', 'developer: not in record.']);
  });
  it('a non-ownership ask names the operator, not a developer', () => {
    const f = namedLookupFacts('get_pipeline', lookup())[0];
    expect(f.text).toMatch(/best match Stargate Abilene Expansion \+600MW \(operator Oracle\/OpenAI; Abilene, TX;/);
    expect(f.text).not.toMatch(/developer/);
    expect(JSON.stringify(f)).not.toMatch(/"_rec"|"place"/);
  });
});

describe('newest evidence: no record vs withheld', () => {
  it('a row source is the evidence item; a list of dated items picks the newest', () => {
    expect(evidenceText(newestEvidence(rows()[0]))).toBe(`newest evidence: pipeline project record, 2026-02-10, openai.com, ${EXP_URL}`);
    const ev = newestEvidence({ evidence: [{ type: 'permit', date: '2025-05-01', agency: 'TCEQ', url: 'https://a.example/1' },
      { type: 'zoning', date: '2026-04-02', agency: 'City of Abilene', url: 'https://a.example/2' }] });
    expect([ev.record_type, ev.date, ev.source, ev.url]).toEqual(['zoning', '2026-04-02', 'City of Abilene', 'https://a.example/2']);
  });
  it('says "no record" and "withheld at this access level" as different phrases', () => {
    expect(evidenceText(newestEvidence({ name: 'A' }))).toBe('newest evidence: no record');
    expect(evidenceText(newestEvidence({ name: 'A', source_url_withheld: true }))).toBe(`newest evidence: ${WITHHELD}`);
  });
});

describe('stage-by-state rollup', () => {
  it('labels disclosed vs reported MW and says a missing MW is not zero', () => {
    const r = stageStateRollup([{ market: 'Piketon, OH', status: 'construction', capacity: 200, confidence: 'curated' },
      { market: 'Piketon, OH', status: 'construction', capacity: 300, confidence: 'reported' },
      { state: 'OH', status: 'construction', capacity: null }]);
    expect(r.text).toBe('By state and stage (the rows shown): OH construction: 3 projects, disclosed 200 MW, reported 300 MW, 1 with MW not in record. '
      + 'Disclosed is the MW DC Hub\'s curated pipeline states; reported is the MW the linked article states, never summed with disclosed. A missing MW is not zero.');
  });
  it('rides as a fact on the project list answer', () => {
    const p = { success: true, data: [{ project: 'Ohio AI Cluster', company: 'Meta', status: 'construction', capacity: null, market: 'New Albany, OH' }] };
    const a = buildProjectListAnswer({ intent_class: 'project_list' }, [{ tool: 'get_pipeline', status: 'executed', args: { state: 'OH' }, result: p }], null);
    expect(a.facts.some((f) => f.kind === 'stage_state_rollup' && /A missing MW is not zero/.test(f.text))).toBe(true);
  });
});
