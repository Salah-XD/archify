import type { StyleSample, StyleSampleResult } from '../engine/types';
import { parseCssColor } from '../engine/color';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE']);
const INTERACTIVE = 'button, a[href], input, select, textarea, summary, [role="button"]';

const px = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

/** Taller clickables are cards/tiles; must match BUTTON_MAX_H in engine/design.ts. */
const BUTTON_MAX_H = 96;

/**
 * Some clickables paint their fill on a pseudo-element, not themselves
 * (duolingo.com's GET STARTED: a transparent <a> over `::before { inset: 0 }`).
 * Only a fill the visitor sees at rest counts: a mostly opaque pseudo-element
 * about the size of the box, not transformed or masked. Smaller ones are
 * icons; larger ones resolved against an ancestor (a fixed menu backdrop);
 * translucent ones are image scrims; scaled-to-zero or masked ones are hover
 * sweeps and ring borders, which computed width/height don't reveal.
 */
function pseudoFill(el: Element, w: number, h: number): string | null {
  const win = el.ownerDocument.defaultView;
  if (!win) return null;
  for (const which of ['::before', '::after']) {
    const ps = win.getComputedStyle(el, which);
    if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
    if (ps.display === 'none' || ps.visibility === 'hidden' || parseFloat(ps.opacity) < 0.5) continue;
    if ((ps.transform && ps.transform !== 'none') || (ps.maskImage && ps.maskImage !== 'none')) continue;
    const c = parseCssColor(ps.backgroundColor);
    if (!c || c.a < 0.5) continue;
    const ratio = (px(ps.width) * px(ps.height)) / (w * h);
    if (ratio >= 0.5 && ratio <= 1.5) return ps.backgroundColor;
  }
  return null;
}

function sampleOne(el: Element, cs: CSSStyleDeclaration, w: number, h: number, iw: number, ih: number, nearViewport: boolean): StyleSample {
  let textLen = 0;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) textLen += (n.nodeValue ?? '').trim().length;
  }
  const lh = cs.lineHeight;
  const shadow = cs.boxShadow;
  // Chromium keeps `50%` radii as "50%": resolve against the box so avatars read as r = size/2.
  const rad = cs.borderTopLeftRadius;
  const borderRadius = rad.endsWith('%') ? (px(rad) / 100) * Math.min(w, h) : px(rad);
  const spacing: number[] = [];
  // Percentage gaps (they resolve against the container, not us) are dropped.
  for (const v of [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.marginTop, cs.marginBottom, cs.rowGap, cs.columnGap]) {
    if (v.endsWith('%')) continue;
    const n = px(v);
    if (n > 0) spacing.push(n);
  }
  const interactive = el.matches(INTERACTIVE);
  let backgroundColor = cs.backgroundColor;
  // Only where it can matter: the engine reads clickable fills only from button-sized boxes near the viewport.
  if (interactive && nearViewport && h <= BUTTON_MAX_H && parseCssColor(backgroundColor)?.a === 0) {
    backgroundColor = pseudoFill(el, w, h) ?? backgroundColor;
  }
  return {
    tag: el.tagName.toLowerCase(),
    area: Math.min(w, iw) * Math.min(h, ih * 3),
    textLen,
    interactive,
    width: w,
    height: h,
    color: cs.color,
    backgroundColor,
    borderColor: px(cs.borderTopWidth) > 0 ? cs.borderTopColor : null,
    fontFamily: cs.fontFamily,
    fontSize: px(cs.fontSize),
    fontWeight: parseInt(cs.fontWeight, 10) || 400,
    lineHeight: !lh || lh === 'normal' ? null : px(lh),
    borderRadius,
    boxShadow: !shadow || shadow === 'none' ? null : shadow,
    spacing,
    nearViewport,
  };
}

function collectVars(cs: CSSStyleDeclaration, el: HTMLElement | null, out: Record<string, string>) {
  for (let i = 0; i < cs.length; i++) {
    const name = cs[i];
    if (name.startsWith('--')) out[name] = cs.getPropertyValue(name).trim();
  }
  // Fallback: some engines (jsdom) don't enumerate custom properties from the
  // computed style; inline declarations are still readable. Chromium enumerates them.
  if (el) {
    for (let i = 0; i < el.style.length; i++) {
      const name = el.style[i];
      if (name.startsWith('--') && !(name in out)) out[name] = el.style.getPropertyValue(name).trim();
    }
  }
}

/**
 * A background only shows where its painted descendants don't cover it. Sites
 * often paint html, body and a wrapper or two the same colour and then cover
 * them with an inset surface of another (linear.app: four white wrappers under
 * a #08090a frame), so raw box areas count the hidden colour once per wrapper.
 * Each opaque background's whole box is subtracted from the whole boxes of its
 * painted ancestors, up to and including the nearest opaque one; the exposed
 * remainder is then held to the ancestor's usual viewport cap. (Subtracting
 * whole-page children from a capped area wipes out a long page's body:
 * geospatialaeronautics.com.) Sizes, not geometry: an estimate, floored at 0.
 */
function exposeAreas(samples: StyleSample[], els: Element[]) {
  const painted = new Map<Element, number>();
  const opaque: boolean[] = [];
  samples.forEach((s, i) => {
    const c = parseCssColor(s.backgroundColor);
    opaque[i] = !!c && c.a >= 1;
    if (c && c.a > 0) painted.set(els[i], i);
  });
  const covered = samples.map(() => 0);
  samples.forEach((s, i) => {
    if (!opaque[i]) return;
    for (let p = els[i].parentElement; p; p = p.parentElement) {
      const j = painted.get(p);
      if (j === undefined) continue;
      covered[j] += s.width * s.height;
      if (opaque[j]) break;
    }
  });
  samples.forEach((s, i) => { if (covered[i]) s.area = Math.min(s.area, Math.max(0, s.width * s.height - covered[i])); });
}

/** Samples computed styles from the live page for design-system inference. */
export function sampleStyles(doc: Document = document, opts: { cap?: number } = {}): StyleSampleResult {
  const t0 = performance.now();
  const cap = opts.cap ?? 5000;
  const win = doc.defaultView ?? window;
  const iw = win.innerWidth, ih = win.innerHeight;
  const root = doc.documentElement;
  const body = doc.body;
  const samples: StyleSample[] = [];
  const els: Element[] = []; // parallel to samples
  const customProps: Record<string, string> = {};

  if (root) collectVars(win.getComputedStyle(root), root, customProps);
  if (body) collectVars(win.getComputedStyle(body), body, customProps); // body wins

  // html and body first: they carry the page background / base typography.
  for (const el of [root, body]) {
    if (!el) continue;
    const r = el.getBoundingClientRect();
    samples.push(sampleOne(el, win.getComputedStyle(el), r.width || iw, r.height || ih, iw, ih, true));
    els.push(el);
  }

  // Resumable pass 1: rects only (no style reads), partitioned into
  // near-viewport and the rest, both in document order. Pass 2 pulls candidates
  // on demand and asks the scanner for more only when it runs dry, so hidden
  // (visibility/opacity/display) elements can't starve the sample, while a huge
  // page still avoids measuring every element. Trade-off: because scanning stops
  // early, a late-in-document element that is near the viewport (e.g. a
  // position:fixed footer) can be missed on a page larger than the cap.
  const host = doc.getElementById('archify-overlay-host');
  const near: Element[] = [], rest: Element[] = [];
  const nearR: number[] = [], restR: number[] = [];
  let nearPos = 0, restPos = 0;
  const all = body ? body.getElementsByTagName('*') : null;
  let scanIdx = 0;
  const limit = ih * 2;
  const chunk = Math.max(20, Math.ceil(cap * 0.2));
  const scan = (want: number) => {
    if (!all) return;
    let got = 0;
    while (scanIdx < all.length && got < want) {
      const el = all[scanIdx++];
      if (SKIP_TAGS.has(el.tagName)) continue;
      if ((el as SVGElement).ownerSVGElement) continue; // inside an <svg>
      if (host && (el === host || host.contains(el))) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      got++;
      if (r.bottom >= 0 && r.top <= limit) { near.push(el); nearR.push(r.width, r.height); }
      else { rest.push(el); restR.push(r.width, r.height); }
    }
  };
  scan(cap + chunk);

  // Pass 2: computed styles, only for candidates actually considered.
  let capped = false;
  for (;;) {
    let el: Element, w: number, h: number, isNear: boolean;
    if (nearPos < near.length) { el = near[nearPos]; w = nearR[nearPos * 2]; h = nearR[nearPos * 2 + 1]; nearPos++; isNear = true; }
    else if (restPos < rest.length) { el = rest[restPos]; w = restR[restPos * 2]; h = restR[restPos * 2 + 1]; restPos++; isNear = false; }
    else if (all && scanIdx < all.length) { scan(chunk); continue; }
    else break;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    if (samples.length >= cap) { capped = true; break; } // a visible element we did not sample
    samples.push(sampleOne(el, cs, w, h, iw, ih, isNear));
    els.push(el);
  }

  exposeAreas(samples, els);

  return { samples, customProps, sampled: samples.length, capped, ms: Math.round((performance.now() - t0) * 10) / 10 };
}

/** Sentinel the content script returns when sampling itself throws (distinct from "no content script"). */
export type SamplerFailure = { error: true };

export function sampleStylesSafe(doc: Document = document): StyleSampleResult | SamplerFailure {
  try { return sampleStyles(doc); }
  catch (e) { console.error('[archify] style sampling failed', e); return { error: true }; }
}
