// storage.js - centralized settings + key management
// NOTE: Never log secrets.

const Storage = (() => {
  const API_KEYS_KEY = 'apiKeys';
  const SETTINGS_KEY = 'settings';

  const DEFAULT_SETTINGS = {
    polymarket: {
      enableAlerts: false,
      enableLogging: false,

      // Whale prints UI
      whaleFilterSide: 'ALL', // ALL | YES | NO
      whaleMinNotional: 5000,

      // Alerts thresholds
      alertWhaleNotional: 5000,
      alertOddsMovePct: 2,
      alertOddsMoveWindowSec: 60,
      alertSpoofScore: 75,
      alertLiquidityCliff: true,
      alertCooldownSec: 120,
      mutedMarkets: {}
    }
  };

  function get(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function set(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  }

  async function getApiKeys() {
    const r = await get([API_KEYS_KEY]);
    return r[API_KEYS_KEY] || {};
  }

  async function setApiKeys(apiKeys) {
    await set({ [API_KEYS_KEY]: apiKeys || {} });
  }

  async function getSettings() {
    const r = await get([SETTINGS_KEY]);
    const s = r[SETTINGS_KEY] || {};
    return {
      ...DEFAULT_SETTINGS,
      ...s,
      polymarket: { ...DEFAULT_SETTINGS.polymarket, ...(s.polymarket || {}) }
    };
  }

  async function setSettings(patch) {
    const current = await getSettings();
    const next = {
      ...current,
      ...patch,
      polymarket: { ...current.polymarket, ...(patch?.polymarket || {}) }
    };
    await set({ [SETTINGS_KEY]: next });
    return next;
  }

  async function getPolymarketCreds() {
    const keys = await getApiKeys();
    return {
      apiKey: keys.POLYMARKET_API_KEY || '',
      apiSecret: keys.POLYMARKET_API_SECRET || '',
      apiPassphrase: keys.POLYMARKET_API_PASSPHRASE || ''
    };
  }

  function hasPolymarketCreds(creds) {
    return !!(creds?.apiKey && creds?.apiSecret && creds?.apiPassphrase);
  }

  return {
    DEFAULT_SETTINGS,
    getApiKeys,
    setApiKeys,
    getSettings,
    setSettings,
    getPolymarketCreds,
    hasPolymarketCreds
  };
})();
