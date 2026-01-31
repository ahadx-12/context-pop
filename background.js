// Context Pop Background Service Worker
console.log('Background script loaded');

// Load helpers (MV3 service worker supports importScripts)
try { importScripts('utils/storage.js'); } catch (e) { console.warn('storage helper not loaded:', e); }
try { importScripts('utils/polymarket.js'); } catch (e) { console.warn('polymarket helper not loaded:', e); }
try { importScripts('utils/polymarket_auth.js'); } catch (e) { console.warn('polymarket auth helper not loaded:', e); }
try { importScripts('utils/polymarket_trades.js'); } catch (e) { console.warn('polymarket trades helper not loaded:', e); }
try { importScripts('utils/signals.js'); } catch (e) { console.warn('signals helper not loaded:', e); }
try { importScripts('utils/alerts.js'); } catch (e) { console.warn('alerts helper not loaded:', e); }
try { importScripts('utils/logger.js'); } catch (e) { console.warn('logger helper not loaded:', e); }

// --- Crash diagnostics (stored locally) ---
async function setDiag(message, detail) {
  try {
    const diag = {
      ts: new Date().toISOString(),
      message: String(message || 'unknown'),
      detail: detail ? String(detail).slice(0, 1500) : ''
    };
    chrome.storage.local.set({ lastError: diag });
  } catch (e) {
    // ignore
  }
}

self.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled rejection:', event.reason);
  setDiag('Unhandled rejection', event.reason?.stack || event.reason?.message || String(event.reason));
});

self.addEventListener('error', (event) => {
  console.error('Unhandled error:', event.error || event.message);
  setDiag('Unhandled error', event.error?.stack || event.message || '');
});

// Import utilities (inline since service workers don't support modules yet)
// In a real implementation, you'd use importScripts() or bundle these

// Listen for keyboard command
chrome.commands.onCommand.addListener((command) => {
  if (command === 'trigger_context_pop' || command === '_execute_action') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { action: 'toggleOverlay' });
      }
    });
  }
});

// Listen for messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Message received:', request?.action);
  try {
    if (request.action === 'fetchContext') {
      handleContextFetch(request.context, request.mode)
        .then((res) => sendResponse(res))
        .catch((err) => {
          console.error('handleContextFetch uncaught:', err);
          sendResponse({ error: 'Failed to fetch. Please try again in a moment.' });
        });
      return true; // Keep message channel open for async response
    }

    if (request.action === 'incrementUsage') {
      incrementUsage();
      sendResponse({ ok: true });
      return false;
    }

    if (request.action === 'poly_set_print_settings') {
      // { whaleFilterSide, whaleMinNotional }
      (async () => {
        const next = await Storage.setSettings({
          polymarket: {
            whaleFilterSide: request?.whaleFilterSide,
            whaleMinNotional: request?.whaleMinNotional
          }
        });
        sendResponse({ ok: true, settings: next.polymarket });
      })().catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (request.action === 'poly_set_mute_market') {
      (async () => {
        const settings = await Storage.getSettings();
        const muted = { ...(settings.polymarket.mutedMarkets || {}) };
        if (request?.mute) muted[String(request.marketAssetId)] = true;
        else delete muted[String(request.marketAssetId)];
        const next = await Storage.setSettings({ polymarket: { mutedMarkets: muted } });
        sendResponse({ ok: true, mutedMarkets: next.polymarket.mutedMarkets });
      })().catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (request.action === 'poly_export_logs') {
      (async () => {
        const windowMs = Number(request?.windowMs) || (7 * 24 * 3600000);
        const data = await Logger.exportAll({ windowMs });
        sendResponse({ ok: true, data });
      })().catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (request.action === 'poly_clear_logs') {
      (async () => {
        await Logger.clearAll();
        sendResponse({ ok: true });
      })().catch(() => sendResponse({ ok: false }));
      return true;
    }



    if (request.action === 'llm_test') {
      (async () => {
        const provider = String(request?.provider || 'deepseek').toLowerCase();
        const apiKey = String(request?.apiKey || '').trim();
        const model = String(request?.model || '').trim();

        const content = await llmChat({
          provider,
          apiKey,
          model,
          messages: [
            { role: 'system', content: 'You are a concise assistant.' },
            { role: 'user', content: 'Reply with exactly: OK' }
          ],
          temperature: 0,
          maxTokens: 10
        });

        sendResponse({ ok: /OK/i.test(String(content || '')) });
      })().catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
      return true;
    }
    // Always respond so sendMessage() callers don't hang/throw.
    sendResponse({ ok: false, error: `Unknown action: ${request?.action || '(none)'}` });
    return false;
  } catch (e) {
    console.error('onMessage handler crashed:', e);
    try { sendResponse({ error: 'Extension error. Please reload the extension.' }); } catch (_) {}
    return false;
  }
});

async function handleContextFetch(context, mode) {
  try {
    const { apiKeys, llm } = await loadConfig();
    const llmCfg = getLLMConfig(apiKeys, llm);
    const normalizedMode = String(mode || 'auto').toLowerCase();

    await setDiag('handleContextFetch start', `mode=${normalizedMode} topic=${context?.topic || ''}`);

    // --- Explicit: Latest News (24-48h) ---
    if (normalizedMode === 'news') {
      const newsResults = await fetchNews(context, apiKeys);

      // Prefer the last 48h; if that yields nothing, show whatever we got.
      const cutoff48h = Date.now() - 48 * 3600000;
      const recent = (newsResults || []).filter(n => {
        const t = Date.parse(n?.publishedAt || '');
        return Number.isFinite(t) ? (t >= cutoff48h) : true;
      });

      if ((!keys.newsapi && !keys.gnews) && recent.length === 0) {
        return { error: 'No News API configured. Add a NewsAPI or GNews key in the extension popup.' };
      }

      // Optional AI summary (if DeepSeek configured)
      let synthesis = null;
      if (llmCfg.apiKey) {
        synthesis = await synthesizeWithAI({ context, webSearch: null, news: recent }, llmCfg);
      }

      return {
        data: {
          mode: 'news',
          topic: context?.topic || context?.title || 'Topic',
          news: recent,
          synthesis
        }
      };
    }

    // --- Explicit: Polymarket deep analysis ---
    if (normalizedMode === 'poly') {
      if (!isPolymarketContext(context)) {
        return { error: 'Deep poly analysis only works on Polymarket pages. Open a Polymarket market/event and try again.' };
      }

      const poly = await fetchPolymarketBundle(context);
      await setDiag('Polymarket fetched', `slug=${poly?.slug || ''} focus=${poly?.focusMarket?.id || ''}`);

      // DeepSeek is optional: if missing, still render the rich market data.
      let prediction = null;
      if (llmCfg.apiKey) {
        prediction = await synthesizePolymarketPrediction(poly, llmCfg);
        await setDiag('Polymarket AI ok', `bet=${prediction?.bet || ''}`);

        // Persist snapshot with prediction (optional)
        try {
          const settings = await Storage.getSettings();
          if (settings?.polymarket?.enableLogging) {
            await Logger.addSnapshot({
              ts: Date.now(),
              marketAssetId: poly?.focusMarket?.yesTokenId,
              signals: poly?.signals || null,
              whalePrintSummary: {
                count5m: poly?.signals?.whalePrintCount5m || 0,
                netNotional5m: poly?.signals?.whalePrintNetNotional5m || 0
              },
              prediction
            });
          }
        } catch (e) {}
      }

      return {
        data: {
          mode: 'poly',
          polymarket: poly,
          polymarketPrediction: prediction
        }
      };
    }

    // --- Auto mode (legacy behavior) ---
    if (isPolymarketContext(context)) {
      // If user is on Polymarket and didn't choose, keep the rich UI.
      const poly = await fetchPolymarketBundle(context);
      let prediction = null;
      if (llmCfg.apiKey) {
        prediction = await synthesizePolymarketPrediction(poly, llmCfg);
      }
      return { data: { mode: 'poly', polymarket: poly, polymarketPrediction: prediction } };
    }

    // Otherwise: general AI synthesis (requires DeepSeek for analysis text)
    const [webSearchResults, newsResults] = await Promise.all([
      searchWeb(context, apiKeys, llmCfg),
      fetchNews(context, apiKeys)
    ]);

    const combinedInfo = {
      context,
      webSearch: webSearchResults,
      news: newsResults
    };

    if (!llmCfg.apiKey) {
      // Without DeepSeek, we can still return raw news items.
      return {
        data: {
          mode: 'news',
          topic: context?.topic || context?.title || 'Topic',
          news: newsResults || [],
          synthesis: null
        }
      };
    }

    const synthesis = await synthesizeWithAI(combinedInfo, llmCfg);
    return { data: synthesis };
  } catch (error) {
    console.error('Error fetching context:', error);
    await setDiag('handleContextFetch error', error?.stack || error?.message || String(error));
    return { error: 'Failed to fetch. Please reload the extension and try again.' };
  }
}

async function loadConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiKeys', 'llm'], (result) => {
      resolve({
        apiKeys: result.apiKeys || {},
        llm: result.llm || {}
      });
    });
  });
}

function getLLMConfig(apiKeys, llm) {
  const provider = String(llm?.provider || 'deepseek').toLowerCase();
  const model = String(llm?.model || '').trim();

  const keyByProvider = {
    deepseek: apiKeys?.deepseek,
    openai: apiKeys?.openai,
    anthropic: apiKeys?.anthropic,
    gemini: apiKeys?.gemini
  };

  const apiKey = (keyByProvider[provider] || '').trim();

  const defaultModelByProvider = {
    deepseek: 'deepseek-chat',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-3-5-haiku-latest',
    gemini: 'gemini-1.5-flash'
  };

  return {
    provider,
    apiKey,
    model: model || defaultModelByProvider[provider] || ''
  };
}

async function llmChat({ provider, apiKey, model, messages, temperature = 0.7, maxTokens = 1200 }) {
  if (!apiKey) throw new Error('Missing API key');

  if (provider === 'deepseek') {
    const r = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model || 'deepseek-chat',
        messages,
        temperature,
        max_tokens: maxTokens
      })
    });
    const data = await r.json().catch(() => ({}));
    const content = data?.choices?.[0]?.message?.content;
    if (!r.ok || !content) throw new Error(data?.error?.message || 'DeepSeek API error');
    return content;
  }

  if (provider === 'openai') {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        messages,
        temperature,
        max_tokens: maxTokens
      })
    });
    const data = await r.json().catch(() => ({}));
    const content = data?.choices?.[0]?.message?.content;
    if (!r.ok || !content) throw new Error(data?.error?.message || 'OpenAI API error');
    return content;
  }

  if (provider === 'anthropic') {
    // Anthropic expects system separate; convert messages.
    const system = messages?.find(m => m.role === 'system')?.content || '';
    const userParts = messages?.filter(m => m.role !== 'system') || [];

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: model || 'claude-3-5-haiku-latest',
        max_tokens: maxTokens,
        temperature,
        system,
        messages: userParts.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
      })
    });
    const data = await r.json().catch(() => ({}));
    const content = data?.content?.[0]?.text;
    if (!r.ok || !content) throw new Error(data?.error?.message || 'Anthropic API error');
    return content;
  }

  if (provider === 'gemini') {
    // Gemini: flatten into a single prompt for reliability.
    const prompt = (messages || []).map(m => {
      const tag = m.role === 'system' ? 'SYSTEM' : (m.role === 'assistant' ? 'ASSISTANT' : 'USER');
      return `${tag}: ${m.content}`;
    }).join('\\n\\n');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-1.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature }
      })
    });
    const data = await r.json().catch(() => ({}));
    const content = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
    if (!r.ok || !content) throw new Error(data?.error?.message || 'Gemini API error');
    return content;
  }

  throw new Error(`Unsupported provider: ${provider}`);
}


async function searchWeb(context, apiKeys, llmCfg) {
  // DeepSeek "web_search" tool calling isn't reliably available via the public API.
  // We instead ask DeepSeek to provide a concise "recent context" summary.
  if (!llmCfg?.apiKey) return null;

  try {
    const searchQuery = `${context.topic} — summarize key developments in the last 24-48h and cite timeframes`;

    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 12000);
    const content = await llmChat({
      provider: llmCfg.provider,
      apiKey: llmCfg.apiKey,
      model: llmCfg.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ],
      temperature: 0.7,
      maxTokens: 1500
    });

    return parseAIResponse(content);
  } catch (error) {
    console.error('AI synthesis error:', error);
    return {
      latest: 'Unable to fetch latest information',
      keyNumbers: [],
      sentiment: 'Analysis unavailable',
      synthesis: error.message || 'Failed to synthesize information',
      warnings: ['AI analysis failed - showing limited data']
    };
  }
}

function parseAIResponse(content) {
  const sections = {
    latest: '',
    keyNumbers: [],
    sentiment: '',
    synthesis: '',
    warnings: []
  };
  
  // Parse each section
  const latestMatch = content.match(/📰 LATEST[^:]*:\s*([^📊⚠️💬🔍]*)/s);
  if (latestMatch) sections.latest = latestMatch[1].trim();
  
  const numbersMatch = content.match(/📊 KEY NUMBERS[^:]*:\s*([^📰⚠️💬🔍]*)/s);
  if (numbersMatch) {
    sections.keyNumbers = numbersMatch[1]
      .split('\n')
      .filter(line => line.trim().startsWith('-') || line.trim().startsWith('•'))
      .map(line => line.replace(/^[-•]\s*/, '').trim());
  }
  
  const sentimentMatch = content.match(/💬 WHAT PEOPLE ARE SAYING[^:]*:\s*([^📰📊⚠️🔍]*)/s);
  if (sentimentMatch) sections.sentiment = sentimentMatch[1].trim();
  
  const storyMatch = content.match(/🔍 THE REAL STORY[^:]*:\s*([^📰📊⚠️💬]*)/s);
  if (storyMatch) sections.synthesis = storyMatch[1].trim();
  
  const warningsMatch = content.match(/⚠️ WATCH OUT FOR[^:]*:\s*([^📰📊💬🔍]*)/s);
  if (warningsMatch) {
    sections.warnings = warningsMatch[1]
      .split('\n')
      .filter(line => line.trim().startsWith('-') || line.trim().startsWith('•'))
      .map(line => line.replace(/^[-•]\s*/, '').trim());
  }
  
  return sections;
}


function safeJsonParse(s) {
  try {
    const t = String(s || '').trim();
    const cleaned = t.replace(/^```(json)?/i, '').replace(/```$/,'').trim();
    return JSON.parse(cleaned);
  } catch (e) {
    return null;
  }
}

// -------------------------
// Polymarket integration
// -------------------------

function isPolymarketContext(context) {
  const d = String(context?.domain || '').toLowerCase();
  const u = String(context?.url || '').toLowerCase();
  return d.includes('polymarket.com') || u.includes('polymarket.com');
}

function extractPolymarketSlug(url) {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/\/event\/([^/?#]+)/i);
    if (m) return decodeURIComponent(m[1]);
  } catch (e) {}
  return null;
}

async function safeFetchJson(url, { timeoutMs = 12000 } = {}) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: controller.signal });
    const text = await r.text().catch(() => '');
    if (!r.ok) {
      const err = new Error(`HTTP ${r.status} for ${url}`);
      err.status = r.status;
      err.body = text?.slice(0, 1200);
      throw err;
    }
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(t);
  }
}

function parseJsonMaybe(val) {
  try {
    if (typeof val === 'string') return JSON.parse(val);
  } catch (e) {}
  return val;
}

function getYesNoProb(market) {
  const outcomes = parseJsonMaybe(market?.outcomes) || [];
  const prices = parseJsonMaybe(market?.outcomePrices) || [];
  const pairs = outcomes.map((o, i) => ({ outcome: String(o), price: Number(prices[i]) }))
    .filter(x => x.outcome && Number.isFinite(x.price));

  let yes = pairs.find(p => p.outcome.toLowerCase() === 'yes')?.price;
  let no = pairs.find(p => p.outcome.toLowerCase() === 'no')?.price;

  // Fallback: if only 2 outcomes, treat first as YES-ish.
  if (!Number.isFinite(yes) && pairs.length >= 1) yes = pairs[0].price;
  if (!Number.isFinite(no) && Number.isFinite(yes)) no = Math.max(0, 1 - yes);

  return {
    yesProb: Number.isFinite(yes) ? Math.max(0, Math.min(1, yes)) : null,
    noProb: Number.isFinite(no) ? Math.max(0, Math.min(1, no)) : null
  };
}

function pickFocusMarketFromEvent(event) {
  const markets = Array.isArray(event?.markets) ? event.markets : [];
  if (markets.length === 0) return null;

  // Prefer highest 24h volume, then total volume.
  const sorted = [...markets].sort((a, b) => {
    const av = Number(a.volume24hrClob ?? a.volume24hr ?? 0);
    const bv = Number(b.volume24hrClob ?? b.volume24hr ?? 0);
    if (bv !== av) return bv - av;
    return Number(b.volumeNum ?? b.volume ?? 0) - Number(a.volumeNum ?? a.volume ?? 0);
  });
  return sorted[0];
}

function summarizeWhalesFromBook(book, { top = 6 } = {}) {
  try {
    const bids = (book?.bids || []).map(x => ({ side: 'BID', price: Number(x.price), size: Number(x.size) }))
      .filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
    const asks = (book?.asks || []).map(x => ({ side: 'ASK', price: Number(x.price), size: Number(x.size) }))
      .filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));

    const all = bids.concat(asks).map(x => ({ ...x, notional: x.price * x.size }));
    all.sort((a, b) => b.notional - a.notional);
    return all.slice(0, top);
  } catch (e) {
    return [];
  }
}

// Polymarket state (in-memory)
const PolyState = {
  seriesByMarket: new Map(), // marketAssetId -> [{t,v}]
  lastBookByMarket: new Map(), // marketAssetId -> {ts, book}
  wallTracksByMarket: new Map(), // marketAssetId -> Map(priceStr -> track)
  alertCooldowns: new Map() // `${marketAssetId}:${type}` -> lastTs
};

function updateSeries(marketAssetId, mid) {
  if (!marketAssetId || !Number.isFinite(mid)) return;
  const now = Date.now();
  const arr = PolyState.seriesByMarket.get(marketAssetId) || [];
  arr.push({ t: now, v: mid });
  // keep last ~30m
  const cutoff = now - 30 * 60 * 1000;
  const next = arr.filter(p => p.t >= cutoff).slice(-900);
  PolyState.seriesByMarket.set(marketAssetId, next);
}

function computeSignalsBundle({ yesBook, noBook, yesAssetId, noAssetId, tradesNorm, settings }) {
  const now = Date.now();
  const yesSeries = PolyState.seriesByMarket.get(yesAssetId) || [];
  const noSeries = PolyState.seriesByMarket.get(noAssetId) || [];

  const yesSig = Signals.computeBookSignals(yesBook, yesSeries);
  const noSig = Signals.computeBookSignals(noBook, noSeries);

  // Whale print stats (5m)
  const t0 = now - 5 * 60 * 1000;
  const prints5 = (tradesNorm || []).filter(t => (t.ts ? t.ts * 1000 : 0) >= t0);
  const whaleMin = Number(settings?.polymarket?.whaleMinNotional ?? 5000);
  const whales5 = prints5.filter(t => (t.price * t.size) >= whaleMin);
  const netNotional5m = whales5.reduce((acc, t) => {
    const n = t.price * t.size;
    const s = String(t.side || '').includes('SELL') ? -1 : 1;
    return acc + (s * n);
  }, 0);

  // Orderbook velocity: compare top-N levels vs previous snapshot
  const lastSnap = PolyState.lastBookByMarket.get(yesAssetId);
  const prevBook = lastSnap?.book || null;
  const prevTs = lastSnap?.ts || 0;
  const dtSec = Math.max(0.5, (now - prevTs) / 1000);

  const topN = 12;
  const toKeyed = (levels) => (levels || []).slice(0, topN)
    .map(x => ({ p: Number(x.price), s: Number(x.size) }))
    .filter(x => Number.isFinite(x.p) && Number.isFinite(x.s));

  const curB = toKeyed(yesBook?.bids);
  const curA = toKeyed(yesBook?.asks);
  const prevB = toKeyed(prevBook?.bids);
  const prevA = toKeyed(prevBook?.asks);

  const diffCount = (cur, prev) => {
    let changes = 0;
    const prevMap = new Map(prev.map(x => [x.p.toFixed(6), x.s]));
    for (const c of cur) {
      const k = c.p.toFixed(6);
      const ps = prevMap.get(k);
      if (ps === undefined) changes++;
      else if (Math.abs(ps - c.s) / Math.max(1, c.s) > 0.05) changes++;
    }
    // disappeared levels
    const curSet = new Set(cur.map(x => x.p.toFixed(6)));
    for (const p of prev) {
      if (!curSet.has(p.p.toFixed(6))) changes++;
    }
    return changes;
  };

  const velocityRaw = (diffCount(curB, prevB) + diffCount(curA, prevA)) / dtSec;
  // Normalize roughly into 0-100
  const orderbookVelocity = Math.max(0, Math.min(100, (velocityRaw / 20) * 100));

  // Spoof vs Real tracking (alpha)
  const tracks = PolyState.wallTracksByMarket.get(yesAssetId) || new Map();
  PolyState.wallTracksByMarket.set(yesAssetId, tracks);

  const wallThresh = Math.max(whaleMin, 3000);
  const wallWindowMs = 60 * 1000;
  const priceEps = 0.003;

  const currentWalls = [];
  // consider both bids and asks for YES book
  for (const w of curB.concat(curA)) {
    const notional = w.p * w.s;
    if (notional >= wallThresh) currentWalls.push({ price: w.p, size: w.s, notional });
  }

  const seenThisTick = new Set();
  for (const w of currentWalls) {
    const key = w.price.toFixed(6);
    seenThisTick.add(key);
    const tr = tracks.get(key) || {
      price: w.price,
      firstSeen: now,
      lastSeen: now,
      maxNotional: w.notional,
      lastNotional: w.notional,
      state: 'ACTIVE',
      classification: null,
      printsNear: 0,
      lastMid: yesSig.mid
    };
    tr.lastSeen = now;
    tr.lastNotional = w.notional;
    tr.maxNotional = Math.max(tr.maxNotional, w.notional);
    tracks.set(key, tr);
  }

  // Update classifications for vanished walls
  for (const [key, tr] of tracks.entries()) {
    if (seenThisTick.has(key)) continue;

    // mark vanished if recently active
    if (tr.state === 'ACTIVE') {
      tr.state = 'VANISHED';
      tr.vanishedAt = now;
      tracks.set(key, tr);
    }

    // classify after a short window
    if (tr.state === 'VANISHED' && (now - tr.vanishedAt) >= 10_000 && (now - tr.vanishedAt) <= wallWindowMs) {
      const printsNear = (tradesNorm || []).filter(p => {
        const pts = p.ts ? p.ts * 1000 : 0;
        return pts >= (tr.vanishedAt - wallWindowMs) && pts <= (tr.vanishedAt + wallWindowMs) && Math.abs(p.price - tr.price) <= priceEps;
      });

      const midNow = yesSig.mid;
      const midThen = tr.lastMid;
      const midMove = (Number.isFinite(midNow) && Number.isFinite(midThen) && midThen) ? Math.abs((midNow - midThen) / midThen) * 100 : 0;

      if (printsNear.length >= 2 && midMove < 0.2) {
        tr.classification = 'ABSORPTION';
      } else if (printsNear.length >= 1) {
        tr.classification = 'REAL';
      } else {
        tr.classification = 'SPOOF';
      }
      tr.state = 'CLASSIFIED';
      tr.printsNear = printsNear.length;
      tracks.set(key, tr);
    }

    // cleanup old tracks
    if (tr.state === 'CLASSIFIED' && (now - tr.vanishedAt) > 5 * 60 * 1000) {
      tracks.delete(key);
    }
  }

  const classified = Array.from(tracks.values()).filter(t => t.state === 'CLASSIFIED');
  const counts = { REAL: 0, SPOOF: 0, ABSORPTION: 0 };
  for (const t of classified) {
    if (t.classification && counts[t.classification] !== undefined) counts[t.classification]++;
  }
  const denom = counts.REAL + counts.SPOOF + counts.ABSORPTION;
  const spoofScore = denom ? Math.round((counts.SPOOF / denom) * 100) : 0;
  const spoofExplanation = denom
    ? (spoofScore >= 70
        ? 'High spoofing: large walls appear then disappear without prints.'
        : spoofScore >= 35
          ? 'Mixed: some walls confirm with prints, some vanish.'
          : 'Mostly real: large walls tend to confirm with prints or absorption.')
    : 'Not enough wall history yet.';

  const cliffYes = Signals.detectLiquidityCliff({ d1: yesSig.depth1Pct, d5: yesSig.depth5Pct, d10: yesSig.depth10Pct });
  const cliffNo = Signals.detectLiquidityCliff({ d1: noSig.depth1Pct, d5: noSig.depth5Pct, d10: noSig.depth10Pct });

  const marketState = yesSig.marketState;

  return {
    yesMid: yesSig.mid,
    noMid: noSig.mid,
    midprice: yesSig.mid,
    spreadPct: yesSig.spreadPct,

    yesDepth1PctBidNotional: yesSig.depth1Pct.bidNotional,
    yesDepth1PctAskNotional: yesSig.depth1Pct.askNotional,
    yesDepth5PctBidNotional: yesSig.depth5Pct.bidNotional,
    yesDepth5PctAskNotional: yesSig.depth5Pct.askNotional,
    yesDepth10PctBidNotional: yesSig.depth10Pct.bidNotional,
    yesDepth10PctAskNotional: yesSig.depth10Pct.askNotional,

    noDepth1PctBidNotional: noSig.depth1Pct.bidNotional,
    noDepth1PctAskNotional: noSig.depth1Pct.askNotional,
    noDepth5PctBidNotional: noSig.depth5Pct.bidNotional,
    noDepth5PctAskNotional: noSig.depth5Pct.askNotional,
    noDepth10PctBidNotional: noSig.depth10Pct.bidNotional,
    noDepth10PctAskNotional: noSig.depth10Pct.askNotional,

    yesImbalancePct: ((yesSig.depth1Pct.bidNotional - yesSig.depth1Pct.askNotional) / Math.max(1, (yesSig.depth1Pct.bidNotional + yesSig.depth1Pct.askNotional)) * 100),
    noImbalancePct: ((noSig.depth1Pct.bidNotional - noSig.depth1Pct.askNotional) / Math.max(1, (noSig.depth1Pct.bidNotional + noSig.depth1Pct.askNotional)) * 100),

    momentum1m: yesSig.momentum1m,
    momentum5m: yesSig.momentum5m,
    momentum15m: yesSig.momentum15m,
    volatility5m: yesSig.volatility5m,

    orderbookVelocity,
    whalePrintCount5m: whales5.length,
    whalePrintNetNotional5m: netNotional5m,
    spoofScore,
    spoofExplanation,
    spoofCounts: counts,
    marketState,

    liquidityCliff: (cliffYes || cliffNo)
  };
}

async function fetchPolymarketBundle(context) {
  const slug = extractPolymarketSlug(context?.url || '');
  if (!slug) {
    return { slug: null, error: 'Not a Polymarket event URL (expected /event/{slug}).' };
  }

  const gammaBase = 'https://gamma-api.polymarket.com';
  const clobBase = 'https://clob.polymarket.com';

  // 1) Event details (contains markets array for grouped events)
  let event = null;
  try {
    const arr = await safeFetchJson(`${gammaBase}/events?slug=${encodeURIComponent(slug)}`);
    event = Array.isArray(arr) ? arr[0] : null;
  } catch (e) {
    console.warn('Polymarket event fetch failed:', e);
  }

  // 2) Fallback: sometimes slug is a direct market slug
  let focusMarket = null;
  if (!event) {
    try {
      const arr = await safeFetchJson(`${gammaBase}/markets?slug=${encodeURIComponent(slug)}`);
      focusMarket = Array.isArray(arr) ? arr[0] : null;
    } catch (e) {
      console.warn('Polymarket market-by-slug fetch failed:', e);
    }
  } else {
    focusMarket = pickFocusMarketFromEvent(event);
  }

  if (!focusMarket) {
    return { slug, eventTitle: event?.title || null, error: 'No market found for this Polymarket page.' };
  }

  const clobTokenIds = parseJsonMaybe(focusMarket?.clobTokenIds) || [];
  const yesTokenId = clobTokenIds?.[0] ? String(clobTokenIds[0]) : null;
  const noTokenId = clobTokenIds?.[1] ? String(clobTokenIds[1]) : null;

  const probs = getYesNoProb(focusMarket);

  // 3) Price history (CLOB expects market=<asset_id>, not gamma market id)
  let priceHistory = [];
  if (yesTokenId) {
    try {
      const hist = await safeFetchJson(`${clobBase}/prices-history?market=${encodeURIComponent(yesTokenId)}&interval=1h`);
      priceHistory = Array.isArray(hist?.history) ? hist.history : [];
    } catch (e) {
      console.warn('Polymarket prices-history failed:', e);
    }
  }

  // 4) Orderbooks (free)
  let yesBook = null;
  let noBook = null;
  if (yesTokenId) {
    try { yesBook = await safeFetchJson(`${clobBase}/book?token_id=${encodeURIComponent(yesTokenId)}`); } catch (e) {}
  }
  if (noTokenId) {
    try { noBook = await safeFetchJson(`${clobBase}/book?token_id=${encodeURIComponent(noTokenId)}`); } catch (e) {}
  }

  // 5) Recent trades (authenticated when creds exist; fallback silently)
  let trades = null;
  let tradesError = null;
  let tradesAuthenticated = false;

  try {
    const settings = Storage ? await Storage.getSettings() : { polymarket: {} };
    const creds = Storage ? await Storage.getPolymarketCreds() : { apiKey: '', apiSecret: '', apiPassphrase: '' };

    if (yesTokenId) {
      let tradesYesRaw = null;
      let tradesNoRaw = null;

      if (Storage?.hasPolymarketCreds(creds)) {
        try {
          const headersYes = await PolyAuth.buildHeaders({
            apiKey: creds.apiKey,
            apiSecret: creds.apiSecret,
            apiPassphrase: creds.apiPassphrase,
            method: 'GET',
            requestPath: `/trades?market=${encodeURIComponent(yesTokenId)}&limit=100`
          });
          tradesYesRaw = await PolyTrades.getTrades({ marketAssetId: yesTokenId, limit: 100, authHeaders: headersYes });

          if (noTokenId) {
            const headersNo = await PolyAuth.buildHeaders({
              apiKey: creds.apiKey,
              apiSecret: creds.apiSecret,
              apiPassphrase: creds.apiPassphrase,
              method: 'GET',
              requestPath: `/trades?market=${encodeURIComponent(noTokenId)}&limit=100`
            });
            tradesNoRaw = await PolyTrades.getTrades({ marketAssetId: noTokenId, limit: 100, authHeaders: headersNo });
          }

          tradesAuthenticated = true;
        } catch (e) {
          tradesAuthenticated = false;
        }
      }

      if (!tradesAuthenticated) {
        // unauth attempt (may still 401) - silent fallback
        try { tradesYesRaw = await safeFetchJson(`${clobBase}/trades?market=${encodeURIComponent(yesTokenId)}&limit=100`); } catch (e) { tradesYesRaw = null; }
        try { if (noTokenId) tradesNoRaw = await safeFetchJson(`${clobBase}/trades?market=${encodeURIComponent(noTokenId)}&limit=100`); } catch (e) { tradesNoRaw = null; }
      }

      trades = { yes: tradesYesRaw, no: tradesNoRaw };

      // Normalize trades and update series/signal state
      const tradesNorm = [];
      if (tradesYesRaw) tradesNorm.push(...PolyTrades.normalizeTrades(tradesYesRaw).map(t => ({ ...t, outcome: 'YES', marketAssetId: yesTokenId })));
      if (tradesNoRaw) tradesNorm.push(...PolyTrades.normalizeTrades(tradesNoRaw).map(t => ({ ...t, outcome: 'NO', marketAssetId: noTokenId })));

      // Update rolling series (YES and NO) using their own mids
      const tmpYes = Signals.computeBookSignals(yesBook, PolyState.seriesByMarket.get(yesTokenId) || []);
      if (Number.isFinite(tmpYes.mid)) updateSeries(yesTokenId, tmpYes.mid);
      if (noTokenId) {
        const tmpNo = Signals.computeBookSignals(noBook, PolyState.seriesByMarket.get(noTokenId) || []);
        if (Number.isFinite(tmpNo.mid)) updateSeries(noTokenId, tmpNo.mid);
      }

      // Keep last YES book snapshot for spoof/velocity baseline
      PolyState.lastBookByMarket.set(yesTokenId, { ts: Date.now(), book: yesBook });

      const signals = computeSignalsBundle({
        yesBook,
        noBook,
        yesAssetId: yesTokenId,
        noAssetId: noTokenId,
        tradesNorm,
        settings
      });

      // Alerts + logging
      try {
        if (settings?.polymarket?.enableAlerts) {
          const muted = settings.polymarket.mutedMarkets || {};
          const isMuted = !!muted[String(yesTokenId)];
          if (!isMuted) {
            PolyState.alertCooldowns = PolyState.alertCooldowns || new Map();
            const cd = Math.max(10, Number(settings.polymarket.alertCooldownSec ?? 120)) * 1000;

            const canFire = (type) => {
              const key = `${yesTokenId}:${type}`;
              const last = PolyState.alertCooldowns.get(key) || 0;
              if ((Date.now() - last) < cd) return false;
              PolyState.alertCooldowns.set(key, Date.now());
              return true;
            };

            const whaleThresh = Number(settings.polymarket.alertWhaleNotional ?? 5000);
            const whalePrint = tradesNorm.find(t => (t.price * t.size) >= whaleThresh);
            if (whalePrint && canFire('whale')) {
              Alerts.notify('Context Pop: Whale print', `Notional ~$${Math.round(whalePrint.price * whalePrint.size)} at ${whalePrint.price.toFixed(3)}`);
            }

            if (signals?.spoofScore >= Number(settings.polymarket.alertSpoofScore ?? 75) && canFire('spoof')) {
              Alerts.notify('Context Pop: Spoofing spike', `Spoof score ${Math.round(signals.spoofScore)}`);
            }

            if (signals?.liquidityCliff && settings.polymarket.alertLiquidityCliff && canFire('cliff')) {
              Alerts.notify('Context Pop: Liquidity cliff', 'Depth collapses beyond top levels');
            }
          }
        }

        if (settings?.polymarket?.enableLogging) {
          await Logger.addSnapshot({
            ts: Date.now(),
            marketAssetId: yesTokenId,
            signals,
            whalePrintSummary: {
              count5m: signals.whalePrintCount5m,
              netNotional5m: signals.whalePrintNetNotional5m
            },
            prediction: null
          });
        }
      } catch (e) {
        // non-fatal
      }

      // Attach signals to bundle
      var __signalsToAttach = signals;
      var __tradesNormToAttach = tradesNorm;
      var __settingsToAttach = settings;
      var __tradesAuthToAttach = tradesAuthenticated;

      // these vars are used below in the return object
      // eslint-disable-next-line no-unused-vars
      signals;
      // eslint-disable-next-line no-unused-vars
      tradesNorm;
      // eslint-disable-next-line no-unused-vars
      settings;
    }

    // NOTE: signals/tradesNorm are attached in return object below via closure vars.
  } catch (e) {
    // ignore
  }

  const topMarkets = Array.isArray(event?.markets)
    ? event.markets
        .filter(m => m?.active)
        .map(m => {
          const p = getYesNoProb(m);
          return {
            id: String(m.id),
            slug: m.slug,
            label: m.groupItemTitle || m.question,
            yesProb: p.yesProb,
            volume24hr: Number(m.volume24hrClob ?? m.volume24hr ?? 0),
            liquidity: Number(m.liquidityClob ?? m.liquidityNum ?? m.liquidity ?? 0)
          };
        })
        .sort((a, b) => (b.volume24hr - a.volume24hr))
        .slice(0, 8)
    : [];

  // Backtest summaries (from local logger)
  let backtest24h = null;
  let backtest7d = null;
  try {
    backtest24h = await Logger.backtestSummary({ windowMs: 24 * 3600000 });
    backtest7d = await Logger.backtestSummary({ windowMs: 7 * 24 * 3600000 });
  } catch (e) {}

  return {
    slug,
    kind: event ? 'event' : 'market',
    eventTitle: event?.title || null,
    eventDescription: event?.description || null,
    url: context?.url || null,
    backtest: { last24h: backtest24h, last7d: backtest7d },
    settings: (typeof __settingsToAttach !== 'undefined') ? __settingsToAttach?.polymarket : null,
    focusMarket: {
      id: String(focusMarket.id),
      slug: focusMarket.slug,
      question: focusMarket.question || focusMarket.title || null,
      groupItemTitle: focusMarket.groupItemTitle || null,
      yesProb: probs.yesProb,
      noProb: probs.noProb,
      volume: Number(focusMarket.volumeClob ?? focusMarket.volumeNum ?? focusMarket.volume ?? 0),
      volume24hr: Number(focusMarket.volume24hrClob ?? focusMarket.volume24hr ?? 0),
      liquidity: Number(focusMarket.liquidityClob ?? focusMarket.liquidityNum ?? focusMarket.liquidity ?? 0),
      spread: Number(focusMarket.spread ?? 0),
      lastTradePrice: Number(focusMarket.lastTradePrice ?? NaN),
      bestBid: Number(focusMarket.bestBid ?? NaN),
      bestAsk: Number(focusMarket.bestAsk ?? NaN),
      yesTokenId,
      noTokenId
    },
    priceHistory,
    orderbooks: {
      yes: yesBook,
      no: noBook,
      whales: {
        yes: summarizeWhalesFromBook(yesBook),
        no: summarizeWhalesFromBook(noBook)
      }
    },
    trades,
    tradesError,
    tradesAuthenticated: (typeof __tradesAuthToAttach === 'boolean') ? __tradesAuthToAttach : false,
    tradesNorm: (typeof __tradesNormToAttach !== 'undefined') ? __tradesNormToAttach : [],
    signals: (typeof __signalsToAttach !== 'undefined') ? __signalsToAttach : null,
    topMarkets
  };
}

function parseAiJsonFlexible(content) {
  try {
    if (content == null) return null;
    if (typeof content === 'object') return content;

    let s = String(content).trim();

    // Strip common markdown code fences: ```json ... ``` or ``` ... ```
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

    // If there's extra text, attempt to extract the first JSON object
    const firstBrace = s.indexOf('{');
    const lastBrace = s.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      const candidate = s.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate);
      } catch (e) {
        // fallthrough
      }
    }

    // Direct parse attempt
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}

async function synthesizePolymarketPrediction(poly, llmCfg) {
  try {
    const m = poly?.focusMarket || {};

    const signals = poly?.signals || null;

    // Only include price-relevant walls near mid (ignore extreme far-away levels)
    const wallPct = 15; // % from mid
    const nearWalls = (walls, mid) => {
      if (!Number.isFinite(mid) || !Array.isArray(walls)) return [];
      const lo = mid * (1 - wallPct / 100);
      const hi = mid * (1 + wallPct / 100);
      return walls
        .filter(w => Number.isFinite(w?.price) && w.price >= lo && w.price <= hi)
        .sort((a, b) => (b.notional - a.notional))
        .slice(0, 3);
    };

    const topWalls = {
      yes: nearWalls(poly?.orderbooks?.whales?.yes || [], signals?.yesMid ?? signals?.midprice),
      no: nearWalls(poly?.orderbooks?.whales?.no || [], signals?.noMid ?? signals?.midprice)
    };

    const topPrints = (poly?.tradesNorm || [])
      .map(t => ({
        ts: t.ts,
        side: t.side,
        price: t.price,
        size: t.size,
        notional: t.price * t.size
      }))
      .sort((a, b) => b.notional - a.notional)
      .slice(0, 3);

    const payload = {
      marketTitle: poly?.eventTitle || m.question || '',
      description: poly?.eventDescription || '',
      odds: {
        yesProb: m.yesProb,
        noProb: m.noProb
      },
      signals,
      topWhaleWalls: topWalls,
      topWhalePrints: topPrints
    };

    const system = `You are a market microstructure assistant for Polymarket. You receive a single JSON payload containing market info and computed signals derived from orderbook depth and executed trades. Your job is to output ONE and ONLY ONE valid JSON object matching the required schema. Do not include markdown, code fences, backticks, explanations, or any text outside the JSON object.

Rules:
Output must be a single JSON object. First character must be { and last character must be }.
Use only the required keys: bet, confidencePct, positionSize, reasoningBullets, keyRisks.
bet must be exactly "BET YES" or "BET NO".
positionSize must be exactly "Small", "Medium", or "Large".
confidencePct must be a number between 0 and 100.
reasoningBullets must be 3-6 short bullets grounded in the provided signals (orderbook imbalance, spoofScore, depth, spread, momentum, whale prints).
keyRisks must be 2-5 short bullets about what could invalidate the bet (spoofing, low liquidity cliffs, regime change, sudden news, widening spread).

Decision guidance:
Prefer BET YES when: sustained positive momentum, bid depth > ask depth, low spoofScore, whalePrintNetNotional positive, stable spread.
Prefer BET NO when: sustained negative momentum, ask walls dominate, high spoofScore or frequent spoofing, whalePrintNetNotional negative, liquidity cliffs near current price.
If signals conflict, lower confidence and choose "Small".

Guardrails:
- Do NOT cite far-away walls outside ~15% of mid as meaningful support/resistance.
- Treat thin/illiquid markets as high uncertainty; prefer lower confidence and "Small".`;

    const schemaHint = {
      bet: 'BET YES',
      confidencePct: 0,
      positionSize: 'Small',
      reasoningBullets: ['...'],
      keyRisks: ['...']
    };

    async function call(messages) {
      const resp = await fetch('https://api.deepseek.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${keys.deepseek}`
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages,
          temperature: 0.2,
          max_tokens: 650
        })
      });
      const j = await resp.json().catch(() => ({}));
      return j?.choices?.[0]?.message?.content ?? '';
    }

    function validate(obj) {
      if (!obj || typeof obj !== 'object') return null;
      const bet = obj.bet;
      const positionSize = obj.positionSize;
      const confidencePct = Number(obj.confidencePct);
      const reasoningBullets = obj.reasoningBullets;
      const keyRisks = obj.keyRisks;
      if (!['BET YES', 'BET NO'].includes(bet)) return null;
      if (!['Small', 'Medium', 'Large'].includes(positionSize)) return null;
      if (!Number.isFinite(confidencePct) || confidencePct < 0 || confidencePct > 100) return null;
      if (!Array.isArray(reasoningBullets) || reasoningBullets.length < 3 || reasoningBullets.length > 6) return null;
      if (!Array.isArray(keyRisks) || keyRisks.length < 2 || keyRisks.length > 5) return null;
      const extraKeys = Object.keys(obj).filter(k => !['bet', 'confidencePct', 'positionSize', 'reasoningBullets', 'keyRisks'].includes(k));
      if (extraKeys.length) return null;
      return obj;
    }

    const user = `Payload (JSON):\n${JSON.stringify(payload)}\n\nReturn ONLY JSON matching this schema (example keys):\n${JSON.stringify(schemaHint)}`;

    let content = await call([
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]);

    console.log('Polymarket AI raw content (first 800 chars):', String(content).slice(0, 800));

    let parsed = parseAiJsonFlexible(content);
    let valid = validate(parsed);

    if (!valid) {
      // Retry once with repair prompt
      const repair = `Your previous response was invalid. Output ONLY a single JSON object, no markdown, no extra keys, first char '{' last char '}'. Fix it to match the required schema exactly.`;
      content = await call([
        { role: 'system', content: system },
        { role: 'user', content: user },
        { role: 'user', content: repair }
      ]);

      console.log('Polymarket AI repair raw (first 800 chars):', String(content).slice(0, 800));
      parsed = parseAiJsonFlexible(content);
      valid = validate(parsed);
    }

    if (valid) {
      // Thin market confidence penalty
      const liq = Number(m.liquidity);
      if (Number.isFinite(liq) && liq < 50000) {
        valid.positionSize = 'Small';
        valid.confidencePct = Math.min(valid.confidencePct, 55);
        // keep bullets as-is
      }
      return valid;
    }

    // Safe fallback
    return {
      bet: 'BET NO',
      confidencePct: 50,
      positionSize: 'Small',
      reasoningBullets: ['Signals were unavailable or inconsistent.', 'Falling back to low-confidence recommendation.', 'Reduce size due to uncertainty.'],
      keyRisks: ['Model output invalid', 'Low data quality', 'Regime change']
    };
  } catch (e) {
    console.error('synthesizePolymarketPrediction failed:', e);
    return {
      bet: 'BET NO',
      confidencePct: 50,
      positionSize: 'Small',
      reasoningBullets: ['AI prediction unavailable (error).', 'Use orderbook-only signals.','Keep risk small.'],
      keyRisks: ['AI call failed', 'Low liquidity']
    };
  }
}

// Listen for extension icon click (only if no popup is set)
chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, { action: 'toggleOverlay' });
});

// Track usage statistics
function incrementUsage() {
  chrome.storage.local.get(['usage'], (result) => {
    const today = new Date().toDateString();
    let usage = result.usage || {};
    usage[today] = (usage[today] || 0) + 1;
    chrome.storage.local.set({ usage });
  });
}