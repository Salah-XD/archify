// Design-sampling cost on a ~72k-element page (4,000 cards, cap 5000).
// Usage: npx wxt build && node tests/perf/design-sample.mjs
import { chromium } from '@playwright/test';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as http from 'node:http';
const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = process.env.EXT ?? path.resolve(here, '../../.output/chrome-mv3');
const card = (i) => `<div class="card" data-id="${i}"><header><h3>Item ${i}</h3><span>new</span></header><ul><li>a</li><li>b</li><li>c</li><li>d</li></ul><div><p>Lorem <b>ipsum</b> <i>d</i></p><p>x <a href="#">l</a></p></div><footer><button>Open</button><button>Edit</button></footer></div>`;
const html = (n) => `<!doctype html><style>body{margin:0}.g{display:grid;grid-template-columns:repeat(8,1fr)}.card{height:150px;overflow:hidden;border:1px solid #ccc}</style><div class="g">${Array.from({ length: n }, (_, i) => card(i)).join('')}</div>`;
const server = http.createServer((q, r) => { const n = Number(new URL(q.url, 'http://x').searchParams.get('n') ?? 4000); r.writeHead(200, { 'content-type': 'text/html' }); r.end(html(n)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ctx = await chromium.launchPersistentContext('', { headless: false, args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-sandbox'] });
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
const p = await ctx.newPage(); await p.setViewportSize({ width: 1280, height: 800 });
const url = `http://127.0.0.1:${server.address().port}/?n=4000`;
await p.goto(url, { waitUntil: 'load' });
await p.waitForSelector('#archify-overlay-host', { state: 'attached' }); await p.waitForTimeout(800);
const runs = [];
for (let i = 0; i < 3; i++) {
  const r = await sw.evaluate(async (u) => {
    const [tab] = await chrome.tabs.query({ url: u.split('?')[0] + '*' });
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'archify:getDesign' });
    return { sampled: res.sampled, capped: res.capped, ms: res.ms };
  }, url);
  runs.push(r);
}
const best = runs.reduce((a, b) => (b.ms < a.ms ? b : a));
console.log('runs', JSON.stringify(runs));
console.log(`best sampled=${best.sampled} capped=${best.capped} ms=${best.ms}`);
await p.close(); await ctx.close(); server.close();
