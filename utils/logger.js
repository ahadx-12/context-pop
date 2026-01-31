// logger.js - lightweight IndexedDB logger for market snapshots

const Logger = (() => {
  const DB_NAME = 'contextpop_poly';
  const DB_VERSION = 1;
  const STORE = 'snapshots';

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = () => reject(req.error);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const os = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          os.createIndex('byMarket', 'marketAssetId', { unique: false });
          os.createIndex('byTs', 'ts', { unique: false });
          os.createIndex('byMarketTs', ['marketAssetId', 'ts'], { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
    });
  }

  async function addSnapshot(snapshot) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => resolve(true);
      tx.objectStore(STORE).add(snapshot);
    });
  }

  async function listSnapshotsSince({ sinceMs }) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const os = tx.objectStore(STORE);
      const idx = os.index('byTs');
      const range = IDBKeyRange.lowerBound(sinceMs);
      const out = [];
      idx.openCursor(range).onsuccess = (e) => {
        const cur = e.target.result;
        if (!cur) return resolve(out);
        out.push(cur.value);
        cur.continue();
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  async function exportAll({ windowMs = 7 * 24 * 3600000 } = {}) {
    const sinceMs = Date.now() - windowMs;
    const snaps = await listSnapshotsSince({ sinceMs });
    return snaps;
  }

  async function clearAll() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => resolve(true);
      tx.objectStore(STORE).clear();
    });
  }

  async function backtestSummary({ horizonMsList = [3600000, 21600000, 86400000], windowMs = 24 * 3600000 }) {
    const since = Date.now() - windowMs;
    const snaps = await listSnapshotsSince({ sinceMs: since });

    // Only snapshots that have prediction
    const preds = snaps.filter(s => s?.prediction && s?.marketAssetId && Number.isFinite(s?.signals?.mid));

    const byMarket = new Map();
    for (const s of snaps) {
      const k = s.marketAssetId;
      if (!byMarket.has(k)) byMarket.set(k, []);
      byMarket.get(k).push(s);
    }
    for (const arr of byMarket.values()) arr.sort((a, b) => a.ts - b.ts);

    const summary = {};
    for (const h of horizonMsList) {
      summary[h] = { total: 0, wins: 0 };
    }

    for (const p of preds) {
      const series = byMarket.get(p.marketAssetId) || [];
      for (const h of horizonMsList) {
        const targetTs = p.ts + h;
        // Find first snapshot after target
        const fut = series.find(x => x.ts >= targetTs && Number.isFinite(x?.signals?.mid));
        if (!fut) continue;
        const delta = fut.signals.mid - p.signals.mid;
        const bet = String(p.prediction.bet || '');
        const wantUp = bet.includes('YES');
        const win = wantUp ? (delta > 0) : (delta < 0);
        summary[h].total += 1;
        if (win) summary[h].wins += 1;
      }
    }

    const fmt = (h) => {
      const s = summary[h];
      const pct = s.total ? Math.round((s.wins / s.total) * 100) : 0;
      return { total: s.total, wins: s.wins, winRatePct: pct };
    };

    return {
      windowMs,
      horizons: {
        '1h': fmt(3600000),
        '6h': fmt(21600000),
        '24h': fmt(86400000)
      }
    };
  }

  return { addSnapshot, listSnapshotsSince, exportAll, clearAll, backtestSummary };
})();
