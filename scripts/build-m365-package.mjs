#!/usr/bin/env node
// Builds the Microsoft 365 app package (integrations/m365/appPackage) as the flat zip Partner Center takes.
//   node scripts/build-m365-package.mjs --out <dir> [--previous <older.zip>]
// With --previous it writes manifest-diff.txt and prints which tools were added, removed or reworded. An app ID or
// tool-name difference exits 1: Microsoft ties the listing to the app ID and reviewed a fixed tool set (ticket 5864963).
// It only writes files. Nothing is uploaded or submitted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../integrations/m365/appPackage');
const out = arg('--out');
if (!out) { console.error('usage: build-m365-package.mjs --out <dir> [--previous <older.zip>]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(PKG, 'manifest.json'), 'utf8'));
const zip = path.resolve(out, `dchub-federated-connector-appPackage-${manifest.version}.zip`);
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-X', '-q', zip, 'manifest.json', 'mcptools.json', manifest.icons.color, manifest.icons.outline], { cwd: PKG });
console.log(`${zip}\n  id ${manifest.id}  version ${manifest.version}`);

const prev = arg('--previous');
if (prev) {
  const read = (f) => execFileSync('unzip', ['-p', prev, f], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const before = JSON.parse(read('manifest.json'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'm365-'));
  const a = path.join(tmp, `manifest-${before.version}.json`), b = path.join(tmp, `manifest-${manifest.version}.json`);
  // Break the one-line description at its own line breaks so the diff shows which sentence changed.
  const text = (m) => JSON.stringify(m, null, 2).replace(/\\n/g, '\n      ') + '\n';
  fs.writeFileSync(a, text(before));
  fs.writeFileSync(b, text(manifest));
  const d = spawnSync('diff', ['-u', path.basename(a), path.basename(b)], { cwd: tmp, encoding: 'utf8' });
  fs.writeFileSync(path.join(out, 'manifest-diff.txt'), d.stdout);
  fs.rmSync(tmp, { recursive: true, force: true });
  const toolFile = before.agentConnectors?.[0]?.toolSource?.remoteMcpServer?.mcpToolDescription?.file || 'mcptools.json';
  const byName = (j) => new Map((j.tools || j).map((t) => [t.name, JSON.stringify(t)]));
  const P = byName(JSON.parse(read(toolFile))), N = byName(JSON.parse(fs.readFileSync(path.join(PKG, 'mcptools.json'), 'utf8')));
  const added = [...N.keys()].filter((n) => !P.has(n)), removed = [...P.keys()].filter((n) => !N.has(n));
  const reworded = [...N.keys()].filter((n) => P.has(n) && P.get(n) !== N.get(n));
  console.log(`  against ${before.version} (id ${before.id})\n  tools added: ${added.join(', ') || 'none'}\n  tools removed: ${removed.join(', ') || 'none'}\n  same name, different text or schema: ${reworded.join(', ') || 'none'}`);
  if (before.id !== manifest.id) console.log('  APP ID DIFFERS from the previous package');
  if (before.id !== manifest.id || added.length || removed.length) process.exit(1);
}
