// The 2026-12-04 look on the pages this server renders: Outfit, white buttons, the
// drawn wordmark; and the square images are the violet bolt, not the old dark circle.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { renderConnectPage, WORDMARK_SVG, CONNECT_CSP } from '../lib/mcp-connect-page.mjs';
import { renderPartnerPage, PARTNER_CSP } from '../lib/partner-intake-page.mjs';
import { renderDirectoriesPage, loadDirectories, DIRECTORIES_CSP } from '../lib/directories-page.mjs';
import { renderBuildersPage, BUILDERS_CSP } from '../lib/builders-page.mjs';

const pages = {
  connect: renderConnectPage({}),
  partner: renderPartnerPage(),
  directories: renderDirectoriesPage(loadDirectories(), {}),
  builders: renderBuildersPage({}),
};

// Reads the pixels of an 8-bit RGB, non-interlaced PNG.
function rgb(path) {
  const b = readFileSync(new URL(path, import.meta.url));
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  expect([b[24], b[25], b[28]]).toEqual([8, 2, 0]);
  const idat = [];
  for (let o = 8; o < b.length;) {
    const n = b.readUInt32BE(o);
    if (b.toString('ascii', o + 4, o + 8) === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + n));
    o += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(idat)), st = w * 3, out = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const a = x >= 3 ? out[y * st + x - 3] : 0, u = y ? out[(y - 1) * st + x] : 0;
      const c = x >= 3 && y ? out[(y - 1) * st + x - 3] : 0, p = a + u - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
      const add = [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f];
      out[y * st + x] = raw[y * (st + 1) + 1 + x] + add;
    }
  }
  return { w, h, at: (x, y) => [...out.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)] };
}

describe('brand look on server-rendered pages', () => {
  it.each(Object.entries(pages))('%s uses Outfit and none of the retired look', (_n, html) => {
    expect(html).toContain('family=Outfit:');
    expect(html).toContain("'Outfit',system-ui,sans-serif");
    expect(html).not.toMatch(/Instrument|['"]Inter['"]|#6366f1|#a855f7|#1a1a2e/i);
  });
  it.each([['connect', CONNECT_CSP()], ['partner', PARTNER_CSP()], ['directories', DIRECTORIES_CSP], ['builders', BUILDERS_CSP]])(
    '%s may load the font from dchub.cloud/cf-fonts, where Cloudflare moves it', (_n, csp) => {
      expect(csp.match(/font-src ([^;]*)/)[1].split(' ')).toContain("'self'");
    });
  it('the sign-in page, which has no shared nav, carries the wordmark', () => {
    expect(pages.connect).toContain(WORDMARK_SVG);
    expect(WORDMARK_SVG).toContain('viewBox="0 0 345 75"');
    expect(WORDMARK_SVG).toContain('fill="#8b5cf6"');
  });
});

describe('square marks', () => {
  it.each([['../dchub-logo.png', 400], ['../integrations/dify-plugin/_assets/icon.png', 512]])('%s is the violet bolt on #0a0a0f', (path, size) => {
    const img = rgb(path);
    expect([img.w, img.h]).toEqual([size, size]);
    expect(img.at(0, 0)).toEqual([10, 10, 15]);
    expect(img.at(size >> 1, size >> 1)).toEqual([139, 92, 246]);
  });
});

describe('spreadsheet panes and README', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  it.each(['excel/taskpane.html', 'google-sheets/Sidebar.html'])('%s: Outfit, the wordmark, none of the retired look', (f) => {
    const html = read(`integrations/spreadsheets/${f}`);
    expect(html).toContain('font-family: "Outfit", system-ui, sans-serif');
    expect(html).toContain('viewBox="0 0 345 75"');
    expect(html).not.toMatch(/Instrument|#4f8cff|#36d1b5|#0b0f17/i);
  });
  it('the Excel pane loads its font from its own folder: its CSP allows no other host', () => {
    const urls = [...read('integrations/spreadsheets/excel/taskpane.html').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
    expect(urls).toEqual(['outfit-regular.woff2', 'outfit-medium.woff2']);
    for (const u of urls) {
      expect(readFileSync(new URL(`../integrations/spreadsheets/excel/${u}`, import.meta.url)).toString('latin1', 0, 4)).toBe('wOF2');
    }
  });
  it('the README opens with the square logo, which reads on a light and a dark theme', () => {
    // GitLab drops <picture>, so a light/dark pair would leave dark letters on its dark theme.
    expect(read('README.md').split('# DC Hub')[0]).toContain('src="https://dchub.cloud/icons/bolt-on-dark.svg"');
  });
});
