import { describe, it, expect } from 'vitest';
import { HoverDeduper } from '../src/shared/hoverDedupe';

const rect = (x: number, y: number, w = 10, h = 10) => ({ x, y, width: w, height: h });

describe('HoverDeduper', () => {
  it('sends the first hover over an element', () => {
    const d = new HoverDeduper();
    expect(d.shouldSend({}, rect(0, 0))).toBe(true);
  });

  it('skips repeat hovers over the same element in the same place', () => {
    const d = new HoverDeduper();
    const el = {};
    d.shouldSend(el, rect(0, 0));
    expect(d.shouldSend(el, rect(0, 0))).toBe(false);
    expect(d.shouldSend(el, rect(0, 0))).toBe(false);
  });

  it('sends again when the element changes', () => {
    const d = new HoverDeduper();
    d.shouldSend({}, rect(0, 0));
    expect(d.shouldSend({}, rect(0, 0))).toBe(true);
  });

  it('sends again when the same element moved or resized (scroll, layout change)', () => {
    const d = new HoverDeduper();
    const el = {};
    d.shouldSend(el, rect(0, 0));
    expect(d.shouldSend(el, rect(0, 40))).toBe(true);
    expect(d.shouldSend(el, rect(0, 40, 20))).toBe(true);
  });

  it('always sends when the element has no usable box (panel follows the cursor then)', () => {
    const d = new HoverDeduper();
    const el = {};
    expect(d.shouldSend(el, null)).toBe(true);
    expect(d.shouldSend(el, null)).toBe(true);
    expect(d.shouldSend(el, rect(0, 0, 0, 0))).toBe(true);
    expect(d.shouldSend(el, rect(0, 0, 0, 0))).toBe(true);
  });

  it('sends again after reset (Esc, click, inspector toggled)', () => {
    const d = new HoverDeduper();
    const el = {};
    d.shouldSend(el, rect(0, 0));
    d.reset();
    expect(d.shouldSend(el, rect(0, 0))).toBe(true);
  });
});
