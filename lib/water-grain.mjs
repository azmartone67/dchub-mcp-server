// Grok brain fix block 2026-12-08 (200 MW siting chain, VA/PJM), item 7.
//
// get_water_risk returned identical bodies for two Virginia points 190 km apart (current_drought_pct 79, USDM
// week 2026-12-01): the backend reads the US Drought Monitor's STATE statistics, so every point in a state
// reads the same. The description promised a point water_stress_score and a 12-month outlook, which no
// layer returns. The answer now says its grain and dates itself by the USDM map week. Pure; a payload that is
// not a drought reading (an error, a non-object) passes through unchanged.
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

export function waterGrain(payload) {
  const p = _obj(payload);
  if (!p || p.error || p.success === false || p.current_drought_pct === undefined) return payload;
  const wk = _obj(p.latest_week);
  const m = wk && typeof wk.date === 'string' && wk.date.match(/^(\d{4}-\d{2}-\d{2})/);
  return {
    ...p,
    grain: 'state',
    grain_note: `US Drought Monitor statistics for the whole state${p.state ? ` (${p.state})` : ''}: every point in it reads the same.`
      + ' No point-level water-stress score or 12-month outlook is returned.',
    ...(m && !p.as_of ? { as_of: m[1], as_of_basis: 'US Drought Monitor map week' } : {}),
  };
}
