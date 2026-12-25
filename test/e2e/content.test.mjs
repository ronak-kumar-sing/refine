import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

import { iconFor, launchExtension, startServer } from './harness.mjs';

describe('content script', () => {
  let server;
  let extension;

  before(async () => {
    server = await startServer();
  });
  after(() => server.close());

  beforeEach(async () => {
    server.reset();
    extension = await launchExtension();
    await extension.setSettings({ provider: 'custom', customEndpoint: server.endpoint });
  });
  afterEach(() => extension.close());

  const clickIcon = async (page, selector) => (await iconFor(page, selector)).click();
  const waitForValue = (page, selector, value) =>
    page.waitForFunction(([s, v]) => document.querySelector(s).value === v, [selector, value]);
  const notification = (page) => page.locator('.ai-refiner-notification');

  it('rewrites a textarea, and Undo restores the original exactly', async () => {
    const page = await extension.openPage(server.url);

    await clickIcon(page, '#message');
    await waitForValue(page, '#message', 'Refined text.');
    await page.locator('.ai-refiner-undo-btn').click();

    assert.equal(await page.inputValue('#message'), '  hello wrold  ');
  });

  it('shows provider errors as text, never as HTML', async () => {
    server.reply = () => ({ status: 500, rawBody: '<img src=x onerror="window.injected = true">' });
    const page = await extension.openPage(server.url);

    await clickIcon(page, '#message');
    await notification(page).waitFor();
    await sleep(300);

    assert.equal(await notification(page).locator('img').count(), 0);
    assert.equal(await page.evaluate(() => window.injected), undefined);
    assert.match(await notification(page).textContent(), /<img src=x/);
  });

  it('keeps what the user typed while the request was running', async () => {
    server.reply = () => ({ delayMs: 600 });
    const page = await extension.openPage(server.url);

    await clickIcon(page, '#message');
    await page.fill('#message', 'a newer draft');
    await notification(page).waitFor();
    await sleep(500);

    assert.equal(await page.inputValue('#message'), 'a newer draft');
  });

  it('sends one request when triggered twice', async () => {
    server.reply = () => ({ delayMs: 500 });
    const page = await extension.openPage(server.url);

    await page.focus('#message');
    await page.keyboard.press('Control+k');
    await page.keyboard.press('Control+k');
    await waitForValue(page, '#message', 'Refined text.');

    assert.equal(server.requests.length, 1);
  });

  it('keeps rich text formatting when undoing in a contenteditable', async () => {
    const page = await extension.openPage(server.url);

    await clickIcon(page, '#rich');
    await page.waitForFunction(() => document.querySelector('#rich').innerText.includes('Refined text.'));
    await page.locator('.ai-refiner-undo-btn').click();

    const html = await page.locator('#rich').innerHTML();
    assert.match(html, /<b[ >]/);
    assert.match(html, /href="https:\/\/example\.com\/"/);
  });

  it('adds the button to a field that is revealed after the page loads', async () => {
    const page = await extension.openPage(server.url);

    await page.evaluate(() => (document.querySelector('#later').style.display = 'block'));
    await page.focus('#later');
    await sleep(400);

    assert.ok(await iconFor(page, '#later'));
  });

  it('adds the button to plaintext-only editors', async () => {
    const page = await extension.openPage(server.url);

    assert.ok(await iconFor(page, '#plain'));
  });

  it('puts the button in the bottom corner of a tall field, out of the way of the text', async () => {
    const page = await extension.openPage(server.url);
    const field = await page.locator('#message').boundingBox();
    const icon = await (await iconFor(page, '#message')).boundingBox();

    assert.ok(icon.y > field.y + field.height / 2, `button starts at ${icon.y - field.y}px of ${field.height}px`);
  });

  it('keeps the button on its field inside a scrolling container', async () => {
    const page = await extension.openPage(server.url);

    await page.evaluate(() => (document.querySelector('#scroller').scrollTop = 30));
    await sleep(300);

    assert.ok(await iconFor(page, '#scrolled'));
  });

  it('removes the button when its field is removed', async () => {
    const page = await extension.openPage(server.url);
    const before = await page.locator('.ai-refiner-icon').count();

    await page.evaluate(() => document.querySelector('#message').remove());
    await sleep(500);

    assert.equal(await page.locator('.ai-refiner-icon').count(), before - 1);
  });

  it('never rewrites a read-only field', async () => {
    const page = await extension.openPage(server.url);

    await page.focus('#locked');
    await page.keyboard.press('Control+k');
    await sleep(1500);

    assert.equal(server.requests.length, 0);
    assert.equal(await page.inputValue('#locked'), 'do not touch');
  });

  it('respects the disabled-shortcut setting for the Chrome command too', async () => {
    await extension.setSettings({ enableKeyboardShortcut: false });
    const page = await extension.openPage(server.url);

    await page.focus('#message');
    await extension.sendToPage(page, { type: 'REFINE_ACTIVE_FIELD' });
    await sleep(800);

    assert.equal(server.requests.length, 0);
  });

  it('lets the pointer reach the button in hover-only mode', async () => {
    await extension.setSettings({ showOnHoverOnly: true });
    const page = await extension.openPage(server.url);
    const field = await page.locator('#message').boundingBox();
    const icon = await iconFor(page, '#message');
    const target = await icon.boundingBox();

    await page.mouse.move(field.x + 20, field.y + 20);
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
    await sleep(300);
    assert.equal(await icon.evaluate((el) => getComputedStyle(el).visibility), 'visible');

    await page.mouse.down();
    await page.mouse.up();
    await waitForValue(page, '#message', 'Refined text.');
  });

  it('explains why the context menu did nothing when no text field is focused', async () => {
    const page = await extension.openPage(server.url);

    await extension.sendToPage(page, { type: 'CONTEXT_MENU_REFINE', selectedText: 'some page text' });

    await notification(page).waitFor();
    assert.match(await notification(page).textContent(), /text field/i);
    assert.equal(server.requests.length, 0);
  });
});
