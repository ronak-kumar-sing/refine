/**
 * Loads the real extension into headless Chromium and stands in for the LLM provider with a
 * local OpenAI-compatible server (the "custom endpoint" option), so no API key or network is needed.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { RUNTIME_FILES } from '../../scripts/runtime-files.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Test page</title>
<body style="margin:0;font:16px sans-serif">
<textarea id="message" style="width:320px;height:70px">  hello wrold  </textarea>
<div id="rich" contenteditable="true" style="width:320px;min-height:40px"><b>bold</b> and <a href="https://example.com/">a link</a></div>
<div id="plain" contenteditable="plaintext-only" style="width:320px;min-height:30px">plain editor</div>
<textarea id="later" style="display:none;width:320px;height:50px">revealed later</textarea>
<textarea id="locked" readonly style="width:320px;height:40px">do not touch</textarea>
<div id="scroller" style="height:110px;overflow:auto;width:360px">
  <div style="height:40px"></div>
  <textarea id="scrolled" style="width:320px;height:40px">inside a scroller</textarea>
  <div style="height:400px"></div>
</div>`;

/** Serves the test page and records every completion request the extension makes. */
export async function startServer() {
  const state = { requests: [], reply: () => ({}) };

  const server = createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', '*');
    if (request.method === 'OPTIONS') return response.end();
    if (!request.url.startsWith('/v1/')) {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      return response.end(PAGE);
    }

    let raw = '';
    for await (const chunk of request) raw += chunk;
    const received = { headers: request.headers, body: JSON.parse(raw) };
    state.requests.push(received);

    const { status = 200, text = 'Refined text.', rawBody, delayMs = 0 } = state.reply(received);
    await sleep(delayMs);
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(rawBody ?? JSON.stringify({ choices: [{ message: { content: text } }] }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  return Object.assign(state, {
    url,
    endpoint: `${url}/v1/chat/completions`,
    reset() {
      state.requests = [];
      state.reply = () => ({});
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  });
}

/** Starts a browser with the extension installed from a copy of the packaged files. */
export async function launchExtension() {
  const extensionDir = mkdtempSync(join(tmpdir(), 'refine-extension-'));
  for (const file of RUNTIME_FILES) cpSync(join(root, file), join(extensionDir, file), { recursive: true });

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  context.setDefaultTimeout(5000);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const popupUrl = `chrome-extension://${new URL(worker.url()).host}/popup/popup.html`;

  return {
    context,

    setSettings: (values) => worker.evaluate((v) => chrome.storage.sync.set(v), values),
    getSettings: () => worker.evaluate(() => chrome.storage.sync.get(null)),

    async openPage(url) {
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('.ai-refiner-icon').first().waitFor({ state: 'attached' });
      return page;
    },

    async openPopup() {
      const page = await context.newPage();
      await page.goto(popupUrl);
      // The popup replaces this placeholder once it has loaded the saved settings
      await page.waitForFunction(() => document.querySelector('#statusText').textContent !== 'Ready');
      return page;
    },

    /** What the background worker sends a tab for the keyboard command and the context menu. */
    async sendToPage(page, message) {
      await page.bringToFront();
      await worker.evaluate(async (payload) => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.tabs.sendMessage(tab.id, payload);
      }, message);
    },

    async close() {
      await context.close();
      rmSync(extensionDir, { recursive: true, force: true });
    },
  };
}

/** The sparkle button drawn over `selector`, or null. Buttons live in <body>, so match by position. */
export async function iconFor(page, selector) {
  const field = await page.locator(selector).boundingBox();
  for (const icon of await page.locator('.ai-refiner-icon').all()) {
    const box = await icon.boundingBox();
    if (!box) continue;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (x >= field.x && x <= field.x + field.width && y >= field.y && y <= field.y + field.height) return icon;
  }
  return null;
}
