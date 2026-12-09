// Card 100354 (2026-12-09): discover_tools carries rail_envelope on /mcp, so an agent can start the site rail
// get_refined_queue -> get_composite_site_score -> rank_sites without fetching /openapi.json.
//   1) buildRailEnvelope copies the three input schemas out of a tools/list array verbatim, in rail order
//      (toolspec.json, a tools/list snapshot, is the offline fixture);
//   2) every field the predicate text names is in that tool's schema (the text cannot drift from the schema);
//   3) a missing tool or an empty schema gives null (the block is omitted, never half-built);
//   4) real /mcp handler: discover_tools on /mcp with a key carries the block and its schemas EQUAL tools/list's;
//      a keyless /mcp caller's answer is unchanged (no block);
//      /mcp/chatgpt, /mcp/core and /mcp/claude do not (their reviewed answers stay as they are).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildRailEnvelope, RAIL_TOOLS, RAIL_NAMED_FIELDS } from '../lib/rail-envelope.mjs';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const SPEC = JSON.parse(readFileSync(new URL('../toolspec.json', import.meta.url), 'utf8'));
const byName = new Map(SPEC.map((t) => [t.name, t]));

describe('buildRailEnvelope', () => {
  it('carries the three rail tools in order with their toolspec input schemas verbatim', () => {
    const env = buildRailEnvelope(SPEC);
    expect(env).toBeTruthy();
    expect(env.sequence).toEqual(['get_refined_queue', 'get_composite_site_score', 'rank_sites']);
    expect(env.steps.map((s) => s.tool)).toEqual(RAIL_TOOLS);
    for (const s of env.steps) {
      expect(s.input_schema).toEqual(byName.get(s.tool).inputSchema);
      for (const k of ['role', 'predicates', 'carry_forward']) expect(String(s[k]).length).toBeGreaterThan(40);
    }
    expect(env.provenance).toMatch(/as_of/);
    expect(env.provenance).toMatch(/caveats/);
  });

  it('every field the predicate text names is in that tool\'s schema', () => {
    const env = buildRailEnvelope(SPEC);
    for (const tool of RAIL_TOOLS) {
      const props = Object.keys(byName.get(tool).inputSchema.properties);
      const step = env.steps.find((s) => s.tool === tool);
      for (const f of RAIL_NAMED_FIELDS[tool]) {
        expect(props, `${tool}.${f} named in the rail text but not in its schema`).toContain(f);
        expect(step.predicates + ' ' + step.carry_forward, `${tool}.${f} listed but never mentioned`).toContain(f);
      }
    }
  });

  it('is null when a rail tool or its schema is missing', () => {
    expect(buildRailEnvelope(null)).toBe(null);
    expect(buildRailEnvelope(SPEC.filter((t) => t.name !== 'rank_sites'))).toBe(null);
    const hollow = SPEC.map((t) => (t.name === 'get_composite_site_score' ? { ...t, inputSchema: { type: 'object', properties: {} } } : t));
    expect(buildRailEnvelope(hollow)).toBe(null);
  });
});

describe('discover_tools on the real handler', () => {
  let H, fence;
  beforeAll(async () => { fence = fenceNetwork(); H = await startHarness({}); }, 60_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });

  const sc = (r) => {
    const res = r.msg && r.msg.result;
    if (!res) return null;
    if (res.structuredContent) return res.structuredContent;
    try { return JSON.parse(res.content[0].text); } catch (_) { return null; }
  };

  const KEY = { 'X-API-Key': PRO_KEY };
  it('/mcp with a key carries rail_envelope and its schemas equal what tools/list serves', async () => {
    const out = sc(await H.call('/mcp', 'discover_tools', {}, KEY));
    expect(out && out._entity).toBe('tool_families');
    expect(out.rail_envelope && out.rail_envelope.sequence).toEqual(RAIL_TOOLS);
    const listed = new Map((await H.list('/mcp', KEY)).msg.result.tools.map((t) => [t.name, t]));
    for (const s of out.rail_envelope.steps) {
      expect(s.input_schema).toEqual(listed.get(s.tool).inputSchema);
    }
    // A query still gets it: the rail is not a family, so filtering families does not drop it.
    expect(sc(await H.call('/mcp', 'discover_tools', { query: 'fiber' }, KEY)).rail_envelope).toBeTruthy();
  });

  it('/mcp keyless answers without rail_envelope (what a keyless caller sees is unchanged)', async () => {
    const out = sc(await H.call('/mcp', 'discover_tools', {}));
    expect(out && out._entity).toBe('tool_families');
    expect(out).not.toHaveProperty('rail_envelope');
  });

  it.each(['/mcp/chatgpt', '/mcp/core', '/mcp/claude'])('%s answers without rail_envelope', async (path) => {
    const out = sc(await H.call(path, 'discover_tools', {}, KEY));
    // /mcp/core does not serve discover_tools (its own ten-tool list), so there is no answer to check there;
    // the other two answer, and a mutation that always emits the block fails both (checked 12-09).
    if (path !== '/mcp/core') expect(out && out._entity).toBe('tool_families');
    if (out) expect(out).not.toHaveProperty('rail_envelope');
  });
});
