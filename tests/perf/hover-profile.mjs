// CPU-profile + layout/style breakdown of the large-page hover case.
// Usage: npx wxt build && node tests/perf/hover-profile.mjs
import { chromium } from '@playwright/test';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as http from 'node:http';
const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, '../../.output/chrome-mv3');
const card = (i) => `<div class="card" data-id="${i}"><header><h3>Item ${i}</h3><span>new</span></header><ul><li>a</li><li>b</li><li>c</li><li>d</li></ul><div><p>Lorem <b>ipsum</b> <i>d</i></p><p>x <a href="#">l</a></p></div><footer><button>Open</button><button>Edit</button></footer></div>`;
const html = `<!doctype html><style>body{margin:0}.g{display:grid;grid-template-columns:repeat(8,1fr)}.card{height:150px;overflow:hidden;border:1px solid #ccc}</style><div class="g">${Array.from({length:4000},(_, i)=>card(i)).join('')}</div>`;
const server = http.createServer((q, r) => { r.writeHead(200, {'content-type':'text/html'}); r.end(html); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ctx = await chromium.launchPersistentContext('', { headless: false, args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-sandbox'] });
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
await sw.evaluate(() => chrome.storage.local.set({ 'archify:hoverEnabled': true }));
const p = await ctx.newPage(); await p.setViewportSize({ width: 1280, height: 800 });
await p.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
await p.waitForSelector('#archify-overlay-host', { state: 'attached' }); await p.waitForTimeout(800);
const cdp = await ctx.newCDPSession(p);
await cdp.send('Performance.enable'); await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
const a = await m(); await cdp.send('Profiler.start');
for (let i = 0; i < 300; i++) await p.mouse.move(20 + ((i * 37) % 1240), 40 + ((i * 53) % 740));
const { profile } = await cdp.send('Profiler.stop'); const b = await m();
for (const k of ['ScriptDuration','RecalcStyleDuration','LayoutDuration','TaskDuration','RecalcStyleCount','LayoutCount'])
  console.log(k.padEnd(22), k.endsWith('Count') ? b[k]-a[k] : Math.round((b[k]-a[k])*1000)+'ms');
// self time per function
const dt = profile.timeDeltas; const self = new Map(); const byId = new Map(profile.nodes.map(n=>[n.id,n]));
profile.samples.forEach((id, i) => { const n = byId.get(id); const f = n.callFrame; const key = `${f.functionName||'(anon)'} ${(f.url||'').split('/').pop()}:${f.lineNumber}`; self.set(key, (self.get(key)||0) + (dt[i]||0)); });
// inclusive time by function name (walk parents)
const parent = new Map(); profile.nodes.forEach(n => (n.children||[]).forEach(c => parent.set(c, n.id)));
const incl = new Map();
profile.samples.forEach((id, i) => { const seen = new Set(); let cur = id; while (cur !== undefined) { const f = byId.get(cur).callFrame; const key = `${f.functionName||'(anon)'} ${(f.url||'').split('/').pop()}`; if (!seen.has(key)) { seen.add(key); incl.set(key, (incl.get(key)||0) + (dt[i]||0)); } cur = parent.get(cur); } });
const top = (mp, n) => [...mp].filter(([k]) => !/^\((idle|program|root|garbage collector)\)/.test(k)).sort((x,y)=>y[1]-x[1]).slice(0,n).map(([k,v])=>`${String(Math.round(v/1000)).padStart(5)}ms  ${k}`).join('\n');
console.log('\n-- top self time --\n' + top(self, 18));
console.log('\n-- top inclusive (extension files) --\n' + top(new Map([...incl].filter(([k]) => /injected|content|\.js/.test(k))), 25));
await ctx.close(); server.close();
