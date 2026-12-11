// User-felt jank: long animation frames (>50ms) and frame pacing while hovering.
// Usage: npx wxt build && node tests/perf/jank.mjs
import { chromium } from '@playwright/test';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as http from 'node:http';
const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = process.env.EXT ?? path.resolve(here, '../../.output/chrome-mv3');
const card = (i) => `<div class="card" data-id="${i}"><header><h3>Item ${i}</h3><span>new</span></header><ul><li>a</li><li>b</li><li>c</li><li>d</li></ul><div><p>Lorem <b>ipsum</b> <i>d</i></p><p>x <a href="#">l</a></p></div><footer><button>Open</button><button>Edit</button></footer></div>`;
const html = (n) => `<!doctype html><style>body{margin:0}.g{display:grid;grid-template-columns:repeat(8,1fr)}.card{height:150px;overflow:hidden;border:1px solid #ccc}</style><div class="g">${Array.from({length:n},(_, i)=>card(i)).join('')}</div>`;
const server = http.createServer((q, r) => { const n = Number(new URL(q.url,'http://x').searchParams.get('n') ?? 4000); r.writeHead(200, {'content-type':'text/html'}); r.end(html(n)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ctx = await chromium.launchPersistentContext('', { headless: false, args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-sandbox'] });
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
for (const [n, on] of (process.env.ONLY_LARGE ? [[4000,true]] : [[4000,false],[4000,true],[10,true]])) {
  await sw.evaluate((v) => chrome.storage.local.set({ 'archify:hoverEnabled': v }), on);
  const p = await ctx.newPage(); await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`http://127.0.0.1:${server.address().port}/?n=${n}`, { waitUntil: 'load' });
  await p.waitForSelector('#archify-overlay-host', { state: 'attached' }); await p.waitForTimeout(800);
  await p.evaluate(() => { window.__loaf = []; new PerformanceObserver((l) => window.__loaf.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'long-animation-frame' });
    window.__frames = []; let last = performance.now(); const tick = (t) => { window.__frames.push(t - last); last = t; window.__raf = requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  for (let i = 0; i < 300; i++) await p.mouse.move(20 + ((i * 37) % 1240), 40 + ((i * 53) % 740), { steps: 2 });
  const r = await p.evaluate(() => { cancelAnimationFrame(window.__raf); const f = window.__frames.slice(2).sort((a,b)=>a-b); const q = (x) => f[Math.floor(f.length*x)] ?? 0;
    return { loaf: window.__loaf.length, loafMax: Math.round(Math.max(0, ...window.__loaf)), frames: f.length, p50: q(.5).toFixed(1), p95: q(.95).toFixed(1), max: Math.round(f[f.length-1]??0), over33: f.filter((x)=>x>33).length }; });
  console.log(`nodes≈${n*18} hover=${on?'ON ':'OFF'}`, JSON.stringify(r));
  await p.close();
}
await ctx.close(); server.close();
