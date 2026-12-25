import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { ProviderBusyError, TruncatedError, refineWithProvider } from '../utils/api-handlers.js';

const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const baseOptions = { apiKey: 'test-key', temperature: 0.5, maxTokens: 100, systemPrompt: 'Refine:' };

afterEach(() => mock.restoreAll());

describe('refineWithProvider', () => {
  it('rejects unknown providers', () => {
    assert.throws(() => refineWithProvider('nope', 'hi', baseOptions), /Unknown provider/);
  });

  it('calls OpenAI with a bearer token and returns trimmed text', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      jsonResponse(200, { choices: [{ message: { content: '  Hello there.  ' } }] }),
    );

    const result = await refineWithProvider('openai', 'hello there', { ...baseOptions, model: 'gpt-4o' });

    assert.equal(result, 'Hello there.');
    const [url, init] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    assert.equal(JSON.parse(init.body).model, 'gpt-4o');
  });

  it('sends the Gemini key in a header, never in the URL', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'Done.' }] } }] }),
    );

    await refineWithProvider('gemini', 'done', { ...baseOptions, model: 'gemini-3.8-flash' });

    const [url, init] = fetchMock.mock.calls[0].arguments;
    assert.ok(!url.includes('test-key'));
    assert.equal(init.headers['x-goog-api-key'], 'test-key');
  });

  it('sends the system prompt to Gemini as a system instruction', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
    );

    await refineWithProvider('gemini', 'user text', baseOptions);

    const body = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
    assert.equal(body.systemInstruction.parts[0].text, 'Refine:');
    assert.equal(body.contents[0].parts[0].text, 'user text');
  });

  it('calls OpenRouter with attribution headers and defaults to Claude Opus', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      jsonResponse(200, { choices: [{ message: { content: 'Polished.' } }] }),
    );

    const result = await refineWithProvider('openrouter', 'polished', baseOptions);

    assert.equal(result, 'Polished.');
    const [url, init] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    assert.equal(init.headers['X-Title'], 'AI Text Refiner');
    assert.equal(JSON.parse(init.body).model, 'anthropic/claude-opus-5.5');
  });

  it('upgrades retired Gemini 2.x models', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
    );

    await refineWithProvider('gemini', 'ok', { ...baseOptions, model: 'gemini-2.5-flash' });

    assert.match(fetchMock.mock.calls[0].arguments[0], /models\/gemini-3\.8-flash:/);
  });

  it('falls back to another Gemini model when the first is overloaded', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let calls = 0;
    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      calls += 1;
      return calls <= 2
        ? jsonResponse(503, { error: { message: 'high demand' } })
        : jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'fallback' }] } }] });
    });

    const pending = refineWithProvider('gemini', 'x', { ...baseOptions, model: 'gemini-3.8-flash' });
    // Let the first request fail, then skip the 1s retry delay
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(1000);

    assert.equal(await pending, 'fallback');
    assert.match(fetchMock.mock.calls[2].arguments[0], /gemini-3\.5-flash-lite/);
  });

  it('maps 401 responses to an invalid-key error', async () => {
    mock.method(globalThis, 'fetch', async () => jsonResponse(401, { error: { message: 'bad key' } }));

    await assert.rejects(refineWithProvider('anthropic', 'x', baseOptions), /Invalid Anthropic API key.*bad key/);
  });

  it('marks 429 responses as ProviderBusyError', async () => {
    mock.method(globalThis, 'fetch', async () => jsonResponse(429, { error: { message: 'slow down' } }));

    await assert.rejects(refineWithProvider('openai', 'x', baseOptions), ProviderBusyError);
  });

  it('strips quotes the model wrapped around the answer', async () => {
    mock.method(globalThis, 'fetch', async () =>
      jsonResponse(200, { choices: [{ message: { content: '"Polished text."' } }] }),
    );

    assert.equal(await refineWithProvider('openai', 'polished text', baseOptions), 'Polished text.');
  });

  it('parses non-OpenAI response shapes from custom endpoints and omits empty auth', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => jsonResponse(200, { response: 'Local output' }));

    const result = await refineWithProvider('custom', 'x', {
      ...baseOptions,
      apiKey: '',
      endpoint: 'http://localhost:11434/v1/chat/completions',
    });

    assert.equal(result, 'Local output');
    assert.equal(fetchMock.mock.calls[0].arguments[1].headers.Authorization, undefined);
  });

  it('requires an endpoint for the custom provider', async () => {
    await assert.rejects(refineWithProvider('custom', 'x', baseOptions), /endpoint is not configured/);
  });
});

const bodyOf = (call) => JSON.parse(call.arguments[1].body);
const reply = (body) => mock.method(globalThis, 'fetch', async () => jsonResponse(200, body));
const claudeReply = (text, stopReason = 'end_turn') =>
  reply({ stop_reason: stopReason, content: [{ type: 'text', text }] });
const chatReply = (content, finishReason = 'stop') =>
  reply({ choices: [{ finish_reason: finishReason, message: { content } }] });

describe('Anthropic adapter', () => {
  it('uses a current model, without sampling settings, with a refusal fallback', async () => {
    const fetchMock = claudeReply('Done.');

    await refineWithProvider('anthropic', 'done', baseOptions);

    const [call] = fetchMock.mock.calls;
    const body = bodyOf(call);
    assert.equal(body.model, 'claude-sonnet-5-6');
    assert.equal(body.temperature, undefined);
    assert.deepEqual(body.output_config, { effort: 'low' });
    assert.equal(body.fallbacks, 'default');
    assert.equal(call.arguments[1].headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  });

  it('asks for no fallback on Haiku, which has none', async () => {
    const fetchMock = claudeReply('Done.');

    await refineWithProvider('anthropic', 'done', { ...baseOptions, model: 'claude-haiku-5-5' });

    const [call] = fetchMock.mock.calls;
    assert.equal(bodyOf(call).fallbacks, undefined);
    assert.equal(call.arguments[1].headers['anthropic-beta'], undefined);
  });

  it('joins every text block and skips the others', async () => {
    reply({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: 'First. ' },
        { type: 'text', text: 'Second.' },
      ],
    });

    assert.equal(await refineWithProvider('anthropic', 'x', baseOptions), 'First. Second.');
  });

  it('reports a declined request', async () => {
    claudeReply('', 'refusal');

    await assert.rejects(refineWithProvider('anthropic', 'x', baseOptions), /declined/);
  });

  it('never returns a cut-off rewrite', async () => {
    claudeReply('Half a sent', 'max_tokens');

    await assert.rejects(refineWithProvider('anthropic', 'x', baseOptions), TruncatedError);
  });
});

describe('OpenAI adapter', () => {
  it('sends reasoning models an effort and a completion limit, not temperature or max_tokens', async () => {
    const fetchMock = chatReply('Done.');

    await refineWithProvider('openai', 'done', baseOptions);

    const body = bodyOf(fetchMock.mock.calls[0]);
    assert.equal(body.model, 'gpt-6-luna');
    assert.equal(body.reasoning_effort, 'low');
    assert.equal(body.max_completion_tokens, 100);
    assert.equal(body.temperature, undefined);
    assert.equal(body.max_tokens, undefined);
  });

  it('keeps temperature for older models', async () => {
    const fetchMock = chatReply('Done.');

    await refineWithProvider('openai', 'done', { ...baseOptions, model: 'gpt-4o' });

    const body = bodyOf(fetchMock.mock.calls[0]);
    assert.equal(body.temperature, 0.5);
    assert.equal(body.reasoning_effort, undefined);
  });

  it('never returns a cut-off rewrite', async () => {
    chatReply('Half a sent', 'length');

    await assert.rejects(refineWithProvider('openai', 'x', baseOptions), TruncatedError);
  });
});

describe('Gemini adapter', () => {
  const geminiReply = (candidate, extra = {}) => reply({ candidates: candidate ? [candidate] : [], ...extra });

  it('joins the answer parts and skips thoughts', async () => {
    geminiReply({
      finishReason: 'STOP',
      content: { parts: [{ text: 'plan', thought: true }, { text: 'One ' }, { text: 'two.' }] },
    });

    assert.equal(await refineWithProvider('gemini', 'x', baseOptions), 'One two.');
  });

  it('never returns a cut-off rewrite', async () => {
    geminiReply({ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Half' }] } });

    await assert.rejects(refineWithProvider('gemini', 'x', baseOptions), TruncatedError);
  });

  it('says why text was blocked', async () => {
    geminiReply(null, { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } });

    await assert.rejects(refineWithProvider('gemini', 'x', baseOptions), /declined.*PROHIBITED_CONTENT/);
  });
});

describe('output handling', () => {
  it('keeps quotes that belong to the text', async () => {
    chatReply('"Yes" and "No"');

    assert.equal(await refineWithProvider('openai', 'yes and no', baseOptions), '"Yes" and "No"');
  });

  it('strips wrapping quotes around text that has its own quotes', async () => {
    chatReply('"He said "hi" to me."');

    assert.equal(await refineWithProvider('openai', 'he said hi', baseOptions), 'He said "hi" to me.');
  });

  it('explains a reply that is not JSON', async () => {
    mock.method(globalThis, 'fetch', async () => new Response('<html></html>', { status: 200 }));

    await assert.rejects(refineWithProvider('openai', 'x', baseOptions), /did not return JSON/);
  });
});
