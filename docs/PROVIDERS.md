# LLM Providers

AI Text Refiner does not ship with an API key. Choose a provider in the popup, paste your own key, and click **Test API Key**. The test sends a tiny real request through the same code path used for refinements, so a passing test means refinement will work.

Keys are stored per provider, so you can switch between providers without re-entering them. A provider without its own key is never sent another provider's.

If a saved model is no longer offered, the extension moves you to its replacement, or to that provider's default.

## How the output stays natural

Every provider receives the same system prompt (see [`utils/prompt.js`](../utils/prompt.js)). It asks the model to edit like a careful human writer in the manner of Claude Opus: plain, specific words, varied sentence rhythm, contractions where the tone allows, and none of the stock AI phrasing ("delve", "leverage", "I hope this message finds you well", ...). It also has to keep the author's meaning, facts, voice, and language, and to rewrite any questions or instructions in the text rather than answer them. Smaller models follow these instructions less reliably. For the most natural results, use a Claude Opus model, directly or through OpenRouter.

## OpenRouter

- **Get a key:** [openrouter.ai/keys](https://openrouter.ai/keys). Pay-as-you-go, and some models are free.
- **Models in the picker:** `anthropic/claude-opus-5.5` (default, best writing quality), `anthropic/claude-sonnet-5.5`, `anthropic/claude-haiku-5.5`, `openai/gpt-5.6-terra`, `openai/gpt-6-luna`, `meta-llama/llama-4-maverick`, `deepseek/deepseek-v4.1-flash`.
- One key gives you access to all of them. Requests include OpenRouter's optional `HTTP-Referer` / `X-Title` attribution headers.

## Google Gemini (default)

- **Get a key:** [Google AI Studio](https://aistudio.google.com/app/apikey). A free tier is available.
- **Models:** `gemini-3.8-flash` (default), `gemini-3.5-flash-lite` (fastest).
- **Resilience:** when a model returns `429`/`503` (overloaded), the extension retries once, then tries `gemini-3.5-flash-lite` and `gemini-3.6-flash` before giving up.
- The key is sent in the `x-goog-api-key` header, never in the URL.

## OpenAI

- **Get a key:** [platform.openai.com/api-keys](https://platform.openai.com/api-keys). Requires billing to be set up.
- **Models:** `gpt-6-luna` (default, low cost), `gpt-5.6-terra`.
- These models reason before answering, so the extension asks for low effort and does not send the temperature setting.

## Anthropic Claude

- **Get a key:** [console.anthropic.com](https://console.anthropic.com/).
- **Models:** `claude-sonnet-5-6` (default), `claude-opus-5-6` (best quality), `claude-haiku-5-5` (fastest, lowest cost).
- The temperature setting is not sent: current Claude models reject it.
- If Sonnet or Opus declines a request on safety grounds, Anthropic retries it on a fallback model it recommends (`fallbacks: "default"`, a beta feature). The fallback is billed at its own rate.
- Requests are sent directly from the extension using the `anthropic-dangerous-direct-browser-access` header. This is appropriate here because the key belongs to you and stays in your browser.

## ExperientialLabs

- **Get a key:** [experientiallabs.ai](https://experientiallabs.ai).
- **Model:** `claude-opus-5.5` via an OpenAI-compatible API.

## Custom endpoint

Use any server that implements the OpenAI Chat Completions API (`POST …/v1/chat/completions`), for example:

| Server | Endpoint |
| --- | --- |
| Ollama | `http://localhost:11434/v1/chat/completions` |
| LM Studio | `http://localhost:1234/v1/chat/completions` |
| vLLM / LocalAI / OpenRouter | your server's `/v1/chat/completions` URL |

- Enter the **model name** your server should use, for example `llama3.2`.
- The API key is **optional**. When you provide one, it is sent as `Authorization: Bearer <key>`.
- Besides the OpenAI format, the extension also understands responses shaped like `{ content: [{ text }] }`, `{ text }`, `{ response }`, `{ output }`, or `{ result }`.
- Chrome only allows requests to origins listed in `host_permissions`. To use a local or self-hosted endpoint, add its origin (for example `"http://localhost:11434/*"`) to `manifest.json` and reload the extension. Your server may also need to allow CORS from the extension origin.

## Troubleshooting

| Error | Meaning |
| --- | --- |
| `Invalid <provider> API key or insufficient permissions` | HTTP 401/403. Check that the key matches the selected provider and is active. |
| `<provider> is busy (HTTP 429/503)` | Rate-limited or overloaded by the provider. Wait and retry. |
| `Could not reach <provider>` | Network failure, wrong endpoint URL, or (for custom endpoints) a missing host permission. |
| `Rate limit exceeded. Please wait N seconds.` | The extension's own limit of 10 refinements per minute. |
| `The rewrite was cut off before it finished.` | Raise **Max Tokens**, or refine a shorter piece of text. Your text is left unchanged. |
| `… declined to rewrite this text` | The provider's safety filter refused. Your text is left unchanged. |
| `The model returned an empty response.` | Content filtering or an unexpected reply from the server. |
