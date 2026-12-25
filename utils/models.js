/**
 * AI Text Refiner - Model catalog
 *
 * Shared by the popup, settings storage and provider adapters, so that a retired model
 * only has to be replaced here. The first entry of each list is that provider's default.
 */

export const MODEL_OPTIONS = {
  openrouter: [
    { value: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5 (Best writing quality)' },
    { value: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5 (Balanced)' },
    { value: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5 (Fastest)' },
    { value: 'openai/gpt-5.6-terra', label: 'GPT-5.6 Terra' },
    { value: 'openai/gpt-6-luna', label: 'GPT-6 Luna (Low cost)' },
    { value: 'meta-llama/llama-4-maverick', label: 'Llama 4 Maverick' },
    { value: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' },
  ],
  experientiallabs: [{ value: 'claude-opus-5.5', label: 'Claude Opus 5.5 (Flagship AI)' }],
  gemini: [
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Recommended)' },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest)' },
  ],
  openai: [
    { value: 'gpt-6-luna', label: 'GPT-6 Luna (Recommended, low cost)' },
    { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra' },
  ],
  anthropic: [
    { value: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6 (Recommended)' },
    { value: 'claude-opus-5-6', label: 'Claude Opus 5.6 (Best quality)' },
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (Fastest, lowest cost)' },
  ],
};

export const defaultModel = (provider) => MODEL_OPTIONS[provider]?.[0].value ?? '';

// Low-cost models offered before, so that nobody is moved to a pricier one without choosing it
const REPLACEMENTS = {
  'gemini-3.8-flash-lite': 'gemini-3.5-flash-lite',
  'claude-3-haiku-20240307': 'claude-haiku-5-5',
  'openai/gpt-4o-mini': 'openai/gpt-6-luna',
};

/**
 * A saved model id, or its replacement or the provider's default if it is no longer offered
 * (for example because it was retired). Providers without a list keep any id.
 */
export function currentModel(provider, model) {
  const options = MODEL_OPTIONS[provider];
  if (!options) return model;
  const wanted = REPLACEMENTS[model] ?? model;
  return options.some((option) => option.value === wanted) ? wanted : defaultModel(provider);
}
