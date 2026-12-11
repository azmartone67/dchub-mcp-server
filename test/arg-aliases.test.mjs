import { describe, it, expect } from 'vitest';
import { ARG_ALIASES, TOOL_ALIASES } from '../server.mjs';

// r-argalias (2026-08-29). TOOL_ALIASES exists because agents guess tool NAMES.
// Nothing ever routed a guessed ARGUMENT name, and Zod STRIPS undeclared
// arguments before the handler — so a guess did not fail loudly, it returned a
// confident WRONG answer.
//
// Measured live against production that day, calling the top paid-demand tools
// the way an agent naturally would:
//   get_dchub_recommendation {intent:"..."}       -> stripped, generic blurb
//   get_fiber_intel {location:"Dallas"}           -> stripped, 200 OK, not Dallas
// 58 of 82 tools declare no `required`, so tools/list could not teach the right
// name either.
//
// ★THAT GAP IS NOW CLOSED (2026-08-30). This file used to say the repo could
// not check targets against real schemas, because toolspec.json was 79 tools
// with `properties` EMPTY for every one — asserting against it would have
// passed VACUOUSLY, the failure mode this whole file exists to prevent.
// scripts/refresh-toolspec.mjs now regenerates it from the live tools/list, and
// test/toolspec-is-real.test.mjs resolves every target below against the tool's
// real declared properties. THIS file still guards STRUCTURE; that one guards
// EXISTENCE. Keep both — structure is what stops a bad edit, existence is what
// catches an upstream rename.

// The reviewed target list. Kept explicit so a change to the map is a change to
// this file too — the only signal available in-repo.
const EXPECTED_TARGETS = {
  get_dchub_recommendation: 'context',
  get_fiber_intel: 'market',
  get_metro_fiber: 'market',
  get_market_intel: 'market',
  get_energy_prices: 'state',
  list_transactions: 'limit',
  // ★2026-09-05, reviewed: search_facilities min_mw -> min_capacity_mw. Pure
  //   rename onto a declared property. The tool's OWN description says "there
  //   is no `status` or `min_mw` parameter", which is evidence agents type it.
  //   `status` is deliberately not aliased — it is not a filter on this tool,
  //   and a rename cannot add a capability.
  search_facilities: 'min_capacity_mw',
  // 2026-11-23, reviewed: the market tools that require market_slug take `market` as the same slug.
  get_market_dcpi_rank: 'market_slug',
  predict_market_trajectory: 'market_slug',
  // 2026-11-23, reviewed: the reverse guess, market_slug -> market, on tools whose market is a metro slug.
  // 2026-12-11, reviewed: execute_plan also takes question -> intent (free text, same value).
  execute_plan: ['market', 'intent'],
  get_gas_economics: 'market',
  get_market_context: 'market',
  get_pipeline: 'market',
  get_facility_risk_delta: 'market',
  save_site: 'market',
  set_market_alert: 'market',
  find_sites: 'market',
  simulate_scenario: 'market',
};

// ★The guesses that were MEASURED to fail in production. Structure tests alone
// would stay green if one of these were deleted, because deleting an entry
// removes nothing they assert over. Pin them by name.
const MEASURED_GUESSES = [
  // 2026-09-05, live, same session, seconds apart:
  //   get_market_intel(market_slug:"dallas") -> no market data; arg stripped,
  //     `market` empty, tier gate answers with an upgrade envelope
  //   get_market_intel(market:"dallas")      -> _gated:false, 372 facilities
  // The agent then reports that DC Hub charges for data it returns free.
  ['get_market_intel', 'market_slug', 'market'],
  // search_facilities' own description names min_mw as a thing agents try.
  ['search_facilities', 'min_mw', 'min_capacity_mw'],
  // 2026-11-23, live: get_market_dcpi_rank(market:"dallas") -> -32602 market_slug undefined.
  ['get_market_dcpi_rank', 'market', 'market_slug'],
  ['predict_market_trajectory', 'market', 'market_slug'],
  // 2026-11-23: market_slug is the name get_market_dcpi_rank teaches; these take it as `market`.
  ['execute_plan', 'market_slug', 'market'],
  // 2026-12-11, live (Grok): execute_plan {question:"..."} -> intent-required error; {intent:"..."} answered.
  ['execute_plan', 'question', 'intent'],
  ['get_gas_economics', 'market_slug', 'market'],
  ['get_market_context', 'market_slug', 'market'],
  ['get_pipeline', 'market_slug', 'market'],
  ['get_facility_risk_delta', 'market_slug', 'market'],
  ['save_site', 'market_slug', 'market'],
  ['set_market_alert', 'market_slug', 'market'],
  ['find_sites', 'market_slug', 'market'],
  ['simulate_scenario', 'market_slug', 'market'],
  ['get_fiber_intel', 'market_slug', 'market'],
  ['get_metro_fiber', 'market_slug', 'market'],
];

describe('ARG_ALIASES measured guesses', () => {
  it.each(MEASURED_GUESSES)('%s routes %s -> %s', (tool, guess, target) => {
    expect(ARG_ALIASES[tool], `${tool} has no alias map`).toBeTruthy();
    expect(ARG_ALIASES[tool][guess],
      `${tool}.${guess} was measured failing in production; it must route to ${target}`)
      .toBe(target);
  });
});

describe('ARG_ALIASES structure', () => {
  it('every alias maps to the reviewed target for that tool', () => {
    for (const [tool, map] of Object.entries(ARG_ALIASES)) {
      expect(EXPECTED_TARGETS, `${tool} missing from EXPECTED_TARGETS`)
        .toHaveProperty(tool);
      for (const target of Object.values(map)) {
        expect([].concat(EXPECTED_TARGETS[tool]), `${tool}: unreviewed target ${target}`)
          .toContain(target);
      }
    }
  });

  it('no guess shadows the real argument it maps to', () => {
    // A self-map would delete the real argument and re-add it — a no-op that
    // reads as coverage.
    for (const [tool, map] of Object.entries(ARG_ALIASES)) {
      for (const [guess, real] of Object.entries(map)) {
        expect(guess, `${tool}: ${guess} maps to itself`).not.toBe(real);
      }
    }
  });

  it('no tool aliases the same guess twice and no map is empty', () => {
    for (const [tool, map] of Object.entries(ARG_ALIASES)) {
      const keys = Object.keys(map);
      expect(keys.length, `${tool}: empty alias map`).toBeGreaterThan(0);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('does NOT alias arguments whose VALUE needs translating', () => {
    // get_grid_intelligence takes an ISO (PJM/ERCOT/CAISO), so {market:"Ashburn"}
    // is NOT `region` — aliasing it would turn a loud, correct error into a
    // silently wrong answer, which is the bug this map exists to fix.
    // analyze_site {location:"Ashburn, VA"} likewise needs geocoding to lat/lon.
    expect(ARG_ALIASES).not.toHaveProperty('get_grid_intelligence');
    expect(ARG_ALIASES.analyze_site?.location).toBeUndefined();
  });

  it('alias targets never collide with a real tool NAME', () => {
    // Cheap cross-check that the two maps stay conceptually separate.
    for (const map of Object.values(ARG_ALIASES)) {
      for (const guess of Object.keys(map)) {
        expect(TOOL_ALIASES).not.toHaveProperty(guess);
      }
    }
  });
});

describe('the rename is applied without clobbering', () => {
  // Mirrors the server-side loop exactly; the guard is that an explicitly-sent
  // real argument always wins over a guessed one.
  const apply = (tool, args) => {
    const m = ARG_ALIASES[tool];
    if (!m) return args;
    for (const [guess, real] of Object.entries(m)) {
      if (Object.prototype.hasOwnProperty.call(args, guess)
          && !Object.prototype.hasOwnProperty.call(args, real)) {
        args[real] = args[guess];
        delete args[guess];
      }
    }
    return args;
  };

  it('renames a guessed argument', () => {
    expect(apply('get_dchub_recommendation', { intent: 'investment' }))
      .toEqual({ context: 'investment' });
  });

  it('an explicit real argument is never overwritten by a guess', () => {
    expect(apply('get_dchub_recommendation',
                 { intent: 'guessed', context: 'explicit' }))
      .toEqual({ intent: 'guessed', context: 'explicit' });
  });

  it('leaves untouched tools and unknown arguments alone', () => {
    expect(apply('search', { q: 'x' })).toEqual({ q: 'x' });
    expect(apply('get_fiber_intel', { carrier: 'Zayo' }))
      .toEqual({ carrier: 'Zayo' });
  });
});
