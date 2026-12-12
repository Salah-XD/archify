# Changelog

All notable changes to Archify are documented here. Versions match the
Chrome Web Store releases; the newest release is listed first.

## 0.3.0 — 2026-12-13

### Added

- DESIGN tab in the toolbar popup: the design system of the page you're on,
  read from what the browser actually renders. You get its colours in
  shadcn-style roles (background, foreground, primary, muted, border…), its
  fonts, type scale, weights, spacing, radii and shadows. Light or dark mode is
  detected. Click any swatch or chip to copy its value.
- COPY CODE: the whole system as ready-to-paste code — a Tailwind v4 theme
  block, shadcn/ui globals.css variables, a Tailwind v3 config, or plain CSS
  custom properties. Your chosen format is remembered.
- DESIGN CARD: the palette, fonts and radii as a shareable image.

### Notes

- Measured against 22 well-known sites (Stripe, Linear, Vercel, GitHub,
  Airbnb, Duolingo, Netflix and others). Mode, background and text colour were
  right on all 22; the brand colour on 21. These are polished sites; messier
  pages will do worse, and the result is a starting point to check, not a spec.
- Like everything in Archify, it runs entirely in your browser. Nothing is sent
  anywhere.

## 0.2.2 — 2026-12-12

### Changed

- The hover inspector is much faster on large web apps. On a page with ~70,000
  elements, frames while hovering dropped from ~21 ms to ~14 ms and visible
  stutters fell about fourfold; resting the cursor on one element now costs
  almost nothing. Thanks to Serhat for flagging it on Product Hunt.
- The highlight box now snaps onto the inspected element instead of gliding,
  like the browser's own DevTools highlight.

## 0.2.1 — 2026-08-23

### Removed

- The "scripting" permission. It was scaffolding left over from the initial project
  setup and was never actually called — Archify injects its analysis script through
  web-accessible resources, not the scripting API. The Chrome Web Store removed the
  listing over the unused declaration; this release drops the permission. Archify now
  requests only storage and site access. No functional change.

## 0.2.0 — 2026-07-03

First Chrome Web Store release.

### Added

- API surface view: every outbound request the page makes, grouped by origin.
- PCI input inventory: which third-party scripts can reach sensitive form fields.
- Share card export: a page's architecture profile as an image or markdown inventory.
- Architecture Flow survives full-page navigations and redirects.
- Welcome page on first install, and a reload prompt for tabs opened before Archify was installed.

### Changed

- Detection overhaul: resource-timing and DOM-selector fingerprints, ~45 new signatures.
- Component-type and UI-library detection widened with ancestor context.
- Pick-to-inspect UX overhaul.
- Hover inspector is now opt-in — OFF by default on fresh installs. Toggle it from the popup or with Ctrl+Shift+H.

## 0.1.0 — 2026-06-02

### Added

- Hover inspector: framework, component type, and UI library under the cursor, with confidence scoring.
- Page profile popup: tech stack and hosting provider for the current page.
- 100% local analysis — no account, no servers, no telemetry.
