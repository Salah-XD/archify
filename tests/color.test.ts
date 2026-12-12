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

  // Reference values: Chrome's own conversion (canvas fillStyle → getImageData).
  const close = (s: string, hex: string) => {
    const c = p(s);
    expect(c, s).toBeTruthy();
    const ref = parseCssColor(hex)!;
    for (const k of ['r', 'g', 'b'] as const) expect(Math.abs(c[k] - ref[k]), `${s} ${k}`).toBeLessThanOrEqual(1.5);
  };

  it('parses lch() as Chrome computes it (linear.app surfaces and text greys)', () => {
    close('lch(10.149 0.689 272)', '#1b1c1d');
    close('lch(61.803 1.2 272)', '#959597');
    close('lch(90.451 1.2 272)', '#e3e4e6');
    close('lch(100 0 272)', '#ffffff');
    close('lch(52 60 290)', '#6e73de');
    expect(p('lch(52 60 290 / 0.25)').a).toBe(0.25);
  });

  it('parses wide-gamut color() spaces (P3-authored colours compute to display-p3)', () => {
    close('color(display-p3 0.368627 0.415686 0.823529)', '#5b6ad9');
    close('color(display-p3 0.031 0.035 0.039)', '#08090a');
    expect(p('color(display-p3 0.5 0.4 0.9 / 0.5)').a).toBe(0.5);
    close('color(srgb-linear 0.2 0.5 0.8)', '#7cbce7');
    close('color(xyz-d65 0.3 0.4 0.5)', '#5cb8b5');
    close('color(xyz 0.3 0.4 0.5)', '#5cb8b5');
    expect(parseCssColor('color(nonsense 0.1 0.2 0.3)')).toBeNull();
  });

  it('parses hsl()', () => {
    expect(toHex(p('hsl(0 100% 50%)'))).toBe('#ff0000');
    expect(toHex(p('hsl(222.2, 47.4%, 11.2%)'))).toBe('#0f172a');
    expect(toHex(p('hsla(120deg 100% 25% / 0.5)'))).toBe('#008000');
    expect(p('hsla(120, 100%, 25%, 0.5)').a).toBe(0.5);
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

describe('hsl negative hue', () => {
  it('hsl(-90 …) equals hsl(270 …)', () => {
    expect(p('hsl(-90 60% 50%)')).toEqual(p('hsl(270 60% 50%)'));
    expect(p('hsl(-450 60% 50%)')).toEqual(p('hsl(270 60% 50%)'));
  });
});
