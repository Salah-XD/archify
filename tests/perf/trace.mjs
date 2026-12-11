// Rendering-phase breakdown while hovering a large page (CDP trace).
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
for (const on of [false, true]) {
  await sw.evaluate((v) => chrome.storage.local.set({ 'archify:hoverEnabled': v }), on);
  const p = await ctx.newPage(); await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
  await p.waitForSelector('#archify-overlay-host', { state: 'attached' }); await p.waitForTimeout(800);
  const cdp = await ctx.newCDPSession(p);
  const events = []; cdp.on('Tracing.dataCollected', (d) => events.push(...d.value));
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.invalidationTracking', transferMode: 'ReportEvents' });
  if (process.env.SAME) { await p.mouse.move(300, 300); for (let i = 0; i < 150; i++) await p.mouse.move(300 + (i % 3), 300 + (i % 2)); }
  else for (let i = 0; i < 150; i++) await p.mouse.move(20 + ((i * 37) % 1240), 40 + ((i * 53) % 740), { steps: 2 });
  await cdp.send('Tracing.end'); await done;
  const sum = new Map(); const cnt = new Map();
  for (const e of events) if (e.ph === 'X' && e.dur) { sum.set(e.name, (sum.get(e.name)||0) + e.dur); cnt.set(e.name, (cnt.get(e.name)||0)+1); }
  const pick = ['RunTask','EventDispatch','HitTest','UpdateLayoutTree','Layout','PrePaint','Paint','PaintImage','Layerize','UpdateLayer','Commit','FunctionCall','v8.execute','EvaluateScript','ParseHTML','RasterTask','InvalidateLayout','ScheduleStyleRecalculation','IntersectionObserverController::computeIntersections','UpdateLayerTree','ProxyMain::BeginMainFrame::commit','BeginMainFrame'];
  console.log(`--- hover ${on ? 'ON' : 'OFF'} ---`);
  const rows = [...sum].sort((a,b)=>b[1]-a[1]).slice(0,22);
  for (const [k,v] of rows) console.log(String(Math.round(v/1000)).padStart(6)+'ms', String(cnt.get(k)).padStart(5)+'x', k);
  const paints = events.filter((e) => e.name === 'Paint' && e.ph === 'X');
  const byClip = new Map();
  for (const e of paints) { const d = e.args?.data ?? {}; const q = d.clip ?? []; const k = `layer=${d.layerId} node=${d.nodeId} w=${Math.round((q[2]??0)-(q[0]??0))} h=${Math.round((q[5]??0)-(q[1]??0))}`; const v = byClip.get(k) ?? [0,0]; v[0]+=e.dur; v[1]++; byClip.set(k, v); }
  console.log('  paint by layer/clip:'); [...byClip].sort((a,b)=>b[1][0]-a[1][0]).slice(0,8).forEach(([k,[d,c]]) => console.log('   ', String(Math.round(d/1000)).padStart(5)+'ms', String(c).padStart(4)+'x', k));
  const inv = new Map();
  for (const e of events) if (/InvalidationTracking/.test(e.name)) { const d = e.args?.data ?? {}; const k = `${e.name} | ${d.nodeName ?? ''} | ${d.reason ?? d.invalidationSet?.toString?.() ?? ''} ${d.changedAttribute ?? d.changedId ?? d.changedClass ?? d.changedPseudo ?? ''}`; inv.set(k, (inv.get(k)||0)+1); }
  console.log('  invalidations:'); [...inv].sort((a,b)=>b[1]-a[1]).slice(0,14).forEach(([k,c]) => console.log('   ', String(c).padStart(5)+'x', k.slice(0,170)));
  await p.close();
}
await ctx.close(); server.close();
