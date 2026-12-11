// Perf benchmark: how much renderer script time does Archify add on a large app?
// Usage: npx wxt build && node tests/perf/hover-bench.mjs
// Opens a real (windowed) Chromium with the built extension, like the e2e suite.
import { chromium } from '@playwright/test';
import * as http from 'node:http';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, '../../.output/chrome-mv3');
if (!fs.existsSync(extDir)) throw new Error('Run "npx wxt build" first.');

// A "large app": CARDS cards × ~20 nodes, a grid so mouse moves hit many elements.
function page(cards, poll) {
  const card = (i) =>
    `<div class="card c${i}" data-id="${i}"><header class="hd"><h3>Item ${i}</h3><span class="badge">new</span></header>` +
    `<ul class="meta"><li>a</li><li>b</li><li>c</li><li>d</li></ul>` +
    `<div class="body"><p>Lorem <b>ipsum</b> <i>dolor</i> sit</p><p>amet <a href="#">link</a></p></div>` +
    `<footer><button class="btn">Open</button><button class="btn">Edit</button></footer></div>`;
  return `<!doctype html><html><head><style>
    body{margin:0;font:12px sans-serif} .grid{display:grid;grid-template-columns:repeat(8,1fr);gap:4px}
    .card{border:1px solid #ccc;padding:4px;height:150px;overflow:hidden}</style></head><body>
    <button id="go">Go</button>
    <div class="grid">${Array.from({ length: cards }, (_, i) => card(i)).join('')}</div>
    <script>
      document.getElementById('go').addEventListener('click', () => { fetch('/api/go').catch(()=>{}); });
      ${poll ? `setInterval(() => fetch('/api/poll?' + Math.random()).catch(()=>{}), 25);` : ''}
    </script></body></html>`;
}

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{}'); }
      const u = new URL(req.url, 'http://x');
      const cards = Number(u.searchParams.get('cards') ?? 10);
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(page(cards, u.searchParams.has('poll')));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` }));
  });
}

async function scriptMs(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((m) => m.name === 'ScriptDuration').value * 1000;
}

async function run(ctx, sw, base, { cards, hover, poll = false, mode = 'grid', clickFirst = false }) {
  await sw.evaluate((v) => chrome.storage.local.set({ 'archify:hoverEnabled': v }), hover);
  log('set hover', hover);
  const p = await ctx.newPage();
  log('newPage');
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${base}?cards=${cards}${poll ? '&poll' : ''}`, { waitUntil: 'load' });
  await p.waitForSelector('#archify-overlay-host', { state: 'attached' });
  log('host attached');
  await p.waitForTimeout(800);
  const nodes = await p.evaluate(() => document.getElementsByTagName('*').length);
  if (clickFirst) { await p.click('#go'); await p.waitForTimeout(300); }
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  const t0 = await scriptMs(cdp);
  log('moving');
  const w0 = Date.now();
  if (mode === 'grid') {
    for (let i = 0; i < 300; i++) await p.mouse.move(20 + ((i * 37) % 1240), 40 + ((i * 53) % 740));
  } else if (mode === 'same') {
    await p.mouse.move(200, 200);
    for (let i = 0; i < 300; i++) await p.mouse.move(200 + (i % 2), 200);
  } else if (mode === 'idle') {
    await p.waitForTimeout(5000);
  }
  const t1 = await scriptMs(cdp);
  const wall = Date.now() - w0;
  await p.close();
  return { nodes, scriptMs: Math.round(t1 - t0), wallMs: wall };
}

const log = (...a) => { if (process.env.DEBUG) console.error(new Date().toISOString().slice(11,23), ...a); };
const { server, base } = await serve();
log('server', base);
const ctx = await chromium.launchPersistentContext('', {
  headless: false,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-sandbox'],
});
log('launched');
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
log('sw ok');
// keep the initial tab: closing the last tab tears the window down
log('closed first page');

const cases = [
  ['small  grid  hover OFF', { cards: 10, hover: false }],
  ['small  grid  hover ON ', { cards: 10, hover: true }],
  ['large  grid  hover OFF', { cards: 4000, hover: false }],
  ['large  grid  hover ON ', { cards: 4000, hover: true }],
  ['large  same-el hover ON', { cards: 4000, hover: true, mode: 'same' }],
  ['poll idle 5s  hover OFF', { cards: 400, hover: false, poll: true, mode: 'idle' }],
  ['poll idle 5s  ON, no flow', { cards: 400, hover: true, poll: true, mode: 'idle' }],
  ['poll idle 5s  ON, flow open', { cards: 400, hover: true, poll: true, mode: 'idle', clickFirst: true }],
];
const rounds = Number(process.env.ROUNDS ?? 2);
const only = process.env.ONLY ? Number(process.env.ONLY) : null;
for (const [idx, [name, c]] of cases.entries()) {
  if (only !== null && idx !== only) continue;
  const rs = [];
  for (let r = 0; r < rounds; r++) rs.push(await run(ctx, sw, base, c));
  const best = rs.reduce((a, b) => (a.scriptMs <= b.scriptMs ? a : b));
  console.log(`${name.padEnd(28)} nodes=${String(best.nodes).padStart(6)}  script=${String(best.scriptMs).padStart(5)}ms  wall=${best.wallMs}ms`);
}
await ctx.close();
server.close();
