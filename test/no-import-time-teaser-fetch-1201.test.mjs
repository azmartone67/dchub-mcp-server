// no-import-time-teaser-fetch-1201 — a test import of server.mjs starts no backend fetch.
//
// MEASURED 2026-12-01 on the GitLab runner: server.mjs armed setTimeout(_refreshDcpiTeaser, 8000)
// at module scope even under vitest, so any hard-gate file that imported it and ran past 8 s
// fetched /api/v1/dcpi/leaderboard from the live backend (no-network gate failed on
// verdict-reasons-trim and ttp-band-marker-consistent-1122). The refresh belongs to a serving
// process only, like the port bind.
import { it, expect, vi, afterEach } from 'vitest';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('an hour of timers after a vitest import of server.mjs fetches nothing', async () => {
  const fetchSpy = vi.fn(async () => { throw new Error('no network in this test'); });
  vi.stubGlobal('fetch', fetchSpy);
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
  await import('../server.mjs?teaser1201=' + Math.random());
  const before = fetchSpy.mock.calls.length;
  await vi.advanceTimersByTimeAsync(61 * 60 * 1000);
  const urls = fetchSpy.mock.calls.slice(before).map((c) => String(c[0]));
  expect(urls.filter((u) => u.includes('/dcpi/leaderboard'))).toEqual([]);
}, 60_000);
