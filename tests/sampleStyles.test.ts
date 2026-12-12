// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sampleStyles, sampleStylesSafe } from '../src/shared/sampleStyles';
import { parseCssColor, toHex } from '../src/engine/color';
import { inferColors } from '../src/engine/design';

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const zero = this.hasAttribute('data-zero');
    const sz = this.getAttribute('data-size');
    const dw = this.getAttribute('data-w'), dh = this.getAttribute('data-h');
    const w = zero ? 0 : dw ? Number(dw) : sz ? Number(sz) : 100;
    const h = zero ? 0 : dh ? Number(dh) : sz ? Number(sz) : 20;
    const t = Number(this.getAttribute('data-top') ?? 0);
    return { x: 0, y: t, top: t, left: 0, right: w, bottom: t + h, width: w, height: h, toJSON() {} } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

describe('sampleStyles', () => {
  it('samples visible elements with their styles', () => {
    document.body.innerHTML = '<button style="background-color: rgb(99, 91, 255); color: rgb(255, 255, 255)">Go</button>';
    const r = sampleStyles();
    const b = r.samples.find((s) => s.tag === 'button')!;
    expect(b).toBeTruthy();
    expect(b.interactive).toBe(true);
    expect(b.textLen).toBe(2);
    expect(toHex(parseCssColor(b.backgroundColor)!)).toBe('#635bff');
    expect(r.sampled).toBe(r.samples.length);
  });

  it("skips invisible elements and Archify's own overlay", () => {
    document.body.innerHTML =
      '<div data-t="none" style="display:none"></div><div data-t="hid" style="visibility:hidden"></div>' +
      '<div data-t="zero" data-zero></div><div id="archify-overlay-host"><p>x</p></div><span>ok</span>';
    const tags = sampleStyles().samples.map((s) => s.tag);
    expect(tags).toContain('span');
    expect(tags).not.toContain('p');
    expect(tags.filter((t) => t === 'div')).toHaveLength(0);
  });

  it('respects the cap', () => {
    document.body.innerHTML = '<div></div>'.repeat(50);
    const r = sampleStyles(document, { cap: 10 });
    expect(r.samples.length).toBe(10);
    expect(r.capped).toBe(true);
  });

  it('reads site CSS variables', () => {
    document.documentElement.style.setProperty('--brand', '#635bff');
    expect(sampleStyles().customProps['--brand']).toBe('#635bff');
  });

  it('resolves percentage radii against the element box', () => {
    document.body.innerHTML =
      '<div data-size="40" style="border-top-left-radius: 50%"></div><div data-size="40" style="border-top-left-radius: 8px"></div>';
    const divs = sampleStyles().samples.filter((x) => x.tag === 'div');
    expect(divs[0].borderRadius).toBe(20);
    expect(divs[1].borderRadius).toBe(8);
  });

  it('tops up past hidden elements and reports capped', () => {
    // cap counts html+body too: cap 10 -> 10 samples total (2 root + 8 divs).
    document.body.innerHTML =
      '<div style="visibility:hidden"></div>'.repeat(15) + '<div></div>'.repeat(15);
    const r = sampleStyles(document, { cap: 10 });
    expect(r.samples.length).toBe(10);
    expect(r.capped).toBe(true);
  });

  it('is not capped when every visible element fits', () => {
    document.body.innerHTML = '<div style="visibility:hidden"></div>'.repeat(30) + '<div></div>'.repeat(3);
    const r = sampleStyles(document, { cap: 10 });
    expect(r.capped).toBe(false);
    expect(r.samples.length).toBe(5);
  });

  // linear.app (captured 2026-12-12): html, body and two root wrappers all paint
  // white at 1425×8817, but an inset #08090a frame (1409×8719) covers almost all
  // of it — only a 64px announcement bar and 8px gutters of white are visible.
  it('weights a background by the area its painted descendants leave exposed', () => {
    const W = 'background-color: rgb(255, 255, 255)';
    const root = document.documentElement, body = document.body;
    root.setAttribute('style', W);
    root.setAttribute('data-w', '1425'); root.setAttribute('data-h', '8817');
    body.setAttribute('style', W);
    body.setAttribute('data-w', '1425'); body.setAttribute('data-h', '8817');
    body.innerHTML =
      `<div data-w="1425" data-h="8817" style="${W}"><div data-w="1425" data-h="8817" style="${W}">` +
      '<aside data-w="1425" data-h="64" style="color: rgb(40, 42, 48)">Introducing the new Linear</aside>' +
      '<div class="frame" data-w="1409" data-h="8719" style="background-color: rgb(8, 9, 10); color: rgb(247, 248, 248)">' +
      '<main data-w="1409" data-h="8123"><p data-w="600" data-h="40">Where your teams plan, build, and review software</p></main>' +
      '<div data-w="200" data-h="40" style="background-color: rgba(255, 255, 255, 0.08)">x</div>' +
      '</div></div></div>';
    try {
      const r = sampleStyles();
      const white = r.samples.filter((s) => s.backgroundColor === 'rgb(255, 255, 255)').reduce((n, s) => n + s.area, 0);
      const dark = r.samples.find((s) => s.backgroundColor === 'rgb(8, 9, 10)')!;
      // what's left is the frame's margin: 1425×8817 − 1409×8719 ≈ 279k px²
      expect(white).toBe(1425 * 8817 - 1409 * 8719);
      expect(white).toBeLessThan(dark.area * 0.15);
      // a translucent child does not hide what is under it
      expect(dark.area).toBe(Math.min(1409, innerWidth) * Math.min(8719, innerHeight * 3));
      const { colors, mode } = inferColors(r);
      expect(mode).toBe('dark');
      expect(colors.find((c) => c.role === 'background')!.value).toBe('#08090a');
    } finally {
      for (const el of [root, body]) { el.removeAttribute('data-w'); el.removeAttribute('data-h'); el.removeAttribute('style'); }
    }
  });

  // tailwindcss.com (captured 2026-12-12): the hero CTA is black at y=577; a
  // pink demo button ("Check availability") sits at y=3755, five screens down.
  it('marks whether an element is near the viewport', () => {
    document.body.innerHTML =
      '<a href="#" data-top="577" style="background-color: rgb(0, 0, 0)">Get started</a>' +
      `<button data-top="${innerHeight * 5}" style="background-color: rgb(246, 51, 154)">Check availability</button>`;
    const r = sampleStyles();
    expect(r.samples.find((s) => s.tag === 'a')!.nearViewport).toBe(true);
    expect(r.samples.find((s) => s.tag === 'button')!.nearViewport).toBe(false);
    expect(r.samples.find((s) => s.tag === 'body')!.nearViewport).toBe(true);
  });

  // geospatialaeronautics.com (captured 2026-12-12; source: body bg paper
  // #f4f7fb). A 4941px page: paper body, two transparent sections, an ink
  // section and ink footer near the bottom, white cards. Exposure must be
  // measured on whole boxes; subtracting the children of the whole page from
  // the body's 3-viewport-clipped area wiped the paper out and read it as dark.
  it('measures exposure on whole boxes, so a long page keeps its background', () => {
    const body = document.body;
    body.setAttribute('style', 'background-color: rgb(244, 247, 251); color: rgb(7, 24, 39)');
    body.setAttribute('data-w', '1024'); body.setAttribute('data-h', '4941');
    const INK = 'background-color: rgb(7, 24, 39); color: rgb(255, 255, 255)';
    body.innerHTML =
      '<header data-w="1024" data-h="69" style="background-color: oklab(0.975 -0.0015 -0.006 / 0.95)">nav</header>' +
      '<section data-w="1024" data-h="1169"><div data-w="500" data-h="400" style="background-color: rgb(255, 255, 255)">card</div>' +
      '<div data-w="500" data-h="400" style="background-color: rgb(255, 255, 255)">card</div></section>' +
      '<section data-w="1024" data-h="678"><p data-w="600" data-h="50">copy</p></section>' +
      `<section data-w="1024" data-h="675" style="${INK}">dark band</section>` +
      `<footer data-w="1024" data-h="478" style="${INK}">footer</footer>`;
    try {
      const { colors, mode } = inferColors(sampleStyles());
      expect(mode).toBe('light');
      expect(colors.find((c) => c.role === 'background')!.value).toBe('#f4f7fb');
    } finally {
      body.removeAttribute('data-w'); body.removeAttribute('data-h'); body.removeAttribute('style');
    }
  });
});

describe('sampleStylesSafe', () => {
  it('returns the error sentinel when the sampler throws', () => {
    const bad = Object.defineProperty({}, 'defaultView', { get() { throw new Error('boom'); } }) as Document;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { expect(sampleStylesSafe(bad)).toEqual({ error: true }); }
    finally { spy.mockRestore(); }
  });
  it('passes a normal result through', () => {
    expect('error' in sampleStylesSafe()).toBe(false);
  });
});
