import { describe, it, expect } from 'vitest';
import { inferColors } from '../src/engine/design';
import type { StyleSample, StyleSampleResult } from '../src/engine/types';

function sample(o: Partial<StyleSample> = {}): StyleSample {
  return {
    tag: 'div', area: 0, textLen: 0, interactive: false, width: 0, height: 0,
    color: 'rgba(0, 0, 0, 0)', backgroundColor: 'rgba(0, 0, 0, 0)', borderColor: null,
    fontFamily: 'Arial', fontSize: 16, fontWeight: 400, lineHeight: null,
    borderRadius: 0, boxShadow: null, spacing: [], ...o,
  };
}
function result(samples: StyleSample[], customProps: Record<string, string> = {}): StyleSampleResult {
  return { samples, customProps, sampled: samples.length, capped: false, ms: 1 };
}
const by = (cs: { role: string }[], role: string) => cs.find(c => c.role === role) as any;

function stripe(customProps: Record<string, string> = {}) {
  return result([
    sample({ tag: 'body', backgroundColor: '#ffffff', area: 1e6, color: '#0a2540', textLen: 5000 }),
    ...[0, 1, 2].map(() => sample({
      tag: 'button', interactive: true, backgroundColor: '#635bff', color: '#ffffff', area: 4000, textLen: 6,
    })),
  ], customProps);
}

describe('inferColors', () => {
  it('stripe-like page', () => {
    const { colors, mode } = inferColors(stripe());
    expect(by(colors, 'primary').value).toBe('#635bff');
    expect(by(colors, 'primary-foreground').value).toBe('#ffffff');
    expect(by(colors, 'background').value).toBe('#ffffff');
    expect(by(colors, 'foreground').value).toBe('#0a2540');
    expect(mode).toBe('light');
  });

  it('merges near-duplicates', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 600 }),
      sample({ backgroundColor: '#fefefe', area: 400 }),
    ]));
    expect(colors.some(c => c.value === '#fefefe')).toBe(false);
    expect(by(colors, 'background').value).toBe('#ffffff');
    expect(by(colors, 'background').usage).toBeCloseTo(1, 5);
  });

  it('falls back to white canvas when nothing paints a background', () => {
    const { colors } = inferColors(result([sample({ color: '#222222', textLen: 100 })]));
    expect(by(colors, 'background').value).toBe('#ffffff');
  });

  it('monochrome site gets a neutral primary', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6, color: '#111111', textLen: 5000 }),
      sample({ tag: 'button', interactive: true, backgroundColor: '#111111', color: '#ffffff', area: 4000, textLen: 5 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#111111');
  });

  it('dark page', () => {
    const { colors, mode } = inferColors(result([
      sample({ backgroundColor: '#0b0b0f', area: 1e6, color: '#f5f5f5', textLen: 5000 }),
    ]));
    expect(mode).toBe('dark');
    expect(by(colors, 'foreground').value).toBe('#f5f5f5');
  });

  it('attaches site variable names', () => {
    const { colors, fromSiteVars } = inferColors(stripe({ '--brand': '#635bff', '--unused': 'red' }));
    expect(by(colors, 'primary').siteVar).toBe('--brand');
    expect(fromSiteVars).toBe(1);
  });

  it('caps at 12 colors', () => {
    const samples = [sample({ backgroundColor: '#ffffff', area: 1e6 })];
    for (let i = 0; i < 30; i++) {
      samples.push(sample({ backgroundColor: `rgb(${(i * 37) % 256}, ${(i * 91) % 256}, ${(i * 151) % 256})`, area: 1000 + i }));
    }
    const { colors } = inferColors(result(samples));
    expect(colors.length).toBeLessThanOrEqual(12);
    expect(colors.length).toBeGreaterThan(5);
  });

  it('assigns muted, muted-foreground and border roles', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6, color: '#111111', textLen: 5000, borderColor: '#e5e5e5', width: 100, height: 100 }),
      sample({ backgroundColor: '#f4f4f5', area: 50000, color: '#71717a', textLen: 800 }),
    ]));
    expect(by(colors, 'muted').value).toBe('#f4f4f5');
    expect(by(colors, 'muted-foreground').value).toBe('#71717a');
    expect(by(colors, 'border').value).toBe('#e5e5e5');
  });

  it('assigns accent and secondary from further chromatic colors', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6 }),
      sample({ interactive: true, backgroundColor: '#635bff', area: 9000 }),
      sample({ backgroundColor: '#ff5a5f', area: 5000 }),
      sample({ backgroundColor: '#00b894', area: 3000 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#635bff');
    expect(by(colors, 'accent').value).toBe('#ff5a5f');
    expect(by(colors, 'secondary').value).toBe('#00b894');
  });
});
