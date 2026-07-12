# Detection Expansion v0.3 — Design

**Date:** 2026-07-13
**Status:** Approved

## Purpose

Make the page-profile STACK section broader and more trustworthy: ~60 new
technology fingerprints (five new categories), corroboration-based confidence
so multi-signal detections outrank single weak substring hits, and a hosting
detector that knows more than three platforms.

## Decisions (made with the founder)

1. In scope: fingerprint breadth, corroboration scoring, hosting providers.
2. Deferred: version-number capture (touches the MAIN-world injected script).
3. Scoring approach A: keep each fingerprint's calibrated base confidence;
   +4 per corroborating signal *type* beyond the first, capped at 99. No
   damping of single-signal matches (would silently shift every existing
   detection).
4. Rule of evidence: every new fingerprint uses a real, verifiable signal;
   anything not confidently known is left out rather than guessed.

## 1. Corroboration scoring (`src/engine/techStack.ts`)

- `match(fp, s): string | null` becomes `matchEvidence(fp, s): string[]` —
  it no longer returns at the first hit; each of the six signal types
  (globals, scriptSrcs, generator, domSelectors, domHints, cookie)
  contributes **at most one** evidence string, same formats as today
  (`window.X`, `asset h`, `meta generator`, `dom sel`, `cookie c`).
- `detectTechnologies`: `confidence = Math.min(99, fp.confidence + 4 * (evidence.length - 1))`,
  `evidence = list.join(' · ')`. `TechDetection.evidence` stays a `string`;
  no UI changes. Implied-by suppression unchanged.
- Existing tests assert names, not evidence text or exact confidences, so
  churn is limited to new tests.

## 2. New categories

`TechCategory` union gains: `'consent' | 'video' | 'maps' | 'search' | 'abtesting'`.
The popup's `groupByCategory` renders raw category strings in fingerprint
order — no UI change needed. The share-card/inventory code doesn't enumerate
categories.

## 3. New fingerprints

Appended to `TECH_FINGERPRINTS` in category-grouped sections, same style and
comment discipline as the file has now. The full list (name · category ·
signals · base confidence):

### consent
- OneTrust · consent · globals `OneTrust`, `OptanonWrapper`; scriptSrcs `cdn.cookielaw.org`; cookie `OptanonConsent` · 92
- Cookiebot · consent · globals `Cookiebot`; scriptSrcs `consent.cookiebot.com`; cookie `CookieConsent` · 92
- CookieYes · consent · scriptSrcs `cdn-cookieyes.com`; cookie `cookieyes-consent` · 90
- Didomi · consent · globals `Didomi`, `didomiOnReady`; scriptSrcs `sdk.privacy-center.org` · 90
- Usercentrics · consent · globals `UC_UI`; scriptSrcs `app.usercentrics.eu` · 90
- Osano · consent · globals `Osano`; scriptSrcs `cmp.osano.com` · 90

### payments (additions)
- Razorpay · payments · globals `Razorpay`; scriptSrcs `checkout.razorpay.com` · 90
- Square · payments · globals `Square`; scriptSrcs `web.squarecdn.com`, `js.squareup.com` · 88
- Adyen · payments · globals `AdyenCheckout`; scriptSrcs `checkoutshopper-live.adyen.com` · 88
- Klarna · payments · globals `Klarna`; scriptSrcs `x.klarnacdn.net` · 88
- Paddle · payments · globals `Paddle`; scriptSrcs `cdn.paddle.com` · 88
- Lemon Squeezy · payments · scriptSrcs `lemonsqueezy.com/js`, `assets.lemonsqueezy.com` · 85

### chat (additions)
- Tawk.to · chat · globals `Tawk_API`; scriptSrcs `embed.tawk.to` · 88
- Tidio · chat · globals `tidioChatApi`; scriptSrcs `code.tidio.co` · 88
- LiveChat · chat · globals `LiveChatWidget`, `__lc`; scriptSrcs `cdn.livechatinc.com` · 86
- Freshchat · chat · globals `fcWidget`; scriptSrcs `wchat.freshchat.com`, `fw-cdn.com` · 86
- Gorgias · chat · scriptSrcs `config.gorgias.chat` · 85

### abtesting (new)
- Optimizely · abtesting · globals `optimizely`; scriptSrcs `cdn.optimizely.com` · 88
- VWO · abtesting · globals `_vwo_code`, `VWO`; scriptSrcs `dev.visualwebsiteoptimizer.com` · 88
- LaunchDarkly · abtesting · globals `LDClient`; scriptSrcs `launchdarkly.com` (clientstream/events hosts land via resource timing) · 82
- AB Tasty · abtesting · globals `ABTasty`; scriptSrcs `try.abtasty.com` · 86

### search (new)
- Algolia · search · globals `algoliasearch`; scriptSrcs `algolia.net`, `algolianet.com` (XHR hosts land via resource timing); domSelectors `.ais-SearchBox` · 85

### video (new)
- YouTube Embed · video · scriptSrcs `youtube.com/iframe_api`; domSelectors `iframe[src*="youtube.com/embed"]`, `iframe[src*="youtube-nocookie.com/embed"]` · 92
- Vimeo · video · scriptSrcs `player.vimeo.com`; domSelectors `iframe[src*="player.vimeo.com"]` · 90
- Wistia · video · globals `_wq`, `Wistia`; scriptSrcs `fast.wistia.com`, `fast.wistia.net` · 90
- Mux · video · scriptSrcs `stream.mux.com`, `cdn.mux.com` · 85
- Video.js · video · globals `videojs`; domSelectors `.video-js` · 88

### maps (new)
- Google Maps · maps · scriptSrcs `maps.googleapis.com`; domSelectors `.gm-style` · 90
- Mapbox · maps · globals `mapboxgl`; scriptSrcs `api.mapbox.com` · 90
- Leaflet · maps · domSelectors `.leaflet-container`; scriptSrcs `unpkg.com/leaflet` · 88
  (NOT the bare `L` global — too collision-prone.)

### analytics (additions)
- Adobe Analytics · analytics · globals `s_gi`, `AppMeasurement`; scriptSrcs `assets.adobedtm.com`, `omtrdc.net` · 86
- Yandex Metrica · analytics · globals `ym`; scriptSrcs `mc.yandex.ru` · 88
- Simple Analytics · analytics · scriptSrcs `scripts.simpleanalyticscdn.com` · 85
- GoatCounter · analytics · scriptSrcs `gc.zgo.at` · 85
- Snowplow · analytics · globals `snowplow` · 82

### marketing (additions)
- Google AdSense · marketing · scriptSrcs `pagead2.googlesyndication.com` · 90
- OneSignal · marketing · globals `OneSignal`; scriptSrcs `cdn.onesignal.com` · 88

### monitoring (additions)
- New Relic · monitoring · globals `newrelic`, `NREUM`; scriptSrcs `js-agent.newrelic.com` · 88
- Rollbar · monitoring · globals `Rollbar`; scriptSrcs `cdn.rollbar.com` · 85
- Honeybadger · monitoring · globals `Honeybadger`; scriptSrcs `js.honeybadger.io` · 85

### framework / backend tells (additions)
- Phoenix LiveView · framework · globals `liveSocket`; domSelectors `[data-phx-main]`, `[data-phx-session]` · 90
- Livewire (Laravel) · framework · globals `Livewire`; domSelectors `[wire\\:id]` · 90
- Inertia.js · framework · domSelectors `#app[data-page]` · 80
- Laravel · framework · cookie `laravel_session` · 85
  (NOT `XSRF-TOKEN` — Angular's convention too.)
- Django · framework · cookie `csrftoken` · 72 (conventional name, not exclusive — low base on purpose)
- Ruby on Rails · framework · domSelectors `meta[name="csrf-param"]` · 85
- ASP.NET · framework · cookie `ASP.NET_SessionId`; domSelectors `input[name="__VIEWSTATE"]` · 88
- Elementor · cms · scriptSrcs `/wp-content/plugins/elementor/`; domSelectors `.elementor` · 90

### cms / commerce (additions)
- PrestaShop · commerce · globals `prestashop`; generator `/PrestaShop/i` · 90
- Shopware · commerce · globals `Shopware`; generator `/Shopware/i` · 88
- Ecwid · commerce · globals `Ecwid`; scriptSrcs `app.ecwid.com` · 88
- Snipcart · commerce · globals `Snipcart`; scriptSrcs `cdn.snipcart.com` · 88
- Craft CMS · cms · cookie `CraftSessionId`; generator `/Craft CMS/i` · 88
- TYPO3 · cms · generator `/TYPO3/i`; scriptSrcs `/typo3temp/`, `/typo3conf/` · 90
- Adobe Experience Manager · cms · scriptSrcs `/etc.clientlibs/` · 90
- Substack · cms · scriptSrcs `substackcdn.com`, `substack.com/embedjs` · 88
- Carrd · cms · generator `/Carrd/i` · 90
- Weebly · cms · generator `/Weebly/i`; scriptSrcs `cdn2.editmysite.com` · 85
- HubSpot CMS · cms · generator `/HubSpot/i` · 88 (the marketing tracker remains a separate entry)

### fonts / cdn (additions)
- Adobe Fonts · fonts · scriptSrcs `use.typekit.net` · 85
- Font Awesome · fonts · scriptSrcs `kit.fontawesome.com`, `use.fontawesome.com`, `/font-awesome/` · 82
- Bunny Fonts · fonts · scriptSrcs `fonts.bunny.net` · 85

`GLOBAL_PROBES` and `ALL_DOM_SELECTORS` update automatically (derived).

## 4. Hosting expansion (`src/engine/hosting.ts`)

Same header-then-asset-fallback structure:

- Hosts by header: Render (`x-render-origin-server`), Fly.io
  (`fly-request-id`), Heroku (`via` contains `vegur`).
- Hosts by asset fallback (only when no header host): Firebase Hosting
  (`.web.app`, `firebaseapp.com`), AWS Amplify (`amplifyapp.com`), Azure
  Static Web Apps (`azurestaticapps.net`), Railway (`up.railway.app`),
  Heroku (`herokuapp.com`), Render (`onrender.com`).
- CDNs by header: Akamai (`x-akamai-transformed`, or `server` contains
  `akamaighost`), BunnyCDN (`server` contains `bunnycdn`).

## 5. Testing

- Corroboration: 1 vs 2 vs 3 signal types raise confidence by the formula;
  cap at 99; evidence string contains all contributing signals joined by
  `' · '`; implied-by suppression still works on multi-evidence detections.
- New fingerprints: at least one test per new category plus the risky tells
  (Laravel cookie, Rails csrf-param selector, Django low confidence,
  Leaflet-not-`L`); false-positive guards where the spec calls one out.
- Hosting: one test per new header host, one per asset fallback, CDN checks.
- Existing suite must stay green unchanged (no expected-value churn).
- Live sanity: `npm run build` + `npm run e2e` (loads the real extension).

## Out of scope

Version capture, popup UI changes, `library.ts` / `componentType.ts`,
`framework.ts` element-level detection.
