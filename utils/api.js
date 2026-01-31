// API Integration Utilities

class APIClient {
  constructor(apiKeys) {
    this.keys = apiKeys;
    this.rateLimits = {
      deepseek: { limit: 60, window: 60000, calls: [] },
      newsapi: { limit: 100, window: 86400000, calls: [] },
      gnews: { limit: 100, window: 86400000, calls: [] }
    };
  }
  
  // Check if we're rate limited
  isRateLimited(api) {
    const limit = this.rateLimits[api];
    if (!limit) return false;
    
    const now = Date.now();
    // Remove old calls outside the window
    limit.calls = limit.calls.filter(time => now - time < limit.window);
    
    return limit.calls.length >= limit.limit;
  }
  
  // Track API call
  trackCall(api) {
    const limit = this.rateLimits[api];
    if (limit) {
      limit.calls.push(Date.now());
    }
  }
  
  // DeepSeek Web Search
  async deepSeekSearch(query) {
    if (!this.keys.deepseek) {
      throw new Error('DeepSeek API key not configured');
    }
    
    if (this.isRateLimited('deepseek')) {
      throw new Error('DeepSeek rate limit reached. Please wait a moment.');
    }
    
    try {
      this.trackCall('deepseek');
      
      const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.keys.deepseek}`
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [
            {
              role: 'system',
              content: 'You are a helpful search assistant. Search for the requested information and provide relevant, recent results.'
            },
            {
              role: 'user',
              content: query
            }
          ],
          temperature: 0.3,
          max_tokens: 1000
        })
      });
      
      if (!response.ok) {
        const error = await response.text();
        throw new Error(`DeepSeek API error: ${response.status} - ${error}`);
      }
      
      const data = await response.json();
      return data.choices[0].message.content;
    } catch (error) {
      console.error('DeepSeek search error:', error);
      throw error;
    }
  }
  
  // NewsAPI.org
  async fetchNewsAPI(query, options = {}) {
    if (!this.keys.newsapi) {
      return [];
    }
    
    if (this.isRateLimited('newsapi')) {
      console.warn('NewsAPI rate limit reached');
      return [];
    }
    
    try {
      this.trackCall('newsapi');
      
      const params = new URLSearchParams({
        q: query,
        sortBy: options.sortBy || 'publishedAt',
        language: options.language || 'en',
        pageSize: options.pageSize || 5,
        apiKey: this.keys.newsapi
      });
      
      // Add date range for recent news
      const twoDaysAgo = new Date();
      twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
      params.append('from', twoDaysAgo.toISOString());
      
      const response = await fetch(`https://newsapi.org/v2/everything?${params}`);
      
      if (!response.ok) {
        console.error('NewsAPI error:', response.status);
        return [];
      }
      
      const data = await response.json();
      
      if (data.status === 'ok' && data.articles) {
        return data.articles.map(article => ({
          title: article.title,
          description: article.description,
          source: article.source.name,
          publishedAt: article.publishedAt,
          url: article.url,
          image: article.urlToImage
        }));
      }
      
      return [];
    } catch (error) {
      console.error('NewsAPI fetch error:', error);
      return [];
    }
  }
  
  // GNews API
  async fetchGNews(query, options = {}) {
    if (!this.keys.gnews) {
      return [];
    }
    
    if (this.isRateLimited('gnews')) {
      console.warn('GNews rate limit reached');
      return [];
    }
    
    try {
      this.trackCall('gnews');
      
      const params = new URLSearchParams({
        q: query,
        lang: options.lang || 'en',
        country: options.country || 'us',
        max: options.max || 5,
        apikey: this.keys.gnews
      });
      
      // Add time range
      const twoDaysAgo = new Date();
      twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
      params.append('from', twoDaysAgo.toISOString());
      
      const response = await fetch(`https://gnews.io/api/v4/search?${params}`);
      
      if (!response.ok) {
        console.error('GNews error:', response.status);
        return [];
      }
      
      const data = await response.json();
      
      if (data.articles) {
        return data.articles.map(article => ({
          title: article.title,
          description: article.description,
          source: article.source.name,
          publishedAt: article.publishedAt,
          url: article.url,
          image: article.image
        }));
      }
      
      return [];
    } catch (error) {
      console.error('GNews fetch error:', error);
      return [];
    }
  }
  
  // Combined news search
  async fetchAllNews(query, options = {}) {
    const results = await Promise.allSettled([
      this.fetchNewsAPI(query, options),
      this.fetchGNews(query, options)
    ]);
    
    const allArticles = [];
    
    results.forEach(result => {
      if (result.status === 'fulfilled' && Array.isArray(result.value)) {
        allArticles.push(...result.value);
      }
    });
    
    // Sort by date (newest first)
    allArticles.sort((a, b) => 
      new Date(b.publishedAt) - new Date(a.publishedAt)
    );
    
    // Remove duplicates based on title similarity
    const uniqueArticles = [];
    const seenTitles = new Set();
    
    for (const article of allArticles) {
      const normalizedTitle = article.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!seenTitles.has(normalizedTitle)) {
        seenTitles.add(normalizedTitle);
        uniqueArticles.push(article);
      }
    }
    
    return uniqueArticles.slice(0, 10); // Return top 10
  }
}

// Export for use in background script
if (typeof module !== 'undefined' && module.exports) {
  module.exports = APIClient;
}