// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sampleStyles } from '../src/shared/sampleStyles';
import { parseCssColor, toHex } from '../src/engine/color';

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const zero = this.hasAttribute('data-zero');
    const w = zero ? 0 : 100, h = zero ? 0 : 20;
    return { x: 0, y: 0, top: 0, left: 0, right: w, bottom: h, width: w, height: h, toJSON() {} } as DOMRect;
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
});
