// cross-domain-country-lead-1209.test.mjs — Grok 2026-12-09 item 8.
// A country-wide power ask ("What is the power situation for data centers across Germany?") ran the cross-domain
// composer with no US place, so intent_answer.headline led "The place asked." and geography read "the place asked".
// The non-US geography_scope names the country; with nothing named the lead is dropped, never a placeholder.
// Fixture: the real keyless executed[] of that plan (local server against the production backend, 2026-12-09).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';

const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/germany-power-plan-1209.json', import.meta.url), 'utf8'));
const fullByEntry = new Map(FX.executed.map((e) => [e, e.result]));
const run = (extra = {}) => buildCrossDomainAnswer({ intent: FX.intent, intent_class: FX.intent_class, requested_mw: null,
  deadline_months: null, place: null, ...extra }, FX.executed, fullByEntry);

describe('cross-domain answer: a country ask names the country, never a placeholder', () => {
  it('leads with Germany from geography_scope', () => {
    const ia = run({ geography_scope: FX.geography_scope });
    expect(ia).toBeTruthy();
    expect(ia.headline).not.toMatch(/place asked/i);
    expect(ia.geography).toBe('Germany');
    expect(ia.headline.startsWith('Germany.')).toBe(true);
  });
  it('with no place and no scope, drops the lead instead of printing a placeholder', () => {
    const ia = run({ geography_scope: null });
    expect(ia).toBeTruthy();
    expect(ia.headline).not.toMatch(/place asked/i);
    expect(String(ia.geography || '')).not.toMatch(/place asked/i);
  });
});
