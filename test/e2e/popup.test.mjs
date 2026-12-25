import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

import { iconFor, launchExtension, startServer } from './harness.mjs';

const manifest = JSON.parse(readFileSync(new URL('../../manifest.json', import.meta.url), 'utf8'));

describe('popup', () => {
  let server;
  let extension;

  before(async () => {
    server = await startServer();
  });
  after(() => server.close());

  beforeEach(async () => {
    server.reset();
    extension = await launchExtension();
  });
  afterEach(() => extension.close());

  it('never sends the key of one provider to another', async () => {
    await extension.setSettings({
      provider: 'openai',
      apiKey: 'openai-test-key',
      apiKeys: { openai: 'openai-test-key' },
    });
    const popup = await extension.openPopup();

    await popup.selectOption('#provider', 'custom');
    await popup.fill('#customEndpoint', server.endpoint);
    await popup.press('#customEndpoint', 'Tab');
    await sleep(400);
    await popup.fill('#quickRefineInput', 'hello');
    await popup.click('#quickRefineBtn');
    await popup.waitForFunction(() => document.querySelector('#quickRefineInput').value === 'Refined text.');

    assert.equal(server.requests[0].headers.authorization, undefined);
  });

  it('sends the chosen model name to a custom endpoint', async () => {
    await extension.setSettings({ provider: 'custom', customEndpoint: server.endpoint });
    const popup = await extension.openPopup();

    await popup.locator('#customModel').fill('llama3.2', { timeout: 2000 });
    await popup.locator('#customModel').press('Tab');
    await sleep(400);
    await popup.fill('#quickRefineInput', 'hello');
    await popup.click('#quickRefineBtn');
    await popup.waitForFunction(() => document.querySelector('#quickRefineInput').value === 'Refined text.');

    assert.equal(server.requests[0].body.model, 'llama3.2');
  });

  it('forgets an API key when the field is cleared', async () => {
    await extension.setSettings({ provider: 'openai', apiKey: 'old-test-key', apiKeys: { openai: 'old-test-key' } });
    const popup = await extension.openPopup();

    await popup.fill('#apiKey', '');
    await popup.press('#apiKey', 'Tab');
    await sleep(400);
    await popup.reload();
    await popup.locator('#model option').first().waitFor({ state: 'attached' });

    assert.equal(await popup.inputValue('#apiKey'), '');
    const stored = await extension.getSettings();
    assert.equal(stored.apiKey, '');
    assert.equal(stored.apiKeys.openai, undefined);
  });

  it('says so when settings could not be saved', async () => {
    const popup = await extension.openPopup();

    await popup.selectOption('#style', 'custom');
    // chrome.storage.sync rejects any single item above 8 KB
    await popup.fill('#customInstructions', 'x'.repeat(9000));
    await popup.click('#saveBtn');
    await popup.locator('#toast.show').waitFor();

    assert.match(await popup.getAttribute('#toast', 'class'), /toast-error/);
  });

  it('applies imported settings to tabs that are already open', async () => {
    await extension.setSettings({ provider: 'custom', customEndpoint: server.endpoint, style: 'casual' });
    const page = await extension.openPage(server.url);
    const popup = await extension.openPopup();

    await popup.setInputFiles('#importFile', {
      name: 'settings.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ style: 'concise' })),
    });
    await popup.locator('#toast.show').waitFor();

    await page.bringToFront();
    await (await iconFor(page, '#message')).click();
    await page.locator('.ai-refiner-notification').waitFor();

    assert.match(server.requests[0].body.messages[0].content, /Concise:/);
  });

  it('shows the installed version and working footer links', async () => {
    const popup = await extension.openPopup();

    assert.match(await popup.locator('.footer p').textContent(), new RegExp(`v${manifest.version}`));
    assert.match(await popup.getAttribute('#privacyLink', 'href'), /github\.com\/ronak-kumar-sing\/refine.*PRIVACY/);
    assert.equal(await popup.getAttribute('#githubLink', 'href'), manifest.homepage_url);
  });

  it('selects the default Gemini model when switching to Gemini', async () => {
    await extension.setSettings({ provider: 'openai', model: 'gpt-4o' });
    const popup = await extension.openPopup();

    await popup.selectOption('#provider', 'gemini');

    assert.equal(await popup.inputValue('#model'), 'gemini-3.8-flash');
  });
});
