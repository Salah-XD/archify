# Detection Expansion v0.3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corroboration-based confidence scoring, ~60 new technology fingerprints across five new categories, and a hosting detector that recognizes 9 more platforms/CDNs.

**Architecture:** All changes live in the pure engine (`src/engine/`): `techStack.ts` gains a `matchEvidence` collector (one evidence string per signal type) and a +4-per-corroboration confidence formula; `TECH_FINGERPRINTS` grows by data only; `types.ts` widens the `TechCategory` union; `hosting.ts` extends its existing header/asset if-chains. No UI, collector, or injected-script changes — `GLOBAL_PROBES` and `ALL_DOM_SELECTORS` are derived and update automatically.

**Tech Stack:** TypeScript, vitest (`tests/*.test.ts`), WXT build, Playwright e2e.

## Global Constraints

- No new dependencies. Engine stays pure (no browser imports in `src/engine/`).
- Scoring: `confidence = Math.min(99, fp.confidence + 4 * (evidence.length - 1))`; evidence strings joined with `' · '`; `TechDetection.evidence` stays a `string`.
- Every fingerprint signal is real and verifiable; nothing guessed. Exact signals are copied from the spec (`docs/superpowers/specs/2026-07-13-detection-expansion-design.md`) — if an entry here and the spec ever disagree, the spec wins.
- Existing tests must stay green **unchanged** (they assert names, not evidence text/confidences).
- Commit messages `type(scope): summary`; no AI-attribution trailers.
- Run all commands from repo root `E:\shineup\archify`.

---

### Task 1: Corroboration scoring

**Files:**
- Modify: `src/engine/techStack.ts:156-192` (replace `match` + `detectTechnologies`)
- Test: `tests/techStack.test.ts` (append a describe block)

**Interfaces:**
- Consumes: existing `Fingerprint` interface, `PageSignals`, `TechDetection`.
- Produces: `detectTechnologies(s: PageSignals): TechDetection[]` — same signature, richer `evidence`/`confidence`. Task 2 relies on the six signal types each contributing at most one evidence string.

- [ ] **Step 1: Write the failing tests**

Append to `tests/techStack.test.ts` (inside the top-level `describe`):

```ts
  // -- corroboration scoring --
  it('collects one evidence string per signal type, joined by " · "', () => {
    const [d] = detectTechnologies({ ...base, globals: ['Stripe'], scriptSrcs: ['https://js.stripe.com/v3'] });
    expect(d.name).toBe('Stripe');
    expect(d.evidence).toBe('window.Stripe · asset js.stripe.com');
  });
  it('adds +4 confidence per corroborating signal type beyond the first', () => {
    const one = detectTechnologies({ ...base, globals: ['Stripe'] })[0];
    const two = detectTechnologies({ ...base, globals: ['Stripe'], scriptSrcs: ['https://js.stripe.com/v3'] })[0];
    expect(one.confidence).toBe(90); // Stripe base
    expect(two.confidence).toBe(94);
  });
  it('caps corroborated confidence at 99', () => {
    // Astro base 94: domSelectors + scriptSrcs + generator = 94 + 8 → capped path proves the ceiling
    const d = detectTechnologies({
      ...base,
      scriptSrcs: ['https://site.com/_astro/x.js'],
      metaGenerator: 'Astro v4',
      domSelectorHits: ['astro-island'],
    }).find((x) => x.name === 'Astro')!;
    expect(d.confidence).toBe(99); // min(99, 94 + 4*2) = 99 — the cap engages
    expect(d.evidence.split(' · ')).toHaveLength(3);
  });
  it('single-signal detections keep their exact base confidence (no damping)', () => {
    const d = detectTechnologies({ ...base, domHints: ['svelte'] }).find((x) => x.name === 'Svelte')!;
    expect(d.confidence).toBe(82);
  });
  it('implied-by suppression still works on multi-evidence detections', () => {
    const r = detectTechnologies({
      ...base,
      globals: ['__NEXT_DATA__', '__REACT_DEVTOOLS_GLOBAL_HOOK__'],
      scriptSrcs: ['https://x.com/_next/static/a.js'],
    }).map((d) => d.name);
    expect(r).toContain('Next.js');
    expect(r).not.toContain('React');
  });
```

- [ ] **Step 2: Run tests to verify the new ones fail**

Run: `npx vitest run tests/techStack.test.ts`
Expected: the five new tests FAIL (evidence is a single signal today; confidence unboosted); all pre-existing tests still PASS.

- [ ] **Step 3: Replace `match` and `detectTechnologies` in `src/engine/techStack.ts`**

Replace the whole block from `function match(` to the end of `detectTechnologies` with:

```ts
/** One evidence string per signal *type* that matched (max 6) — corroborating
 *  signals raise confidence in detectTechnologies, so this never early-returns. */
function matchEvidence(fp: Fingerprint, s: PageSignals): string[] {
  const ev: string[] = [];
  if (fp.globals) {
    const g = fp.globals.find((k) => s.globals.includes(k));
    if (g) ev.push(`window.${g}`);
  }
  if (fp.scriptSrcs) {
    const h = fp.scriptSrcs.find((hint) => s.scriptSrcs.some((src) => src.includes(hint)));
    if (h) ev.push(`asset ${h}`);
  }
  if (fp.generator && s.metaGenerator && fp.generator.test(s.metaGenerator)) ev.push('meta generator');
  if (fp.domSelectors && s.domSelectorHits) {
    const sel = fp.domSelectors.find((d) => s.domSelectorHits!.includes(d));
    if (sel) ev.push(`dom ${sel}`);
  }
  if (fp.domHints) {
    const d = fp.domHints.find((h) => s.domHints.includes(h));
    if (d) ev.push(`dom ${d}`);
  }
  if (fp.cookie) {
    const c = fp.cookie.find((name) => s.cookieNames.includes(name));
    if (c) ev.push(`cookie ${c}`);
  }
  return ev;
}

export function detectTechnologies(s: PageSignals): TechDetection[] {
  const out: TechDetection[] = [];
  for (const fp of TECH_FINGERPRINTS) {
    const evidence = matchEvidence(fp, s);
    if (evidence.length === 0) continue;
    // Independent signal types corroborate: a global AND its script AND a DOM
    // marker is far stronger than any one substring — reflect that, capped.
    const confidence = Math.min(99, fp.confidence + 4 * (evidence.length - 1));
    out.push({ name: fp.name, category: fp.category, confidence, evidence: evidence.join(' · ') });
  }
  // Suppress redundant base detections (e.g. "React" when "Next.js" already matched).
  const found = new Set(out.map((d) => d.name));
  const implied = new Map(TECH_FINGERPRINTS.filter((f) => f.impliedBy).map((f) => [f.name, f.impliedBy!]));
  return out.filter((d) => !(implied.get(d.name)?.some((parent) => found.has(parent))));
}
```

- [ ] **Step 4: Run the full engine test file, then the whole suite**

Run: `npx vitest run tests/techStack.test.ts` — Expected: PASS (all, including the 5 new).
Run: `npm test` — Expected: PASS everywhere (accuracy.test.ts / profile.test.ts / smoke.test.ts consume detections; they assert names, not evidence).

- [ ] **Step 5: Commit**

```bash
git add src/engine/techStack.ts tests/techStack.test.ts
git commit -m "feat(engine): corroboration scoring — multi-signal detections raise confidence"
```

---

### Task 2: New categories + ~60 fingerprints

**Files:**
- Modify: `src/engine/types.ts:77-80` (the `TechCategory` union)
- Modify: `src/engine/techStack.ts` (append sections to `TECH_FINGERPRINTS` before the closing `];`)
- Test: `tests/techStack.test.ts` (append a describe block)

**Interfaces:**
- Consumes: `matchEvidence`/scoring from Task 1 (data-only additions).
- Produces: `TechCategory` gains `'consent' | 'video' | 'maps' | 'search' | 'abtesting'`.

- [ ] **Step 1: Widen the `TechCategory` union in `src/engine/types.ts`**

```ts
export type TechCategory =
  | 'framework' | 'analytics' | 'monitoring' | 'payments' | 'cms'
  | 'commerce' | 'chat' | 'auth' | 'cdn' | 'fonts' | 'tagmanager'
  | 'css' | 'marketing' | 'security' | 'library'
  | 'consent' | 'video' | 'maps' | 'search' | 'abtesting';
```

- [ ] **Step 2: Write the failing tests**

Append to `tests/techStack.test.ts`:

```ts
  // -- expansion catalog v0.3 --
  it('detects consent managers (new category)', () => {
    expect(names({ ...base, cookieNames: ['OptanonConsent'] })).toContain('OneTrust');
    expect(names({ ...base, globals: ['Cookiebot'] })).toContain('Cookiebot');
    const d = detectTechnologies({ ...base, globals: ['OneTrust'] })[0];
    expect(d.category).toBe('consent');
  });
  it('detects Razorpay, Paddle, and Square checkouts', () => {
    expect(names({ ...base, globals: ['Razorpay'] })).toContain('Razorpay');
    expect(names({ ...base, scriptSrcs: ['https://cdn.paddle.com/paddle/v2/paddle.js'] })).toContain('Paddle');
    expect(names({ ...base, scriptSrcs: ['https://web.squarecdn.com/v1/square.js'] })).toContain('Square');
  });
  it('detects chat widgets: Tawk.to, Tidio, LiveChat', () => {
    expect(names({ ...base, globals: ['Tawk_API'] })).toContain('Tawk.to');
    expect(names({ ...base, scriptSrcs: ['https://code.tidio.co/abc.js'] })).toContain('Tidio');
    expect(names({ ...base, globals: ['LiveChatWidget'] })).toContain('LiveChat');
  });
  it('detects A/B & flag tools (new category)', () => {
    expect(names({ ...base, globals: ['optimizely'] })).toContain('Optimizely');
    expect(names({ ...base, scriptSrcs: ['https://dev.visualwebsiteoptimizer.com/j.php'] })).toContain('VWO');
    expect(names({ ...base, scriptSrcs: ['https://clientstream.launchdarkly.com/eval'] })).toContain('LaunchDarkly');
  });
  it('detects video embeds (new category) — YouTube via iframe selector', () => {
    expect(names({ ...base, domSelectorHits: ['iframe[src*="youtube.com/embed"]'] })).toContain('YouTube Embed');
    expect(names({ ...base, globals: ['_wq'] })).toContain('Wistia');
  });
  it('detects maps (new category) — Leaflet via container class, never the bare L global', () => {
    expect(names({ ...base, domSelectorHits: ['.leaflet-container'] })).toContain('Leaflet');
    expect(names({ ...base, globals: ['L'] })).not.toContain('Leaflet');
    expect(names({ ...base, globals: ['mapboxgl'] })).toContain('Mapbox');
  });
  it('detects Algolia search (new category)', () => {
    expect(names({ ...base, scriptSrcs: ['https://x-dsn.algolia.net/1/indexes'] })).toContain('Algolia');
  });
  it('detects backend tells: Rails csrf-param, Laravel session cookie, ASP.NET', () => {
    expect(names({ ...base, domSelectorHits: ['meta[name="csrf-param"]'] })).toContain('Ruby on Rails');
    expect(names({ ...base, cookieNames: ['laravel_session'] })).toContain('Laravel');
    expect(names({ ...base, cookieNames: ['XSRF-TOKEN'] })).not.toContain('Laravel'); // Angular convention too
    expect(names({ ...base, cookieNames: ['ASP.NET_SessionId'] })).toContain('ASP.NET');
  });
  it('Django rides only its conventional csrftoken cookie, at deliberately low confidence', () => {
    const d = detectTechnologies({ ...base, cookieNames: ['csrftoken'] }).find((x) => x.name === 'Django')!;
    expect(d.confidence).toBe(72);
  });
  it('detects Phoenix LiveView and Livewire', () => {
    expect(names({ ...base, globals: ['liveSocket'] })).toContain('Phoenix LiveView');
    expect(names({ ...base, globals: ['Livewire'] })).toContain('Livewire (Laravel)');
  });
  it('detects new CMS/commerce: PrestaShop, Snipcart, Substack, AEM', () => {
    expect(names({ ...base, globals: ['prestashop'] })).toContain('PrestaShop');
    expect(names({ ...base, globals: ['Snipcart'] })).toContain('Snipcart');
    expect(names({ ...base, scriptSrcs: ['https://substackcdn.com/bundle.js'] })).toContain('Substack');
    expect(names({ ...base, scriptSrcs: ['https://site.com/etc.clientlibs/app/clientlibs.js'] })).toContain('Adobe Experience Manager');
  });
  it('detects Elementor as WordPress tooling (cms category)', () => {
    expect(names({ ...base, scriptSrcs: ['https://x.com/wp-content/plugins/elementor/assets/js/frontend.min.js'] })).toContain('Elementor');
  });
  it('detects monitoring additions: New Relic, Rollbar', () => {
    expect(names({ ...base, globals: ['NREUM'] })).toContain('New Relic');
    expect(names({ ...base, globals: ['Rollbar'] })).toContain('Rollbar');
  });
  it('detects analytics additions: Adobe, Yandex Metrica, Snowplow', () => {
    expect(names({ ...base, scriptSrcs: ['https://assets.adobedtm.com/launch.js'] })).toContain('Adobe Analytics');
    expect(names({ ...base, globals: ['ym'] })).toContain('Yandex Metrica');
    expect(names({ ...base, globals: ['snowplow'] })).toContain('Snowplow');
  });
  it('detects fonts additions: Adobe Fonts, Bunny Fonts', () => {
    expect(names({ ...base, scriptSrcs: ['https://use.typekit.net/abc.css'] })).toContain('Adobe Fonts');
    expect(names({ ...base, scriptSrcs: ['https://fonts.bunny.net/css?family=inter'] })).toContain('Bunny Fonts');
  });
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/techStack.test.ts`
Expected: the new `expansion catalog v0.3` tests FAIL (names unknown); everything else PASS.

- [ ] **Step 4: Append the fingerprint sections**

In `src/engine/techStack.ts`, insert before the closing `];` of `TECH_FINGERPRINTS`:

```ts
  // ---- consent managers ----
  { name: 'OneTrust', category: 'consent', confidence: 92, globals: ['OneTrust', 'OptanonWrapper'], scriptSrcs: ['cdn.cookielaw.org'], cookie: ['OptanonConsent'] },
  { name: 'Cookiebot', category: 'consent', confidence: 92, globals: ['Cookiebot'], scriptSrcs: ['consent.cookiebot.com'], cookie: ['CookieConsent'] },
  { name: 'CookieYes', category: 'consent', confidence: 90, scriptSrcs: ['cdn-cookieyes.com'], cookie: ['cookieyes-consent'] },
  { name: 'Didomi', category: 'consent', confidence: 90, globals: ['Didomi', 'didomiOnReady'], scriptSrcs: ['sdk.privacy-center.org'] },
  { name: 'Usercentrics', category: 'consent', confidence: 90, globals: ['UC_UI'], scriptSrcs: ['app.usercentrics.eu'] },
  { name: 'Osano', category: 'consent', confidence: 90, globals: ['Osano'], scriptSrcs: ['cmp.osano.com'] },

  // ---- payments (additions) ----
  { name: 'Razorpay', category: 'payments', confidence: 90, globals: ['Razorpay'], scriptSrcs: ['checkout.razorpay.com'] },
  { name: 'Square', category: 'payments', confidence: 88, globals: ['Square'], scriptSrcs: ['web.squarecdn.com', 'js.squareup.com'] },
  { name: 'Adyen', category: 'payments', confidence: 88, globals: ['AdyenCheckout'], scriptSrcs: ['checkoutshopper-live.adyen.com'] },
  { name: 'Klarna', category: 'payments', confidence: 88, globals: ['Klarna'], scriptSrcs: ['x.klarnacdn.net'] },
  { name: 'Paddle', category: 'payments', confidence: 88, globals: ['Paddle'], scriptSrcs: ['cdn.paddle.com'] },
  { name: 'Lemon Squeezy', category: 'payments', confidence: 85, scriptSrcs: ['lemonsqueezy.com/js', 'assets.lemonsqueezy.com'] },

  // ---- chat (additions) ----
  { name: 'Tawk.to', category: 'chat', confidence: 88, globals: ['Tawk_API'], scriptSrcs: ['embed.tawk.to'] },
  { name: 'Tidio', category: 'chat', confidence: 88, globals: ['tidioChatApi'], scriptSrcs: ['code.tidio.co'] },
  { name: 'LiveChat', category: 'chat', confidence: 86, globals: ['LiveChatWidget', '__lc'], scriptSrcs: ['cdn.livechatinc.com'] },
  { name: 'Freshchat', category: 'chat', confidence: 86, globals: ['fcWidget'], scriptSrcs: ['wchat.freshchat.com', 'fw-cdn.com'] },
  { name: 'Gorgias', category: 'chat', confidence: 85, scriptSrcs: ['config.gorgias.chat'] },

  // ---- A/B testing & feature flags ----
  { name: 'Optimizely', category: 'abtesting', confidence: 88, globals: ['optimizely'], scriptSrcs: ['cdn.optimizely.com'] },
  { name: 'VWO', category: 'abtesting', confidence: 88, globals: ['_vwo_code', 'VWO'], scriptSrcs: ['dev.visualwebsiteoptimizer.com'] },
  // SDK talks via fetch/stream — the hosts land in resource timing, not <script> tags.
  { name: 'LaunchDarkly', category: 'abtesting', confidence: 82, globals: ['LDClient'], scriptSrcs: ['launchdarkly.com'] },
  { name: 'AB Tasty', category: 'abtesting', confidence: 86, globals: ['ABTasty'], scriptSrcs: ['try.abtasty.com'] },

  // ---- search ----
  { name: 'Algolia', category: 'search', confidence: 85, globals: ['algoliasearch'], scriptSrcs: ['algolia.net', 'algolianet.com'], domSelectors: ['.ais-SearchBox'] },

  // ---- video ----
  { name: 'YouTube Embed', category: 'video', confidence: 92, scriptSrcs: ['youtube.com/iframe_api'], domSelectors: ['iframe[src*="youtube.com/embed"]', 'iframe[src*="youtube-nocookie.com/embed"]'] },
  { name: 'Vimeo', category: 'video', confidence: 90, scriptSrcs: ['player.vimeo.com'], domSelectors: ['iframe[src*="player.vimeo.com"]'] },
  { name: 'Wistia', category: 'video', confidence: 90, globals: ['_wq', 'Wistia'], scriptSrcs: ['fast.wistia.com', 'fast.wistia.net'] },
  { name: 'Mux', category: 'video', confidence: 85, scriptSrcs: ['stream.mux.com', 'cdn.mux.com'] },
  { name: 'Video.js', category: 'video', confidence: 88, globals: ['videojs'], domSelectors: ['.video-js'] },

  // ---- maps ----
  { name: 'Google Maps', category: 'maps', confidence: 90, scriptSrcs: ['maps.googleapis.com'], domSelectors: ['.gm-style'] },
  { name: 'Mapbox', category: 'maps', confidence: 90, globals: ['mapboxgl'], scriptSrcs: ['api.mapbox.com'] },
  // NOT the bare `L` global — far too collision-prone.
  { name: 'Leaflet', category: 'maps', confidence: 88, domSelectors: ['.leaflet-container'], scriptSrcs: ['unpkg.com/leaflet'] },

  // ---- analytics (additions) ----
  { name: 'Adobe Analytics', category: 'analytics', confidence: 86, globals: ['s_gi', 'AppMeasurement'], scriptSrcs: ['assets.adobedtm.com', 'omtrdc.net'] },
  { name: 'Yandex Metrica', category: 'analytics', confidence: 88, globals: ['ym'], scriptSrcs: ['mc.yandex.ru'] },
  { name: 'Simple Analytics', category: 'analytics', confidence: 85, scriptSrcs: ['scripts.simpleanalyticscdn.com'] },
  { name: 'GoatCounter', category: 'analytics', confidence: 85, scriptSrcs: ['gc.zgo.at'] },
  { name: 'Snowplow', category: 'analytics', confidence: 82, globals: ['snowplow'] },

  // ---- marketing (additions) ----
  { name: 'Google AdSense', category: 'marketing', confidence: 90, scriptSrcs: ['pagead2.googlesyndication.com'] },
  { name: 'OneSignal', category: 'marketing', confidence: 88, globals: ['OneSignal'], scriptSrcs: ['cdn.onesignal.com'] },

  // ---- monitoring (additions) ----
  { name: 'New Relic', category: 'monitoring', confidence: 88, globals: ['newrelic', 'NREUM'], scriptSrcs: ['js-agent.newrelic.com'] },
  { name: 'Rollbar', category: 'monitoring', confidence: 85, globals: ['Rollbar'], scriptSrcs: ['cdn.rollbar.com'] },
  { name: 'Honeybadger', category: 'monitoring', confidence: 85, globals: ['Honeybadger'], scriptSrcs: ['js.honeybadger.io'] },

  // ---- framework / backend tells (additions) ----
  { name: 'Phoenix LiveView', category: 'framework', confidence: 90, globals: ['liveSocket'], domSelectors: ['[data-phx-main]', '[data-phx-session]'] },
  { name: 'Livewire (Laravel)', category: 'framework', confidence: 90, globals: ['Livewire'], domSelectors: ['[wire\\:id]'] },
  { name: 'Inertia.js', category: 'framework', confidence: 80, domSelectors: ['#app[data-page]'] },
  // NOT XSRF-TOKEN — that's Angular's convention too.
  { name: 'Laravel', category: 'framework', confidence: 85, cookie: ['laravel_session'] },
  // Conventional cookie name, not exclusive — low base on purpose.
  { name: 'Django', category: 'framework', confidence: 72, cookie: ['csrftoken'] },
  { name: 'Ruby on Rails', category: 'framework', confidence: 85, domSelectors: ['meta[name="csrf-param"]'] },
  { name: 'ASP.NET', category: 'framework', confidence: 88, cookie: ['ASP.NET_SessionId'], domSelectors: ['input[name="__VIEWSTATE"]'] },

  // ---- cms / commerce (additions) ----
  { name: 'Elementor', category: 'cms', confidence: 90, scriptSrcs: ['/wp-content/plugins/elementor/'], domSelectors: ['.elementor'] },
  { name: 'PrestaShop', category: 'commerce', confidence: 90, globals: ['prestashop'], generator: /PrestaShop/i },
  { name: 'Shopware', category: 'commerce', confidence: 88, globals: ['Shopware'], generator: /Shopware/i },
  { name: 'Ecwid', category: 'commerce', confidence: 88, globals: ['Ecwid'], scriptSrcs: ['app.ecwid.com'] },
  { name: 'Snipcart', category: 'commerce', confidence: 88, globals: ['Snipcart'], scriptSrcs: ['cdn.snipcart.com'] },
  { name: 'Craft CMS', category: 'cms', confidence: 88, cookie: ['CraftSessionId'], generator: /Craft CMS/i },
  { name: 'TYPO3', category: 'cms', confidence: 90, generator: /TYPO3/i, scriptSrcs: ['/typo3temp/', '/typo3conf/'] },
  { name: 'Adobe Experience Manager', category: 'cms', confidence: 90, scriptSrcs: ['/etc.clientlibs/'] },
  { name: 'Substack', category: 'cms', confidence: 88, scriptSrcs: ['substackcdn.com', 'substack.com/embedjs'] },
  { name: 'Carrd', category: 'cms', confidence: 90, generator: /Carrd/i },
  { name: 'Weebly', category: 'cms', confidence: 85, generator: /Weebly/i, scriptSrcs: ['cdn2.editmysite.com'] },
  // The marketing tracker (_hsq / hs-scripts.com) remains a separate entry.
  { name: 'HubSpot CMS', category: 'cms', confidence: 88, generator: /HubSpot/i },

  // ---- fonts (additions) ----
  { name: 'Adobe Fonts', category: 'fonts', confidence: 85, scriptSrcs: ['use.typekit.net'] },
  { name: 'Font Awesome', category: 'fonts', confidence: 82, scriptSrcs: ['kit.fontawesome.com', 'use.fontawesome.com', '/font-awesome/'] },
  { name: 'Bunny Fonts', category: 'fonts', confidence: 85, scriptSrcs: ['fonts.bunny.net'] },
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/techStack.test.ts` — Expected: PASS (all).
Run: `npm test` — Expected: PASS. If `detectInPage.test.ts` or `smoke.test.ts` snapshot `GLOBAL_PROBES`/`ALL_DOM_SELECTORS` lengths, read the failure and update ONLY counts that are legitimately derived from the new entries.

- [ ] **Step 6: Commit**

```bash
git add src/engine/types.ts src/engine/techStack.ts tests/techStack.test.ts
git commit -m "feat(engine): ~60 new fingerprints across consent/video/maps/search/abtesting + more"
```

---

### Task 3: Hosting expansion + final verification

**Files:**
- Modify: `src/engine/hosting.ts` (extend host/cdn chains + asset fallbacks)
- Test: `tests/hosting.test.ts` (append a describe block)

**Interfaces:**
- Consumes: existing `detectHosting(headers: Record<string, string>, assetOrigins: string[]): HostingProfile`.
- Produces: same signature; more hosts/CDNs recognized.

- [ ] **Step 1: Write the failing tests**

Append to `tests/hosting.test.ts` (match the file's existing helper style —
read the top of the file first; if it has a `detect(headers, assets)` helper,
use it, otherwise call `detectHosting` directly):

```ts
describe('hosting expansion v0.3', () => {
  it('detects Render via x-render-origin-server', () => {
    expect(detectHosting({ 'x-render-origin-server': 'Render' }, []).host).toBe('Render');
  });
  it('detects Fly.io via fly-request-id', () => {
    expect(detectHosting({ 'fly-request-id': 'abc-123' }, []).host).toBe('Fly.io');
  });
  it('detects Heroku via the vegur via-header', () => {
    expect(detectHosting({ via: '1.1 vegur' }, []).host).toBe('Heroku');
  });
  it('falls back to asset domains: Firebase, Amplify, Azure SWA, Railway, Render, Heroku', () => {
    expect(detectHosting({}, ['https://myapp.web.app']).host).toBe('Firebase Hosting');
    expect(detectHosting({}, ['https://main.d1abc.amplifyapp.com']).host).toBe('AWS Amplify');
    expect(detectHosting({}, ['https://x.azurestaticapps.net']).host).toBe('Azure Static Web Apps');
    expect(detectHosting({}, ['https://myapp.up.railway.app']).host).toBe('Railway');
    expect(detectHosting({}, ['https://myapp.onrender.com']).host).toBe('Render');
    expect(detectHosting({}, ['https://myapp.herokuapp.com']).host).toBe('Heroku');
  });
  it('header host wins over asset fallback', () => {
    expect(detectHosting({ 'x-vercel-id': 'x' }, ['https://y.onrender.com']).host).toBe('Vercel');
  });
  it('detects Akamai and BunnyCDN', () => {
    expect(detectHosting({ 'x-akamai-transformed': '9 - 0' }, []).cdn).toBe('Akamai');
    expect(detectHosting({ server: 'BunnyCDN-DE1-123' }, []).cdn).toBe('BunnyCDN');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/hosting.test.ts`
Expected: new tests FAIL (hosts null); existing tests PASS.

- [ ] **Step 3: Extend `src/engine/hosting.ts`**

Add to the host chain (after the GitHub Pages branch):

```ts
  else if (has('x-render-origin-server')) { host = 'Render'; ev.push('x-render-origin-server'); }
  else if (has('fly-request-id')) { host = 'Fly.io'; ev.push('fly-request-id'); }
  else if (val('via').toLowerCase().includes('vegur')) { host = 'Heroku'; ev.push('via: vegur'); }
```

Add to the cdn chain (after the Fastly branch):

```ts
  else if (has('x-akamai-transformed') || server0.includes('akamaighost')) { cdn = 'Akamai'; ev.push('x-akamai-transformed'); }
  else if (server0.includes('bunnycdn')) { cdn = 'BunnyCDN'; ev.push('server: BunnyCDN'); }
```

The server line must not echo the CDN name as an origin server — extend the
exclusion list on the `server` branch:

```ts
  else if (server0 && !['cloudflare', 'vercel', 'netlify', 'akamaighost', 'bunnycdn'].some((s) => server0.includes(s))) {
```

Add to the asset-domain fallbacks (after the existing ones):

```ts
  if (!host && (assets.includes('.web.app') || assets.includes('firebaseapp.com'))) { host = 'Firebase Hosting'; ev.push('firebase asset'); }
  if (!host && assets.includes('amplifyapp.com')) { host = 'AWS Amplify'; ev.push('amplifyapp.com asset'); }
  if (!host && assets.includes('azurestaticapps.net')) { host = 'Azure Static Web Apps'; ev.push('azurestaticapps.net asset'); }
  if (!host && assets.includes('up.railway.app')) { host = 'Railway'; ev.push('up.railway.app asset'); }
  if (!host && assets.includes('onrender.com')) { host = 'Render'; ev.push('onrender.com asset'); }
  if (!host && assets.includes('herokuapp.com')) { host = 'Heroku'; ev.push('herokuapp.com asset'); }
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/hosting.test.ts` — Expected: PASS (all).

- [ ] **Step 5: Final verification — full suite, build, e2e**

Run: `npm test` — Expected: PASS (all files).
Run: `npm run build` — Expected: clean WXT build, no TS errors.
Run: `npm run e2e` — Expected: 6/6 PASS (real extension in Chromium).

- [ ] **Step 6: Commit**

```bash
git add src/engine/hosting.ts tests/hosting.test.ts
git commit -m "feat(engine): hosting detection for Render, Fly.io, Heroku, Firebase, Amplify, Azure SWA, Railway + Akamai/BunnyCDN"
```
