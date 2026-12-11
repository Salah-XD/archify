# Design System Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A DESIGN tab in Archify's popup that measures the current page's design system (colors, fonts, type scale, spacing, radii, shadows) and exports it as paste-ready Tailwind v4 / shadcn / Tailwind v3 / CSS code plus a shareable design card.

**Architecture:** The content script samples computed styles of visible elements on request (`archify:getDesign`) and returns plain data. The popup runs a pure inference engine (`src/engine/design.ts`) and pure exporters (`src/engine/designExport.ts`) over it and renders the DESIGN tab. Nothing runs on page load; nothing touches the network.

**Tech Stack:** WXT (MV3), React 18, Tailwind v4, TypeScript, Vitest (+jsdom), Playwright (real Chromium with the built extension).

**Spec:** `docs/superpowers/specs/2026-12-12-design-system-extraction-design.md`

## Global Constraints

- No new manifest permissions, no network requests, no telemetry. `tests/permissions.test.ts` must stay green.
- Extraction runs only when the DESIGN tab is opened — never on page load.
- The content script keeps exactly ONE `runtime.onMessage` listener; extend it to dispatch on `type`.
- Sampling cap: 5,000 elements; target < 150 ms on the 4,000-card page `tests/perf/hover-bench.mjs` builds.
- Caps: ≤ 12 colors, ≤ 3 fonts, ≤ 8 type sizes, ≤ 5 weights, ≤ 4 radii, ≤ 3 shadows, spacing scale ≤ 12 steps.
- Every export begins with: `/* Design tokens inferred from <host> by Archify — sampled from N elements, not the site's source. */`
- Colors, fonts, radii, shadows are ACTIVE tokens; type scale and spacing are emitted ONLY as a commented-out reference block (`/* Site type scale — uncomment to adopt: … */`).
- shadcn export always defines every variable in `SHADCN_VARS` (Task 4); `secondary`/`accent` = `muted`; dark capture writes both `:root` and `.dark`.
- Dark = `background` OKLCH L < 0.5.
- Motion: transform/opacity only; every animation disabled under `prefers-reduced-motion: reduce`; measuring state shown ≥ 350 ms.
- Archify UI palette/tokens from `src/app.css` (paper / ink / redline / line / muted); mono type.
- Commits: no AI attribution trailers.
- Release (version bump, CHANGELOG, listing copy) is NOT in this plan — 0.3.0 ships together with part 3.

## Review Focus

- **Tailwind v4 / modern-CSS sites** return computed colors as `oklch(…)`, `oklab(…)`, `color(srgb …)` — they must parse, or a Tailwind v4 site shows an empty palette. → Task 1 test `parses modern computed color syntaxes`.
- **Transparent page background** (no element paints an opaque bg; browser canvas is white) → `background` must be `#ffffff`, not missing or a random card color. → Task 2 test `falls back to white canvas when nothing paints a background`.
- **Monochrome sites** (no chromatic color at all, e.g. a black-and-white blog) → `primary` must be the darkest high-usage text/button color, not undefined. → Task 2 test `monochrome site gets a neutral primary`.
- **Empty or tiny pages** (0–3 visible elements) → no crash; each section shows "nothing measurable" and exports remain valid. → Task 3 test `empty sample set yields a valid empty design`; Task 4 test `exports stay valid for an empty design`.
- **Font stacks with quotes and generic families** (`"Inter Variable", system-ui, sans-serif`, `-apple-system, BlinkMacSystemFont`) → display name `Inter Variable` unquoted; a stack starting with a generic shows `system-ui`. → Task 3 test `normalizes quoted and generic font families`.

---

### Task 1: Types and color math

**Files:**
- Modify: `src/engine/types.ts` (append design types)
- Create: `src/engine/color.ts`
- Test: `tests/color.test.ts`

**Interfaces:**
- Produces (types, in `types.ts`):
  ```ts
  export interface StyleSample {
    tag: string; area: number; textLen: number; interactive: boolean;
    width: number; height: number;
    color: string; backgroundColor: string; borderColor: string | null;
    fontFamily: string; fontSize: number; fontWeight: number; lineHeight: number | null;
    borderRadius: number; boxShadow: string | null;
    spacing: number[]; // non-zero px: padding ×4, margin top/bottom, row/column gap
  }
  export interface StyleSampleResult { samples: StyleSample[]; customProps: Record<string, string>; sampled: number; capped: boolean; ms: number; }
  export interface ColorToken { role: string; value: string; oklch: string; usage: number; siteVar?: string; }
  export interface FontToken { role: 'sans' | 'serif' | 'mono'; family: string; stack: string; usage: number; }
  export interface SizeToken { name: string; px: number; usage: number; lineHeight?: number; }
  export interface ShadowToken { name: string; value: string; usage: number; }
  export interface DesignSystem {
    colors: ColorToken[]; fonts: FontToken[]; typeScale: SizeToken[]; weights: number[];
    spacing: { base: number; scale: number[] }; radii: SizeToken[]; shadows: ShadowToken[];
    mode: 'light' | 'dark';
    meta: { sampled: number; capped: boolean; fromSiteVars: number };
  }
  ```
- Produces (`color.ts`):
  - `type RGBA = { r: number; g: number; b: number; a: number }` (r/g/b 0–255, a 0–1)
  - `parseCssColor(s: string): RGBA | null` — hex (3/4/6/8), `rgb()/rgba()` (comma and space syntax), `color(srgb …)`, `oklch()`, `oklab()`, `lab()`; `transparent` → a=0; unknown → null. Out-of-gamut results clamp to sRGB.
  - `toHex(c: RGBA): string` — lowercase `#rrggbb` (alpha dropped).
  - `toOklab(c: RGBA): { L: number; a: number; b: number }`
  - `oklabDistance(x: RGBA, y: RGBA): number`
  - `toOklchString(c: RGBA): string` — `oklch(L C H)` with L,C to 3 dp, H to 1 dp (shadcn style, e.g. `oklch(0.205 0 0)`).
  - `chroma(c: RGBA): number` — OKLCH C.
  - `lightness(c: RGBA): number` — OKLCH L.
  - `compositeOverWhite(c: RGBA): RGBA`

- [ ] **Step 1: Write failing tests** in `tests/color.test.ts`:
  - `parses hex and rgb`: `toHex(parseCssColor('#635BFF')!) === '#635bff'`; `parseCssColor('rgb(99, 91, 255)')` → r 99 g 91 b 255 a 1; `parseCssColor('rgba(0,0,0,0.5)')!.a === 0.5`; `parseCssColor('rgb(0 0 0 / 50%)')!.a === 0.5`.
  - `parses modern computed color syntaxes`: `oklch(1 0 0)` → `#ffffff`; `oklch(0 0 0)` → `#000000`; `oklab(1 0 0)` → `#ffffff`; `color(srgb 1 0 0)` → `#ff0000`; `lab(100 0 0)` → `#ffffff`; `oklch(0.577 0.245 27.325)` → r > 200 and g < 60; `oklch(0.5 0.1 250 / 0.5)` → a === 0.5.
  - `transparent and junk`: `parseCssColor('transparent')!.a === 0`; `parseCssColor('currentcolor') === null`; `parseCssColor('') === null`.
  - `oklch string`: `toOklchString(parseCssColor('#ffffff')!) === 'oklch(1 0 0)'`.
  - `distance`: `oklabDistance(white, white) === 0`; `oklabDistance(#ffffff, #fefefe) < 0.02`; `oklabDistance(#ffffff, #000000) > 0.9`.
  - `chroma`: grey `#777777` chroma < 0.01; `#635bff` chroma > 0.1.
- [ ] **Step 2: Run** `npx vitest run tests/color.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/engine/color.ts` with the signatures above (standard sRGB↔linear↔OKLab matrices; CIELAB via D50→XYZ→sRGB; `lab()` L is 0–100). Append the types to `types.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/color.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(design): color parsing and OKLab/OKLCH math`

### Task 2: Color inference and roles

**Files:**
- Create: `src/engine/design.ts`
- Test: `tests/design.colors.test.ts`

**Interfaces:**
- Consumes: Task 1 types and `color.ts`.
- Produces: `inferColors(r: StyleSampleResult): { colors: ColorToken[]; mode: 'light' | 'dark'; fromSiteVars: number }`

Rules (from spec §2): drop a=0; composite translucent over white for clustering, keep original for output; weight bg by `area`, text by `textLen`, border by `2*(width+height)`; merge within OKLab distance 0.02 keeping the heaviest member; usage = weight / total weight of its channel. Role order: `background` (heaviest bg; if no opaque bg → `#ffffff`), `foreground` (heaviest text; if none → `#000000` on light / `#ffffff` on dark), `primary` (heaviest chromatic — chroma ≥ 0.06 — bg on `interactive` samples, then chromatic text on `a`, then heaviest chromatic anywhere; if no chromatic at all → darkest-on-light / lightest-on-dark interactive bg or text that isn't `background`, else `foreground`), `primary-foreground` (heaviest text color among samples whose bg merges with primary; else white/black by contrast), `muted` (second bg within ΔL 0.08 of background), `muted-foreground` (second text color with lower contrast vs background than foreground), `border` (heaviest border), `accent` and `secondary` (next distinct chromatic colors by weight), then `color-1…n` up to 12 total. A role with no candidate is omitted (except background/foreground/primary, which always exist). siteVar: a `customProps` value that parses and is within 0.02 of a token attaches `siteVar` (first matching name, `--` included); `fromSiteVars` counts tokens with a siteVar. `mode` = dark when background L < 0.5.

- [ ] **Step 1: Write failing tests** with a local `sample(overrides)` factory (defaults: tag `div`, area 0, textLen 0, transparent colors):
  - `stripe-like page`: body bg `#ffffff` area 1e6; text `#0a2540` textLen 5000; 3 `button` interactive bg `#635bff` color `#ffffff` area 4000 → `primary.value === '#635bff'`, `primary-foreground.value === '#ffffff'`, `background.value === '#ffffff'`, `foreground.value === '#0a2540'`, `mode === 'light'`.
  - `merges near-duplicates`: bgs `#ffffff` and `#fefefe` → one background token; usage sums.
  - `falls back to white canvas when nothing paints a background`: only transparent bgs + text → `background.value === '#ffffff'`.
  - `monochrome site gets a neutral primary`: white bg, `#111111` text, buttons bg `#111111` color `#ffffff` → `primary.value === '#111111'`.
  - `dark page`: bg `#0b0b0f` area 1e6, text `#f5f5f5` → `mode === 'dark'`.
  - `attaches site variable names`: customProps `{ '--brand': '#635bff', '--unused': 'red' }` with the stripe fixture → primary.siteVar === '--brand', `fromSiteVars === 1`.
  - `caps at 12 colors`: 30 distinct chromatic bgs → `colors.length <= 12`.
- [ ] **Step 2: Run** `npx vitest run tests/design.colors.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `inferColors` in `src/engine/design.ts`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(design): infer role-named color tokens`

### Task 3: Fonts, scales, and the aggregate

**Files:**
- Modify: `src/engine/design.ts`
- Test: `tests/design.scales.test.ts`

**Interfaces:**
- Produces: `inferFonts(s: StyleSample[]): FontToken[]`, `inferTypeScale(s: StyleSample[]): SizeToken[]`, `inferWeights(s: StyleSample[]): number[]`, `inferSpacing(s: StyleSample[]): { base: number; scale: number[] }`, `inferRadii(s: StyleSample[]): SizeToken[]`, `inferShadows(s: StyleSample[]): ShadowToken[]`, and `inferDesignSystem(r: StyleSampleResult): DesignSystem` (calls all, plus `inferColors`; `meta.sampled/capped` from `r`).

Rules: fonts — first family of the stack, quotes stripped, weighted by textLen; role `mono` if the stack contains `monospace` or the family name matches /mono|code|consolas|courier/i, `serif` if the stack contains a standalone `serif` generic, else `sans`; ≤ 3, one per role, heaviest wins; `stack` = original string. Type scale — px weighted by textLen, drop < 1% coverage, ≤ 8; heaviest = `base`; smaller sizes named `sm`, `xs`, `2xs`… descending; larger `lg`, `xl`, `2xl`… ascending; `lineHeight` = heaviest line-height at that size. Weights — distinct by textLen, ≥ 1% coverage, sorted asc, ≤ 5. Spacing — base 4 if ≥ 60% of values divisible by 4, else 8 if that holds, else the most common value ≤ 8 (min 1); no values at all → base 4; scale = distinct value/base multiples that are integers, sorted, ≤ 12. Radii — `borderRadius ≥ 9999` or `≥ 0.5*min(width,height)` → `full` (one token); others distinct by element count, ≤ 3, ascending → `sm`/`md`/`lg` (fewer → first names). Shadows — distinct non-`none` strings by count, top 3, ascending by blur radius → `sm`/`md`/`lg`.

- [ ] **Step 1: Write failing tests:**
  - `normalizes quoted and generic font families`: stack `"Inter Variable", system-ui, sans-serif` → family `Inter Variable`, role `sans`; stack `-apple-system, BlinkMacSystemFont, sans-serif` → family `-apple-system`; stack `"JetBrains Mono", monospace` → role `mono`.
  - `type scale anchors base on the body size`: 16px textLen 8000, 14px 2000, 32px 500, 48px 300, 11px 10 (below 1%) → names/px `[sm 14, base 16, lg 32, xl 48]` sorted by px, 11 dropped.
  - `detects a 4px spacing base`: values [4,8,12,16,24,32,8,16] → `{ base: 4, scale: [1,2,3,4,6,8] }`; values [8,16,24,40] → base 4 still (all divisible by 4) — and `[6,12,18]` → base 6.
  - `radii buckets`: radii [4,4,8,8,8,12,9999] → `[{sm,4},{md,8},{lg,12},{full,9999}]`.
  - `shadows ranked by blur`: three distinct shadows with blur 2/8/24 → names sm/md/lg in that order.
  - `empty sample set yields a valid empty design`: `inferDesignSystem({ samples: [], customProps: {}, sampled: 0, capped: false, ms: 0 })` → colors contains background `#ffffff`, foreground, primary; fonts `[]`; typeScale `[]`; spacing `{ base: 4, scale: [] }`; no throw.
- [ ] **Step 2: Run** `npx vitest run tests/design.scales.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the functions above in `design.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/design.scales.test.ts tests/design.colors.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(design): infer fonts, type scale, spacing, radii, shadows`

### Task 4: Exporters

**Files:**
- Create: `src/engine/designExport.ts`
- Test: `tests/designExport.test.ts`

**Interfaces:**
- Consumes: `DesignSystem`, `toOklchString`, `parseCssColor`.
- Produces:
  - `type DesignFormat = 'tailwind4' | 'shadcn' | 'tailwind3' | 'css'`
  - `exportDesign(ds: DesignSystem, format: DesignFormat, host: string): string`
  - `pasteTarget(format: DesignFormat): string` → `'globals.css'` (tailwind4, shadcn), `'tailwind.config.js'` (tailwind3), `'your stylesheet'` (css)
  - `export const SHADCN_VARS = ['background','foreground','card','card-foreground','popover','popover-foreground','primary','primary-foreground','secondary','secondary-foreground','muted','muted-foreground','accent','accent-foreground','destructive','border','input','ring','chart-1','chart-2','chart-3','chart-4','chart-5','sidebar','sidebar-foreground','sidebar-primary','sidebar-primary-foreground','sidebar-accent','sidebar-accent-foreground','sidebar-border','sidebar-ring'] as const`

Format shapes: **tailwind4** — `@theme {` with `--color-<role>: <hex>;`, `--font-<role>: <stack>;`, `--radius-<name>: <px>px;`, `--shadow-<name>: <value>;` then `}` and the commented rhythm block (type scale with line-heights, spacing base + steps). **shadcn** — `:root {` every `SHADCN_VARS` entry as `--<name>: oklch(…);` plus `--radius: <md or lg px>px;` (fallback `0.5rem`); derivation per spec §3 (card/popover = background; `*-foreground` = foreground, `primary-foreground` for primary/sidebar-primary; secondary/accent = muted (or background if no muted); input = border (or muted-foreground at low contrast if none); ring = primary; destructive = an extracted color with hue 15–35° and chroma ≥ 0.15 else `oklch(0.577 0.245 27.325)`; chart-1..5 = primary, then other chromatic tokens, then neutrals; sidebar-* mirror background/foreground/primary/primary-foreground/muted/foreground/border/ring). If `ds.mode === 'dark'`, emit the same block again as `.dark { … }` preceded by `/* Dark theme captured — applied to both :root and .dark */`. Then the commented rhythm block. **tailwind3** — `module.exports = { theme: { extend: { colors: {…}, fontFamily: {…}, borderRadius: {…}, boxShadow: {…} } } };` with rhythm in a comment. **css** — `:root {` `--color-<role>`, `--font-<role>`, `--radius-<name>`, `--shadow-<name>` `}` + rhythm comment.

- [ ] **Step 1: Write failing tests** (build a fixed `DesignSystem` fixture: stripe-like colors incl. siteVar, Inter sans, sizes sm/base/lg, base 4 scale [1,2,4], radii md 8 + full, one shadow md):
  - `every format starts with the honesty header`: each output's first line === `/* Design tokens inferred from stripe.com by Archify — sampled from 3812 elements, not the site's source. */` (meta.sampled 3812).
  - `tailwind4 emits active look tokens`: contains `--color-primary: #635bff;`, `--font-sans: "Inter", sans-serif;` (fixture stack), `--radius-md: 8px;`; does NOT contain an uncommented `--spacing:` or `--text-` line (assert every line matching /--spacing|--text-/ is inside `/* … */`).
  - `shadcn defines every variable`: for each name in `SHADCN_VARS`, output contains `--${name}: oklch(`; `--secondary` value equals `--muted` value; contains `--radius:`; no `.dark` block for light mode.
  - `shadcn dark capture writes :root and .dark`: same fixture with `mode: 'dark'` → contains `:root {` and `.dark {` and the dark comment.
  - `tailwind3 is valid JS`: `const m = { exports: {} as any }; new Function('module', out)(m); expect(m.exports.theme.extend.colors.primary).toBe('#635bff')`.
  - `css output is well-formed`: braces balanced; every non-comment line inside `:root { }` matches `/^\s*--[a-z0-9-]+:\s*[^;]+;$/`.
  - `exports stay valid for an empty design`: `inferDesignSystem` of an empty sample set → all four formats produce output; tailwind3 still evaluates; css still well-formed.
  - `pasteTarget`: shadcn → `'globals.css'`, tailwind3 → `'tailwind.config.js'`.
- [ ] **Step 2: Run** `npx vitest run tests/designExport.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `designExport.ts`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(design): Tailwind v4 / shadcn / Tailwind v3 / CSS exporters`

### Task 5: Page sampling + content-script wiring

**Files:**
- Create: `src/shared/sampleStyles.ts`
- Modify: `src/entrypoints/content.ts` (the single `onMessage` listener, ~line 80)
- Create: `tests/perf/design-sample.mjs`
- Test: `tests/sampleStyles.test.ts` (jsdom)

**Interfaces:**
- Consumes: `StyleSample`, `StyleSampleResult`.
- Produces: `sampleStyles(doc?: Document, opts?: { cap?: number }): StyleSampleResult` (default cap 5000); content script answers `{ type: 'archify:getDesign' }` with `StyleSampleResult`.

Order: elements under `doc.body` (`getElementsByTagName('*')`), skipping `#archify-overlay-host` and its subtree, `script`, `style`, `noscript`, `template`, and descendants of `svg` (keep the `svg` element itself). Visible = rect width & height > 0 and computed `display !== 'none'`, `visibility !== 'hidden'`, `opacity !== '0'`. Priority: elements whose rect intersects `[0, innerHeight * 2]` vertically, in document order, then the rest in document order, until `cap`; `capped` = more visible candidates existed. Also sample `html` and `body` themselves first (they carry the page background). `area` = `min(w, innerWidth) * min(h, innerHeight * 3)`. `textLen` = trimmed length of direct child text nodes. `interactive` = matches `button, a[href], input, select, textarea, summary, [role="button"]`. `borderColor` only when `borderTopWidth` > 0. `customProps` = all `--*` names from `getComputedStyle(documentElement)` and `getComputedStyle(body)` (body wins). `ms` = `performance.now()` delta.

- [ ] **Step 1: Write failing tests** (jsdom; stub `Element.prototype.getBoundingClientRect` with `vi.spyOn` to return a 100×20 box except where a test sets `data-zero`):
  - `samples visible elements with their styles`: `<button style="background-color: rgb(99, 91, 255); color: rgb(255, 255, 255)">Go</button>` → a sample with tag `button`, `interactive: true`, `textLen: 2`, backgroundColor parses to `#635bff`.
  - `skips invisible elements and Archify's own overlay`: `display:none` div, `visibility:hidden` div, a `data-zero` div, and `<div id="archify-overlay-host"><p>x</p></div>` → none of them (nor the inner `p`) appear.
  - `respects the cap`: 50 divs, `cap: 10` → `samples.length === 10`, `capped === true`.
  - `reads site CSS variables`: `document.documentElement.style.setProperty('--brand', '#635bff')` → `customProps['--brand'] === '#635bff'` (if jsdom does not enumerate custom properties from computed style, read them from `documentElement.style` as well and note it in a code comment — Chromium enumerates them, verified).
- [ ] **Step 2: Run** `npx vitest run tests/sampleStyles.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `sampleStyles`; extend the content-script listener: `if (type === 'archify:getDesign') return Promise.resolve(sampleStyles());` keeping `archify:getProfile` unchanged and the listener single.
- [ ] **Step 4: Run** `npx vitest run` — Expected: all PASS (including `tests/permissions.test.ts`).
- [ ] **Step 5: Perf check.** Create `tests/perf/design-sample.mjs` (pattern: `tests/perf/jank.mjs` launch + 4,000-card page) that opens the page and, from the extension service worker, sends `archify:getDesign` via `chrome.tabs.sendMessage` and prints `sampled`, `capped`, `ms` (best of 3). Run `npx wxt build && node tests/perf/design-sample.mjs`. Expected: `ms < 150`, `capped: true`. If over budget, profile before changing anything (`tests/perf/hover-profile.mjs` pattern).
- [ ] **Step 6: Commit** `feat(design): sample computed styles on request`

### Task 6: Popup DESIGN tab (structure, states, copy, format)

**Files:**
- Modify: `src/entrypoints/popup/Popup.tsx` (header tabs; PROFILE content unchanged; share row only on PROFILE; target tab resolution)
- Create: `src/entrypoints/popup/DesignTab.tsx`
- Modify: `src/shared/settings.ts` (format + last tab)
- Test: `tests/settings.test.ts` (extend), E2E in Task 8

**Interfaces:**
- Consumes: `inferDesignSystem`, `exportDesign`, `pasteTarget`, `DesignFormat`.
- Produces: `getDesignFormat(): Promise<DesignFormat>` (default `'tailwind4'`, key `archify:designFormat`, `storage.local`); `setDesignFormat(f: DesignFormat): Promise<void>`; `getPopupTab(): Promise<'profile' | 'design'>` / `setPopupTab(t)` (key `archify:popupTab`, `storage.session`, default `'profile'`); `<DesignTab tabId={number} host={string} />`.

Behavior: header row gains `PROFILE` / `DESIGN` tabs under the ARCHIFY line (Archify tab style: active = ink bg, paper text). Target tab = `Number(new URLSearchParams(location.search).get('tabId'))` when present (test hook), else the active tab (existing logic). DESIGN requests `archify:getDesign` on first open only (cache in component state for the popup lifetime); restricted / reload states reuse the existing `unavailable` / `ReloadPrompt` UI. Sections (Popup `Section` component): COLORS (swatch grid, 6 per row, role label under each), TYPE (font rows: family + role; size chips), SHAPE (radius specimens, shadow specimens, spacing line), footer note `sampled N elements · M from site CSS` (+ ` · dark theme captured` when dark). Empty section → `Empty` text `nothing measurable`. Pinned action row (DESIGN only): segmented control `v4 | shadcn | v3 | css` + `COPY CODE`; second line `DESIGN CARD` (wired in Task 7). Copy: `navigator.clipboard.writeText(exportDesign(...))`; button label becomes `✓ copied — paste into ${pasteTarget(format)}` for 2 s; on failure `copy failed`. Swatch click copies its hex; any token value is click-to-copy. Swatch `title`/tooltip: `hex · role · usage% · siteVar`.

- [ ] **Step 1: Write failing tests** in `tests/settings.test.ts` (extend its `wxt/browser` mock with a `storage.session` area backed by a second map): `design format defaults to tailwind4 and persists`; `popup tab defaults to profile and persists in session storage`.
- [ ] **Step 2: Run** `npx vitest run tests/settings.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the settings functions, `DesignTab.tsx`, and the `Popup.tsx` changes (no motion yet).
- [ ] **Step 4: Run** `npx vitest run` and `npx wxt build` — Expected: PASS / build OK.
- [ ] **Step 5: Commit** `feat(design): DESIGN tab in the popup with copy-as-code`

### Task 7: Motion, micro-interactions, design card

**Files:**
- Modify: `src/app.css` (keyframes + utility classes)
- Modify: `src/entrypoints/popup/DesignTab.tsx`, `src/entrypoints/popup/Popup.tsx` (tab indicator)
- Modify: `src/entrypoints/popup/share.ts` (add `drawDesignCard`)

**Interfaces:**
- Produces: `drawDesignCard(ds: DesignSystem, host: string): HTMLCanvasElement` (1200×630); reuses `exportCard(canvas, host)` for clipboard/download.

Motion spec (spec §5; all classes wrapped so `@media (prefers-reduced-motion: reduce)` sets `animation: none; transition: none`):
- `.arch-scan` — measuring state: hairline ruler with ticks; a 2px redline bar sweeps left→right, 900 ms linear infinite (transform: translateX). Label `measuring <host>…`. Held ≥ 350 ms even if sampling is faster.
- `.arch-draw-x` — swatches: `transform: scaleX(0→1)` from `transform-origin: left`, 220 ms ease-out, `animation-delay: index*35ms`, `animation-fill-mode: both`.
- `.arch-rule` — section hairlines draw from the left, 260 ms.
- `.arch-fade-up` — type specimens: opacity 0→1 + translateY(4px→0), 200 ms.
- Swatch hover: `translateY(-2px)` 120 ms; copied face: swatch shows `✓` centered over its color for 2 s with a 1px redline underline that sweeps (scaleX) under the role label.
- Tabs: active indicator is a 2px ink bar that slides between tabs (transform), content cross-fades 120 ms.
- Segmented control: sliding ink indicator behind the active format.

Design card (spec §6): same frame, ticks, footer layout as `drawShareCard`; title `THE DESIGN SYSTEM OF <host>`; up to 8 swatches (each ≈ 120×160) with role + hex below; fonts row (family names, Archify mono, 40px); radius specimens (rounded rects at each radius) and shadow note; footer text `Archify — take any site's design home. 100% local, open source.` + `github.com/Salah-XD/archify`. Button flashes `card copied — paste anywhere` / `card downloaded`.

- [ ] **Step 1: Implement** the CSS classes and wire them; implement `drawDesignCard` and the DESIGN CARD button.
- [ ] **Step 2: Verify reduced motion:** add to Task 8's E2E a test `respects reduced motion` (Playwright `page.emulateMedia({ reducedMotion: 'reduce' })` on the popup page → computed `animation-name` of a swatch is `none`).
- [ ] **Step 3: Visual check:** `npx wxt build`, open the popup page against a real site in the Playwright harness and capture screenshots of: measuring state, revealed DESIGN tab, copied state, and the design card PNG; save to `C:/Users/hudee/AppData/Local/Temp/claude/s/166505301898/scratchpad/design-shots/` and review them by eye (layout fits 320×560 with pinned rows visible; no clipped text).
- [ ] **Step 4: Run** `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(design): motion, copy feedback, and the shareable design card`

### Task 8: End-to-end proof + real-site check

**Files:**
- Create: `tests/e2e/design-app.html`, `tests/e2e/design.spec.ts`

**Interfaces:**
- Consumes: popup `?tabId=` hook (Task 6), `archify:getDesign` (Task 5).

Fixture `design-app.html`: `:root { --brand: #635bff }`, `body { background:#ffffff; color:#0a0a0a; font-family: "Inter", sans-serif; }`, a header, paragraphs of text, three `<button>`s with `background: var(--brand); color:#fff; border-radius:8px; padding:8px 16px`, cards with `border:1px solid #e5e7eb; border-radius:12px; box-shadow: 0 1px 2px rgba(0,0,0,.05)`.

Harness: copy `launchWithExtension` / `startFixtureServer` from `tests/e2e/overlay.spec.ts`. Get the extension id from the service worker URL, the fixture tab id via `sw.evaluate(() => chrome.tabs.query({}))` matching the fixture URL, open `chrome-extension://<id>/popup.html?tabId=<n>` in a new page, and stub the clipboard on that page before load: `addInitScript(() => { window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; navigator.clipboard.write = async () => { window.__copied.push('png'); }; })`.

- [ ] **Step 1: Write tests** in `design.spec.ts`:
  - `DESIGN tab extracts the fixture's design system`: click `DESIGN`; wait for a swatch titled containing `#635bff` and `--brand`; footer text matches `/from site CSS/`.
  - `COPY CODE copies Tailwind v4 tokens`: click `COPY CODE` → `__copied[0]` contains `--color-primary: #635bff;` and starts with `/* Design tokens inferred from 127.0.0.1`; button text contains `paste into globals.css`.
  - `shadcn format is remembered`: click `shadcn`, close and reopen the popup page → `shadcn` is still active; copy → contains `--primary: oklch(`.
  - `DESIGN CARD exports a PNG`: click `DESIGN CARD` → `__copied` includes `'png'`.
  - `respects reduced motion` (from Task 7).
- [ ] **Step 2: Run** `npx wxt build && npx playwright test tests/e2e/design.spec.ts` — Expected: PASS. Then the whole suite `npx playwright test` — Expected: all PASS.
- [ ] **Step 3: Real-site sanity check** (manual, record results in the PR/commit message): with the harness, open linear.app, stripe.com, vercel.com, github.com, and tailwindcss.com; for each, confirm `primary` is the brand color you'd expect, background/foreground are right, the palette has no near-duplicate greys, and `mode` is right (linear.app → dark). Save the five design cards to the scratchpad `design-shots/` folder. Fix inference thresholds if a site is clearly wrong, adding a unit test that reproduces the failure first.
- [ ] **Step 4: Commit** `test(design): e2e for extraction, copy formats, design card`
