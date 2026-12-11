import type { StyleSample, StyleSampleResult } from '../engine/types';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE']);
const INTERACTIVE = 'button, a[href], input, select, textarea, summary, [role="button"]';

const px = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function sampleOne(el: Element, cs: CSSStyleDeclaration, w: number, h: number, iw: number, ih: number): StyleSample {
  let textLen = 0;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) textLen += (n.nodeValue ?? '').trim().length;
  }
  const lh = cs.lineHeight;
  const shadow = cs.boxShadow;
  const spacing: number[] = [];
  for (const v of [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.marginTop, cs.marginBottom, cs.rowGap, cs.columnGap]) {
    const n = px(v);
    if (n > 0) spacing.push(n);
  }
  return {
    tag: el.tagName.toLowerCase(),
    area: Math.min(w, iw) * Math.min(h, ih * 3),
    textLen,
    interactive: el.matches(INTERACTIVE),
    width: w,
    height: h,
    color: cs.color,
    backgroundColor: cs.backgroundColor,
    borderColor: px(cs.borderTopWidth) > 0 ? cs.borderTopColor : null,
    fontFamily: cs.fontFamily,
    fontSize: px(cs.fontSize),
    fontWeight: parseInt(cs.fontWeight, 10) || 400,
    lineHeight: !lh || lh === 'normal' ? null : px(lh),
    borderRadius: px(cs.borderTopLeftRadius),
    boxShadow: !shadow || shadow === 'none' ? null : shadow,
    spacing,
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

/** Samples computed styles from the live page for design-system inference. */
export function sampleStyles(doc: Document = document, opts: { cap?: number } = {}): StyleSampleResult {
  const t0 = performance.now();
  const cap = opts.cap ?? 5000;
  const win = doc.defaultView ?? window;
  const iw = win.innerWidth, ih = win.innerHeight;
  const root = doc.documentElement;
  const body = doc.body;
  const samples: StyleSample[] = [];
  const customProps: Record<string, string> = {};

  if (root) collectVars(win.getComputedStyle(root), root, customProps);
  if (body) collectVars(win.getComputedStyle(body), body, customProps); // body wins

  // html and body first: they carry the page background / base typography.
  for (const el of [root, body]) {
    if (!el) continue;
    const r = el.getBoundingClientRect();
    samples.push(sampleOne(el, win.getComputedStyle(el), r.width || iw, r.height || ih, iw, ih));
  }

  // Pass 1: rects only (no style reads) so layout is flushed once. Partition
  // into near-viewport and the rest, both in document order. Trade-off: because
  // we stop early, a late-in-document element that is near the viewport (e.g.
  // position:fixed footer) can be missed on a page larger than the cap.
  const host = doc.getElementById('archify-overlay-host');
  const near: Element[] = [], rest: Element[] = [];
  const nearR: number[] = [], restR: number[] = [];
  if (body) {
    const all = body.getElementsByTagName('*');
    const limit = ih * 2;
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (SKIP_TAGS.has(el.tagName)) continue;
      if ((el as SVGElement).ownerSVGElement) continue; // inside an <svg>
      if (host && (el === host || host.contains(el))) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      if (r.bottom >= 0 && r.top <= limit) { near.push(el); nearR.push(r.width, r.height); }
      else { rest.push(el); restR.push(r.width, r.height); }
      // Enough candidates to fill the cap (plus one to prove "capped"): stop
      // measuring. On a 72k-element page this skips ~90% of the rect reads.
      if (near.length + rest.length > cap) break;
    }
  }

  // Pass 2: computed styles for the chosen elements only.
  let capped = false;
  outer: for (const [list, dims] of [[near, nearR], [rest, restR]] as const) {
    for (let i = 0; i < list.length; i++) {
      const cs = win.getComputedStyle(list[i]);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      if (samples.length >= cap) { capped = true; break outer; }
      samples.push(sampleOne(list[i], cs, dims[i * 2], dims[i * 2 + 1], iw, ih));
    }
  }

  return { samples, customProps, sampled: samples.length, capped, ms: Math.round((performance.now() - t0) * 10) / 10 };
}
