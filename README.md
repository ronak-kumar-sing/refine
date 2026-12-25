<div align="center">

<img src="icons/icon128.png" alt="AI Text Refiner logo" width="96" height="96" />

# AI Text Refiner

**Rewrite what you type into a web page with one click, using the LLM provider of your choice.**

[![CI](https://github.com/ronak-kumar-sing/refine/actions/workflows/ci.yml/badge.svg)](https://github.com/ronak-kumar-sing/refine/actions/workflows/ci.yml)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

</div>

---

## Overview

AI Text Refiner is a Chrome extension (Manifest V3, no build step, no runtime dependencies) that adds a small ✨ button to text inputs, textareas, and rich-text editors. Click it (or press a shortcut) and your draft is rewritten in the style you choose, in place, with a one-click undo.

You bring your own API key. Text goes straight from your browser to the provider you pick. There is no middleman server, no analytics, and no tracking.

| Before | After one click |
| --- | --- |
| ![A rough email draft with the ✨ button in the corner of the text box](docs/images/before.png) | ![The rewritten email, with Undo and success notifications](docs/images/after.png) |

<details>
<summary>Settings popup</summary>

<img src="docs/images/popup.png" alt="Popup with Quick Refine, usage stats, provider and API key settings" width="380" />

</details>

_The screenshots run the real extension against a local stand-in for the provider, so the rewritten text is a sample._

## Features

| | |
| --- | --- |
| **Works in text fields** | Text, email, and search inputs, textareas, and `contenteditable` editors, including ones added or revealed after the page loads. Editors inside iframes are not covered yet. |
| **Four ways to refine** | ✨ inline button · <kbd>Ctrl/⌘</kbd> + <kbd>K</kbd> or <kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>R</kbd> · right-click menu · *Quick Refine* box in the popup. |
| **Sounds human** | One editing prompt for every provider asks for plain words, a natural rhythm, no stock AI phrases, and your meaning and voice kept intact. |
| **Seven styles** | Professional, Casual, Concise, Creative, Academic, Persuasive, or your own custom instructions. |
| **Multiple providers** | OpenRouter (Claude Opus, GPT, Llama, DeepSeek, and more with one key), Google Gemini, OpenAI, Anthropic Claude, ExperientialLabs, or any OpenAI-compatible endpoint (Ollama, LM Studio, vLLM). |
| **Resilient** | Automatic retry and model fallback when Gemini is overloaded, plus client-side rate limiting. |
| **Safe to use** | Undo restores your original exactly, formatting included. Text you type while waiting is never overwritten, and a cut-off reply is reported instead of inserted. |
| **Portable settings** | Export/import preferences as JSON. API keys are never included in exports. |
| **Polished UI** | Dark mode, smooth blur-and-glow transitions, and respect for `prefers-reduced-motion`. |

## Installation

### From source (developer mode)

1. Download the [source zip](https://github.com/ronak-kumar-sing/refine/archive/refs/heads/main.zip) and extract it, **or** clone the repository:
   ```bash
   git clone https://github.com/ronak-kumar-sing/refine.git
   ```
2. Open `chrome://extensions` and enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
4. Pin **AI Text Refiner** from the puzzle-piece menu for quick access.

Works in current versions of Chrome and other Chromium-based browsers (Edge, Brave, Arc).

## Configuration

1. Click the extension icon to open settings.
2. Choose a **provider** and paste your **API key**. Use the **Get one here →** link to open the provider's key page.
3. Click **Test API Key** to verify it, then pick a **model** and **style**.

There are no environment variables or `.env` file: everything is set in the popup.

| Provider | Where to get a key | Notes |
| --- | --- | --- |
| OpenRouter | [openrouter.ai/keys](https://openrouter.ai/keys) | One key for hundreds of models. Defaults to Claude Opus 5.5, the best choice for natural-sounding writing |
| Google Gemini *(default)* | [Google AI Studio](https://aistudio.google.com/app/apikey) | Generous free tier |
| OpenAI | [platform.openai.com](https://platform.openai.com/api-keys) | |
| Anthropic Claude | [console.anthropic.com](https://console.anthropic.com/) | |
| ExperientialLabs | [experientiallabs.ai](https://experientiallabs.ai) | OpenAI-compatible API |
| Custom | Your server | Any OpenAI-compatible `/v1/chat/completions` URL plus a model name (e.g. `llama3.2`). A key is optional. Local servers need [one manifest line](docs/PROVIDERS.md#custom-endpoint). |

See [docs/PROVIDERS.md](docs/PROVIDERS.md) for model details and troubleshooting.

**Tip:** If long text gets cut off, raise **Max Tokens** (default `2048`, max `65536`).

## Usage

1. Type a draft in any text field.
2. Refine it in any of these ways:
   - Click the ✨ icon on the right edge of the field
   - Press <kbd>⌘</kbd> + <kbd>K</kbd> (macOS) or <kbd>Ctrl</kbd> + <kbd>K</kbd> (Windows/Linux)
   - Right-click → **✨ Refine text with AI** and pick a style
   - Paste into **Quick Refine** in the popup
3. Don't like the result? Click **Undo** on the notification.

Some sites (e.g. Slack) reserve <kbd>⌘/Ctrl</kbd> + <kbd>K</kbd>. Use <kbd>⌘/Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>R</kbd> there, or rebind it at `chrome://extensions/shortcuts`.

## Privacy

- API keys are kept per provider in `chrome.storage.sync`. Each is only sent to its own provider. With Chrome Sync on, Chrome copies them to your other signed-in browsers. Chrome advises against storing sensitive data there, so use a key with a spending limit.
- Your text is sent only to that provider, over HTTPS, and only when you trigger a refinement.
- No analytics, telemetry, or third-party servers.

Full details: [PRIVACY.md](PRIVACY.md).

## Development

No build step: the extension runs directly from source. Node.js 22+ is only needed for linting, tests, and packaging (packaging also needs `zip`).

```bash
npm ci
npm run check     # lint + format check + manifest/secret validation + unit tests
npm run package   # builds dist/ai-text-refiner-v<version>.zip

npm --prefix website ci
npm run site:dev  # showcase website at http://localhost:4173
```

The browser tests load the real extension into Chromium and answer its requests from a local server, so they need no API key:

```bash
npx playwright install chromium   # once
npm run site:build                # optional: the website test is skipped without a build
npm run test:e2e
```

```
├── manifest.json          Extension manifest (MV3)
├── background/            Service worker: provider calls, rate limiting, context menu, shortcuts
├── content/               Content script: icon injection, text replacement, undo
├── popup/                 Settings UI and Quick Refine
├── utils/
│   ├── api-handlers.js    One adapter per LLM provider
│   ├── models.js          Model catalog shared by popup, storage and adapters
│   ├── prompt.js          The editing prompt shared by all providers
│   └── storage.js         Settings defaults, validation, import/export
├── icons/                 Extension icons
├── scripts/               Validation, packaging, and icon generation
├── test/                  Unit tests (node:test) and browser tests (test/e2e, Playwright)
├── website/               Showcase site (React + Vite + Tailwind), deployed on Vercel
└── docs/                  Developer documentation
```

### Deploying the website

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fronak-kumar-sing%2Frefine%2Ftree%2Fmain%2Fwebsite)

Import the repository on [vercel.com/new](https://vercel.com/new) and set **Root Directory** to `website`. [`website/vercel.json`](website/vercel.json) sets the build command, output folder, and security headers. After that, pushes to `main` deploy to production and pull requests get preview URLs whenever `website/` changed.

Read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the architecture, message flow, and how to add a provider.

## Contributing

Contributions are welcome. Please read the [contributing guide](.github/CONTRIBUTING.md) and [code of conduct](.github/CODE_OF_CONDUCT.md) first. Report security issues privately as described in [SECURITY.md](.github/SECURITY.md).

## License

[MIT](LICENSE)
