// Captures real-site StyleSampleResults for the design-accuracy scorecard
// (tests/designAccuracy.test.ts). Loads each site in Chromium with the built
// extension, waits for load + a settle, and asks the content script for its
// sample exactly as the popup does. Samples hold tag names, colours, sizes and
// fonts only (no page text).
//
// Usage: npx wxt build && node scripts/capture-design-sites.mjs [host ...]
//   SHOTS=<dir>  also save a 1280x800 viewport screenshot per site (for
//                deciding ground truth by eye; screenshots are not committed).
// Writes tests/fixtures/design-sites/<host>.json.gz.
import { chromium } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const extDir = process.env.EXT ?? path.join(root, '.output/chrome-mv3');
const outDir = path.join(root, 'tests/fixtures/design-sites');
const shots = process.env.SHOTS;

const SITES = [
  'stripe.com', 'linear.app', 'vercel.com', 'github.com', 'tailwindcss.com', 'ui.shadcn.com',
  'notion.com', 'figma.com', 'airbnb.com', 'spotify.com', 'shopify.com', 'apple.com',
  'discord.com', 'supabase.com', 'raycast.com', 'framer.com', 'duolingo.com', 'dribbble.com',
  'zapier.com', 'twitch.tv', 'netflix.com', 'slack.com',
];

const SETTLE_MS = 3000;
const hosts = process.argv.slice(2).length ? process.argv.slice(2) : SITES;
if (!fs.existsSync(extDir)) throw new Error(`Built extension not found at ${extDir}. Run "npx wxt build" first.`);
fs.mkdirSync(outDir, { recursive: true });
if (shots) fs.mkdirSync(shots, { recursive: true });

const ctx = await chromium.launchPersistentContext('', {
  headless: false,
  viewport: { width: 1280, height: 800 },
  locale: 'en-US',
  colorScheme: 'light',
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-sandbox'],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');

// The persistent context's first tab is never closed (Playwright hangs on it).
const failures = [];
for (const host of hosts) {
  const page = await ctx.newPage();
  const url = `https://${host}/`;
  try {
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    } catch (e) {
      // Some sites never fire load (long-poll, streaming); capture what rendered.
      if (!/Timeout/i.test(String(e))) throw e;
      console.warn(`${host}: load timed out, capturing anyway`);
    }
    await page.waitForSelector('#archify-overlay-host', { state: 'attached', timeout: 15_000 });
    await page.waitForTimeout(SETTLE_MS);
    const finalUrl = page.url();
    if (shots) await page.screenshot({ path: path.join(shots, `${host}.png`) });
    const res = await sw.evaluate(async (u) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find(t => t.url === u) ?? tabs.find(t => t.active);
      return chrome.tabs.sendMessage(tab.id, { type: 'archify:getDesign' });
    }, finalUrl);
    if (!res || res.error) throw new Error('sampler returned ' + JSON.stringify(res));
    const out = { ...res, capture: { url, finalUrl, at: new Date().toISOString(), viewport: '1280x800' } };
    fs.writeFileSync(path.join(outDir, `${host}.json.gz`), zlib.gzipSync(JSON.stringify(out), { level: 9 }));
    console.log(`${host}: ${res.sampled} samples${res.capped ? ' (capped)' : ''}, ${res.ms} ms, ${Object.keys(res.customProps).length} vars -> ${finalUrl}`);
  } catch (e) {
    failures.push(host);
    console.error(`${host}: FAILED ${String(e).split('\n')[0]}`);
  } finally {
    await page.close();
  }
}
await ctx.close();
if (failures.length) { console.error('failed:', failures.join(' ')); process.exitCode = 1; }
