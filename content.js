// Context Pop Content Script
(function() {
  let overlay = null;
  let isLoading = false;

  // Listen for keyboard shortcut
  document.addEventListener('keydown', async (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'K') {
      e.preventDefault();
      toggleOverlay();
    }
  });

  // Listen for messages from background script
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'toggleOverlay') {
      toggleOverlay();
    }
    return true;
  });

  function toggleOverlay() {
    if (overlay) {
      closeOverlay();
    } else {
      openOverlay();
    }
  }

  function sendMessageSafe(message) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const err = chrome.runtime.lastError;
          if (err) {
            // Usually: "The message port closed before a response was received" when SW crashed
            return reject(new Error(err.message || 'Message failed'));
          }
          resolve(response);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  async function openOverlay() {
    if (isLoading) return;


    // Get context from the page
    const context = extractContext();

    // Create overlay
    overlay = createOverlayElement(context);
    document.body.appendChild(overlay);

    // Ensure loading UI is visible (compat shim if older code calls showLoading())
    showLoading();

    // Focus trap
    overlay.focus();
    
    // Add escape key listener
    const escapeListener = (e) => {
      if (e.key === 'Escape') {
        closeOverlay();
        document.removeEventListener('keydown', escapeListener);
      }
    };
    document.addEventListener('keydown', escapeListener);
    
    // Click outside to close
    const clickOutsideListener = (e) => {
      if (!overlay.contains(e.target)) {
        closeOverlay();
        document.removeEventListener('click', clickOutsideListener);
      }
    };
    setTimeout(() => {
      document.addEventListener('click', clickOutsideListener);
    }, 100);

    // Mode buttons (Latest news vs Deep poly analysis)
    const modeButtons = Array.from(overlay.querySelectorAll('[data-cp-mode]'));
    let activeMode = null;

    const setActiveModeUI = (mode) => {
      activeMode = mode;
      modeButtons.forEach((b) => b.classList.toggle('active', b.dataset.cpMode === mode));
    };

    const requestMode = async (mode) => {
      if (!overlay) return;
      if (isLoading) return;

      setActiveModeUI(mode);
      isLoading = true;

      // Loading skeleton
      const sectionsDiv = overlay.querySelector('.context-pop-sections');
      if (sectionsDiv) sectionsDiv.innerHTML = createSkeletonContent();

      try {
        const response = await sendMessageSafe({
          action: 'fetchContext',
          mode,
          context
        });

        if (!response) {
          showError('Background service did not respond. Try reloading the extension.');
        } else if (response.error) {
          showError(response.error);
        } else {
          updateOverlayContent(response.data);
        }
      } catch (error) {
        console.error('Context Pop sendMessage error:', error);
        // Pull last background error for a user-visible hint
        try {
          const diag = await new Promise((resolve) => {
            chrome.storage.local.get(['lastError'], (r) => resolve(r.lastError));
          });
          if (diag) {
            showError(`Failed to fetch. Details: ${diag.message} (${diag.ts})`);
          } else {
            showError('Failed to fetch. Please reload the extension and try again.');
          }
        } catch (e) {
          showError('Failed to fetch. Please reload the extension and try again.');
        }
      } finally {
        isLoading = false;
      }
    };

    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => requestMode(btn.dataset.cpMode));
    });

    // Default mode: Polymarket pages open in poly mode; everything else defaults to news.
    const defaultMode = String(window.location.hostname || '').toLowerCase().includes('polymarket.com') ? 'poly' : 'news';
    requestMode(defaultMode);
  }

  function closeOverlay() {
    if (!overlay) return;
    
    overlay.classList.add('closing');
    setTimeout(() => {
      if (overlay && overlay.parentNode) {
        overlay.parentNode.removeChild(overlay);
      }
      overlay = null;
    }, 300);
  }

  function extractContext() {
    const context = {
      url: window.location.href,
      domain: window.location.hostname,
      path: window.location.pathname,
      title: document.title,
      selectedText: window.getSelection().toString().trim(),
      timestamp: new Date().toISOString()
    };

    // Extract domain-specific context
    const domain = window.location.hostname;
    
    // Stock/Finance sites
    if (domain.includes('finance.yahoo') || domain.includes('marketwatch') || 
        domain.includes('bloomberg') || domain.includes('seekingalpha')) {
      const ticker = extractTicker();
      if (ticker) context.ticker = ticker;
      context.type = 'stock';
    }
    
    // Crypto sites
    if (domain.includes('coinmarketcap') || domain.includes('coingecko') || 
        domain.includes('coinbase') || domain.includes('binance')) {
      const crypto = extractCrypto();
      if (crypto) context.crypto = crypto;
      context.type = 'crypto';
    }
    
    // Prediction markets
    if (domain.includes('polymarket') || domain.includes('manifold') || 
        domain.includes('metaculus')) {
      context.type = 'prediction_market';
      const market = extractMarketTitle();
      if (market) context.market = market;
    }

    // Auto-detect tickers in selected text or page
    if (!context.ticker && !context.crypto) {
      const text = context.selectedText || document.body.innerText.substring(0, 5000);
      
      // Stock tickers
      const tickerMatch = text.match(/\$([A-Z]{1,5})\b/);
      if (tickerMatch) context.ticker = tickerMatch[1];
      
      // Crypto symbols
      const cryptoMatch = text.match(/\b(BTC|ETH|SOL|DOGE|ADA|DOT|AVAX|MATIC|LINK|UNI)\b/);
      if (cryptoMatch) context.crypto = cryptoMatch[1];
    }

    // Extract main topic/entity
    if (context.selectedText) {
      context.topic = context.selectedText.substring(0, 100);
    } else if (context.ticker) {
      context.topic = `$${context.ticker} stock`;
    } else if (context.crypto) {
      context.topic = `${context.crypto} cryptocurrency`;
    } else if (context.market) {
      context.topic = context.market;
    } else {
      // Use page title as fallback
      context.topic = document.title.substring(0, 100);
    }

    return context;
  }

  function extractTicker() {
    // Try various methods to find ticker symbol
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      const match = ogTitle.content.match(/\(([A-Z]{1,5})\)/);
      if (match) return match[1];
    }
    
    // Yahoo Finance specific
    const yahooTicker = document.querySelector('[data-symbol]');
    if (yahooTicker) return yahooTicker.dataset.symbol;
    
    // Look in URL
    const urlMatch = window.location.href.match(/symbol=([A-Z]+)|quote\/([A-Z]+)/);
    if (urlMatch) return urlMatch[1] || urlMatch[2];
    
    return null;
  }

  function extractCrypto() {
    // Try to find crypto symbol
    const symbols = ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'DOGE', 'ADA', 'AVAX', 'DOT', 'MATIC'];
    
    for (const symbol of symbols) {
      if (document.body.innerText.includes(symbol + '/USD') || 
          document.body.innerText.includes(symbol + ' price')) {
        return symbol;
      }
    }
    
    return null;
  }

  function extractMarketTitle() {
    // Polymarket specific
    const polyTitle = document.querySelector('h1');
    if (polyTitle) return polyTitle.innerText.trim();
    
    return null;
  }

  function createOverlayElement(context) {
    const div = document.createElement('div');
    div.className = 'context-pop-overlay';
    div.setAttribute('tabindex', '-1');
    
    div.innerHTML = `
      <div class="context-pop-header">
        <h2 class="context-pop-title">
          <span>🔍</span>
          Context Pop
        </h2>
        <button class="context-pop-close" aria-label="Close">×</button>
      </div>
      
      <div class="context-pop-context">
        <strong>Analyzing:</strong> ${escapeHtml(context.topic)}
      </div>

      <div class="cp-modebar" role="group" aria-label="Context Pop mode">
        <button class="cp-mode-btn" data-cp-mode="news" type="button">Latest news</button>
        <button class="cp-mode-btn" data-cp-mode="poly" type="button">Deep poly analysis</button>
      </div>

      <div class="context-pop-sections">
        ${createSkeletonContent()}
      </div>
    `;
    
    // Add close button handler
    div.querySelector('.context-pop-close').addEventListener('click', closeOverlay);
    
    return div;
  }

  function showLoading() {
    // We always render skeletons immediately via createOverlayElement().
    // This exists to avoid ReferenceErrors if any stale code path calls showLoading().
    if (!overlay) return;
    const sectionsDiv = overlay.querySelector('.context-pop-sections');
    if (sectionsDiv && !sectionsDiv.innerHTML.trim()) {
      sectionsDiv.innerHTML = createSkeletonContent();
    }
  }

  function createSkeletonContent() {
    return `
      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">📰</span>
          <h3 class="context-pop-section-title">Latest News</h3>
        </div>
        <div class="context-pop-section-content">
          <div class="context-pop-skeleton title"></div>
          <div class="context-pop-skeleton content"></div>
          <div class="context-pop-skeleton content short"></div>
        </div>
      </div>
      
      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">📊</span>
          <h3 class="context-pop-section-title">Key Numbers</h3>
        </div>
        <div class="context-pop-section-content">
          <div class="context-pop-skeleton content"></div>
          <div class="context-pop-skeleton content short"></div>
        </div>
      </div>
      
      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">💬</span>
          <h3 class="context-pop-section-title">Social Sentiment</h3>
        </div>
        <div class="context-pop-section-content">
          <div class="context-pop-skeleton content"></div>
          <div class="context-pop-skeleton content"></div>
        </div>
      </div>
      
      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">🔍</span>
          <h3 class="context-pop-section-title">AI Analysis</h3>
        </div>
        <div class="context-pop-section-content">
          <div class="context-pop-skeleton content"></div>
          <div class="context-pop-skeleton content"></div>
          <div class="context-pop-skeleton content short"></div>
        </div>
      </div>
    `;
  }

  function fmtMoney(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
    return `$${v.toFixed(0)}`;
  }

  function fmtPct(p) {
    if (!Number.isFinite(p)) return '—';
    return `${(p * 100).toFixed(2)}%`;
  }

  function fmtMaybePct(v) {
    if (v == null || !Number.isFinite(Number(v))) return 'insufficient';
    return `${Number(v).toFixed(2)}%`;
  }

  function fmtMaybeNum(v) {
    if (v == null || !Number.isFinite(Number(v))) return 'insufficient';
    return String(Number(v).toFixed(3));
  }

  function renderPolymarket(sectionsDiv, poly, prediction) {
    const m = poly.focusMarket || {};
    const yes = Number(m.yesProb);
    const no = Number(m.noProb);

    const title = poly.eventTitle || m.question || 'Polymarket';
    const subtitle = m.groupItemTitle ? m.question : null;

    const chartId = 'cp-poly-chart';

    const whalesYes = poly?.orderbooks?.whales?.yes || [];
    const whalesNo = poly?.orderbooks?.whales?.no || [];

    const topMarkets = Array.isArray(poly.topMarkets) ? poly.topMarkets : [];

    sectionsDiv.innerHTML = `
      <div class="cp-poly-hero">
        <div class="cp-poly-brand">Polymarket</div>
        <div class="cp-poly-title">${escapeHtml(title)}</div>
        ${subtitle ? `<div class="cp-poly-subtitle">${escapeHtml(subtitle)}</div>` : ''}
        ${poly.slug ? `<div class="cp-poly-meta">slug: <span class="cp-mono">${escapeHtml(poly.slug)}</span></div>` : ''}
        <div class="cp-poly-meta">Trades: <strong>${poly.tradesAuthenticated ? 'Authenticated' : 'Orderbook-only (no auth)'}</strong></div>
      </div>

      <div class="context-pop-card">
        <div class="cp-poly-gauges">
          <div class="cp-poly-gauge">
            <div class="cp-poly-gauge-label">YES</div>
            <div class="cp-poly-gauge-svg">${Viz.gaugeSVG(Number.isFinite(yes) ? yes : 0)}</div>
          </div>
          <div class="cp-poly-gauge">
            <div class="cp-poly-gauge-label">NO</div>
            <div class="cp-poly-gauge-svg">${Viz.gaugeSVG(Number.isFinite(no) ? no : (Number.isFinite(yes) ? (1 - yes) : 0))}</div>
          </div>
        </div>
      </div>

      <div class="context-pop-grid2">
        <div class="context-pop-card">
          <div class="cp-stat-label">24h Volume</div>
          <div class="cp-stat-value">${fmtMoney(m.volume24hr)}</div>
          <div class="cp-stat-sub">Total: ${fmtMoney(m.volume)}</div>
        </div>
        <div class="context-pop-card">
          <div class="cp-stat-label">Liquidity</div>
          <div class="cp-stat-value">${fmtMoney(m.liquidity)}</div>
          <div class="cp-stat-sub">Spread: ${Number.isFinite(m.spread) ? `${m.spread}%` : '—'}</div>
        </div>
      </div>

      <div class="context-pop-card">
        <div class="cp-poly-section-title">Price (YES token) — last ~60h</div>
        <canvas id="${chartId}" class="cp-poly-spark" height="52"></canvas>
        <div class="cp-poly-minirow">
          <div>Best bid: <span class="cp-mono">${Number.isFinite(m.bestBid) ? m.bestBid.toFixed(3) : '—'}</span></div>
          <div>Best ask: <span class="cp-mono">${Number.isFinite(m.bestAsk) ? m.bestAsk.toFixed(3) : '—'}</span></div>
          <div>Last: <span class="cp-mono">${Number.isFinite(m.lastTradePrice) ? m.lastTradePrice.toFixed(3) : '—'}</span></div>
        </div>
      </div>

      ${topMarkets.length ? `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">📚</span>
            <h3 class="context-pop-section-title">Top markets (by 24h volume)</h3>
          </div>
          <div class="context-pop-section-content">
            <div class="cp-poly-marketlist">
              ${topMarkets.map(x => `
                <div class="cp-poly-marketrow">
                  <div class="cp-poly-marketname">${escapeHtml(x.label || x.slug || x.id)}</div>
                  <div class="cp-poly-marketmeta">
                    <span class="cp-pill">YES ${fmtPct(x.yesProb)}</span>
                    <span class="cp-pill">24h ${fmtMoney(x.volume24hr)}</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      ` : ''}

      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">🐋</span>
          <h3 class="context-pop-section-title">Whale detector (orderbook)</h3>
        </div>
        <div class="context-pop-section-content">
          <div class="cp-poly-whales">
            <div class="cp-poly-whale-col">
              <div class="cp-poly-whale-head">YES book</div>
              ${renderWhaleList(whalesYes)}
            </div>
            <div class="cp-poly-whale-col">
              <div class="cp-poly-whale-head">NO book</div>
              ${renderWhaleList(whalesNo)}
            </div>
          </div>
        </div>
      </div>

      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">🧾</span>
          <h3 class="context-pop-section-title">Whale Prints (Executed Trades)</h3>
        </div>
        <div class="context-pop-section-content">
          ${renderWhalePrints(poly)}
        </div>
      </div>

      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">🧠</span>
          <h3 class="context-pop-section-title">Liquidity + Market State</h3>
        </div>
        <div class="context-pop-section-content">
          ${renderLiquidityAndState(poly)}
        </div>
      </div>

      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">🤖</span>
          <h3 class="context-pop-section-title">AI Prediction</h3>
        </div>
        <div class="context-pop-section-content">
          ${renderPrediction(prediction)}
        </div>
      </div>
    `;

    // Render chart
    try {
      const canvas = document.getElementById(chartId);
      const history = Array.isArray(poly.priceHistory) ? poly.priceHistory : [];
      const points = history.slice(-60).map((h, i) => ({ x: i, y: Number(h.p) })).filter(p => Number.isFinite(p.y));
      if (canvas) Viz.sparkline(canvas, points, { height: 52, stroke: '#60a5fa' });
    } catch (e) {
      console.warn('sparkline render failed', e);
    }
  }

  function renderWhaleList(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return '<div class="context-pop-mini">No large orders detected.</div>';
    return `
      <div class="cp-poly-whale-list">
        ${list.map(w => `
          <div class="cp-poly-whale-row">
            <span class="cp-pill ${w.side === 'BID' ? 'cp-pill-green' : 'cp-pill-red'}">${w.side}</span>
            <span class="cp-mono">p=${Number(w.price).toFixed(3)}</span>
            <span class="cp-mono">sz=${Math.round(Number(w.size))}</span>
            <span class="cp-mono">~${fmtMoney(Number(w.notional))}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderWhalePrints(poly) {
    const trades = Array.isArray(poly?.tradesNorm) ? poly.tradesNorm : [];
    const settings = poly?.settings || {};
    const marketAssetId = poly?.focusMarket?.yesTokenId;

    if (!poly?.tradesAuthenticated) {
      return '<div class="context-pop-mini">Executed trades require Polymarket API credentials. Showing orderbook-only mode.</div>';
    }
    if (!trades.length) return '<div class="context-pop-mini">No recent trades returned.</div>';

    const sideFilter = String(settings.whaleFilterSide || 'ALL').toUpperCase();
    const minNotional = Number(settings.whaleMinNotional ?? 5000);

    const controls = `
      <div class="cp-prints-controls">
        <div class="cp-prints-toggle">
          <button class="cp-pill ${sideFilter==='ALL'?'cp-pill-green':''}" data-print-filter="ALL">All</button>
          <button class="cp-pill ${sideFilter==='YES'?'cp-pill-green':''}" data-print-filter="YES">YES</button>
          <button class="cp-pill ${sideFilter==='NO'?'cp-pill-green':''}" data-print-filter="NO">NO</button>
        </div>
        <div class="cp-prints-min">
          <span class="context-pop-mini">Min notional ($)</span>
          <input class="cp-prints-input" type="number" min="0" step="100" value="${Number.isFinite(minNotional)?minNotional:5000}" data-print-min>
        </div>
      </div>
    `;

    const filtered = trades
      .filter(t => {
        if (sideFilter === 'YES' && t.outcome !== 'YES') return false;
        if (sideFilter === 'NO' && t.outcome !== 'NO') return false;
        return true;
      })
      .map(t => ({
        ts: t.ts,
        outcome: t.outcome,
        side: t.side || '',
        price: Number(t.price),
        size: Number(t.size),
        notional: Number(t.price) * Number(t.size)
      }))
      .filter(x => Number.isFinite(x.notional) && x.notional >= minNotional)
      .sort((a, b) => b.notional - a.notional)
      .slice(0, 10);

    const rows = filtered.length
      ? filtered.map(w => {
          const dt = w.ts ? new Date(w.ts * 1000) : null;
          const time = dt ? dt.toLocaleTimeString() : '—';
          const dir = String(w.side).includes('SELL') ? 'SELL' : 'BUY';
          return `
            <div class="cp-poly-whale-row">
              <span class="cp-pill">${escapeHtml(w.outcome || '')}</span>
              <span class="cp-pill ${dir==='BUY' ? 'cp-pill-green' : 'cp-pill-red'}">${dir}</span>
              <span class="cp-mono">${time}</span>
              <span class="cp-mono">p=${w.price.toFixed(3)}</span>
              <span class="cp-mono">sz=${Math.round(w.size)}</span>
              <span class="cp-mono">~${fmtMoney(w.notional)}</span>
            </div>
          `;
        }).join('')
      : '<div class="context-pop-mini">No prints match current filters.</div>';

    // Attach event handlers after render
    setTimeout(() => {
      try {
        const root = overlay;
        if (!root) return;

        root.querySelectorAll('[data-print-filter]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const v = btn.getAttribute('data-print-filter');
            await chrome.runtime.sendMessage({ action: 'poly_set_print_settings', whaleFilterSide: v });
            // re-open overlay content by triggering a refresh
            toggleOverlay();
            setTimeout(() => toggleOverlay(), 50);
          });
        });

        const inp = root.querySelector('[data-print-min]');
        if (inp) {
          inp.addEventListener('change', async () => {
            const v = Number(inp.value);
            await chrome.runtime.sendMessage({ action: 'poly_set_print_settings', whaleMinNotional: v });
            toggleOverlay();
            setTimeout(() => toggleOverlay(), 50);
          });
        }
      } catch (e) {}
    }, 0);

    return `${controls}<div class="cp-poly-whale-list">${rows}</div>`;
  }

  function renderLiquidityAndState(poly) {
    const s = poly?.signals;
    if (!s) return '<div class="context-pop-mini">Signals unavailable.</div>';

    const line = (label, bid, ask, im) => `${label}: bid ${fmtMoney(bid)} / ask ${fmtMoney(ask)} | imbalance ${im.toFixed(0)}%`;
    const yesIm = Number(s.yesImbalancePct) || 0;

    const muted = poly?.settings?.mutedMarkets || {};
    const marketAssetId = poly?.focusMarket?.yesTokenId;
    const isMuted = !!muted[String(marketAssetId)];

    // Mute toggle wiring
    setTimeout(() => {
      try {
        const btn = overlay?.querySelector('[data-mute-market]');
        if (!btn) return;
        btn.addEventListener('click', async () => {
          await chrome.runtime.sendMessage({ action: 'poly_set_mute_market', marketAssetId, mute: !isMuted });
          toggleOverlay();
          setTimeout(() => toggleOverlay(), 50);
        });
      } catch (e) {}
    }, 0);

    const bt24 = poly?.backtest?.last24h?.horizons;
    const bt7 = poly?.backtest?.last7d?.horizons;

    const fmtBT = (bt) => {
      if (!bt) return 'No backtest data yet.';
      return `1h ${bt['1h']?.wins || 0}/${bt['1h']?.total || 0} (${bt['1h']?.winRatePct || 0}%) | ` +
             `6h ${bt['6h']?.wins || 0}/${bt['6h']?.total || 0} (${bt['6h']?.winRatePct || 0}%) | ` +
             `24h ${bt['24h']?.wins || 0}/${bt['24h']?.total || 0} (${bt['24h']?.winRatePct || 0}%)`;
    };

    // Clear/export controls
    setTimeout(() => {
      try {
        overlay?.querySelector('[data-clear-logs]')?.addEventListener('click', async () => {
          await chrome.runtime.sendMessage({ action: 'poly_clear_logs' });
          toggleOverlay();
          setTimeout(() => toggleOverlay(), 50);
        });

        overlay?.querySelector('[data-export-logs]')?.addEventListener('click', async () => {
          const resp = await chrome.runtime.sendMessage({ action: 'poly_export_logs', windowMs: 7 * 24 * 3600000 });
          if (!resp?.ok) return;
          const blob = new Blob([JSON.stringify(resp.data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'context-pop-polymarket-logs.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
      } catch (e) {}
    }, 0);

    return `
      <div class="cp-poly-marketrow">
        <div class="cp-poly-marketname">Market State: <span class="cp-pill">${escapeHtml(s.marketState || '—')}</span></div>
        <div class="cp-poly-marketmeta">
          <span class="cp-pill">Spread ${Number.isFinite(s.spreadPct) ? s.spreadPct.toFixed(2) + '%' : '—'}</span>
          <span class="cp-pill">Velocity ${Number.isFinite(s.orderbookVelocity) ? Math.round(s.orderbookVelocity) : '—'}</span>
          <span class="cp-pill">Spoof ${Number.isFinite(s.spoofScore) ? Math.round(s.spoofScore) : '—'}</span>
          ${s.liquidityCliff ? '<span class="cp-pill cp-pill-red">Liquidity cliff</span>' : ''}
        </div>
        <div class="context-pop-mini" style="margin-top:8px;">
          ${escapeHtml(s.spoofExplanation || '')}
        </div>
        <div class="context-pop-mini" style="margin-top:8px;">
          ${escapeHtml(line('YES depth ±1%', s.yesDepth1PctBidNotional, s.yesDepth1PctAskNotional, yesIm))}<br>
          ${escapeHtml(line('YES depth ±5%', s.yesDepth5PctBidNotional, s.yesDepth5PctAskNotional, yesIm))}<br>
          ${escapeHtml(line('YES depth ±10%', s.yesDepth10PctBidNotional, s.yesDepth10PctAskNotional, yesIm))}
        </div>
        <div class="context-pop-mini" style="margin-top:8px;">
          Momentum 1m/5m/15m: ${fmtMaybePct(s.momentum1m)} / ${fmtMaybePct(s.momentum5m)} / ${fmtMaybePct(s.momentum15m)}<br>
          Volatility 5m: ${fmtMaybeNum(s.volatility5m)}
        </div>

        <div class="context-pop-divider"></div>

        <div class="context-pop-mini">
          Alerts: <button class="cp-pill" data-mute-market>${isMuted ? 'Unmute alerts for this market' : 'Mute alerts for this market'}</button>
        </div>

        <div class="context-pop-divider"></div>

        <div class="cp-poly-marketname">Backtest (local logs)</div>
        <div class="context-pop-mini">Last 24h: ${escapeHtml(fmtBT(bt24))}</div>
        <div class="context-pop-mini">Last 7d: ${escapeHtml(fmtBT(bt7))}</div>
        <div class="context-pop-actions" style="margin-top:10px;">
          <button class="context-pop-action-btn" data-export-logs>Export JSON</button>
          <button class="context-pop-action-btn" data-clear-logs>Clear data</button>
        </div>
      </div>
    `;
  }

  function renderPrediction(pred) {
    if (!pred) return '<div class="context-pop-skeleton content"></div>';

    const bet = pred.bet || '—';
    const conf = Number(pred.confidencePct);
    const bullets = Array.isArray(pred.reasoningBullets) ? pred.reasoningBullets : [];
    const risks = Array.isArray(pred.keyRisks) ? pred.keyRisks : [];

    return `
      <div class="cp-pred-card ${String(bet).includes('YES') ? 'cp-pred-yes' : 'cp-pred-no'}">
        <div class="cp-pred-top">
          <div class="cp-pred-bet">${escapeHtml(bet)}</div>
          <div class="cp-pred-conf">${Number.isFinite(conf) ? `${conf.toFixed(0)}% confidence` : ''}</div>
        </div>
        ${pred.positionSize ? `<div class="cp-pred-size">Position size: <strong>${escapeHtml(pred.positionSize)}</strong></div>` : ''}
        ${bullets.length ? `<ul class="cp-pred-bullets">${bullets.slice(0,4).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
        ${risks.length ? `<div class="cp-pred-risks"><div class="cp-pred-risks-head">Key risks</div><ul>${risks.slice(0,5).map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul></div>` : ''}
      </div>
    `;
  }

  function renderNewsMode(data) {
    const items = Array.isArray(data.news) ? data.news : [];
    const topic = data.topic || 'Latest news';

    const fmtTime = (iso) => {
      const t = Date.parse(iso || '');
      if (!Number.isFinite(t)) return '';
      const d = new Date(t);
      return d.toLocaleString();
    };

    const listHtml = items.length ? `
      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">📰</span>
          <h3 class="context-pop-section-title">Latest News (24-48h)</h3>
        </div>
        <div class="context-pop-section-content">
          <div class="cp-news-list">
            ${items.slice(0, 12).map(n => `
              <a class="cp-news-item" href="${escapeHtml(n.url || '#')}" target="_blank" rel="noopener noreferrer">
                <div class="cp-news-title">${escapeHtml(n.title || 'Untitled')}</div>
                ${n.description ? `<div class="cp-news-desc">${escapeHtml(n.description)}</div>` : ''}
                <div class="cp-news-meta">${escapeHtml(n.source || '')}${n.publishedAt ? ` · ${escapeHtml(fmtTime(n.publishedAt))}` : ''}</div>
              </a>
            `).join('')}
          </div>
        </div>
      </div>
    ` : `
      <div class="context-pop-section">
        <div class="context-pop-section-header">
          <span class="context-pop-section-icon">📰</span>
          <h3 class="context-pop-section-title">Latest News (24-48h)</h3>
        </div>
        <div class="context-pop-section-content">No recent news found for this topic.</div>
      </div>
    `;

    // If background also provided AI synthesis, render it below.
    const syn = data.synthesis;
    const synHtml = syn ? `
      ${syn.latest ? `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">🔍</span>
            <h3 class="context-pop-section-title">Quick take</h3>
          </div>
          <div class="context-pop-section-content">${escapeHtml(syn.latest)}</div>
        </div>
      ` : ''}
      ${(syn.keyNumbers && syn.keyNumbers.length) ? `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">📊</span>
            <h3 class="context-pop-section-title">Key numbers</h3>
          </div>
          <div class="context-pop-section-content">
            <ul>
              ${syn.keyNumbers.map(num => `<li>${formatNumber(num)}</li>`).join('')}
            </ul>
          </div>
        </div>
      ` : ''}
      ${syn.synthesis ? `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">🧠</span>
            <h3 class="context-pop-section-title">What matters</h3>
          </div>
          <div class="context-pop-section-content">${escapeHtml(syn.synthesis)}</div>
        </div>
      ` : ''}
    ` : '';

    return `
      <div class="cp-news-hero">
        <div class="cp-news-titleline">${escapeHtml(topic)}</div>
        <div class="cp-news-sub">Showing what happened in the last ~24–48 hours</div>
      </div>
      ${listHtml}
      ${synHtml}
    `;
  }

  function updateOverlayContent(data) {
    if (!overlay) return;

    const sectionsDiv = overlay.querySelector('.context-pop-sections');

    // Polymarket rich UI
    if (data && data.polymarket) {
      renderPolymarket(sectionsDiv, data.polymarket, data.polymarketPrediction);
      return;
    }

    // News-first mode
    if (data && (data.mode === 'news') && Array.isArray(data.news)) {
      sectionsDiv.innerHTML = renderNewsMode(data);
      return;
    }

    let html = '';

    // Latest News Section
    if (data.latest) {
      html += `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">📰</span>
            <h3 class="context-pop-section-title">LATEST (24-48h)</h3>
          </div>
          <div class="context-pop-section-content">
            ${escapeHtml(data.latest)}
          </div>
        </div>
      `;
    }
    
    // Key Numbers Section
    if (data.keyNumbers && data.keyNumbers.length > 0) {
      html += `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">📊</span>
            <h3 class="context-pop-section-title">KEY NUMBERS</h3>
          </div>
          <div class="context-pop-section-content">
            <ul>
              ${data.keyNumbers.map(num => `<li>${formatNumber(num)}</li>`).join('')}
            </ul>
          </div>
        </div>
      `;
    }
    
    // Social Sentiment Section
    if (data.sentiment) {
      html += `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">💬</span>
            <h3 class="context-pop-section-title">WHAT PEOPLE ARE SAYING</h3>
          </div>
          <div class="context-pop-section-content">
            ${escapeHtml(data.sentiment)}
          </div>
        </div>
      `;
    }
    
    // AI Synthesis Section
    if (data.synthesis) {
      html += `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">🔍</span>
            <h3 class="context-pop-section-title">THE REAL STORY</h3>
          </div>
          <div class="context-pop-section-content">
            ${escapeHtml(data.synthesis)}
          </div>
        </div>
      `;
    }
    
    // Warnings Section
    if (data.warnings && data.warnings.length > 0) {
      html += `
        <div class="context-pop-section">
          <div class="context-pop-section-header">
            <span class="context-pop-section-icon">⚠️</span>
            <h3 class="context-pop-section-title">WATCH OUT FOR</h3>
          </div>
          <div class="context-pop-section-content">
            <ul>
              ${data.warnings.map(warning => 
                `<li class="context-pop-warning">${escapeHtml(warning)}</li>`
              ).join('')}
            </ul>
          </div>
        </div>
      `;
    }
    
    sectionsDiv.innerHTML = html;
  }

  function showError(message) {
    if (!overlay) return;
    
    const sectionsDiv = overlay.querySelector('.context-pop-sections');
    sectionsDiv.innerHTML = `
      <div class="context-pop-error">
        <strong>Error:</strong> ${escapeHtml(message)}
      </div>
    `;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function formatNumber(text) {
    // Wrap numbers in special formatting
    return text.replace(/(\d+\.?\d*%?|\$\d+\.?\d*[BMK]?)/g, '<span class="number">$1</span>');
  }
})();