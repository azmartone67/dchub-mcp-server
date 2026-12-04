// pipeline-metro.mjs: a project question that names a market by several cities, or by the area around them (2026-12-04).
//
// WHY. "Pipeline projects in Silicon Valley" and "... in the Bay Area" held the pipeline read to no place and led with all
// 618 projects worldwide, Norway first: neither name is in the DCPI index. "Dallas-Fort Worth", "Minneapolis-St. Paul",
// "Seattle-Tacoma" and "Greenville-Spartanburg" read their first city alone, so the second city's projects were not counted.
//
// WHAT. One table of those names. get_pipeline gets the whole market's slug (dchub-backend util/pipeline_scope.py
// _METRO_GROUPS holds the cities each one covers); every other step keeps the one market it read before. A question that
// names any other place keeps its plan. Pure; nothing here throws. Kill switch DCHUB_PIPELINE_METRO=0.
import { normPlace } from './dcpi-market-norm.mjs';
import { matchDcpiMarket, usStateCode, PIPELINE_METRO_NAMES } from './dcpi-market-match.mjs';

// [slug, state, the market the other steps read (null: none), the spellings, folded by normPlace]
const METROS = [
  ['dallas-fort-worth', 'TX', 'dallas', 'dallas f(?:or)?t worth(?: metroplex)?|dfw'],
  ['silicon-valley', 'CA', 'silicon-valley', 'silicon valley'],
  ['bay-area', 'CA', null, '(?:san francisco |sf )?bay area'],
  ['minneapolis-st-paul', 'MN', 'minneapolis', 'minneapolis (?:and )?(?:st|saint) paul|twin cities'],
  ['raleigh-durham', 'NC', 'raleigh', 'raleigh durham|research triangle'],
  ['seattle-tacoma', 'WA', 'seattle', 'seattle tacoma'],
  ['tampa-st-petersburg', 'FL', 'tampa', 'tampa (?:and )?(?:st|saint) petersburg|tampa bay'],
  ['greenville-spartanburg', 'SC', 'greenville', 'greenville spartanburg'],
].map(([slug, state, intel, re]) => ({ slug, name: PIPELINE_METRO_NAMES[slug], state, intel, re: new RegExp(`(?<![a-z0-9])(?:${re})(?![a-z0-9])`, 'g') }));

function otherState(t, own) {
  const w = t.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < w.length; i += 1) for (const s of [w[i], `${w[i]} ${w[i + 1] || ''}`.trim()]) {
    const c = s.length > 2 ? usStateCode(s) : null;
    if (c && c !== own) return true;
  }
  return false;
}

/** { slug, name, state, intel } when the question names exactly one such market and no other place, else null. */
export function pipelineMetro(text, env = process.env) {
  try {
    if (/^(0|false|no|off)$/i.test(String((env && env.DCHUB_PIPELINE_METRO) || '').trim())) return null;
    const t = normPlace(text);
    const hits = METROS.filter((m) => t.search(m.re) !== -1);
    if (hits.length !== 1) return null;
    const m = hits[0];
    const rest = t.replace(m.re, ' ');
    if (matchDcpiMarket(rest) || otherState(rest, m.state) || /\bnorthern virginia\b/.test(rest)) return null;
    return { slug: m.slug, name: m.name, state: m.state, intel: m.intel };
  } catch (_e) { return null; }
}
