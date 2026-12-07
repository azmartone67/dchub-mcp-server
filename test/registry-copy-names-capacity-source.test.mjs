// =============================================================================
// Every surface a registry reads must say DC Hub sources capacity.
// -----------------------------------------------------------------------------
// ★2026-09-16. Capacity Source shipped across 2.12.13-2.12.16 and the copy the
// registries actually read did not follow it. #436 fixed README.md and
// server.json; this pins the rest — the GitHub About text Glama re-derives its
// listing from, the Smithery listing body, the paste-ready blocks a human uses
// to repair a listing by hand, and mcp-server.json's top-level description.
//
// The failure this prevents is quiet: none of these files is executed, so
// nothing breaks when the line is dropped. The listing simply goes back to
// describing a DC Hub that has no capacity to offer, and the first evidence is
// a directory page nobody reads for weeks.
//
// Each assertion names a DIFFERENT file. A single "the repo mentions Capacity
// Source somewhere" grep would pass on README.md alone and prove nothing about
// the nine other surfaces.
// =============================================================================
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const ABOUT = read('canonical/github_description.txt');
const SMITHERY = read('scripts/smithery_description.txt');
const LISTINGS = read('REGISTRY-LISTINGS.md');
const MANIFEST = JSON.parse(read('mcp-server.json'));
const SERVER_JSON = JSON.parse(read('server.json'));

describe('the GitHub About text (Glama re-derives its listing from it)', () => {
  // ★2026-11-26 (owner, capabilities messaging): the About text no longer
  // names source_capacity; it names capacity through the tagline and points
  // agents at execute_plan on the remote MCP URL.
  it('names capacity (tagline), execute_plan and the MCP URL', () => {
    expect(ABOUT).toContain('Find capacity.');
    expect(ABOUT).toContain('execute_plan');
    expect(ABOUT).toContain('https://dchub.cloud/mcp');
  });

  it('still fits the 350-char ceiling the push step refuses past', () => {
    // ★ The refusal is `exit 0` with a warning — over the limit, the About
    // field silently stops updating and every listing mirroring it freezes.
    // The canon healer rewrites the quantities in this file, so this is the
    // guard standing between "21,900+ became 100,000+" and a dead sync.
    expect(ABOUT.trim().length).toBeLessThanOrEqual(350);
  });
});

describe('the Smithery listing body', () => {
  // ★2026-09-28 owner decision: the Smithery body is now the short
  // site-selection copy (owner-requested, frz-smithery-description lifted for
  // it), which does not name Capacity Source. What it must state instead is the
  // canon endpoint sentence and the one price the owner allows (the $10 pack).
  it('states the canon endpoints without a tool count, and no retired price wording', () => {
    // Owner 2026-11-19: third-party Smithery body is count-free. URLs stay.
    // Owner 2026-11-26 (capabilities messaging): the REST URL is gone; /connect replaces it.
    expect(SMITHERY).toContain('https://dchub.cloud/mcp');
    expect(SMITHERY).toContain('https://dchub.cloud/connect');
    expect(SMITHERY).not.toMatch(/\b\d+ MCP tools\b/);
    // 2026-11-15 (owner, MCP Ecosystem PR review 2026-11-14): no plan, free tier or pricing page either.
    // Owner 2026-12-06 ("Yes, change it"): "DCHUB_API_KEY is optional." again (11-26 had "A key is optional.").
    expect(SMITHERY).toContain('DCHUB_API_KEY is optional.');
    expect(SMITHERY).not.toMatch(/free[- ]tier|paid plans|dchub\.cloud\/pricing/i);
    expect(SMITHERY).not.toMatch(/\$\d/);
    expect(SMITHERY).not.toMatch(/REST API at https:\/\/dchub\.cloud\/mcp/);
    expect(SMITHERY).not.toMatch(/unlocks full answers|for full answers/i);
    expect(SMITHERY).not.toMatch(/seven layers/i);
    expect(SMITHERY).not.toMatch(/\/mo\b|\$0\.50/);
  });
});

describe('the paste-ready blocks a human repairs a listing with', () => {
  // Per-registry, because these are four separate copy blocks and a reader
  // pastes exactly one of them.
  //
  // ★ Scoped to the "(b) Tuned long descriptions" section FIRST. The file
  //   carries a SECOND set of `### Smithery` / `### Glama` / `### PulseMCP` /
  //   `### Cursor Directory` headings further up, under "Per-registry
  //   submission notes" — submission URLs and mechanics, not copy. Searching
  //   the file for a bare heading finds those instead, which is how the first
  //   version of this test failed against copy that was correctly in place.
  const TUNED = (() => {
    const i = LISTINGS.indexOf('## (b) Tuned long descriptions');
    expect(i, 'the tuned-descriptions section is gone').toBeGreaterThan(-1);
    const end = LISTINGS.indexOf('\n## ', i + 10);
    return LISTINGS.slice(i, end === -1 ? LISTINGS.length : end);
  })();

  const block = (heading) => {
    const i = TUNED.indexOf(heading);
    expect(i, `heading not found in the tuned section: ${heading}`).toBeGreaterThan(-1);
    const next = TUNED.indexOf('\n### ', i + heading.length);
    return TUNED.slice(i, next === -1 ? TUNED.length : next);
  };

  for (const heading of ['### Smithery', '### Glama', '### PulseMCP',
                         '### Cursor Directory']) {
    it(`${heading.slice(4)} copy names source_capacity`, () => {
      expect(block(heading)).toContain('source_capacity');
    });
  }

  it('the generic long description carries a Capacity Source coverage bullet', () => {
    expect(LISTINGS).toMatch(/- \*\*Capacity Source\*\* —/);
  });

  it('Capacity Source is in the headline-tools list an operator highlights', () => {
    const i = LISTINGS.indexOf('## Headline tools');
    const tools = LISTINGS.slice(i, LISTINGS.indexOf('\n## ', i + 10));
    expect(tools).toContain('`source_capacity`');
  });
});

describe('the manifests the registries ingest', () => {
  it('mcp-server.json description names Capacity Source, the tool and the page', () => {
    expect(MANIFEST.description).toContain('Capacity Source');
    expect(MANIFEST.description).toContain('source_capacity');
    expect(MANIFEST.description).toContain('dchub.cloud/listings');
  });

  it('server.json (the official-registry cascade source) stays within the 100-char cap and does not revive off-market wording', () => {
    // 2026-09-29 owner: "capacity to buy or lease" replaces "off-market" on
    // every public surface until public listings exist. 2026-11-13 owner:
    // the official-registry description (100-char cap) is now the
    // orchestration-layer wording, so that phrase lives on mcp-server.json
    // and smithery.yaml (asserted above / below), not in this 100-char field.
    expect(SERVER_JSON.description.length).toBeLessThanOrEqual(100);
    expect(SERVER_JSON.description).not.toMatch(/off-market|not publicly marketed/i);
  });

  it('no monthly price and no retired $299 on any published surface; the $10 pack is stated', () => {
    // The 2.12.11 note: mcp.so served "$299/mo Pro" seven times for months
    // after the reprice, because server.json's version had not moved.
    for (const [name, text] of [['mcp-server.json', MANIFEST.description],
                                ['github About', ABOUT],
                                ['smithery description', SMITHERY]]) {
      expect(text, `${name} quotes the retired $299 price`).not.toContain('$299');
    }
    // ★2026-09-28 owner rule (09-27): the only price stated is the $10 pack.
    expect(MANIFEST.description).not.toMatch(/\$\d[\d,]*\s*\/\s*(?:mo|month|yr)\b/);
    // Grok DCPI rollout 2026-10-09: no price at all on the manifests.
    expect(MANIFEST.description).not.toMatch(/\$10\b/);
    // 2026-11-14 (owner): and no plans pointer either.
    expect(MANIFEST.description).not.toMatch(/paid plans|dchub\.cloud\/pricing/i);
  });
});

describe('the canonical floors survive in the copy that carries them', () => {
  // The Capacity Source line must not have been paid for by dropping a floor.
  // ★2026-11-26 (owner, capabilities messaging): the About text no longer names
  // the facility map or M&A deals; the count bans on both stay.
  it('the About text states market data and DCPI, and no tool, facility, market or deal count', () => {
    const canon = JSON.parse(read('canonical/canon_phrases.json'));
    // ★2026-09-23: the TOOL count is not a canon phrase here. sync-tools-manifest
    // heals every tool count from the trackedTool() set in server.mjs, while
    // canon_phrases.tools is a snapshot of the LIVE tools/list — it lags a PR
    // that adds a tool until that PR deploys and the daily sync runs, so reading
    // it here failed the very PR that moves the count (get_infra_projects, 91 ->
    // 92). Assert what the heal writes, from the source the heal reads.
    const registered = new Set([...read('server.mjs')
      .matchAll(/trackedTool\(srv,\s*'([a-z_]+)'/g)].map((m) => m[1])).size;
    expect(registered).toBeGreaterThan(50);
    // ★2026-11-22 (owner): no tool count in the About text either.
    expect(ABOUT).not.toContain(`${registered} tools`);
    expect(ABOUT).not.toMatch(/\b\d+\+?\s+(?:MCP\s+)?tools?\b/i);
    // The facility count is withdrawn (owner decision 2026-09-27): the map, no number.
    expect(ABOUT).not.toContain(canon.facilities);
    expect(ABOUT).not.toMatch(/\b\d[\d,]*\+?\s+(?:data[- ]center\s+)?facilit(?:y|ies)\b/i);
    expect(ABOUT).toMatch(/market data/);
    // Owner 2026-11-21: no market count in listing copy.
    expect(ABOUT).not.toContain(canon.markets);
    expect(ABOUT).not.toMatch(/\b\d[\d,]*\+?\s+(?:(?:DC\s+Hub|DCPI|metro|scored)\s+)?markets?\b/i);
    expect(ABOUT).toMatch(/Data Center Power Index/);
    // Owner 2026-11-22: no deal count either.
    expect(ABOUT).not.toMatch(/\b\d[\d,]*\+?\s+(?:tracked\s+)?(?:M&A\s+)?(?:deals?|transactions?)\b/i);
  });
});
