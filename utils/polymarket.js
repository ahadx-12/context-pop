// Polymarket integration (FREE public endpoints)
// Note: Some CLOB endpoints may require an API key; we degrade gracefully.

const Polymarket = (() => {
  const BASE_GAMMA = 'https://gamma-api.polymarket.com';
  const BASE_CLOB = 'https://clob.polymarket.com';

  async function fetchJson(url, opts = {}) {
    const r = await fetch(url, opts);
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      const err = new Error(`HTTP ${r.status}`);
      err.status = r.status;
      err.body = text;
      throw err;
    }
    return r.json();
  }

  async function getMarket(marketId) {
    return fetchJson(`${BASE_GAMMA}/markets/${encodeURIComponent(marketId)}`);
  }

  // Returns { yesTokenId, noTokenId } if available
  function parseClobTokenIds(market) {
    try {
      const ids = typeof market.clobTokenIds === 'string' ? JSON.parse(market.clobTokenIds) : market.clobTokenIds;
      if (Array.isArray(ids) && ids.length >= 2) {
        return { yesTokenId: ids[0], noTokenId: ids[1] };
      }
    } catch (e) {}
    return { yesTokenId: null, noTokenId: null };
  }

  function parseOutcomes(market) {
    let outcomes = [];
    let prices = [];
    try {
      outcomes = typeof market.outcomes === 'string' ? JSON.parse(market.outcomes) : (market.outcomes || []);
    } catch (e) {}
    try {
      prices = typeof market.outcomePrices === 'string' ? JSON.parse(market.outcomePrices) : (market.outcomePrices || []);
    } catch (e) {}

    const pairs = outcomes.map((o, i) => ({ outcome: o, price: Number(prices[i] ?? NaN) }))
      .filter(x => x.outcome && Number.isFinite(x.price));

    return pairs;
  }

  function getYesProbability(market) {
    const pairs = parseOutcomes(market);
    if (pairs.length === 0) return null;

    // Common: ["Yes","No"]
    const yes = pairs.find(p => String(p.outcome).toLowerCase() === 'yes');
    if (yes) return yes.price;

    // Otherwise take max-prob outcome as "leading"
    const top = [...pairs].sort((a, b) => b.price - a.price)[0];
    return top?.price ?? null;
  }

  async function getBook(tokenId) {
    // CLOB may 401; caller should handle.
    return fetchJson(`${BASE_CLOB}/book?token_id=${encodeURIComponent(tokenId)}`);
  }

  async function getTrades(marketId) {
    // CLOB may 401; caller should handle.
    return fetchJson(`${BASE_CLOB}/trades?market=${encodeURIComponent(marketId)}`);
  }

  return {
    BASE_GAMMA,
    BASE_CLOB,
    getMarket,
    parseClobTokenIds,
    parseOutcomes,
    getYesProbability,
    getBook,
    getTrades
  };
})();
