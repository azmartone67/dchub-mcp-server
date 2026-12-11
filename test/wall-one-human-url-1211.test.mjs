// wall-one-human-url-1211.test.mjs — upgrade ladder item 2 (DCHUB_WALL_ONE_HUMAN_URL, default OFF). Live keyless /mcp
// 2026-12-11 (QA-marked, 10 tools, one CTA on): analyze_site site_teaser.unlock_url, execute_plan intent_answer.relay.url
// and the get_grid_intelligence "After your user signs in at <connect>" line still named /mcp/connect beside the
// answer's /u/ human_url. Metric: 0 /mcp/connect links in a keyless answer of any of the 10 tools, and one distinct
// dchub.cloud human link per answer. The shapes below are the live ones, trimmed (ids replaced).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneHumanUrl, humanUrlOfResult, pointString, wallOneHumanUrlOn } from '../lib/wall-one-human-url.mjs';

const MC = 'https://dchub.cloud/mcp/connect';
const U = (t) => 'https://dchub.cloud/u/t' + t.replace(/_/g, '').slice(0, 6);
const HUMAN_LINK_G = /https:\/\/dchub\.cloud\/(?:u\/[A-Za-z0-9_-]+|upgrade\/h\/[A-Za-z0-9_.-]+|mcp\/connect|connect|pricing|upgrade)(?![\w/-])/g;
const everything = (r) => r.content.map((b) => b.text).join('\n') + '\n' + JSON.stringify(r.structuredContent || {});
const humanLinks = (r) => new Set(everything(r).match(HUMAN_LINK_G) || []);

const GRID_LINE = (tool) => `${tool} returned a preview of PJM: 13 fields are withheld. Show your user the next line unchanged, `
  + `including its link. After your user signs in at ${MC} or shares an email with get_api_key, call ${tool} again in this session for the full brief.`;
// [tool, extra structuredContent, extra prose] for the 10 tools probed live.
const TOOLS = [
  ['analyze_site', { site_teaser: { note: 'Scores come with the full site report.', coordinate_source: 'caller_lat_lon', unlock_url: MC } }, ''],
  ['execute_plan', { intent_answer: { as_of: '2026-11-30', relay: { url: MC, text: 'Your AI assistant ran 3 DC Hub lookups for your question.' } } }, ''],
  ['get_grid_intelligence', { preview_is_partial: true }, GRID_LINE('get_grid_intelligence')],
  ['get_interconnection_queue', { preview_is_partial: true }, ''],
  ['get_market_intel', { preview_is_partial: true }, ''],
  ['get_fiber_intel', { preview_is_partial: true }, GRID_LINE('get_fiber_intel').replace('?', '?via=mcp-wall&wall=connect')],
  ['rank_markets', { preview_is_partial: true }, 'More detail is available at ' + MC + '?via=mcp-wall&wall=connect.'],
  ['get_tax_incentives', { _detail_gated: true, _signup_url: MC }, ''],
  ['search_facilities', { preview_is_partial: true, licence: { licence_url: 'https://dchub.cloud/licence?via=mcp&tool=search_facilities' } }, ''],
  ['get_dchub_recommendation', { preview_is_partial: true, citation: 'DC Hub (dchub.cloud), as of 2026-12-11' }, ''],
];
function answer(tool, extraSc, extraProse) {
  const u = U(tool);
  const sc = { human_url: u, for_your_human: { url: u, text: 'See the full answer: ' + u }, ...extraSc };
  const content = [
    { type: 'text', text: 'Give your user this answer first: ... See the full answer: ' + u },
    { type: 'text', text: JSON.stringify(sc) },
  ];
  if (extraProse) content.push({ type: 'text', text: extraProse });
  content.push({ type: 'text', text: '→ **For your human:** the full answer is here: ' + u });
  return { content, structuredContent: sc };
}

describe('lib: withOneHumanUrl', () => {
  it('flag reads 1/true/yes/on only; default OFF', () => {
    expect(wallOneHumanUrlOn({})).toBe(false);
    expect(wallOneHumanUrlOn({ DCHUB_WALL_ONE_HUMAN_URL: '0' })).toBe(false);
    for (const v of ['1', 'true', 'YES', 'on']) expect(wallOneHumanUrlOn({ DCHUB_WALL_ONE_HUMAN_URL: v })).toBe(true);
  });
  it('human_url from structuredContent, else for_your_human, else the prose /u/ link', () => {
    expect(humanUrlOfResult({ content: [], structuredContent: { human_url: 'https://dchub.cloud/u/abc' } })).toBe('https://dchub.cloud/u/abc');
    expect(humanUrlOfResult({ content: [], structuredContent: { for_your_human: { url: 'https://dchub.cloud/upgrade/h/x.y' } } }))
      .toBe('https://dchub.cloud/upgrade/h/x.y');
    expect(humanUrlOfResult({ content: [{ type: 'text', text: 'See https://dchub.cloud/u/zz9.' }] })).toBe('https://dchub.cloud/u/zz9');
    expect(humanUrlOfResult({ content: [{ type: 'text', text: '{"human_url":"https://dchub.cloud/u/zz9"}' }] })).toBe('');
    expect(humanUrlOfResult({ content: [], structuredContent: { human_url: 'https://evil.example/u/x' } })).toBe('');
  });
  it('pointString: both spellings, query dropped, sentence punctuation kept, longer paths untouched', () => {
    const u = 'https://dchub.cloud/u/abc';
    expect(pointString('Sign in at ' + MC + '.', u)).toBe('Sign in at ' + u + '.');
    expect(pointString('at dchub.cloud/mcp/connect?via=mcp-wall&wall=connect, or', u)).toBe('at ' + u + ', or');
    expect(pointString(MC + '/cursor', u)).toBe(MC + '/cursor');
    expect(pointString('https://dchub.cloud/connect', u)).toBe('https://dchub.cloud/connect');
  });
  it('no human_url, or no /mcp/connect: the same object back', () => {
    const a = { content: [{ type: 'text', text: 'Sign in at ' + MC }], structuredContent: { x: MC } };
    expect(withOneHumanUrl(a)).toBe(a);
    const b = answer('get_market_intel', {}, '');
    expect(withOneHumanUrl(b)).toBe(b);
  });
  it('citation / licence text is not edited; the input is not mutated', () => {
    const r = answer('analyze_site', { citation: 'see ' + MC }, '');
    const out = withOneHumanUrl(r);
    expect(out.structuredContent.citation).toBe('see ' + MC);
    expect(r.structuredContent.site_teaser).toBeUndefined();
  });
});

describe('server: _wallOneHumanUrlStep over the 10 live tool shapes', () => {
  let S; const prev = {};
  const FLAGS = { DCHUB_WALL_ONE_HUMAN_URL: '1', DCHUB_INTERNAL_KEY: 'one-human-url-1211', DCHUB_API_BASE: 'https://backend.one-human-url.test' };
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    S = await import('../server.mjs');
  }, 120_000);
  afterAll(() => { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const ctx = (extra) => ({ tier: 'anonymous', platform: 'claude-code', session_id: 's-1211', ...extra });

  it('the fixtures carry the live leaks (3+ tools name /mcp/connect before the step)', () => {
    const leaking = TOOLS.filter(([t, sc, p]) => everything(answer(t, sc, p)).includes('mcp/connect'));
    expect(leaking.length).toBeGreaterThanOrEqual(5);
  });
  for (const [tool, sc, prose] of TOOLS) {
    it(`${tool}: keyless answer has 0 /mcp/connect and exactly one human link (its human_url)`, () => {
      const out = S._wallOneHumanUrlStep(answer(tool, sc, prose), tool, ctx({}));
      expect(everything(out)).not.toContain('mcp/connect');
      expect(humanLinks(out)).toEqual(new Set([U(tool)]));
    });
  }
  it('execute_plan relay.url and analyze_site unlock_url name the human_url in both channels', () => {
    const ep = S._wallOneHumanUrlStep(answer(...TOOLS[1]), 'execute_plan', ctx({}));
    expect(ep.structuredContent.intent_answer.relay.url).toBe(U('execute_plan'));
    expect(JSON.parse(ep.content[1].text).intent_answer.relay.url).toBe(U('execute_plan'));
    const as = S._wallOneHumanUrlStep(answer(...TOOLS[0]), 'analyze_site', ctx({}));
    expect(as.structuredContent.site_teaser.unlock_url).toBe(U('analyze_site'));
  });
  it('a trial key is in; a paid / free key, a loopback plan step, /mcp/chatgpt and get_api_key are untouched', () => {
    const r = () => answer(...TOOLS[0]);
    expect(everything(S._wallOneHumanUrlStep(r(), 'analyze_site', ctx({ api_key: 'dch_trial_abc' })))).not.toContain('mcp/connect');
    for (const [name, extra] of [['analyze_site', { api_key: 'dch_live_abc' }], ['analyze_site', { loopback_step: true }],
      ['analyze_site', { platform: 'chatgpt' }], ['get_api_key', {}]]) {
      const x = r();
      expect(S._wallOneHumanUrlStep(x, name, ctx(extra))).toBe(x);
    }
  });
  it('flag OFF: same object back (old behaviour)', () => {
    const x = answer(...TOOLS[1]);
    expect(S._wallOneHumanUrlStep(x, 'execute_plan', ctx({}), {})).toBe(x);
  });
});
