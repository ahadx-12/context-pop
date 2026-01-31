// Example API keys file (DO NOT COMMIT REAL KEYS)
// This extension stores keys in chrome.storage.local via the popup UI.
// You do NOT need this file to run the extension.
//
// If you want to hack locally with hardcoded keys, copy this file to `config/keys.js`
// (that file is gitignored) and fill in your keys.

export const API_KEYS = {
  // LLM providers (choose one in the extension popup)
  deepseek: 'sk-...',
  openai: 'sk-...',
  anthropic: 'sk-ant-...',
  gemini: 'AIza...',

  // News providers (optional)
  newsapi: '',
  gnews: '',

  // Polymarket authenticated endpoints (optional)
  POLYMARKET_API_KEY: '',
  POLYMARKET_API_SECRET: '',
  POLYMARKET_API_PASSPHRASE: ''
};
