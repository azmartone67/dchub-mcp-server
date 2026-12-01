// 2026-12-01: /health names the commit the process runs.
//
// mcp deploys moved to GitLab, which uploads with `railway up`. A CLI upload
// gets no RAILWAY_GIT_COMMIT_SHA and Railway's deployment record names no
// commit, so the deploy job's stale-commit guard (ci-config mcp.yml,
// GUARD_COMMIT_URL = this service's /health) had nothing to compare and
// refused every deploy after the first. The deploy job now rewrites the
// Dockerfile's `ARG SOURCE_COMMIT=""` line to the commit; the image carries it
// as ENV SOURCE_COMMIT and /health reports it as `commit`.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';

const SHA = '0123456789abcdef0123456789abcdef01234567';

describe('Dockerfile carries the line the deploy job stamps', () => {
  const df = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  it('has exactly one `ARG SOURCE_COMMIT=""` line (the deploy job sed-matches it whole)', () => {
    expect(df.match(/^ARG SOURCE_COMMIT=""$/gm)).toHaveLength(1);
  });
  it('turns the ARG into the runtime ENV the server reads', () => {
    expect(df).toMatch(/^ENV SOURCE_COMMIT=\$SOURCE_COMMIT$/m);
    expect(df.indexOf('ENV SOURCE_COMMIT')).toBeGreaterThan(df.indexOf('ARG SOURCE_COMMIT'));
  });
});

describe('/health reports SOURCE_COMMIT', () => {
  let H, fence;
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ env: { SOURCE_COMMIT: SHA } });
  }, 240_000);
  afterAll(async () => {
    if (H) await H.stop();
    if (fence) fence.restore();
  });

  it('commit is the stamped SHA', async () => {
    const h = await (await H.get('/health')).json();
    expect(h.commit).toBe(SHA);
  }, 60_000);

  it('commit is null, not missing, when nothing was stamped', async () => {
    const prev = process.env.SOURCE_COMMIT;
    const prevR = process.env.RAILWAY_GIT_COMMIT_SHA;
    delete process.env.SOURCE_COMMIT;
    delete process.env.RAILWAY_GIT_COMMIT_SHA;
    try {
      const h = await (await H.get('/health')).json();
      expect(h).toHaveProperty('commit', null);
    } finally {
      process.env.SOURCE_COMMIT = prev;
      if (prevR !== undefined) process.env.RAILWAY_GIT_COMMIT_SHA = prevR;
    }
  }, 60_000);
});
