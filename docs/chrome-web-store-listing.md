# Chrome Web Store — Submission Kit

Everything to paste into the [Developer Dashboard](https://chrome.google.com/webstore/devconsole). The extension package is `npm run zip` → `.output/archify-<version>-chrome.zip`. Icons ship in the manifest (`/icon/{16,32,48,128}.png`).

**Every release:** add the new version's section to the root `CHANGELOG.md` *before* `npm run zip` — the site's `/changelog` page renders that file, the extension deep-links to `#<x-y-z>` on update, and the same section is pasted into the dashboard's release notes.

---

## 1. Store listing

**Name**

```
Archify — Understand Software
```

**Summary** (the "short description", ≤132 chars)

```
Hover any web page to see its framework, components, APIs, and which scripts read your data. 100% local. Open source.
```

**Category:** `Developer Tools`
**Language:** `English`

**Detailed description**

```
Archify — Understand Software.

Hover any element on any web page and see the system behind it: the framework (React, Next.js, Vue, Angular, Svelte), the component type and UI library, the APIs it triggers, and — for security — which third-party scripts can read your form and payment fields.

Everything runs 100% locally in your browser. No account, no servers, no telemetry. Open source (Apache-2.0).

WHAT YOU GET
• Architecture overlay — hover for the framework, component type, library, and the APIs an element fires, each with a confidence score.
• Page Profile — click the toolbar icon for a whole-page picture: the tech stack, where it's hosted (Vercel, Cloudflare, Netlify…), and a client-side security roll-up.
• Client-side security — every third-party script and outbound call, and which scripts can read sensitive fields like password and card number. The kind of exposure a network firewall never sees.
• Honest by design — confidence scores everywhere. On minified production builds it shows the component type rather than inventing a name it can't verify.

CONTROLS
• Hover to inspect, click to lock, Esc to dismiss.
• Ctrl+Shift+H toggles the inspector (rebindable at chrome://extensions/shortcuts).
• Click the toolbar icon for the whole-page Profile.

PRIVACY
100% local. Archify never transmits page contents. Analysis lives in the tab and goes away with it. The one exception stays on your device: if you trace an interaction and the page then redirects, that in-progress trace is held for up to 10 seconds so it survives the jump, and it is cleared when the tab closes or the browser session ends. The only network request Archify makes is a same-origin call to the page's own URL, to read its hosting headers — nothing is sent to us or any third party.

FAQ

Q: Does it handle single-page apps and lazy-loaded modules?
A: Yes. Archify reads the live DOM and the browser's resource log, so modules that load later are detected when they arrive — the hover inspector evaluates the element under your cursor at that moment, not at page load.

Q: Does it work on pages behind a login?
A: Yes. Archify inspects whatever page your browser is showing, including authenticated pages. Analysis runs locally; nothing about the page — or your session — leaves your machine.

Q: Will it slow down heavy apps?
A: It's designed not to. The hover inspector is opt-in (off by default), analysis runs on demand, and the only network request Archify makes is a same-origin fetch for the page's own hosting headers.

Open source: https://github.com/Salah-XD/archify
```

**Homepage URL:** `https://archify.salahxd.dev`
**Support URL:** `https://github.com/Salah-XD/archify/issues`

---

## 2. Privacy

**Privacy policy URL** (required — paste your deployed page):

```
https://archify.salahxd.dev/privacy
```

**Single purpose** (required for MV3):

```
Archify helps developers understand a web page's architecture and client-side security by analyzing it locally in the browser — showing the framework, the component and UI library, the APIs an element triggers, and which scripts can access form and payment fields.
```

**Data usage** (Privacy practices tab):

- Does this extension collect or transmit user data? → **No.**
- All listed data categories (PII, financial, auth, web history, user activity, website content, …) → **leave unchecked.** Archify reads page content *locally* to analyze it but never transmits or stores it off-device, which is what the store defines as "collection."
- Certify all three: ✅ not sold to third parties · ✅ not used/transferred for purposes unrelated to the single purpose · ✅ not used to determine creditworthiness / for lending.

**Remote code:** → **No.** The extension executes only the code in its package. The injected `injected.js` is a bundled web-accessible resource (not remotely hosted).

---

## 3. Permission justifications

Paste these in the "Permission justification" fields. Reviewers scrutinize `<all_urls>` most — the justification ties it directly to the single purpose.

> **Only justify permissions the manifest actually declares, and only for what the code actually calls.**
> Archify was removed from the store on 2026-08-20 for declaring `scripting` without ever calling
> `chrome.scripting.*`. The MAIN-world script is injected by WXT's `injectScript()`, which uses
> `runtime.getURL()` + a `<script>` tag served through `web_accessible_resources` — no `scripting`
> permission involved. Before every submission, re-run the permission audit in section 6.

| Permission                               | Justification                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **host permission `<all_urls>`** | Archify runs automatically on every page the user loads so the architecture and client-side-security read-out is ready the instant they hover an element or open the popup — it cannot know in advance which sites the user will inspect. Its content script and bundled MAIN-world script analyze each page locally; no page data is transmitted off the device.                                                       |
| **storage**                        | Stores a few small local values on the user's own device: whether the hover inspector is on or off, whether the first-run hint and the one-time review prompt have been seen, and (in`storage.session`, cleared when the browser closes) the in-progress interaction trace so it survives a page navigation. No browsing history, page content, or personal data is stored, and nothing is transmitted off the device. |

---

## 4. Screenshots (1–5, 1280×800 PNG/JPEG)

Capture these from the running extension on a real site (a React/Next app shows the most). At least one is required; 4–5 fills the carousel.

1. **The hover overlay** on a real page — Architecture tab showing framework / component / type / library + a triggered API. *(the core "wow")*
2. **The Page Profile popup** — STACK / HOSTING / SECURITY for a real site. *(the whole-page view)*
3. **The security finding** — the overlay/Profile showing a script that can read a form/payment field. *(the security hook)*
4. **The architecture overlay locked** on a component with the confidence gauges visible.
5. *(optional)* the popup's hover-inspector toggle + the Ctrl+Shift+H hint.

**Tips:** use a clean browser window at 1280×800; warm/light page backgrounds suit the overlay; keep the redline accent visible. Avoid logos you don't have rights to.

**Promo tile (optional, improves placement):** small 440×280 — the Archify mark (`/assets/icon.svg`) + "Understand Software." on paper.

---

## 5. Pre-submit checklist

- [ ] Deploy the site to Vercel (root dir = `site/`) → get the URL.
- [ ] Set Homepage + Privacy policy URLs above to the deployed URLs.
- [ ] In `src/shared/links.ts`, set `SITE_URL` to the deployed URL **before building the zip**, so the first-install welcome opens `/thanks` (until set, it falls back to the GitHub repo — never a dead tab).
- [ ] In `site/src/consts.ts`, set `WEBSTORE_URL` to the (pending) listing URL after first publish, and redeploy so the CTA flips to "Add to Chrome".
- [ ] Run the permission audit (section 6), then `npm run build` and `npm run zip` → upload the zip from `.output/`.
- [ ] Capture the screenshots above (1280×800).
- [ ] Fill single purpose + the 2 permission justifications + data-usage (no collection) + remote code (no).
- [ ] Submit. First review typically takes a few days; `<all_urls>` may draw extra scrutiny — the justification above is written to satisfy it.

> Note: a developer account requires a one-time US$5 registration fee.

---

## 6. Permission audit (run before every submission)

Chrome Web Store enforcement compares declared permissions against actual call
sites. A permission with no call site is a policy violation ("Requesting but not
using"), and it is grounds for removal — not just rejection.

For each permission in `wxt.config.ts`, prove a call site exists:

```sh
# What the manifest declares
grep -A2 "permissions:" wxt.config.ts

# Every extension API namespace the source actually touches
grep -rhoE "(browser|chrome)\.[a-zA-Z]+" src/ | sort -u
```

Every entry in the first list must appear in the second. Today:

| Declared              | Call site                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`           | `shared/settings.ts`, `shared/reviewNudge.ts` (`storage.local`), `entrypoints/background.ts` (`storage.session`)                                              |
| `<all_urls>` (host) | `entrypoints/popup/Popup.tsx` reads `tab.url` to tell a restricted page from one needing a reload; the `<all_urls>` content script is the product's core function |

Permissions that need **no** manifest entry, and must never be declared "just in case":

- `runtime` — messaging and `getURL()` are always available.
- `tabs` — `create` / `reload` / `sendMessage` / `query` need nothing; only reading
  `tab.url`/`title`/`favIconUrl` does, and `<all_urls>` host permission already covers that.
- `commands` — a top-level manifest key, not a permission.
- `scripting` — **not needed.** `injectScript()` injects via `runtime.getURL()` + a
  `<script>` tag through `web_accessible_resources`. Declaring `scripting` here is what
  got the item removed on 2026-08-20.
