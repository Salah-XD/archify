/**
 * E2E: the popup's DESIGN tab against a fixture page with a known design system.
 * Loads the built extension, serves design-app.html, opens the popup as a
 * regular tab pointed at the fixture (`popup.html?tabId=`), and stubs the
 * clipboard so copies can be read back.
 */

import { test, expect } from '@playwright/test';
import { chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import * as http from 'http';
import * as path from 'path';
import * as fs from 'fs';

declare global { interface Window { __copied: string[] } }

// Each test launches its own browser; the first page of a fresh browser can be slow.
test.describe.configure({ timeout: 90_000 });

function startFixtureServer(htmlPath: string): Promise<{ server: http.Server; url: string }> {
  const html = fs.readFileSync(htmlPath, 'utf-8');
  return new Promise((resolve, reject) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') return reject(new Error('no server address'));
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
    server.on('error', reject);
  });
}

function extensionDir(): string {
  const extDir = path.resolve(__dirname, '../../.output/chrome-mv3');
  if (!fs.existsSync(extDir)) {
    throw new Error(`Built extension not found at ${extDir}. Run "npx wxt build" first.`);
  }
  return extDir;
}

async function launchWithExtension(extDir: string): Promise<{ context: BrowserContext; sw: Worker }> {
  // MV3 extensions require non-old-headless; headless:false works on desktops.
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  return { context, sw };
}

type Harness = { context: BrowserContext; openPopup: (opts?: { reducedMotion?: boolean }) => Promise<Page> };

/** Fixture tab + a way to open the popup against it, with a recording clipboard. */
async function withDesignPopup(fn: (h: Harness) => Promise<void>) {
  const { server, url } = await startFixtureServer(path.resolve(__dirname, 'design-app.html'));
  let context: BrowserContext | undefined;
  try {
    const launched = await launchWithExtension(extensionDir());
    context = launched.context;
    const sw = launched.sw;
    const extId = new URL(sw.url()).host;

    // The initial tab hosts the fixture (closing it hangs a persistent context).
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url, { waitUntil: 'load' });

    const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, url);
    expect(tabId).toBeTruthy();
    // Wait until the content script answers (the first page of a fresh browser can be slow).
    await expect.poll(
      () => sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'archify:getDesign' }).then((r) => !!r, () => false), tabId!),
      { timeout: 20000 },
    ).toBe(true);

    const ctx = context;
    const openPopup = async (opts: { reducedMotion?: boolean } = {}) => {
      const popup = await ctx.newPage();
      if (opts.reducedMotion) await popup.emulateMedia({ reducedMotion: 'reduce' });
      await popup.addInitScript(() => {
        window.__copied = [];
        navigator.clipboard.writeText = async (t: string) => { window.__copied.push(t); };
        navigator.clipboard.write = async () => { window.__copied.push('png'); };
      });
      await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${tabId}`);
      return popup;
    };
    await fn({ context, openPopup });
  } finally {
    await context?.close();
    server.close();
  }
}

const BRAND_SWATCH = '.swatch[title*="#635bff"][title*="--brand"]';

async function openDesign(popup: Page) {
  await popup.locator('[data-tab="design"]').click();
  await popup.locator(BRAND_SWATCH).first().waitFor({ state: 'visible', timeout: 15000 });
}

const copied = (popup: Page) => popup.evaluate(() => window.__copied);

test('DESIGN tab extracts the fixture\'s design system', async () => {
  await withDesignPopup(async ({ openPopup }) => {
    const popup = await openPopup();
    await openDesign(popup);
    await expect(popup.locator('.swatch[aria-label="primary #635bff"]')).toBeVisible();
    await expect(popup.locator('.design-note')).toHaveText(/from site CSS/);
  });
});

test('COPY CODE copies Tailwind v4 tokens', async () => {
  await withDesignPopup(async ({ openPopup }) => {
    const popup = await openPopup();
    await openDesign(popup);
    await popup.locator('.copy-code').click();
    await expect.poll(async () => (await copied(popup)).length).toBeGreaterThan(0);
    const [code] = await copied(popup);
    expect(code.startsWith('/* Design tokens inferred from 127.0.0.1')).toBe(true);
    expect(code).toContain('--color-primary: #635bff;');
    await expect(popup.getByTestId('copy-flash')).toContainText('paste into globals.css');
  });
});

test('shadcn format is remembered', async () => {
  await withDesignPopup(async ({ openPopup }) => {
    let popup = await openPopup();
    await openDesign(popup);
    await popup.locator('[data-format="shadcn"]').click();
    await expect(popup.locator('[data-format="shadcn"]')).toHaveAttribute('aria-pressed', 'true');
    // Let the async settings write land before the popup goes away.
    await popup.waitForTimeout(300);
    await popup.close();

    popup = await openPopup();
    await openDesign(popup);
    await expect(popup.locator('[data-format="shadcn"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(popup.locator('[data-format="tailwind4"]')).toHaveAttribute('aria-pressed', 'false');
    await popup.locator('.copy-code').click();
    await expect.poll(async () => (await copied(popup)).length).toBeGreaterThan(0);
    const [code] = await copied(popup);
    expect(code).toContain('--primary: oklch(');
  });
});

test('format can be switched right after copying', async () => {
  await withDesignPopup(async ({ openPopup }) => {
    const popup = await openPopup();
    await openDesign(popup);
    await popup.locator('.copy-code').click();
    await expect.poll(async () => (await copied(popup)).length).toBe(1);
    // The confirmation flash covers the row; the format control must still take the click.
    await popup.locator('[data-format="shadcn"]').click();
    await expect(popup.locator('[data-format="shadcn"]')).toHaveAttribute('aria-pressed', 'true');
    await popup.locator('.copy-code').click();
    await expect.poll(async () => (await copied(popup)).length).toBe(2);
    const all = await copied(popup);
    expect(all[all.length - 1]).toContain('--primary: oklch(');
  });
});

test('DESIGN CARD exports a PNG', async () => {
  await withDesignPopup(async ({ openPopup }) => {
    const popup = await openPopup();
    await openDesign(popup);
    await popup.locator('.design-card').click();
    await expect.poll(() => copied(popup)).toContain('png');
    await expect(popup.locator('.design-card')).toContainText('card copied — paste anywhere');
  });
});

test('respects reduced motion', async () => {
  await withDesignPopup(async ({ openPopup }) => {
    // Control: without the preference the swatch chips draw in.
    const animated = await openPopup();
    await openDesign(animated);
    const chipAnim = await animated.locator('.swatch-chip').first().evaluate((el) => getComputedStyle(el).animationName);
    expect(chipAnim).not.toBe('none');
    await animated.close();

    const popup = await openPopup({ reducedMotion: true });
    await openDesign(popup);
    const names = await popup.evaluate(() =>
      [...document.querySelectorAll('.swatch, .swatch-chip')].map((el) => getComputedStyle(el).animationName));
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names)).toEqual(new Set(['none']));
  });
});
