// polymarket_trades.js - fetch/parse trades (authenticated when creds exist)

const PolyTrades = (() => {
  const BASE_CLOB = 'https://clob.polymarket.com';

  async function fetchJson(url, opts = {}) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), opts.timeoutMs || 12000);
    try {
      const r = await fetch(url, { ...opts, signal: controller.signal });
      const text = await r.text().catch(() => '');
      if (!r.ok) {
        const err = new Error(`HTTP ${r.status}`);
        err.status = r.status;
        err.body = text?.slice(0, 800);
        throw err;
      }
      return text ? JSON.parse(text) : null;
    } finally {
      clearTimeout(t);
    }
  }

  async function getTrades({ marketAssetId, limit = 100, authHeaders = null }) {
    const url = `${BASE_CLOB}/trades?market=${encodeURIComponent(marketAssetId)}&limit=${encodeURIComponent(limit)}`;
    return fetchJson(url, {
      headers: authHeaders || undefined
    });
  }

  function normalizeTrades(raw) {
    // Raw can be { trades: [...] } or [...] depending on endpoint
    const arr = Array.isArray(raw) ? raw : (raw?.trades || raw?.data || []);
    return (arr || []).map(t => {
      const price = Number(t.price ?? t.p);
      const size = Number(t.size ?? t.s);
      const side = String(t.side ?? t.direction ?? '').toUpperCase();
      const ts = Number(t.timestamp ?? t.time ?? t.t ?? 0);
      return {
        price: Number.isFinite(price) ? price : null,
        size: Number.isFinite(size) ? size : null,
        side,
        ts: ts ? ts : null,
        raw: t
      };
    }).filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
  }

  return { getTrades, normalizeTrades };
})();
