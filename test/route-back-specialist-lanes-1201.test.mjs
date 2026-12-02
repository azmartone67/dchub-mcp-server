// execute_plan route_back, specialist lanes (owner 2026-12-01): seven question-side rules that route an ask for
// data DC Hub does not hold to the link-out rows of the Works with registry (historical grid and queue data,
// energy assets near a point, European grid connection, European cadastre and zoning, US address zoning and
// permits, site hazard depth, dark fiber and broadband).
//
// What fails here:
//   - a lane whose sample question no longer yields its need id, or a plain DCPI / market / power question
//     that starts yielding one;
//   - a registry row for a lane whose wording breaks the route-back rules (the entry would be dropped
//     silently, so every lane is built end to end against the twin fixture and checked present);
//   - a US address lane firing for a European place;
//   - the cap on entries moving;
//   - an organisation name typed in lib/route-back.mjs or the server.mjs route_back wiring;
//   - a next step that names an organisation route_back already named for the same lane.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NEED_RULES, classifyNeeds, buildRouteBack, parseRegistry, violatesRouteBackRules,
  ROUTE_BACK_MAX_ENTRIES, HINT_NEED_IDS, routeBackNamesNeed,
} from '../lib/route-back.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const TWIN = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'works-with-twin-1201.json'), 'utf8'));
const REG = parseRegistry(TWIN);
const nameOf = (id) => TWIN.partners.find((p) => p.id === id).name;

// One sample question per lane, and the registry row that lane is expected to name.
const LANES = {
  historical_grid_queue_data: { q: 'PJM demand history for the last 30 days', owner: 'grid-status' },
  energy_infrastructure_near_point: { q: 'which power plants and transmission lines are near 39.04, -77.48?', owner: 'govbot-energy' },
  europe_grid_connection_power: { q: 'how long is a grid connection for a data center in the Netherlands?', owner: 'enfy-nl' },
  europe_cadastral_zoning: { q: 'cadastral parcel and zoning rules for a site outside Lyon, France', owner: 'parcellaire' },
  us_address_zoning_permits: { q: 'zoning and permitting at 21715 Filigree Ct, Ashburn', owner: 'buildability' },
  site_hazard_depth: { q: 'is the site in a flood zone, and what is the wildfire exposure?', owner: 'floodmap-undtec' },
  dark_fiber_broadband: { q: 'dark fiber routes and broadband availability near Abilene', owner: 'fcc-broadband' },
};

const PLAIN = [
  'What is the DCPI verdict for Dallas?',
  'rank markets for a 200 MW AI campus',
  'evaluate 100 MW power headroom for a GPU training cluster in PJM',
  'how soon can a 100 MW load get power in ERCOT',
  'interconnection queue and energy prices in MISO for a 200 MW campus',
  'find 100 MW of buildable capacity near Ashburn',
  'compare Dallas vs Phoenix for a 100 MW AI campus',
  'data center power availability in Frankfurt',
  'gas economics for on-site generation in Texas',
  'how has data center demand in Dallas grown over the last three years?',
  'permit 100 MW in a way that keeps the schedule',
];

describe('the fixture is the shipped twin for the new lanes', () => {
  it('control: every lane has a label and at least one tagged row', () => {
    expect(REG).not.toBeNull();
    for (const id of Object.keys(LANES)) {
      expect(REG.labels.get(id), id).toBeTruthy();
      expect(TWIN.partners.some((p) => p.needs.includes(id)), id).toBe(true);
    }
  });
  it('every lane is a rule in NEED_RULES, after the five original ones, and the cap is unchanged', () => {
    const ids = NEED_RULES.map((r) => r.id);
    expect(ids.slice(0, 5)).toEqual(['brokerage_deal_execution', 'colocation_procurement', 'lease_comps_research', 'research_reports', 'news_editorial']);
    for (const id of Object.keys(LANES)) expect(ids, id).toContain(id);
    expect(ROUTE_BACK_MAX_ENTRIES).toBe(3);
  });
});

describe('question side', () => {
  for (const [id, { q }] of Object.entries(LANES)) {
    it(`"${q}" yields ${id}`, () => { expect(classifyNeeds(q)).toContain(id); });
  }
  for (const q of PLAIN) {
    it(`a plain ask yields no need: "${q}"`, () => { expect(classifyNeeds(q)).toEqual([]); });
  }
  it('the zoning question at an Ashburn address yields the US address lane and no other', () => {
    expect(classifyNeeds('zoning and permitting at 21715 Filigree Ct, Ashburn')).toEqual(['us_address_zoning_permits']);
  });
  it('PJM demand history yields the historical lane and no other', () => {
    expect(classifyNeeds('PJM demand history for the last 30 days')).toEqual(['historical_grid_queue_data']);
  });
  it('a European address with zoning goes to the European lane, never the US address lane', () => {
    const ids = classifyNeeds('zoning and permits at 12 Rue de la Paix, Paris, France');
    expect(ids).toContain('europe_cadastral_zoning');
    expect(ids).not.toContain('us_address_zoning_permits');
  });
  it('zoning with no address and no European place yields no zoning lane', () => {
    expect(classifyNeeds('how strict is data center zoning in Loudoun County?')).toEqual([]);
  });
  it('a gas pipeline question with no point, and a data center supply pipeline, do not trip the near-point lane', () => {
    expect(classifyNeeds('how big is the data center supply pipeline in Dallas?')).toEqual([]);
    expect(classifyNeeds('gas pipelines in Texas')).toEqual([]);
  });
  it('a question touching many lanes still yields at most three route_back entries', () => {
    const q = 'PJM load history for the last 30 days, power plants near the site, flood zone, dark fiber, zoning at 21715 Filigree Ct, Ashburn';
    expect(classifyNeeds(q).length).toBeGreaterThan(3);
    const rb = buildRouteBack(q, REG);
    expect(rb.entries.length).toBe(ROUTE_BACK_MAX_ENTRIES);
  });
});

describe('end to end against the twin fixture', () => {
  for (const [id, { q, owner }] of Object.entries(LANES)) {
    it(`${id}: the entry survives the wording rules and names its registry row`, () => {
      const rb = buildRouteBack(q, REG);
      expect(rb, id).not.toBeNull();
      expect(rb.need_ids).toContain(id);
      const entry = rb.entries[rb.need_ids.indexOf(id)];
      expect(entry.need).toBe(REG.labels.get(id));
      expect(entry.owned_by).toContain(nameOf(owner));
      expect(violatesRouteBackRules(rb.sentence)).toBe(false);
    });
  }
  it('every specialist row on its own survives the wording rules (no row is dropped silently)', () => {
    for (const p of TWIN.partners) {
      for (const id of p.needs.filter((n) => n in LANES)) {
        const solo = parseRegistry({ needs: TWIN.needs, partners: [p] });
        const rb = buildRouteBack(LANES[id].q, solo);
        expect(rb && rb.need_ids.includes(id), `${p.id} on ${id}`).toBe(true);
      }
    }
  });
  it('the Ashburn zoning question names Buildability once, beside MapLedger, and never an unapproved row', () => {
    const rb = buildRouteBack('zoning and permitting at 21715 Filigree Ct, Ashburn', REG);
    expect(rb.need_ids).toEqual(['us_address_zoning_permits']);
    const all = JSON.stringify(rb);
    expect(rb.entries[0].owned_by.filter((n) => n === 'Buildability')).toHaveLength(1);
    expect(rb.entries[0].owned_by).toEqual(['Buildability', 'MapLedger']);
    expect(rb.sentence.split('use Buildability').length - 1).toBe(1);
    expect(all).not.toMatch(/\bL3R\b/i);
    expect(TWIN.partners.map((p) => p.name).join(' ')).not.toMatch(/\bL3R\b/i);
  });
  it('a plain DCPI ask carries no route_back', () => {
    expect(buildRouteBack('What is the DCPI verdict for Dallas?', REG)).toBeNull();
  });
  it('the guard can fail: a row whose route carries a digit is dropped', () => {
    const bad = JSON.parse(JSON.stringify(TWIN));
    for (const p of bad.partners) if (p.needs.includes('historical_grid_queue_data')) p.route_back += ' Covers seven ISOs since 2018.';
    expect(buildRouteBack('PJM demand history for the last 30 days', parseRegistry(bad))).toBeNull();
  });
});

describe('one mention per organisation', () => {
  it('each next-step key maps to a lane rule', () => {
    const ids = NEED_RULES.map((r) => r.id);
    for (const v of Object.values(HINT_NEED_IDS)) expect(ids).toContain(v);
  });
  it('routeBackNamesNeed is true only when the lane was named AND the next step\'s organisation is among its owners', () => {
    const rb = buildRouteBack('is the site in a flood zone?', REG);
    const hazardRow = { name: nameOf('daedalmap-wildfires') };
    expect(routeBackNamesNeed(rb, HINT_NEED_IDS.wildfire_next_step, hazardRow)).toBe(true);
    expect(routeBackNamesNeed(rb, HINT_NEED_IDS.parcel_next_step, { name: nameOf('parcel-gps') })).toBe(false);
    expect(routeBackNamesNeed(rb, HINT_NEED_IDS.wildfire_next_step, { name: 'Someone Not Listed' })).toBe(false);
    expect(routeBackNamesNeed(rb, HINT_NEED_IDS.wildfire_next_step, null)).toBe(false);
    expect(routeBackNamesNeed(null, HINT_NEED_IDS.wildfire_next_step, hazardRow)).toBe(false);
    // owners are capped: with three extra hazard rows sorting first (the owner cap), the lane is named without that organisation
    const crowded = JSON.parse(JSON.stringify(TWIN));
    const base = crowded.partners.find((p) => p.id === 'usgs-water');
    crowded.partners.push({ ...base, id: 'aaa', name: 'Aardvark Hazards' }, { ...base, id: 'aab', name: 'Abacus Hazards' },
      { ...base, id: 'aac', name: 'Acme Hazards' });
    const rb2 = buildRouteBack('is the site in a flood zone?', parseRegistry(crowded));
    expect(rb2.entries[0].owned_by).not.toContain(hazardRow.name);
    expect(routeBackNamesNeed(rb2, HINT_NEED_IDS.wildfire_next_step, hazardRow)).toBe(false);
  });
  it('the next-step names the server compares are the Works with names of the tagged rows', async () => {
    const [{ PARCEL_GPS_NAME }, { DAEDALMAP_NAME }, { MAPLEDGER_NAME }] = await Promise.all([
      import('../lib/parcel-gps-hint.mjs'), import('../lib/daedalmap-wildfire-hint.mjs'), import('../lib/mapledger-hint.mjs')]);
    const tagged = (need) => TWIN.partners.filter((p) => p.needs.includes(need)).map((p) => p.name);
    expect(tagged(HINT_NEED_IDS.parcel_next_step)).toContain(PARCEL_GPS_NAME);
    expect(tagged(HINT_NEED_IDS.wildfire_next_step)).toContain(DAEDALMAP_NAME);
    expect(tagged(HINT_NEED_IDS.parcel_zoning_next_step)).toContain(MAPLEDGER_NAME);
  });
  it('server.mjs drops each next step when route_back named its lane', () => {
    const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
    expect(src).toMatch(/_pgps && routeBackNamesNeed\(_rb, HINT_NEED_IDS\.parcel_next_step, _pgps\.field\)\) _pgps = null/);
    expect(src).toMatch(/_dmw && routeBackNamesNeed\(_rb, HINT_NEED_IDS\.wildfire_next_step, _dmw\.field\)\) _dmw = null/);
    expect(src).toMatch(/_mlg && routeBackNamesNeed\(_rb, HINT_NEED_IDS\.parcel_zoning_next_step, _mlg\.field\)\) _mlg = null/);
    // the drop sits after the three next steps are computed and before the response is assembled
    const at = src.indexOf('HINT_NEED_IDS.parcel_zoning_next_step, _mlg.field)) _mlg = null');
    expect(at).toBeGreaterThan(src.indexOf('_mlg = _mapledgerHint('));
    expect(at).toBeLessThan(src.indexOf("' NEXT STEP — ' + _mlg.sentence"));
  });
});

describe('source scan: no organisation name from the new rows typed in code', () => {
  const esc = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = TWIN.partners.flatMap((p) => [p.name, p.id, p.name.replace(/\s*\(.*\)/, ''), ...(p.name.match(/\(([^)]+)\)/) || []).slice(1)])
    .filter((n) => n.length >= 3);
  const mod = fs.readFileSync(path.join(ROOT, 'lib', 'route-back.mjs'), 'utf8');
  const wiring = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8').split('\n')
    .filter((l) => /route_back|routeBack|RouteBack|_rb\b|ROUTE_BACK|HINT_NEED_IDS/.test(l)).join('\n');
  const hit = (n, text) => new RegExp(`\\b${esc(n)}\\b`, 'i').test(text);

  it('control: the scan covers the new rows and sees the module and the wiring', () => {
    for (const n of ['Grid Status', 'Buildability', 'Parcellaire', 'Zornade', 'TRAVERSE']) expect(names).toContain(n);
    expect(mod.length).toBeGreaterThan(3000);
    expect(wiring).toMatch(/HINT_NEED_IDS\.parcel_next_step/);
  });
  it('lib/route-back.mjs and the wiring name no organisation from the twin', () => {
    expect(names.filter((n) => hit(n, mod) || hit(n, wiring))).toEqual([]);
  });
  it('the scan can fail: a planted name is found', () => {
    expect(names.filter((n) => hit(n, mod + '\n// ask Buildability'))).toContain('Buildability');
  });
});
