// Grok q8 (2026-12-10): "the first get_grid_scoreboard step times out at 5 s before the retry succeeds". A replica
// with no scoreboard cache entry builds inline, and a plan gives that build 5 s. The listen callback now builds the
// entry once at boot (_scoreboardBootWarm), from the handler createServer() registers.
import { describe, it, expect, beforeEach } from 'vitest';
import { createServer, _scoreboardBootWarm, _scoreboardCacheForTest as cache } from '../server.mjs';

const reset = () => { cache.at = 0; cache.out = null; cache.obj = null; cache.refreshing = null; };

describe('scoreboard boot warm-up', () => {
  beforeEach(reset);

  it('createServer() keeps the get_grid_scoreboard handler for the warm-up', () => {
    cache.warm = null;
    createServer(undefined, undefined, undefined, { canonicalList: true });
    expect(typeof cache.warm).toBe('function');
  });

  it('builds the entry once when the process has none', async () => {
    const real = cache.warm;
    let calls = 0;
    cache.warm = async () => { calls += 1; cache.out = '{"grids":[]}'; cache.at = Date.now(); };
    try {
      expect(await _scoreboardBootWarm({})).toBe('built');
      expect(await _scoreboardBootWarm({})).toBe('warm');   // an entry exists: no second build
      expect(calls).toBe(1);
    } finally { cache.warm = real; }
  });

  it('DCHUB_SCOREBOARD_BOOT_WARM=0 does nothing', async () => {
    const real = cache.warm;
    let calls = 0;
    cache.warm = async () => { calls += 1; };
    try {
      expect(await _scoreboardBootWarm({ DCHUB_SCOREBOARD_BOOT_WARM: '0' })).toBe('off');
      expect(calls).toBe(0);
    } finally { cache.warm = real; }
  });

  it('a build that leaves no entry says failed (the first call then builds, as before)', async () => {
    const real = cache.warm;
    cache.warm = async () => {};
    try { expect(await _scoreboardBootWarm({})).toBe('failed'); } finally { cache.warm = real; }
  });
});
