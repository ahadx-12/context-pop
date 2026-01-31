// AI Synthesis Utility

class AISynthesizer {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.systemPrompt = `You are a research analyst providing instant context on topics. 

Your task:
1. Summarize the most important developments in the last 24-48 hours
2. Identify any contradicting viewpoints or controversies
3. Highlight key numbers/metrics that matter
4. Connect the dots - what's the actual story here?
5. Flag any red flags or things the user should be aware of

Format your response in these sections:
📰 LATEST (24-48h): [2-3 sentence summary of most recent developments]
📊 KEY NUMBERS: [Bullet points of important metrics - prices, percentages, volumes, odds, etc]
💬 WHAT PEOPLE ARE SAYING: [Summary of social sentiment and discussions]
🔍 THE REAL STORY: [Your synthesis - connect the dots, explain what's actually happening and why it matters]
⚠️ WATCH OUT FOR: [Any warnings, contradictions, concerns, or red flags]

Be concise, factual, and direct. No fluff. If sources contradict each other, say so explicitly. Use specific numbers and cite timeframes.`;
  }
  
  async synthesize(context, newsData, webSearchData) {
    if (!this.apiKey) {
      return this.getDefaultResponse();
    }
    
    try {
      const prompt = this.buildPrompt(context, newsData, webSearchData);
      const response = await this.callDeepSeek(prompt);
      return this.parseResponse(response);
    } catch (error) {
      console.error('AI synthesis error:', error);
      return this.getErrorResponse(error.message);
    }
  }
  
  buildPrompt(context, newsData, webSearchData) {
    let prompt = `Context: User is viewing ${context.url}
Topic: ${context.topic}
Type: ${context.type}
`;
    
    if (context.selectedText) {
      prompt += `Selected text: ${context.selectedText}\n`;
    }
    
    if (context.ticker) {
      prompt += `Stock ticker: $${context.ticker}\n`;
    }
    
    if (context.crypto) {
      prompt += `Cryptocurrency: ${context.crypto}\n`;
    }
    
    if (context.currentPrice) {
      prompt += `Current price: ${context.currentPrice}\n`;
    }
    
    if (context.priceChange || context.change24h) {
      prompt += `Recent change: ${context.priceChange || context.change24h}\n`;
    }
    
    if (context.marketCap) {
      prompt += `Market cap: ${context.marketCap}\n`;
    }
    
    if (context.marketTitle) {
      prompt += `Prediction market: ${context.marketTitle}\n`;
    }
    
    if (context.outcomes && context.outcomes.length > 0) {
      prompt += `Current odds: ${context.outcomes.join(', ')}\n`;
    }
    
    prompt += '\n';
    
    // Add news data
    if (newsData && newsData.length > 0) {
      prompt += 'Recent news articles:\n';
      newsData.slice(0, 10).forEach(article => {
        const date = new Date(article.publishedAt);
        const timeAgo = this.getTimeAgo(date);
        prompt += `- ${article.title} (${article.source}, ${timeAgo})\n`;
        if (article.description) {
          prompt += `  ${article.description.substring(0, 100)}...\n`;
        }
      });
      prompt += '\n';
    } else {
      prompt += 'No recent news articles available.\n\n';
    }
    
    // Add web search data if available
    if (webSearchData) {
      prompt += 'Additional context from web search:\n';
      prompt += webSearchData.substring(0, 1000) + '\n\n';
    }
    
    prompt += 'Please provide your analysis following the format specified.';
    
    return prompt;
  }
  
  async callDeepSeek(prompt) {
    const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: this.systemPrompt },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 1500,
        presence_penalty: 0.1,
        frequency_penalty: 0.1
      })
    });
    
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`DeepSeek API error: ${response.status} - ${error}`);
    }
    
    const data = await response.json();
    
    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      throw new Error('Invalid response from DeepSeek API');
    }
    
    return data.choices[0].message.content;
  }
  
  parseResponse(content) {
    const result = {
      latest: '',
      keyNumbers: [],
      sentiment: '',
      synthesis: '',
      warnings: []
    };
    
    try {
      // Extract LATEST section
      const latestMatch = content.match(/📰\s*LATEST[^:]*:\s*([^📊💬🔍⚠️]+)/s);
      if (latestMatch) {
        result.latest = latestMatch[1].trim();
      }
      
      // Extract KEY NUMBERS section
      const numbersMatch = content.match(/📊\s*KEY NUMBERS[^:]*:\s*([^📰💬🔍⚠️]+)/s);
      if (numbersMatch) {
        const lines = numbersMatch[1].trim().split('\n');
        result.keyNumbers = lines
          .filter(line => line.trim().length > 0)
          .map(line => line.replace(/^[-•*]\s*/, '').trim())
          .filter(line => line.length > 0);
      }
      
      // Extract SENTIMENT section
      const sentimentMatch = content.match(/💬\s*WHAT PEOPLE ARE SAYING[^:]*:\s*([^📰📊🔍⚠️]+)/s);
      if (sentimentMatch) {
        result.sentiment = sentimentMatch[1].trim();
      }
      
      // Extract SYNTHESIS section
      const synthesisMatch = content.match(/🔍\s*THE REAL STORY[^:]*:\s*([^📰📊💬⚠️]+)/s);
      if (synthesisMatch) {
        result.synthesis = synthesisMatch[1].trim();
      }
      
      // Extract WARNINGS section
      const warningsMatch = content.match(/⚠️\s*WATCH OUT FOR[^:]*:\s*([^📰📊💬🔍]+)/s);
      if (warningsMatch) {
        const lines = warningsMatch[1].trim().split('\n');
        result.warnings = lines
          .filter(line => line.trim().length > 0)
          .map(line => line.replace(/^[-•*]\s*/, '').trim())
          .filter(line => line.length > 0);
      }
    } catch (error) {
      console.error('Error parsing AI response:', error);
      // If parsing fails, try to use the raw content
      result.synthesis = content;
    }
    
    return result;
  }
  
  getTimeAgo(date) {
    const now = new Date();
    const diff = now - date;
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);
    
    if (days > 0) {
      return `${days}d ago`;
    } else if (hours > 0) {
      return `${hours}h ago`;
    } else {
      const minutes = Math.floor(diff / (1000 * 60));
      return `${minutes}m ago`;
    }
  }
  
  getDefaultResponse() {
    return {
      latest: 'Configure DeepSeek API key to enable AI-powered analysis. Click the extension icon to add your API key.',
      keyNumbers: ['API key required for data analysis'],
      sentiment: 'Analysis not available without API key',
      synthesis: 'Add your DeepSeek API key in the extension settings to get comprehensive AI analysis of any webpage.',
      warnings: ['Limited functionality without API configuration']
    };
  }
  
  getErrorResponse(error) {
    return {
      latest: 'An error occurred while fetching analysis',
      keyNumbers: [],
      sentiment: 'Unable to analyze sentiment',
      synthesis: `Error: ${error}`,
      warnings: ['Analysis may be incomplete due to error']
    };
  }
}

// Export for use in background script
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AISynthesizer;
}