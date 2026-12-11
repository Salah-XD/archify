import { describe, it, expect } from 'vitest';
import {
  parseCssColor,
  toHex,
  toOklchString,
  oklabDistance,
  chroma,
} from '../src/engine/color';

const p = (s: string) => parseCssColor(s)!;

describe('color', () => {
  it('parses hex and rgb', () => {
    expect(toHex(p('#635BFF'))).toBe('#635bff');
    expect(p('rgb(99, 91, 255)')).toEqual({ r: 99, g: 91, b: 255, a: 1 });
    expect(p('rgba(0,0,0,0.5)').a).toBe(0.5);
    expect(p('rgb(0 0 0 / 50%)').a).toBe(0.5);
  });

  it('parses modern computed color syntaxes', () => {
    expect(toHex(p('oklch(1 0 0)'))).toBe('#ffffff');
    expect(toHex(p('oklch(0 0 0)'))).toBe('#000000');
    expect(toHex(p('oklab(1 0 0)'))).toBe('#ffffff');
    expect(toHex(p('color(srgb 1 0 0)'))).toBe('#ff0000');
    expect(toHex(p('lab(100 0 0)'))).toBe('#ffffff');
    const red = p('oklch(0.577 0.245 27.325)');
    expect(red.r).toBeGreaterThan(200);
    expect(red.g).toBeLessThan(60);
    expect(p('oklch(0.5 0.1 250 / 0.5)').a).toBe(0.5);
  });

  it('handles hex alpha forms, percentages and none', () => {
    expect(toHex(p('#fff'))).toBe('#ffffff');
    expect(p('#0000').a).toBe(0);
    expect(p('#ff000080').a).toBeCloseTo(0.502, 2);
    expect(toHex(p('oklch(100% 0 none)'))).toBe('#ffffff');
    expect(toHex(p('rgb(100% 0% 0%)'))).toBe('#ff0000');
  });

  it('transparent and junk', () => {
    expect(p('transparent').a).toBe(0);
    expect(parseCssColor('currentcolor')).toBeNull();
    expect(parseCssColor('')).toBeNull();
  });

  it('oklch string', () => {
    expect(toOklchString(p('#ffffff'))).toBe('oklch(1 0 0)');
  });

  it('distance', () => {
    expect(oklabDistance(p('#fff'), p('#fff'))).toBe(0);
    expect(oklabDistance(p('#ffffff'), p('#fefefe'))).toBeLessThan(0.02);
    expect(oklabDistance(p('#ffffff'), p('#000000'))).toBeGreaterThan(0.9);
  });

  it('chroma', () => {
    expect(chroma(p('#777777'))).toBeLessThan(0.01);
    expect(chroma(p('#635bff'))).toBeGreaterThan(0.1);
  });
});
