import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { apiKeysByProvider, getSettings, importSettings } from '../utils/storage.js';

let store;

beforeEach(() => {
  store = {};
  globalThis.chrome = {
    runtime: {},
    storage: {
      sync: {
        get: (defaults, callback) => callback({ ...defaults, ...store }),
        set: (values, callback) => {
          Object.assign(store, values);
          callback?.();
        },
      },
    },
  };
});

describe('getSettings', () => {
  for (const [provider, retired, replacement] of [
    ['anthropic', 'claude-3-5-sonnet-20241022', 'claude-sonnet-5-6'],
    ['openai', 'gpt-3.5-turbo', 'gpt-6-luna'],
    ['gemini', 'gemini-2.5-flash', 'gemini-3.8-flash'],
    ['gemini', 'gemini-3.8-pro', 'gemini-3.8-flash'],
    // Low-cost choices stay low-cost instead of jumping to the default
    ['gemini', 'gemini-3.8-flash-lite', 'gemini-3.5-flash-lite'],
    ['anthropic', 'claude-3-haiku-20240307', 'claude-haiku-5-5'],
    ['openrouter', 'openai/gpt-4o-mini', 'openai/gpt-6-luna'],
  ]) {
    it(`moves ${retired} to ${replacement} and saves the change`, async () => {
      store = { provider, model: retired };

      assert.equal((await getSettings()).model, replacement);
      assert.equal(store.model, replacement);
    });
  }

  it('keeps a model that is still offered', async () => {
    store = { provider: 'anthropic', model: 'claude-haiku-5-5' };

    assert.equal((await getSettings()).model, 'claude-haiku-5-5');
  });
});

describe('apiKeysByProvider', () => {
  it('reads the single key stored by early versions as the selected provider’s', () => {
    assert.deepEqual(apiKeysByProvider({ provider: 'openai', apiKey: 'k', apiKeys: {} }), { openai: 'k' });
  });

  it('never assigns a stray key to another provider', () => {
    const keys = apiKeysByProvider({ provider: 'custom', apiKey: 'k', apiKeys: { openai: 'k' } });

    assert.equal(keys.custom, undefined);
  });
});

describe('importSettings', () => {
  it('ignores credentials and unknown entries in the file', async () => {
    store = { provider: 'openai', apiKey: 'mine', apiKeys: { openai: 'mine' } };

    await importSettings(
      JSON.stringify({ style: 'concise', apiKey: 'theirs', apiKeys: { openai: 'theirs' }, junk: 1 }),
    );

    assert.equal(store.style, 'concise');
    assert.equal(store.apiKey, 'mine');
    assert.deepEqual(store.apiKeys, { openai: 'mine' });
    assert.equal(store.junk, undefined);
  });

  it('switches to the key saved for the imported provider', async () => {
    store = { provider: 'openai', apiKey: 'o', apiKeys: { openai: 'o', gemini: 'g' } };

    await importSettings(JSON.stringify({ provider: 'gemini' }));

    assert.equal(store.apiKey, 'g');
  });

  it('rejects a file that is not a settings object', async () => {
    await assert.rejects(importSettings('null'), /Invalid settings format/);
  });
});
