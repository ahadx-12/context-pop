// Context Pop Popup Script

document.addEventListener('DOMContentLoaded', () => {
  // Load saved settings
  loadSettings();

  // Save button handler
  document.getElementById('save-keys').addEventListener('click', saveSettings);

  // Provider picker
  const providerEl = document.getElementById('llm-provider');
  if (providerEl) providerEl.addEventListener('change', updateProviderUI);

  // Feature toggle handlers
  document.getElementById('enable-news').addEventListener('change', saveFeatures);
  document.getElementById('enable-social').addEventListener('change', saveFeatures);
  document.getElementById('auto-detect').addEventListener('change', saveFeatures);

  // Polymarket toggles
  const alertsEl = document.getElementById('poly-alerts');
  const logEl = document.getElementById('poly-logging');
  if (alertsEl) alertsEl.addEventListener('change', savePolySettings);
  if (logEl) logEl.addEventListener('change', savePolySettings);

  ['poly-alert-whale','poly-alert-move','poly-alert-window','poly-alert-spoof','poly-alert-cooldown']
    .forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', savePolySettings);
    });

  // Diagnostics
  document.getElementById('clear-diag').addEventListener('click', clearDiagnostics);

  // Update usage stats
  updateStats();

  // Show/hide password on focus
  document.querySelectorAll('input[type="password"]').forEach(input => {
    input.addEventListener('focus', () => {
      input.type = 'text';
    });
    input.addEventListener('blur', () => {
      input.type = 'password';
    });
  });
});

function loadSettings() {
  chrome.storage.local.get(['apiKeys', 'llm', 'features', 'settings', 'usage', 'lastError'], (result) => {
    // Load API keys
    if (result.apiKeys) {
      if (result.apiKeys.openai) {
        const el = document.getElementById('openai-key');
        if (el) el.value = result.apiKeys.openai;
      }
      if (result.apiKeys.anthropic) {
        const el = document.getElementById('anthropic-key');
        if (el) el.value = result.apiKeys.anthropic;
      }
      if (result.apiKeys.gemini) {
        const el = document.getElementById('gemini-key');
        if (el) el.value = result.apiKeys.gemini;
      }
      if (result.apiKeys.deepseek) {
        document.getElementById('deepseek-key').value = result.apiKeys.deepseek;
      }
      if (result.apiKeys.newsapi) {
        document.getElementById('newsapi-key').value = result.apiKeys.newsapi;
      }
      if (result.apiKeys.gnews) {
        document.getElementById('gnews-key').value = result.apiKeys.gnews;
      }

      if (result.apiKeys.POLYMARKET_API_KEY) {
        document.getElementById('poly-api-key').value = result.apiKeys.POLYMARKET_API_KEY;
      }
      if (result.apiKeys.POLYMARKET_API_SECRET) {
        document.getElementById('poly-api-secret').value = result.apiKeys.POLYMARKET_API_SECRET;
      }
      if (result.apiKeys.POLYMARKET_API_PASSPHRASE) {
        document.getElementById('poly-api-passphrase').value = result.apiKeys.POLYMARKET_API_PASSPHRASE;
      }
    }

    // LLM provider
    const llm = result.llm || {};
    const providerEl = document.getElementById('llm-provider');
    if (providerEl) providerEl.value = llm.provider || 'deepseek';
    const modelEl = document.getElementById('llm-model');
    if (modelEl) modelEl.value = llm.model || '';
    updateProviderUI();

    // Polymarket settings
    const poly = (result.settings && result.settings.polymarket) ? result.settings.polymarket : {};
    const alertsEl = document.getElementById('poly-alerts');
    const logEl = document.getElementById('poly-logging');
    if (alertsEl) alertsEl.checked = !!poly.enableAlerts;
    if (logEl) logEl.checked = !!poly.enableLogging;

    const setNum = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (v === undefined || v === null) return;
      el.value = String(v);
    };
    setNum('poly-alert-whale', poly.alertWhaleNotional);
    setNum('poly-alert-move', poly.alertOddsMovePct);
    setNum('poly-alert-window', poly.alertOddsMoveWindowSec);
    setNum('poly-alert-spoof', poly.alertSpoofScore);
    setNum('poly-alert-cooldown', poly.alertCooldownSec);

    
    // Load features
    if (result.features) {
      document.getElementById('enable-news').checked = result.features.enableNews !== false;
      document.getElementById('enable-social').checked = result.features.enableSocial !== false;
      document.getElementById('auto-detect').checked = result.features.autoDetect !== false;
    }
    
    // Update usage stats
    if (result.usage) {
      const today = new Date().toDateString();
      const todayCount = result.usage[today] || 0;
      document.getElementById('usage-count').textContent = `${todayCount} analyses today`;
    }

    // Diagnostics
    const diagEl = document.getElementById('diag');
    if (diagEl) {
      if (result.lastError) {
        diagEl.textContent = JSON.stringify(result.lastError, null, 2);
      } else {
        diagEl.textContent = '(none)';
      }
    }
  });
}

function clearDiagnostics() {
  chrome.storage.local.remove(['lastError'], () => {
    const diagEl = document.getElementById('diag');
    if (diagEl) diagEl.textContent = '(none)';
  });
}

function saveSettings() {
  const provider = document.getElementById('llm-provider')?.value || 'deepseek';
  const model = document.getElementById('llm-model')?.value.trim();

  const deepseekKey = document.getElementById('deepseek-key')?.value.trim();
  const openaiKey = document.getElementById('openai-key')?.value.trim();
  const anthropicKey = document.getElementById('anthropic-key')?.value.trim();
  const geminiKey = document.getElementById('gemini-key')?.value.trim();

  const newsapiKey = document.getElementById('newsapi-key')?.value.trim();
  const gnewsKey = document.getElementById('gnews-key')?.value.trim();

  const polyApiKey = document.getElementById('poly-api-key')?.value.trim();
  const polyApiSecret = document.getElementById('poly-api-secret')?.value.trim();
  const polyApiPassphrase = document.getElementById('poly-api-passphrase')?.value.trim();

  // Validate selected provider key
  const keyByProvider = {
    deepseek: deepseekKey,
    openai: openaiKey,
    anthropic: anthropicKey,
    gemini: geminiKey
  };

  const chosenKey = keyByProvider[provider];
  if (!chosenKey) {
    showStatus(`API key required for ${provider}.`, 'error');
    return;
  }

  // Light format checks (don’t be too strict)
  if (provider !== 'gemini' && !String(chosenKey).startsWith('sk-')) {
    showStatus('That key does not look right (expected to start with sk-).', 'error');
    return;
  }

  const apiKeys = {
    deepseek: deepseekKey || '',
    openai: openaiKey || '',
    anthropic: anthropicKey || '',
    gemini: geminiKey || '',

    newsapi: newsapiKey || '',
    gnews: gnewsKey || '',

    // Polymarket authenticated endpoints (optional)
    POLYMARKET_API_KEY: polyApiKey || '',
    POLYMARKET_API_SECRET: polyApiSecret || '',
    POLYMARKET_API_PASSPHRASE: polyApiPassphrase || ''
  };

  const llm = { provider, model: model || '' };

  chrome.storage.local.set({ apiKeys, llm }, () => {
    showStatus('Settings saved!', 'success');
    testLlmKey(provider, chosenKey, model);
  });
}

function updateProviderUI() {
  const provider = document.getElementById('llm-provider')?.value || 'deepseek';
  document.querySelectorAll('[data-provider]').forEach(el => {
    el.style.display = (el.getAttribute('data-provider') === provider) ? 'block' : 'none';
  });
}

async function testLlmKey(provider, apiKey, model) {
  try {
    const res = await chrome.runtime.sendMessage({
      action: 'llm_test',
      provider,
      apiKey,
      model
    });
    if (res && res.ok) {
      showStatus('LLM key test OK', 'success');
    } else {
      showStatus(res?.error || 'LLM key test failed', 'error');
    }
  } catch (e) {
    showStatus('LLM key test failed (reload extension if needed)', 'error');
  }
}

function saveFeatures() {
  const features = {
    enableNews: document.getElementById('enable-news').checked,
    enableSocial: document.getElementById('enable-social').checked,
    autoDetect: document.getElementById('auto-detect').checked
  };
  
  chrome.storage.local.set({ features });
}

function savePolySettings() {
  chrome.storage.local.get(['settings'], (result) => {
    const current = result.settings || {};
    const curPoly = current.polymarket || {};

    const numOr = (id, fallback) => {
      const el = document.getElementById(id);
      if (!el) return fallback;
      const v = Number(el.value);
      return Number.isFinite(v) ? v : fallback;
    };

    const next = {
      ...current,
      polymarket: {
        ...curPoly,
        enableAlerts: !!document.getElementById('poly-alerts')?.checked,
        enableLogging: !!document.getElementById('poly-logging')?.checked,
        alertWhaleNotional: numOr('poly-alert-whale', curPoly.alertWhaleNotional ?? 5000),
        alertOddsMovePct: numOr('poly-alert-move', curPoly.alertOddsMovePct ?? 2),
        alertOddsMoveWindowSec: numOr('poly-alert-window', curPoly.alertOddsMoveWindowSec ?? 60),
        alertSpoofScore: numOr('poly-alert-spoof', curPoly.alertSpoofScore ?? 75),
        alertCooldownSec: numOr('poly-alert-cooldown', curPoly.alertCooldownSec ?? 120)
      }
    };
    chrome.storage.local.set({ settings: next });
  });
}

function showStatus(message, type) {
  const statusDiv = document.getElementById('save-status');
  statusDiv.textContent = message;
  statusDiv.className = `status-message ${type}`;
  
  // Auto-hide after 3 seconds
  setTimeout(() => {
    statusDiv.className = 'status-message';
  }, 3000);
}

async function testDeepSeekKey(apiKey) {
  try {
    const response = await fetch('https://api.deepseek.com/v1/models', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`
      }
    });
    
    if (response.ok) {
      console.log('DeepSeek API key validated successfully');
    } else {
      console.warn('DeepSeek API key validation failed:', response.status);
    }
  } catch (error) {
    console.error('Failed to validate DeepSeek key:', error);
  }
}

function updateStats() {
  chrome.storage.local.get(['usage'], (result) => {
    const today = new Date().toDateString();
    let usage = result.usage || {};
    
    // Clean up old entries (keep last 7 days)
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    
    Object.keys(usage).forEach(date => {
      if (new Date(date) < oneWeekAgo) {
        delete usage[date];
      }
    });
    
    const todayCount = usage[today] || 0;
    document.getElementById('usage-count').textContent = `${todayCount} analyses today`;
  });
}

// Track usage
function incrementUsage() {
  chrome.storage.local.get(['usage'], (result) => {
    const today = new Date().toDateString();
    let usage = result.usage || {};
    usage[today] = (usage[today] || 0) + 1;
    chrome.storage.local.set({ usage });
  });
}