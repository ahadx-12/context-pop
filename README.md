# Context Pop

Instant context for whatever you’re looking at.

Press **Ctrl + Shift + K** (or **Cmd + Shift + K** on macOS) to open a sleek side panel with:

- **Latest News (24–48h)** for the current topic / stock / crypto
- **Deep Polymarket Analysis** when you’re on Polymarket (orderbook + signals + optional AI summary)

This is a **Manifest V3** browser extension (Chrome / Edge).

---

## What it does

When you trigger Context Pop, it extracts lightweight page context (title, URL, selected text, detected ticker/coin) and gives you two modes:

### 1) Latest News
- Pulls the latest articles from **NewsAPI** and/or **GNews** (optional)
- Optionally generates a concise “what matters” summary using your selected LLM provider

### 2) Deep Poly Analysis (Polymarket)
- Fetches event + market data from Polymarket public endpoints
- Reads orderbooks and price history
- Computes signals (liquidity, prints, spoofing-style heuristics, etc.)
- **Polymarket API keys are optional** (only needed for some authenticated trade endpoints)
- Optionally generates an AI “deep analysis” summary using your selected LLM provider

---

## Privacy

- Your API keys are stored in **`chrome.storage.local`** on your machine.
- Nothing is uploaded anywhere except the requests you explicitly make to:
  - Your chosen LLM provider
  - News providers (NewsAPI / GNews)
  - Polymarket public endpoints

---

## Requirements

### Required (pick ONE)
To enable AI summaries/analysis, you must configure **one** LLM provider in the extension popup:

- **DeepSeek** (default)
- **OpenAI**
- **Claude (Anthropic)**
- **Gemini (Google)**

> You can still use **Latest News** without an LLM key, but you’ll only see raw articles (no AI summary).

### Optional
- **NewsAPI key** (better news coverage)
- **GNews key** (alternative news coverage)
- **Polymarket API credentials** (for authenticated trade endpoints)

---

## Install (Chrome / Edge)

### Option A — Download ZIP (easy)
1. Open this repo on GitHub.
2. Click **Code → Download ZIP**
3. Unzip it.

### Option B — Git clone (recommended)
```bash
git clone https://github.com/ahadx-12/context-pop.git
```

### Load as an unpacked extension
1. Open **Chrome** or **Edge**
2. Go to:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
3. Enable **Developer mode**
4. Click **Load unpacked**
5. Select the folder that contains `manifest.json` (the repo root)

---

## Setup (API keys)

1. Click the **Context Pop** extension icon in your toolbar
2. Under **LLM Provider**, choose one:
   - DeepSeek / OpenAI / Anthropic (Claude) / Gemini
3. Paste your API key for that provider
4. (Optional) Add NewsAPI / GNews keys
5. Click **Save**

---

## Usage

- On any page: press **Ctrl + Shift + K**
- The overlay opens with two buttons:
  - **Latest news**
  - **Deep poly analysis**

Default behavior:
- On **Polymarket** pages, it starts in **Deep poly analysis**
- Everywhere else, it starts in **Latest news**

---

## Configuration notes

### Models
In the popup you can optionally set a custom model name.
Defaults:
- DeepSeek: `deepseek-chat`
- OpenAI: `gpt-4o-mini`
- Claude: `claude-3-5-haiku-latest`
- Gemini: `gemini-1.5-flash`

If you put a custom model name, it will be used as-is.

---

## Troubleshooting

- **Nothing happens when I press Ctrl+Shift+K**
  - Go to `chrome://extensions` / `edge://extensions` → verify the extension is enabled.
  - Check keyboard shortcuts:
    - Chrome: `chrome://extensions/shortcuts`
- **I see “Background service did not respond”**
  - Reload the extension.
  - Open the popup → Diagnostics section → see last error.
- **News list is empty**
  - Add NewsAPI and/or GNews keys (optional but recommended).

---

## Contributing

PRs welcome. If you add a feature:
- Keep it fast (this is meant to be “instant context”).
- Keep keys out of the repo.
- Prefer small, composable helpers.

---

## License

MIT — see `LICENSE`.
