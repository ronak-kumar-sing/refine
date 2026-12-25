/** Checks the built showcase site. Run `npm run site:build` first; skipped otherwise. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('../../website/dist', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

describe('website', { skip: !existsSync(dist) && 'website/dist is not built' }, () => {
  let server;
  let browser;
  let url;

  before(async () => {
    server = createServer((request, response) => {
      const path = request.url === '/' ? 'index.html' : request.url.split('?')[0];
      const file = join(dist, path);
      if (!existsSync(file)) return response.writeHead(404).end();
      response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      response.end(readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch();
  });

  after(async () => {
    await browser?.close();
    server?.close();
  });

  it('keeps the always-dark privacy section readable in light mode', async () => {
    const page = await browser.newPage({ colorScheme: 'light' });
    await page.goto(url);

    for (const selector of ['#privacy h2', '#privacy li strong']) {
      const color = await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color);
      const [r, g, b] = color.match(/\d+/g).map(Number);
      assert.ok((r + g + b) / 3 > 200, `${selector} is ${color} on a dark background`);
    }
  });
});
