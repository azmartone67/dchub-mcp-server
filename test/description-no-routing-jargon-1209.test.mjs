// Grok 2026-12-09 item E (Gemini 11-21 ask): tool descriptions carry no internal routing jargon.
// "handoff" and "wave" are our words for plan plumbing, not something a model or a person routes on.
// "Heat Wave" is a FEMA NRI hazard name and stays.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const JARGON = /\bhand-?offs?\b|(?<!heat )(?<!\{)\bwaves?\b/i; // {waves, ...} is an output field name
const read = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));

// Top-level tool descriptions only. Parameter docs may name output fields (execution_waves is a
// published field of plan_query's result and keeps its name).
function descriptions(node, out = []) {
  const tools = Array.isArray(node) ? node : (node && (node.tools || Object.values(node))) || [];
  for (const t of tools) {
    if (t && typeof t === 'object') {
      if (typeof t.description === 'string') out.push(t.description);
      if (typeof t.text === 'string') out.push(t.text);
    }
  }
  return out;
}

describe('no routing jargon in tool descriptions', () => {
  for (const f of ['toolspec.json', 'mcp-server.json', 'lib/wire-descriptions.json',
                   'integrations/packs/power.json', 'integrations/packs/siting.json', 'integrations/packs/grid.json']) {
    it(f, () => {
      const bad = descriptions(read(f)).filter((d) => JARGON.test(d)).map((d) => d.match(JARGON)[0] + ': ' + d.slice(0, 80));
      expect(bad).toEqual([]);
    });
  }
  it('find_sites says "suggested next calls"', () => {
    const t = read('toolspec.json');
    const fs = (Array.isArray(t) ? t : t.tools || []).find((x) => x && x.name === 'find_sites');
    expect(fs && fs.description).toMatch(/suggested next calls\./);
  });
});
