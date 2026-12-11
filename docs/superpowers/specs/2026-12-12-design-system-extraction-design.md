# Design System Extraction ("Take it home", part 1) — Design

Date: 2026-12-12 · Status: draft for founder approval · Target release: v0.3.0

## Intent

Archify's user count fell from 258 (July 2026) to 214 (Dec 2026). More tech-stack
fingerprints keep existing users happy but do not spread the product. The founder
wants Archify to go viral and be used. This feature turns Archify from "tells you
how a site is built" into "lets you **take it home**": one click on any website
gives you that site's design system (colors, fonts, type scale, spacing, radii,
shadows) as paste-ready code for a Tailwind / shadcn / Next.js project, plus a
shareable **design card** image.

The demo is the growth mechanism: "I took Linear's design system in one click"
is a 10-second clip. Every UX decision below serves that clip looking good and
the pasted code actually working.

This is part 1 of a three-part "Take it home" release (v0.3.0):

1. **Design system extraction** — this document.
2. Copy component as React + Tailwind — next; reuses this feature's
   style-to-token engine so copied components use `bg-primary`, not `bg-[#635bff]`.
3. Copy a traced API call as fetch / cURL from the FLOW tab — small add-on.

Parts 2 and 3 get their own design docs.

## Goals

- One click (open the popup → DESIGN tab) shows the current page's design system.
- Copy it as code in the format the user's project uses, paste it, and it works.
- Click any swatch / token to copy just that value.
- A one-click shareable 1200×630 design card (clipboard PNG, download fallback),
  the same mechanism as the existing SHARE CARD.
- Feels crafted: motion and micro-interactions in Archify's existing
  "draughtsman's instrument" language (paper, ink, redline, registration ticks).
- Honest: tokens are *inferred from what the page renders*, not the site's source
  files — say so, and mark values that came from the site's own CSS variables.

## Non-goals

- Copying components (part 2) or API calls (part 3).
- Extracting both light and dark themes — we capture the theme currently rendered.
- Downloading font files or images.
- Elements inside cross-origin iframes.
- W3C design-token JSON, Figma export, AI-generated names.

## Anti-goals (failure even if it "works")

- Any network request, telemetry, or new manifest permission. (The August 2026
  takedown was over a permission; `tests/permissions.test.ts` must stay green.)
- Doing work on page load. Extraction runs only when the DESIGN tab opens, so it
  cannot regress the large-app hover performance fixed in Dec 2026.
- Output that looks impressive but does not paste and run (invalid CSS/JS, or
  names that collide with Tailwind built-ins in a way that breaks a project).
- A noisy palette (40 near-identical greys) — worse than no feature.
- Claiming these are the site's real/official tokens.

## Constraints

- MV3, WXT, React 18, Tailwind v4 (Archify's own UI). Existing patterns:
  pure engine in `src/engine/` (unit-tested), DOM collection in `src/shared/` /
  content script, popup in `src/entrypoints/popup/`.
- The content script must keep **exactly one** `runtime.onMessage` listener
  (see the note in `src/entrypoints/content.ts`) — extend it to dispatch on
  `type`, do not add a second.
- Popup is 320px wide, max 560px tall, header + bottom rows pinned, middle scrolls.
- Computed styles are readable from the isolated content-script world (no MAIN-world
  script needed). Verified in Chromium: `getComputedStyle(document.documentElement)`
  enumerates CSS custom properties (e.g. `--brand=#635bff`) even when declared in a
  cross-origin stylesheet — no CSSOM rule access needed.
- `prefers-reduced-motion` must be honored (existing convention).

## Approaches considered

- **A. Sample rendered computed styles** of visible elements, weighted by visual
  area / text length, then cluster. Works on every site (Tailwind, CSS-in-JS,
  minified). Noisy without good clustering.
- **B. Parse stylesheets.** Can recover authored token names, but cross-origin
  stylesheets block CSSOM access; fixing that needs fetches (network) — coverage
  is patchy and violates the anti-goals.
- **C. Hybrid (chosen).** A is the backbone. Additionally read `:root` / `body`
  computed custom properties (works cross-origin, see Constraints) to (1) recover
  the site's own token names where a variable's value matches an extracted token,
  and (2) mark those tokens "from site CSS". Chosen because it works everywhere
  like A and gets B's best part without its costs.

UI placement considered: a tab in the hover overlay (rejected — page-level data,
the overlay is element-scoped), a full in-page panel (rejected — intrusive, more
surface to break pages), **a DESIGN tab in the toolbar popup (chosen)**.

## Design

### 1. Sampling — `src/shared/sampleStyles.ts` (runs in the content script)

On request, walk `document.body` descendants (skip Archify's own
`#archify-overlay-host`, `script`, `style`, `svg` internals, `head`), up to a cap
of **5,000 elements**, preferring elements in or near the viewport first so a
capped large page still yields the above-the-fold design. Skip invisible
elements: `display:none`, `visibility:hidden`, `opacity:0`, zero-size rects.

For each sampled element record (plain data, no DOM refs):

- `area` (visible rect area, clamped to viewport-ish bounds), `textLen`
  (length of its own direct text nodes, trimmed), `tag`, `interactive`
  (button / a / input / [role=button] etc.).
- `color`, `backgroundColor`, `borderColor` (only if border width > 0),
  `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`,
  `borderRadius` (top-left), `boxShadow`, `paddingTop/Right/Bottom/Left`,
  `marginTop/Bottom`, `rowGap/columnGap`.

Also read computed custom properties from `document.documentElement` and
`document.body` (name → value).

Return `{ samples, customProps, sampled, capped, ms }`. Target: < 150 ms on the
4,000-card (~72k-element) page that `tests/perf/hover-bench.mjs` builds; measure it.

Colors may come back from `getComputedStyle` as `rgb()/rgba()`, `color(srgb …)`,
`oklch()`, `oklab()` or `lab()` (modern CSS): the parser handles all of these and
gamut-maps to sRGB hex for output.

### 2. Inference — `src/engine/design.ts` (pure, unit-tested)

Input: the sampling result. Output: a `DesignSystem`:

```ts
interface DesignSystem {
  colors: ColorToken[];      // role-named, ≤ 12
  fonts: FontToken[];        // ≤ 3 (sans / serif / mono / display), ranked by text coverage
  typeScale: SizeToken[];    // ≤ 8 distinct sizes → xs..5xl
  weights: number[];         // used font weights, ≤ 5
  spacing: { base: number; scale: number[] };  // detected base unit (4 or 8, else most common gcd) + used steps
  radii: SizeToken[];        // ≤ 4 → sm / md / lg / full
  shadows: ShadowToken[];    // ≤ 3 → sm / md / lg
  meta: { sampled: number; capped: boolean; fromSiteVars: number };
}
interface ColorToken { role: string; value: string /* hex */; oklch: string; usage: number /* 0–1 */; siteVar?: string; }
```

**Colors.** Parse all `rgb()/rgba()/color()` values; drop fully transparent;
composite translucent backgrounds over white for clustering (keep the original
for output). Convert to OKLab and merge colors within ΔE(OK) < 0.02 (tune with
fixtures), keeping the most-used member as representative. Weight: background
colors by area, text colors by textLen, border colors by perimeter-ish area.
Assign shadcn-style roles, in order:

- `background` — highest-area background.
- `foreground` — highest-textLen text color.
- `primary` — most-weighted *chromatic* color (OKLCH chroma above a threshold)
  on interactive elements (button backgrounds first, then link text); if none,
  the most-used chromatic color anywhere.
- `primary-foreground` — dominant text color on elements whose background is `primary`.
- `muted` / `muted-foreground` — second-most background near `background`'s
  lightness; second text color with lower contrast than `foreground`.
- `border` — most-weighted border color.
- `accent`, `secondary` — remaining distinct chromatic colors by weight.
- Remaining distinct colors as `color-1…n` up to the cap of 12.

If a custom property's value (normalized) matches a token within the merge
threshold, attach `siteVar` (e.g. `--brand`) and count it in `meta.fromSiteVars`.

**Fonts.** Take the first family of each `font-family` stack, weight by textLen,
classify by generic fallback / name (mono, serif, else sans); emit the full
original stack as the value. Top entry is `sans` (or whichever is dominant).

**Type scale.** Distinct `fontSize` px values weighted by textLen; drop values
with < 1% coverage; map sorted sizes onto Tailwind names anchored on the body
(most-used) size = `base`. Include each size's dominant line-height.

**Spacing.** Collect non-zero padding/margin/gap px values; base unit = 4 if
≥ 60% of values are multiples of 4, else 8 if that holds, else the most common
small value; scale = used multiples of base (sorted, ≤ 12).

**Radii.** Distinct non-zero `borderRadius` px values by element count;
≥ 9999px or ≥ 50% of the element's smaller side → `full`; rest → sm/md/lg by size.

**Shadows.** Distinct non-`none` `boxShadow` strings by count; top 3 sorted by
blur → sm/md/lg.

### 3. Export formats — `src/engine/designExport.ts` (pure, unit-tested)

A segmented control picks the format; the choice persists in `storage.local`
(`archify:designFormat`, uses the existing `storage` permission). Formats:

- **Tailwind v4** (default) — an `@theme { … }` block: `--color-<role>`,
  `--font-sans/serif/mono`, `--text-<size>` (+ `--text-<size>--line-height`),
  `--radius-<name>`, `--shadow-<name>`, `--spacing: <base>px`.
- **shadcn/ui** — `:root { --background: oklch(…); --foreground: …; --primary: …;
  --primary-foreground: …; --muted…; --border; --radius }` in the shape the
  current shadcn Tailwind v4 template expects, so pasting into `globals.css`
  re-themes a shadcn app.
- **Tailwind v3** — a `tailwind.config.js` `theme.extend` object.
- **CSS variables** — plain `:root { --… }`.

**What overrides and what is additive (decided — founder's call delegated).**
Pasting is meant to *re-theme* a project, so tokens that define look replace
Tailwind/shadcn built-ins: colors (role names like `primary` are not built-ins
anyway), `--font-sans/serif/mono`, `--radius-*`, `--shadow-*`. Tokens that
define *rhythm* would silently break an existing project (`--spacing: 8px`
turns every `p-4` into 32px; a 14px body would redefine `text-base`), so the
detected **type scale and spacing scale are emitted as a commented-out reference
block** (`/* Site type scale — uncomment to adopt: … */`), never active. Same
rule in the v3 config (rhythm values in a comment, not in `theme.extend`). Part 2
(copy component) uses the active token names above plus arbitrary values for
rhythm.

**shadcn export is a complete block (decided).** It always emits every variable
the current shadcn Tailwind v4 template defines, so a paste can't leave anything
undefined. Missing roles are derived, not left out: `card`/`popover` =
`background`, `*-foreground` = `foreground` (or `primary-foreground` for primary),
`secondary` and `accent` = `muted` (shadcn's meaning wins: near-neutral surfaces,
never a bright brand color), `input` = `border`, `ring` = `primary`,
`destructive` = a standard red unless a red was extracted, `chart-1..5` = primary
followed by remaining chromatic colors (then neutrals), `sidebar-*` = mirrors of
the main roles. In the Tailwind v4 / v3 / CSS formats, extra chromatic colors keep
their own names (`accent`, `color-2`…) — the shadcn mapping only applies there.

**Dark pages (decided).** Detect the captured mode from `background` lightness
(OKLCH L < 0.5 ⇒ dark). In the shadcn format a dark capture is written to **both
`:root` and `.dark`**, with a comment saying so, so the user's app looks like
the site regardless of which mode it's in. Other formats are mode-agnostic. The
UI shows a small "dark theme captured" note.

Every export starts with a one-line comment: `/* Design tokens inferred from
<host> by Archify — sampled from N elements, not the site's source. */`.
Output must parse: unit tests assert v4/shadcn/CSS output parses as CSS (a
small parser or a strict regex-level check) and v3 output is valid JS
(`new Function` in the test).

### 4. Popup UI — DESIGN tab

The popup header gains two tabs: **PROFILE** (today's content, unchanged) and
**DESIGN**. Sketch (320px):

```
┌──────────────────────────────────────┐
│ ▪ ARCHIFY          linear.app        │
│ [ PROFILE ]  [ DESIGN ]              │
├──────────────────────────────────────┤
│ ▪ COLORS ───────────────────────────│
│ ████ ████ ████ ████ ████ ████        │  swatches, role under each
│ bg   fg   prim  muted bord accent    │
│ ▪ TYPE ─────────────────────────────│
│ Inter · sans          Aa 14 16 20 32 │
│ JetBrains Mono · mono                │
│ ▪ SHAPE ────────────────────────────│
│ radius  ▢4 ▢8 ▢12 ◯full              │
│ shadow  ▭sm ▭md ▭lg                  │
│ spacing 4px base · 1 2 3 4 6 8 12    │
│ sampled 3,812 elements · 5 from CSS  │
├──────────────────────────────────────┤
│ [v4][shadcn][v3][css]  COPY CODE     │  pinned
│ DESIGN CARD                          │
├──────────────────────────────────────┤
│ Archify inspector … ● ON             │
└──────────────────────────────────────┘
```

Interactions:

- Swatch hover: lifts 2px, shows a tooltip with hex, role, usage %, and
  `siteVar` if any. Click: copies hex; the swatch flips to a "✓ copied" face.
- Any token row value is click-to-copy with the same feedback.
- Format control: a segmented control with a sliding ink indicator.
- COPY CODE: copies the chosen format; the button label morphs to
  "✓ copied — paste into globals.css" (or the right file for the format) for 2s.
- DESIGN CARD: same copy-to-clipboard / download fallback as SHARE CARD.
- The existing pinned SHARE CARD / COPY INVENTORY row shows on PROFILE only;
  the DESIGN tab shows its own pinned action row.
- Last-used tab persists per session (`storage.session` is fine; already used).

### 5. Motion

All transitions honor `prefers-reduced-motion` (instant when set). Draughtsman
language — motion reads as *measuring / drafting*, never bouncy:

- **Measuring state** (while sampling): a redline scan bar sweeps across a
  hairline ruler with tick marks; label "measuring linear.app…".
- **Reveal:** swatches draw in left-to-right with a 35 ms stagger, each scaling
  from a 1px ink line to full width (scaleX, 220 ms ease-out); section rules
  draw from left (scaleX); type specimens fade up 4px.
- **Copy feedback:** a 1px redline underline sweeps under the copied value, then
  the ✓ face; 2 s, then reverts.
- **Tab switch:** content cross-fades 120 ms; the active-tab ink bar slides.
- Transform/opacity only (compositor-friendly); no layout-animating properties.

### 6. Design card — `drawDesignCard` in `share.ts`

1200×630 canvas, same frame / ticks / footer as the existing share card:
"THE DESIGN SYSTEM OF <host>"; a row of large swatches (up to 8) with role + hex;
font family names in large type (rendered in Archify's mono — page fonts aren't
available to the popup); radius and shadow specimens; footer
"Archify — take any site's design home. 100% local, open source." + repo URL.

### 7. Wiring

- Content script: extend the single `onMessage` listener —
  `archify:getProfile` (existing) and `archify:getDesign` → `sampleStyles()` →
  return the raw result. Inference runs in the popup (pure engine), keeping
  page-side work minimal.
- Popup: DESIGN tab requests on first open (not on popup open), caches the
  result for the popup's lifetime.
- Restricted / reload states behave exactly like PROFILE.

### 8. Testing

- Unit (vitest): color parsing + OKLab merge; role assignment on synthetic
  sample sets (e.g. a "Stripe-like" fixture: white bg, dark text, purple
  buttons → primary = purple); spacing base detection; radii/shadow bucketing;
  siteVar matching; every export format parses; header comment present.
- jsdom: `sampleStyles` skips invisible elements and the overlay host, respects
  the cap.
- E2E (Playwright, real Chromium, existing harness): a fixture page with a known
  design (bg #ffffff, fg #0a0a0a, primary #635bff buttons, Inter, 8px radius,
  `--brand: #635bff` on :root) → open the popup page for that tab, switch to DESIGN,
  assert primary = #635bff with siteVar `--brand`, copy v4 and check clipboard
  text contains `--color-primary: #635bff`.
- Perf: add a design-sampling case to `tests/perf/` and record ms on the
  72k-node fixture.
- Manual: run on 5 real sites (e.g. linear.app, stripe.com, vercel.com,
  github.com, a Tailwind UI page) and sanity-check the palette before release.

### 9. Release (decided; founder approves with this doc)

- **Baseline:** the Dec 2026 large-app hover-performance fix (currently
  uncommitted) and its `tests/perf/` harness are committed first and ship as
  **0.2.2** (patch → silent update). This feature builds on top of it.
- **0.3.0 = part 1 (this doc) + part 3 (copy API call, small).** Minor bump → the
  changelog tab opens on update for the first time; this is the headline.
- **0.4.0 = part 2 (copy component)** — its own announcement, a second launch moment.
- The July detection-expansion v0.3 plan is **deferred** to a later release
  (renumber when scheduled); it is not part of 0.3.0. No feature flag needed.

0.3.0 release notes: CHANGELOG entry written before `npm run zip`.
Listing description gains a "Take any site's design system home" line. No
permission changes; `tests/permissions.test.ts` must pass.

## Left to the builder

- Exact clustering thresholds and caps (tune against fixtures + real sites).
- Tailwind size-name mapping details beyond "anchor body size at `base`".
- Popup component structure and file split.
- Whether the measuring animation needs a minimum display time (avoid a flash
  on fast pages — suggested ≥ 350 ms).
