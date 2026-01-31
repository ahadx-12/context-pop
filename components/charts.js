// Chart helpers (no external libs)

const Charts = (() => {
  function renderSparkline(canvas, series, color) {
    // series: [{ts, value}]
    const pts = (series || []).map(p => ({ x: p.ts, y: p.value }));
    Viz.sparkline(canvas, pts, { stroke: color });
  }

  return { renderSparkline };
})();
