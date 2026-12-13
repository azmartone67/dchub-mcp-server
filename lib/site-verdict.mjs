// ── site verdict vs market verdict (Grok 2026-10-18, P1-10) ────────────────
// Keyless analyze_site Phoenix said "verdict BUILD" while the market's DCPI read CAUTION 41.9. Both are
// true and they are different things: the teaser's verdict is a band of the SITE score (power, fiber,
// gas at that point); the DCPI verdict is the MARKET's. A bare "verdict" invites reading one as the
// other, so the site band is labelled as what it is and, where the call named a market, the market
// verdict (the DCPI row the location lookup already read) is printed beside it with its date.

export const SITE_VERDICT_LABEL = 'site infrastructure verdict';
const BANDS = new Set(['BUILD', 'CAUTION', 'AVOID']);
const day = (v) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || '')); return m ? m[1] : null; };
const slugOk = (s) => typeof s === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);

// A compact market block from a DCPI row (/api/v1/dcpi/scores/<slug>); null unless it carries a band.
export function marketVerdictFromRow(row, slug) {
  if (!row || typeof row !== 'object' || row.error) return null;
  const verdict = String(row.verdict || '').toUpperCase();
  if (!BANDS.has(verdict)) return null;
  const score = Number(row.composite_score);
  const s = slugOk(row.market_slug) ? row.market_slug : (slugOk(slug) ? slug : null);
  return {
    market: typeof row.market_name === 'string' && row.market_name ? row.market_name : null,
    slug: s,
    verdict,
    composite_score: Number.isFinite(score) ? Math.round(score * 10) / 10 : null,
    as_of: day(row.computed_at) || day(row.as_of),
  };
}

// Grok QA 2026-10-23: /api/site-score now carries the nearest DCPI market's verdict and time to power for
// every point (dchub-backend util/site_market_verdict.py), so a coordinate call gets the market verdict too,
// not only a call that named a market. The months are a paid figure; the band is free (the keyless market
// page shows it), so only the band travels here.
const TTP_BANDS = new Set(['under_24_months', '24_to_48_months', 'over_48_months']);
// QA 2026-11-24 (Charlotte): the keyless wall said "AVOID ... time to power under 24 months" with no reason. The
// backend's market block carries verdict_reason for an AVOID market (dchub-backend util/site_market_verdict.py
// avoid_verdict_reason: the /dcpi banner's clause from verdict_reasons, be#9313), figure-free; it is relayed as given,
// never written here. A reason carrying a digit is not relayed (the clauses carry none, so one would be a leak).
const verdictReason = (mv) => (mv && typeof mv.verdict_reason === 'string' && mv.verdict_reason.trim()
  && !/\d/.test(mv.verdict_reason) && mv.verdict_reason.length <= 200 ? mv.verdict_reason.trim() : null);
export function marketVerdictFromSiteScore(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const mv = body.market_verdict;
  if (!mv || typeof mv !== 'object') return null;
  const verdict = String(mv.verdict || '').toUpperCase();
  if (!BANDS.has(verdict)) return null;
  const band = body.time_to_power && body.time_to_power.time_to_power_band;
  return {
    market: typeof mv.market === 'string' && mv.market ? mv.market : null,
    slug: slugOk(mv.slug) ? mv.slug : null,
    verdict,
    composite_score: null,
    as_of: day(mv.as_of),
    ...(TTP_BANDS.has(band) ? { time_to_power_band: band } : {}),
    ...(verdict === 'AVOID' && verdictReason(mv) ? { verdict_reason: verdictReason(mv) } : {}),
    ...(PROXIMITY.has(mv.proximity) ? { proximity: mv.proximity } : {}),
    ...(marketKmBandOn() && mv.proximity === 'nearby_market' && (mv._distance_km_withheld === true || Number(mv.distance_km) > NEARBY_KM)
      ? { distance_band: 'over_50_km' } : {}),
  };
}

// Grok QA 2026-12-08 (40.51,-79.20): the keyless teaser pinned Pittsburgh's AVOID and its ceiling on a point
// 68 km away, while the same reply's site_context said no market within 50 km. The backend labels how far the
// point sits from the market it borrows (util/site_market_verdict.proximity_label). The km stay withheld below
// a key (_distance_km_withheld), so the sentence is built from the label alone and carries no digit.
// Only the two labels that change the sentence ride the block; an in_market block stays as it was.
const PROXIMITY = new Set(['market_edge', 'nearby_market']);
// Grok 2026-12-12 item 6 (Homer City, PA): "well away" does not say how far. The exact km stays withheld. DCHUB_KEYLESS_MARKET_KM_BAND=1 says the band the label already means: the
// backend's nearby_market starts past 50 km (util/site_market_verdict.MARKET_EDGE_KM). Default OFF, an owner decision:
// it changes what a keyless caller is told. An unknown distance is also labelled nearby_market, so the band needs the
// backend to say there was a distance to withhold.
const NEARBY_KM = 50;
export const marketKmBandOn = (env = process.env) => /^(1|true|yes|on)$/i.test(String(env.DCHUB_KEYLESS_MARKET_KM_BAND || '').trim());
export function proximitySentence(m) {
  if (!m || !m.market || (m.proximity !== 'nearby_market' && m.proximity !== 'market_edge')) return '';
  return (m.proximity === 'nearby_market'
    ? 'This point is outside the ' + m.market + ' market, ' + (m.distance_band === 'over_50_km' ? 'more than ' + NEARBY_KM + ' km' : 'well away') + ' from its centre'
    : 'This point is at the edge of the ' + m.market + ' market, off its centre')
    + ': that verdict is the nearest market\u2019s, read at its centre, not this point\u2019s; serving a load here may need new transmission line build.';
}

// The location lookup's market block, with the site answer's time-to-power band when both name one market.
export function withSiteScoreMarket(current, body) {
  const fromSite = marketVerdictFromSiteScore(body);
  if (!fromSite) return current || null;
  if (!current) return fromSite;
  if (current.slug && current.slug === fromSite.slug && (fromSite.time_to_power_band || fromSite.verdict_reason || fromSite.proximity)) {
    return { ...current,
      ...(fromSite.time_to_power_band ? { time_to_power_band: fromSite.time_to_power_band } : {}),
      ...(fromSite.verdict_reason && current.verdict === fromSite.verdict ? { verdict_reason: fromSite.verdict_reason } : {}),
      ...(fromSite.proximity ? { proximity: fromSite.proximity } : {}),
      ...(fromSite.distance_band ? { distance_band: fromSite.distance_band } : {}) };
  }
  return current;
}

export function marketVerdictSentence(m) {
  if (!m || !BANDS.has(m.verdict)) return '';
  return 'Market verdict (DCPI): ' + m.verdict + (m.composite_score != null ? ' (' + m.composite_score + ')' : '')
    + (m.market ? ' for ' + m.market : '')
    + (m.verdict === 'AVOID' && typeof m.verdict_reason === 'string' && m.verdict_reason ? ' (' + m.verdict_reason + ')' : '')
    + (TTP_BANDS.has(m.time_to_power_band) ? ', time to power ' + m.time_to_power_band.replace(/_/g, ' ') : '')
    + (m.as_of ? ', as of ' + m.as_of : '') + '.';
}

// Said when the call gave no market (coordinates): the site band is not the market's.
export const NO_MARKET_SENTENCE = 'This is a site-level read, not the market verdict: for the market, call get_market_dcpi_rank.';

export function sourceLine(m) {
  if (m && m.slug) return 'Source: DC Hub (dchub.cloud/markets/' + m.slug + ')' + (m.as_of ? ', as of ' + m.as_of : '') + '.';
  return 'Source: DC Hub site score (dchub.cloud).';
}

// QA 2026-12-03 (Ashburn point): the keyless teaser said BUILD and the keyed read of the same point said "Challenging site".
// Both hold: the backend caps the overall site read by the market verdict (dchub-backend util/site_market_verdict.py
// INTERPRETATION_CEILING), so the sentence that names the market verdict says what it does to the overall read.
const CEILING = { AVOID: 'Challenging site', CAUTION: 'Viable site' };
export function ceilingSentence(m) {
  const c = m && CEILING[m.verdict];
  return c ? `${m.verdict === 'AVOID' ? 'An AVOID' : 'A CAUTION'} market caps the overall site read at "${c}", whatever the infrastructure verdict.` : '';
}

// The sentences to follow the "site infrastructure verdict X; power infrastructure Y" clause.
export function verdictContext(m) {
  return [m && BANDS.has(m.verdict) ? marketVerdictSentence(m) : NO_MARKET_SENTENCE, proximitySentence(m), ceilingSentence(m), sourceLine(m)].filter(Boolean).join(' ');
}
