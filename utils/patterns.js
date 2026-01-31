// Simple pattern heuristics (no extra APIs)

const Patterns = (() => {
  // volatility score based on std dev of deltas
  function volatility(series) {
    if (!series || series.length < 3) return 0;
    const vals = series.map(p => p.value);
    const deltas = vals.slice(1).map((v, i) => v - vals[i]);
    const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    const varr = deltas.reduce((a, b) => a + (b - mean) ** 2, 0) / deltas.length;
    return Math.sqrt(varr);
  }

  function riskScore({ liquidityNum, spread, volatilityScore, hoursToResolve }) {
    // 0 (low risk) -> 100 (high risk)
    const liq = Number(liquidityNum) || 0;
    const spr = Number(spread) || 0;
    const vol = Number(volatilityScore) || 0;
    const t = Number(hoursToResolve);

    const liqComponent = liq <= 1000 ? 35 : liq <= 10000 ? 20 : 10;
    const sprComponent = spr >= 0.08 ? 25 : spr >= 0.04 ? 15 : 8;
    const volComponent = vol >= 0.05 ? 25 : vol >= 0.02 ? 15 : 8;
    const timeComponent = !Number.isFinite(t) ? 10 : t <= 6 ? 20 : t <= 24 ? 12 : 6;

    return Math.max(0, Math.min(100, liqComponent + sprComponent + volComponent + timeComponent));
  }

  return { volatility, riskScore };
})();
