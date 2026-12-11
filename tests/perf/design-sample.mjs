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
// One SINGLE first call per fresh page (what a user hits), 3 pages per mode.
// "settled" = load + 2 s idle; "immediate" = right after the load event.
// PROFILE=1 adds CDP style/layout/script metrics around the call.
const base = `http://127.0.0.1:${server.address().port}/?n=4000`;
const callOnce = (u) => sw.evaluate(async (u) => {
  const [tab] = await chrome.tabs.query({ url: u.split('?')[0] + '*' });
  const t = performance.now();
  const res = await chrome.tabs.sendMessage(tab.id, { type: 'archify:getDesign' });
  return { sampled: res.sampled, capped: res.capped, ms: res.ms, roundTrip: Math.round(performance.now() - t) };
}, u);
// WARMUP=1 loads+closes a throwaway page first, to tell browser-process-cold from page-cold.
if (process.env.WARMUP) { const w = await ctx.newPage(); await w.goto(`${base}&m=warm`, { waitUntil: 'load' }); await w.waitForTimeout(2000); await w.close(); }
for (const mode of ['settled', 'immediate']) {
  for (let i = 0; i < 3; i++) {
    const p = await ctx.newPage(); await p.setViewportSize({ width: 1280, height: 800 });
    const url = `${base}&m=${mode}${i}`;
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForSelector('#archify-overlay-host', { state: 'attached' });
    if (mode === 'settled') await p.waitForTimeout(2000);
    let cdp, a;
    const met = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    if (process.env.PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Performance.enable'); a = await met(); if (process.env.PROFILE === 'cpu') { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start'); } }
    const r = await callOnce(url);
    if (process.env.PROFILE === 'cpu') { const { profile } = await cdp.send('Profiler.stop'); const dt = profile.timeDeltas, self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((id, k) => { const f = byId.get(id).callFrame; const key = `${f.functionName || '(anon)'} ${(f.url || '').split('/').pop()}:${f.lineNumber}`; self.set(key, (self.get(key) || 0) + (dt[k] || 0)); });
      console.log([...self].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, v]) => `  ${Math.round(v / 1000)}ms ${k}`).join('\n')); }
    let extra = '';
    if (cdp) { const b = await met(); extra = ' ' + ['RecalcStyleDuration', 'LayoutDuration', 'ScriptDuration'].map((k) => `${k}=${Math.round((b[k] - a[k]) * 1000)}ms`).join(' ') + ` recalcs=${b.RecalcStyleCount - a.RecalcStyleCount} layouts=${b.LayoutCount - a.LayoutCount}`; }
    console.log(`${mode} #${i + 1}`, JSON.stringify(r) + extra);
    await p.close();
  }
}
await ctx.close(); server.close();
