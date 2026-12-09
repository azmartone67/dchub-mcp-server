// 5.95 price fan: each further state's price step (energyPriceStepsForMarkets) gets one step of room in a default run,
// capped at 8. The room only ever RAISES the budget: a class that already set a larger one (capacity_grid with the power
// timeline, 11) keeps it, so its finalists' timeline reads are not cut. Pure.
export function priceFanMaxSteps(maxSteps, priceFanSteps) {
  const pf = Number(priceFanSteps) || 0;
  if (!(pf > 0)) return maxSteps;
  return Math.max(maxSteps, Math.min(8, 6 + pf));
}
