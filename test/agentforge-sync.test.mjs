// agentforge-sync: the predicates that decide whether the AgentForge listing is
// current and what to write. No network. Each block carries its False branch.
import { describe, it, expect } from 'vitest';
import {
  buildListing, listingDrift, pickOurs, planWrite, unwrap, isToolDrift, CATEGORY, LISTING_NAME,
} from '../scripts/agentforge-sync.mjs';
import { loadListingCopy, copyRuleViolations, MCP_URL } from '../scripts/listing-copy.mjs';

const COPY = { short: 'DC Hub short copy.', agentforge_short: 'DC Hub AgentForge search copy.', long: 'DC Hub long copy.' };
const TOOLS = [
  { name: 'get_grid_data', description: 'grid', inputSchema: { type: 'object', properties: { iso: { type: 'string' } } } },
  { name: 'search_facilities', description: 'facilities' },
];
const want = buildListing(COPY, TOOLS);
const remoteOf = (over = {}) => ({
  id: 'u1', slug: 'dc-hub', endpoint_url: MCP_URL, description: COPY.agentforge_short, long_description: COPY.long,
  tools: [{ name: 'get_grid_data' }, { name: 'search_facilities' }], ...over,
});

describe('buildListing', () => {
  it('takes copy from listing-copy.json and every live tool with its schema', () => {
    expect(want).toMatchObject({ name: LISTING_NAME, description: COPY.agentforge_short, long_description: COPY.long, category: CATEGORY, endpoint_url: MCP_URL });
    expect(want.tools.map((t) => t.name)).toEqual(['get_grid_data', 'search_facilities']);
    expect(want.tools[0].input_schema.properties.iso).toBeTruthy();
    expect(want.tools[1].input_schema).toEqual({ type: 'object', properties: {} });
  });

  it('refuses to build from no copy or no tools', () => {
    expect(() => buildListing(null, TOOLS)).toThrow(/short\/long/);
    expect(() => buildListing(COPY, [])).toThrow(/no tools/);
  });

  it('the real listing copy passes the copy rules it is published under', () => {
    const copy = loadListingCopy();
    expect(copyRuleViolations(copy.short)).toEqual([]);
    expect(copyRuleViolations(copy.long)).toEqual([]);
    expect(copyRuleViolations(copy.agentforge_short)).toEqual([]);
  });

  it('the AgentForge description is the search copy (<=160 chars, orchestration lead, names the target terms), the name is the long title', () => {
    const copy = loadListingCopy();
    expect(copy.agentforge_short.length).toBeLessThanOrEqual(160);
    expect(copy.agentforge_short).toMatch(/^Orchestration layer for data center and energy intelligence\./);
    for (const t of ['execute_plan', 'datacenter', 'electricity', 'power grid', 'fiber', 'natural gas']) expect(copy.agentforge_short).toContain(t);
    expect(buildListing(copy, TOOLS).description).toBe(copy.agentforge_short);
    expect(LISTING_NAME).toBe('DC Hub: Data Center, Energy & Power Grid Intelligence');
    expect(LISTING_NAME.startsWith('DC Hub')).toBe(true);
  });
});

describe('listingDrift', () => {
  it('a listing equal to what we serve has no drift', () => {
    expect(listingDrift(remoteOf(), want)).toEqual([]);
  });

  it('whitespace differences are not drift', () => {
    expect(listingDrift(remoteOf({ description: `  ${COPY.agentforge_short.replace(' ', '\n')} ` }), want)).toEqual([]);
  });

  it('no listing at all is drift', () => {
    expect(listingDrift(null, want)).toEqual(['not listed']);
  });

  it('a new live tool, a retired one, old copy and a moved endpoint are each named', () => {
    const d = listingDrift(remoteOf({
      endpoint_url: 'https://old.example/mcp',
      description: 'old copy',
      tools: [{ name: 'get_grid_data' }, { name: 'retired_tool' }],
    }), want);
    expect(d.join(' | ')).toMatch(/endpoint https:\/\/old\.example\/mcp/);
    expect(d.join(' | ')).toMatch(/short description differs/);
    expect(d.join(' | ')).toMatch(/tools: 2 listed, 2 live; missing search_facilities; retired retired_tool/);
  });

  it('a tag-only difference is drift; order and case do not matter; no tags field means no comparison', () => {
    expect(listingDrift(remoteOf({ tags: [...want.tags].reverse().map((g) => g.toUpperCase()) }), want)).toEqual([]);
    expect(listingDrift(remoteOf({ tags: want.tags.slice(0, 8) }), want)).toEqual(['tags differ from TAGS in agentforge-sync.mjs']);
    expect(listingDrift(remoteOf({ tags: [] }), want)).toEqual(['tags differ from TAGS in agentforge-sync.mjs']);
    expect(listingDrift(remoteOf(), want)).toEqual([]);
  });

  it('with no tool list it falls back to total_tools, and an empty listing is drift', () => {
    expect(listingDrift(remoteOf({ tools: [], total_tools: 2 }), want)).toEqual([]);
    expect(listingDrift(remoteOf({ tools: [], total_tools: 1 }), want)).toEqual(['total_tools 1 (live 2)']);
    expect(listingDrift(remoteOf({ tools: undefined, total_tools: undefined }), want)).toEqual(['lists no tools']);
  });
});

describe('pickOurs', () => {
  it('matches on our endpoint, trailing slash or not', () => {
    expect(pickOurs([{ id: 'x', endpoint_url: 'https://other/mcp' }, { id: 'y', endpoint_url: `${MCP_URL}/` }])?.id).toBe('y');
  });
  it('never on a name: a look-alike "DC Hub" elsewhere is not ours', () => {
    expect(pickOurs([{ id: 'z', name: 'DC Hub', endpoint_url: '' }])).toBeNull();
    expect(pickOurs(null)).toBeNull();
  });
});

describe('planWrite', () => {
  it('does nothing when in sync, key or not', () => {
    expect(planWrite({ remote: remoteOf(), drift: [], hasKey: true }).action).toBe('none');
    expect(planWrite({ remote: null, drift: [], hasKey: false }).action).toBe('none');
  });
  it('without a key it only says what it would do', () => {
    expect(planWrite({ remote: null, drift: ['not listed'], hasKey: false })).toMatchObject({ action: 'dry-run' });
    expect(planWrite({ remote: null, drift: ['not listed'], hasKey: false }).why).toMatch(/would POST/);
  });
  it('POSTs a missing listing and PUTs one that drifted', () => {
    expect(planWrite({ remote: null, drift: ['not listed'], hasKey: true }).action).toBe('post');
    expect(planWrite({ remote: remoteOf(), drift: ['x'], hasKey: true }).action).toBe('put');
  });
  // 2026-11-15: AgentForge takes tools only on POST, so every run since the live server went
  // 94 -> 96 tools PUT, read back 94 and failed. Tool drift alone is no reason to PUT.
  it('tool drift alone is not a PUT; mixed drift PUTs the writable part; a missing listing still POSTs', () => {
    const tools = listingDrift(remoteOf({ tools: [{ name: 'get_grid_data' }] }), want);
    expect(tools).toEqual(['tools: 1 listed, 2 live; missing search_facilities']);
    expect(tools.every(isToolDrift)).toBe(true);
    expect(planWrite({ remote: remoteOf(), drift: tools, hasKey: true })).toMatchObject({ action: 'none' });
    expect(planWrite({ remote: remoteOf(), drift: ['total_tools 1 (live 2)'], hasKey: true }).action).toBe('none');
    expect(planWrite({ remote: remoteOf(), drift: ['lists no tools'], hasKey: true }).action).toBe('none');
    const mixed = planWrite({ remote: remoteOf(), drift: [...tools, 'short description differs from listing-copy.json'], hasKey: true });
    expect(mixed).toMatchObject({ action: 'put', why: 'short description differs from listing-copy.json' });
    expect(planWrite({ remote: null, drift: ['not listed'], hasKey: true }).action).toBe('post');
    // the keyless preview says the same: no PUT for tools alone
    expect(planWrite({ remote: remoteOf(), drift: tools, hasKey: false }).action).toBe('none');
    expect(planWrite({ remote: remoteOf(), drift: [...tools, 'tags differ from TAGS in agentforge-sync.mjs'], hasKey: false }).why)
      .toBe('would PUT: tags differ from TAGS in agentforge-sync.mjs. AGENTFORGE_API_KEY is not set');
  });
  // The dispatch input `recreate` is the only way to fix a stale tool list: DELETE, then POST.
  it('recreate deletes and re-POSTs only a keyed listing whose tool list is stale', () => {
    const tools = listingDrift(remoteOf({ tools: [{ name: 'get_grid_data' }] }), want);
    expect(planWrite({ remote: remoteOf(), drift: tools, hasKey: true, recreate: true }))
      .toMatchObject({ action: 'recreate', why: `delete ${remoteOf().id} and POST it again: ${tools[0]}` });
    // requested, but nothing it would fix: the normal plan
    expect(planWrite({ remote: remoteOf(), drift: ['tags differ from TAGS in agentforge-sync.mjs'], hasKey: true, recreate: true }).action).toBe('put');
    expect(planWrite({ remote: remoteOf(), drift: [], hasKey: true, recreate: true }).action).toBe('none');
    // no key, no listing to delete, or not requested: never a DELETE
    expect(planWrite({ remote: remoteOf(), drift: tools, hasKey: false, recreate: true }).action).toBe('none');
    expect(planWrite({ remote: null, drift: ['not listed'], hasKey: true, recreate: true }).action).toBe('post');
    expect(planWrite({ remote: remoteOf({ id: undefined }), drift: tools, hasKey: true, recreate: true }).action).not.toBe('recreate');
    expect(planWrite({ remote: remoteOf(), drift: tools, hasKey: true }).action).toBe('none');
  });
  it('isToolDrift names only tool-list lines', () => {
    for (const d of ['not listed', 'short description differs from listing-copy.json',
      'long description differs from listing-copy.json', 'tags differ from TAGS in agentforge-sync.mjs',
      'endpoint none (want https://dchub.cloud/mcp)']) expect(isToolDrift(d), d).toBe(false);
  });
});

describe('unwrap', () => {
  it('reads the {success, data} envelope and a bare body alike', () => {
    expect(unwrap({ success: true, data: { servers: [] }, error: null })).toEqual({ servers: [] });
    expect(unwrap({ servers: [1] })).toEqual({ servers: [1] });
  });
});
