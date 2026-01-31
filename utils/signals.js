// signals.js - compute orderbook-derived metrics + microstructure signals

const Signals = (() => {
  function nowMs() { return Date.now(); }

  function num(x) {
    const v = Number(x);
    return Number.isFinite(v) ? v : null;
  }

  function parseLevels(levels) {
    return (levels || []).map(l => ({
      price: num(l.price),
      size: num(l.size)
    })).filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
  }

  function bestBidAsk(book) {
    const bids = parseLevels(book?.bids);
    const asks = parseLevels(book?.asks);
    const bestBid = bids.length ? Math.max(...bids.map(b => b.price)) : null;
    const bestAsk = asks.length ? Math.min(...asks.map(a => a.price)) : null;
    return { bids, asks, bestBid, bestAsk };
  }

  function midPrice(bestBid, bestAsk) {
    if (!Number.isFinite(bestBid) || !Number.isFinite(bestAsk)) return null;
    return (bestBid + bestAsk) / 2;
  }

  function spreadPct(bestBid, bestAsk) {
    const mid = midPrice(bestBid, bestAsk);
    if (!Number.isFinite(mid) || mid === 0) return null;
    return ((bestAsk - bestBid) / mid) * 100;
  }

  function depthWithinPct({ bids, asks, mid, pct }) {
    if (!Number.isFinite(mid)) return { bidNotional: 0, askNotional: 0 };
    const lo = mid * (1 - pct / 100);
    const hi = mid * (1 + pct / 100);

    const bidNotional = bids
      .filter(b => b.price >= lo)
      .reduce((acc, b) => acc + (b.price * b.size), 0);

    const askNotional = asks
      .filter(a => a.price <= hi)
      .reduce((acc, a) => acc + (a.price * a.size), 0);

    return { bidNotional, askNotional };
  }

  function imbalancePct(bidNotional, askNotional) {
    const denom = bidNotional + askNotional;
    if (!Number.isFinite(denom) || denom === 0) return 0;
    return ((bidNotional - askNotional) / denom) * 100;
  }

  function returns(series) {
    const r = [];
    for (let i = 1; i < series.length; i++) {
      const a = series[i - 1]?.v;
      const b = series[i]?.v;
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0) r.push(Math.log(b / a));
    }
    return r;
  }

  function stddev(xs) {
    if (!xs.length) return null;
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length;
    return Math.sqrt(v);
  }

  function momentum(series, windowMs) {
    const t0 = nowMs() - windowMs;
    const pts = series.filter(p => p.t >= t0);
    if (pts.length < 2) return null;
    const first = pts[0].v;
    const last = pts[pts.length - 1].v;
    if (!Number.isFinite(first) || !Number.isFinite(last) || first === 0) return null;
    return ((last - first) / first) * 100;
  }

  function classifyState({ mom5m, vol5m }) {
    if (!Number.isFinite(mom5m) || !Number.isFinite(vol5m)) return 'Insufficient';
    // Heuristic / lightweight
    if (vol5m < 0.05 && Math.abs(mom5m) < 0.2) return 'Calm';
    if (mom5m > 0.6) return 'MomentumUp';
    if (mom5m < -0.6) return 'Dumping';
    return 'Choppy';
  }

  function computeBookSignals(book, series) {
    const { bids, asks, bestBid, bestAsk } = bestBidAsk(book);
    const mid = midPrice(bestBid, bestAsk);
    const spPct = spreadPct(bestBid, bestAsk);

    const d1 = depthWithinPct({ bids, asks, mid, pct: 1 });
    const d5 = depthWithinPct({ bids, asks, mid, pct: 5 });
    const d10 = depthWithinPct({ bids, asks, mid, pct: 10 });

    const im1 = imbalancePct(d1.bidNotional, d1.askNotional);

    const mom1m = momentum(series, 60 * 1000);
    const mom5m = momentum(series, 5 * 60 * 1000);
    const mom15m = momentum(series, 15 * 60 * 1000);

    const t0 = nowMs() - 5 * 60 * 1000;
    const pts5 = series.filter(p => p.t >= t0);
    const rets = returns(pts5);
    const sd = stddev(rets);
    const vol5m = (sd == null) ? null : (sd * 100); // scaled

    const state = classifyState({ mom5m, vol5m });

    return {
      bestBid,
      bestAsk,
      mid,
      spreadPct: spPct,
      depth1Pct: d1,
      depth5Pct: d5,
      depth10Pct: d10,
      imbalancePct1: im1,
      momentum1m: mom1m,
      momentum5m: mom5m,
      momentum15m: mom15m,
      volatility5m: vol5m,
      historyFlags: {
        has1m: mom1m != null,
        has5m: mom5m != null,
        has15m: mom15m != null,
        hasVol5m: vol5m != null
      },
      marketState: state
    };
  }

  function detectLiquidityCliff({ d1, d5, d10 }) {
    // cliff if going from 5% to 10% adds very little
    const addBid = Math.max(0, d10.bidNotional - d5.bidNotional);
    const addAsk = Math.max(0, d10.askNotional - d5.askNotional);
    const base = d5.bidNotional + d5.askNotional;
    if (base <= 0) return false;
    return ((addBid + addAsk) / base) < 0.15;
  }

  return {
    computeBookSignals,
    detectLiquidityCliff
  };
})();
