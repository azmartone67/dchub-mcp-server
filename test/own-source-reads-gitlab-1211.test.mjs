// Nothing we run or publish may depend on the azmartone67 GitHub account (2026-12-11):
// the repo lives on GitLab, the GitHub copy is frozen and the account may close.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROJECT_API_URL, readProjectDescription, readReadme } from '../scripts/ecosystem-sync.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
afterEach(() => vi.unstubAllGlobals());

describe('our own source is read from GitLab', () => {
  it('ecosystem-sync reads the README and the project description without calling GitHub', async () => {
    const urls = [];
    vi.stubGlobal('fetch', async (u) => {
      urls.push(String(u));
      if (new URL(u).hostname !== 'gitlab.com') throw new Error('GitHub is gone');
      const body = String(u) === PROJECT_API_URL ? JSON.stringify({ description: 'DC Hub, 12 tools' }) : 'DC Hub has 34 tools';
      return new Response(body, { status: 200 });
    });
    const readme = await readReadme();
    const desc = await readProjectDescription();
    expect(readme).toMatchObject({ read: true, toolClaims: [34] });
    expect(desc).toMatchObject({ read: true, toolClaims: [12] });
    expect(urls).toHaveLength(2);
  });

  it('an unreadable description is reported, not read as empty', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 200 }));
    expect((await readProjectDescription()).read).toBe(false);
  });

  it('the Railway config never reconnects the service to a GitHub repo', () => {
    const code = read('.railway/railway.ts').split('\n').filter((l) => !l.trimStart().startsWith('//')).join('\n');
    expect(code).toMatch(/service\("dchub-mcp-server"/);
    expect(code).not.toMatch(/github\(|azmartone67/);
  });

  it('the metadata directories read names the GitLab repo', () => {
    for (const f of ['server.json', 'package.json', 'npm-launcher/package.json', 'smithery.yaml', 'dxt/manifest.json',
      'canonical/listing.json', 'sdk/python/pyproject.toml', 'README.md']) {
      expect(read(f), f).not.toMatch(/github(usercontent)?\.com\/azmartone67\b/);
    }
  });
});
