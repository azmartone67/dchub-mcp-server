// 2026-12-04, owner: "anything that has been announced needs to be searchable". Planner 5.87, on a real server.mjs with a
// stub backend (no network): a project named by company and place is read by name.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
import { announcedProject, projectsAtPlace } from '../lib/announced-project.mjs';

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.76' };
const seen = [];
let H, fence;
const rec = (name) => ({ record_type: 'pipeline_project', record_id: 7, name: `Record of ${name}`, developer: 'Example Co', state: 'SC', stated_mw: 100, status: 'announced', source_url: 'https://news.example.com/a', as_of: '2026-12-01' });
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p, req, body, u) => {
    if (p !== '/api/v1/pipeline') return undefined;
    const name = u.searchParams.get('name'); seen.push(u.searchParams);
    const data = [{ company: 'New Era', project: 'New Era campus', capacity: 250, confidence: 'reported', status: 'announced', market: 'Ector County, Texas', source_url: 'https://news.example.com/b', as_of: '2026-09-22' }];
    return { status: 200, body: { success: true, count: 1, total_count: 1, last_updated: '2026-12-04T10:00:00', data: name ? [rec(name)] : data,
      ...(name ? { name_lookup: { query: name, matched: true, best_match_index: 0 } } : {}) } };
  } });
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);
const ask = async (intent) => { seen.length = 0; const r = await H.call('/mcp', 'execute_plan', { intent }, PRO);
  return r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text); };

describe('a project named by company and place is read by name', () => {
  for (const [q, name] of [
    ['Status of Microsoft Alviso', 'Microsoft Alviso'],
    ['NorthMark Strategies Spartanburg', 'NorthMark Strategies Spartanburg'],
    ['Serverfarm Clarksville data center status', 'Serverfarm Clarksville'],
    ['Tell me about the ECL data center in Santa Clara', 'ECL Santa Clara'],
    ['Google Goochland County data center', 'Google Goochland County'],
    ['Is Amazon building a data center in Canton Ohio?', 'Amazon Canton Ohio'],
  ]) it(q, async () => {
    const o = await ask(q);
    expect(seen.map((s) => s.get('name'))).toContain(name);
    expect(o.intent_answer.headline).toContain(`Record of ${name}`);
  }, 120_000);

  it('who is building in a county reads the pipeline there', async () => {
    const o = await ask('Who is building a data center in Ector County Texas?');
    expect(seen.some((s) => (s.get('market') || s.get('market_slug')) === 'Ector County')).toBe(true);
    expect(o.intent_answer.headline).toContain('New Era campus');
  }, 120_000);
});

describe('announcedProject', () => {
  it('needs a company word; a place, a grid or a topic keeps its plan', () => {
    for (const q of ['Phoenix Arizona data center', 'Ashburn Virginia', 'Texas Grid Status', 'Status of ERCOT', 'Status of Northern Virginia',
      'Henry Hub', 'Air Permits Texas', 'Los Angeles Data Center', 'Loudoun County Virginia', 'Ector County Texas', 'Silicon Valley Data Center',
      'New York Data Center', 'Salt Lake City Utah', 'Equinix', 'Find 100 MW near Dallas', '', null]) expect(announcedProject(q, {}), String(q)).toBe(null);
  });
  it('reads a market only in the state the question names', () => {
    expect(announcedProject('Serverfarm Clarksville data center status', {}).market).toBe(null);
    expect(announcedProject('Is Amazon building a data center in Canton Ohio?', {}).market.slug).toBe('canton');
  });
  it('a bare name only fills in', () => { expect(announcedProject('Equinix Dallas', {}).sure).toBe(false); });
  it('places', () => {
    expect(projectsAtPlace('Who is building a data center in Spartanburg, South Carolina?', {})).toEqual({ place: 'Spartanburg', state: 'SC' });
    expect(projectsAtPlace('Who is building data centers in Phoenix?', {}).place).toBe(null);
    expect(projectsAtPlace('Who is building the biggest data centers?', {})).toBe(null);
  });
  it('kill switch', () => {
    expect(announcedProject('Status of Microsoft Alviso', { DCHUB_ANNOUNCED_PROJECT: '0' })).toBe(null);
    expect(projectsAtPlace('Who is building data centers in Ohio?', { DCHUB_ANNOUNCED_PROJECT: '0' })).toBe(null);
  });
});
