// grok-eu-geocode-1209.test.mjs — Grok 2026-12-09: a market outside the US was geocoded by its country CODE.
// "Which internet exchanges are in Frankfurt?" geocoded "Frankfurt, DE" to Frankfort, Delaware and answered that
// PeeringDB lists no exchange within 56 km; "Amsterdam, NL" came back labelled "Amsterdam" (no country), failed the
// label-names-the-state check, and the peering step was skipped. Pure functions, no network.
import { describe, it, expect } from 'vitest';
import { _planQuery, _execGeocodePlan, _planCountryName, _labelNamesCity } from '../server.mjs';

const geoSteps = (t) => _planQuery(t, {}).recommended_sequence.filter((s) => s.geocode);

describe('a market outside the US is geocoded by city and country name', () => {
  it('Frankfurt and Amsterdam name their country, never the bare code', () => {
    const f = geoSteps('Which internet exchanges are in Frankfurt?');
    const a = geoSteps('Which internet exchanges are in Amsterdam?');
    expect(f.length).toBeGreaterThan(0);
    expect(a.length).toBeGreaterThan(0);
    for (const s of f) { expect(s.geocode).toBe('Frankfurt, Germany'); expect(s.geocode_city).toBe('Frankfurt'); }
    for (const s of a) { expect(s.geocode).toBe('Amsterdam, Netherlands'); expect(s.geocode_city).toBe('Amsterdam'); }
  });

  it('a US market keeps "<name>, <state>" and no city check', () => {
    const d = geoSteps('Which internet exchanges are in Abilene?');
    for (const s of d) { expect(s.geocode).toMatch(/, TX$/); expect(s.geocode_city).toBeUndefined(); }
  });

  it('the geocoder\'s labels for these (no country) are accepted by city; Delaware is not', async () => {
    const run = async (label, lat, lng) => {
      const s = [{ tool: 'get_peering_intel', args_hint: { lat: '<site lat>', lon: '<site lon>' },
        geocode: 'Frankfurt, Germany', geocode_basis: 'market', geocode_city: 'Frankfurt' }];
      const r = await _execGeocodePlan(s, async () => ({ lat, lng, label }));
      return { r: r[0], hint: s[0].args_hint };
    };
    const ok = await run('Frankfurt am Main, Hessen', 50.11088, 8.68243);
    expect(ok.r.resolved).toBeUndefined();
    expect(ok.hint).toEqual({ lat: 50.11088, lon: 8.68243 });
    const bad = await run('Frankfort, Delaware', 38.51734, -75.23491);
    expect(bad.r.resolved).toBe(false);
    expect(bad.r.note).toMatch(/is not in Frankfurt/);
    expect(bad.hint.lat).toBe('<site lat>');
    expect((await run('', 50.1, 8.6)).r.resolved).toBe(false);
  });

  it('helpers: country names, whole-word accent-folded city match', () => {
    expect(_planCountryName('DE')).toBe('Germany');
    expect(_planCountryName('NL')).toBe('Netherlands');
    expect(_planCountryName('xx1')).toBe(null);
    // the index gives some markets a province, not a country: Johannesburg GP is Gauteng, not Guadeloupe
    expect(_planCountryName('GP')).toBe('South Africa');
    expect(_planCountryName('ON')).toBe('Canada');
    expect(_planCountryName('WA')).toBe('Australia');
    expect(_planCountryName('HK')).toBe('Hong Kong');
    expect(_labelNamesCity('Amsterdam', 'Amsterdam')).toBe(true);
    expect(_labelNamesCity('Zürich, ZH', 'Zurich')).toBe(true);
    expect(_labelNamesCity('Sao Paulo', 'São Paulo')).toBe(true);
    expect(_labelNamesCity('Frankfort, Delaware', 'Frankfurt')).toBe(false);
    expect(_labelNamesCity('Amsterdamse Bos', 'Amsterdam')).toBe(false);
  });
});
