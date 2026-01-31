// Context Parser Utility

class ContextParser {
  constructor() {
    this.patterns = {
      stockTicker: /\$([A-Z]{1,5})\b/g,
      cryptoSymbol: /\b(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|AVAX|DOT|MATIC|LINK|UNI|ATOM|LTC|NEAR|ICP|FIL|APT|ARB|OP)\b/g,
      companyName: null, // Will be populated with common company names
      price: /\$[\d,]+\.?\d*/g,
      percentage: /-?\d+\.?\d*%/g,
      marketCap: /\$[\d.]+[BMT]/g
    };
    
    this.domains = {
      finance: ['yahoo.com/quote', 'finance.yahoo', 'marketwatch.com', 'bloomberg.com', 
                'seekingalpha.com', 'cnbc.com', 'wsj.com', 'ft.com', 'reuters.com',
                'investing.com', 'tradingview.com', 'stocktwits.com'],
      crypto: ['coinmarketcap.com', 'coingecko.com', 'coinbase.com', 'binance.com',
               'kraken.com', 'crypto.com', 'messari.io', 'defillama.com', 'dextools.io'],
      prediction: ['polymarket.com', 'manifold.markets', 'metaculus.com', 'predictit.org',
                   'augur.net', 'insight.markets'],
      news: ['reuters.com', 'apnews.com', 'bbc.com', 'cnn.com', 'nytimes.com',
             'washingtonpost.com', 'theguardian.com', 'axios.com', 'politico.com'],
      social: ['twitter.com', 'x.com', 'reddit.com', 'facebook.com', 'linkedin.com',
               'instagram.com', 'tiktok.com', 'youtube.com']
    };
  }
  
  parse(document, window) {
    const context = {
      url: window.location.href,
      domain: window.location.hostname,
      path: window.location.pathname,
      title: document.title,
      timestamp: new Date().toISOString(),
      type: this.detectPageType(window.location),
      selectedText: this.getSelectedText(),
      metadata: this.extractMetadata(document)
    };
    
    // Extract specific data based on page type
    if (context.type === 'finance') {
      Object.assign(context, this.extractFinanceData(document));
    } else if (context.type === 'crypto') {
      Object.assign(context, this.extractCryptoData(document));
    } else if (context.type === 'prediction') {
      Object.assign(context, this.extractPredictionData(document));
    }
    
    // Auto-detect entities if not already found
    if (!context.ticker && !context.crypto) {
      Object.assign(context, this.autoDetectEntities(document));
    }
    
    // Determine the main topic
    context.topic = this.determineTopic(context);
    
    return context;
  }
  
  detectPageType(location) {
    const hostname = location.hostname;
    const pathname = location.pathname;
    
    for (const [type, domains] of Object.entries(this.domains)) {
      if (domains.some(domain => hostname.includes(domain.split('/')[0]))) {
        if (domain.includes('/') && !pathname.includes(domain.split('/')[1])) {
          continue;
        }
        return type;
      }
    }
    
    return 'general';
  }
  
  getSelectedText() {
    const selection = window.getSelection();
    return selection ? selection.toString().trim() : '';
  }
  
  extractMetadata(document) {
    const metadata = {};
    
    // Open Graph tags
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) metadata.ogTitle = ogTitle.content;
    
    const ogDescription = document.querySelector('meta[property="og:description"]');
    if (ogDescription) metadata.ogDescription = ogDescription.content;
    
    const ogImage = document.querySelector('meta[property="og:image"]');
    if (ogImage) metadata.ogImage = ogImage.content;
    
    // Twitter Card tags
    const twitterTitle = document.querySelector('meta[name="twitter:title"]');
    if (twitterTitle) metadata.twitterTitle = twitterTitle.content;
    
    // Article metadata
    const articleAuthor = document.querySelector('meta[name="author"]');
    if (articleAuthor) metadata.author = articleAuthor.content;
    
    const articleDate = document.querySelector('meta[name="article:published_time"]');
    if (articleDate) metadata.publishedDate = articleDate.content;
    
    // Keywords
    const keywords = document.querySelector('meta[name="keywords"]');
    if (keywords) metadata.keywords = keywords.content.split(',').map(k => k.trim());
    
    return metadata;
  }
  
  extractFinanceData(document) {
    const data = {};
    
    // Try to find ticker symbol
    // Yahoo Finance
    let ticker = document.querySelector('[data-symbol]');
    if (ticker) {
      data.ticker = ticker.dataset.symbol;
    }
    
    // Look for ticker in various places
    if (!data.ticker) {
      const h1 = document.querySelector('h1');
      if (h1) {
        const tickerMatch = h1.textContent.match(/\(([A-Z]{1,5})\)/);
        if (tickerMatch) data.ticker = tickerMatch[1];
      }
    }
    
    // Extract price
    const priceElement = document.querySelector('[data-field="regularMarketPrice"], .price-current, .stock-price');
    if (priceElement) {
      data.currentPrice = priceElement.textContent.trim();
    }
    
    // Extract change
    const changeElement = document.querySelector('[data-field="regularMarketChange"], .price-change, .stock-change');
    if (changeElement) {
      data.priceChange = changeElement.textContent.trim();
    }
    
    // Extract market cap
    const marketCapElement = document.querySelector('[data-test="MARKET_CAP"], .market-cap');
    if (marketCapElement) {
      data.marketCap = marketCapElement.textContent.trim();
    }
    
    return data;
  }
  
  extractCryptoData(document) {
    const data = {};
    
    // CoinMarketCap specific
    const cmcSymbol = document.querySelector('.nameSymbol');
    if (cmcSymbol) {
      data.crypto = cmcSymbol.textContent.trim();
    }
    
    // CoinGecko specific
    if (!data.crypto) {
      const geckoSymbol = document.querySelector('[data-coin-symbol]');
      if (geckoSymbol) {
        data.crypto = geckoSymbol.dataset.coinSymbol.toUpperCase();
      }
    }
    
    // Generic crypto detection
    if (!data.crypto) {
      const h1 = document.querySelector('h1');
      if (h1) {
        const cryptoMatch = h1.textContent.match(this.patterns.cryptoSymbol);
        if (cryptoMatch) data.crypto = cryptoMatch[0];
      }
    }
    
    // Extract price
    const priceElement = document.querySelector('.priceValue, [data-test="text-cdp-price-display"], .coin-price');
    if (priceElement) {
      data.currentPrice = priceElement.textContent.trim();
    }
    
    // Extract 24h change
    const changeElement = document.querySelector('[class*="change"], .price-change-24h');
    if (changeElement) {
      data.change24h = changeElement.textContent.trim();
    }
    
    // Extract market cap
    const marketCapElement = document.querySelector('.statsValue, [class*="market-cap"]');
    if (marketCapElement) {
      data.marketCap = marketCapElement.textContent.trim();
    }
    
    return data;
  }
  
  extractPredictionData(document) {
    const data = {};
    
    // Polymarket specific
    const marketTitle = document.querySelector('h1, .market-title');
    if (marketTitle) {
      data.marketTitle = marketTitle.textContent.trim();
    }
    
    // Extract odds/probability
    const oddsElements = document.querySelectorAll('[class*="outcome"], [class*="probability"]');
    if (oddsElements.length > 0) {
      data.outcomes = [];
      oddsElements.forEach(elem => {
        const text = elem.textContent.trim();
        if (text.includes('%') || text.match(/\d+/)) {
          data.outcomes.push(text);
        }
      });
    }
    
    // Extract volume
    const volumeElement = document.querySelector('[class*="volume"], [class*="liquidity"]');
    if (volumeElement) {
      data.volume = volumeElement.textContent.trim();
    }
    
    // Extract end date
    const endDateElement = document.querySelector('[class*="end"], [class*="closes"]');
    if (endDateElement) {
      data.endDate = endDateElement.textContent.trim();
    }
    
    return data;
  }
  
  autoDetectEntities(document) {
    const data = {};
    const bodyText = document.body.innerText.substring(0, 10000); // Limit to first 10k chars
    
    // Look for stock tickers
    const tickerMatches = bodyText.match(this.patterns.stockTicker);
    if (tickerMatches && tickerMatches.length > 0) {
      // Get the most frequent ticker
      const tickerCounts = {};
      tickerMatches.forEach(match => {
        const ticker = match.substring(1); // Remove $
        tickerCounts[ticker] = (tickerCounts[ticker] || 0) + 1;
      });
      
      const mostFrequent = Object.entries(tickerCounts)
        .sort((a, b) => b[1] - a[1])[0];
      
      if (mostFrequent) {
        data.ticker = mostFrequent[0];
      }
    }
    
    // Look for crypto symbols
    const cryptoMatches = bodyText.match(this.patterns.cryptoSymbol);
    if (cryptoMatches && cryptoMatches.length > 0) {
      // Get the most frequent crypto
      const cryptoCounts = {};
      cryptoMatches.forEach(match => {
        cryptoCounts[match] = (cryptoCounts[match] || 0) + 1;
      });
      
      const mostFrequent = Object.entries(cryptoCounts)
        .sort((a, b) => b[1] - a[1])[0];
      
      if (mostFrequent) {
        data.crypto = mostFrequent[0];
      }
    }
    
    // Extract any prices mentioned
    const priceMatches = bodyText.match(this.patterns.price);
    if (priceMatches && priceMatches.length > 0) {
      data.mentionedPrices = priceMatches.slice(0, 5); // First 5 prices
    }
    
    // Extract percentages
    const percentMatches = bodyText.match(this.patterns.percentage);
    if (percentMatches && percentMatches.length > 0) {
      data.mentionedPercentages = percentMatches.slice(0, 5);
    }
    
    return data;
  }
  
  determineTopic(context) {
    // Priority order for determining topic
    if (context.selectedText) {
      return context.selectedText.substring(0, 100);
    }
    
    if (context.ticker) {
      return `$${context.ticker} stock analysis`;
    }
    
    if (context.crypto) {
      return `${context.crypto} cryptocurrency analysis`;
    }
    
    if (context.marketTitle) {
      return context.marketTitle;
    }
    
    if (context.metadata && context.metadata.ogTitle) {
      return context.metadata.ogTitle;
    }
    
    // Fallback to page title
    return context.title || 'Current webpage';
  }
}

// Export for use in content script
if (typeof module !== 'undefined' && module.exports) {
  module.exports = ContextParser;
}