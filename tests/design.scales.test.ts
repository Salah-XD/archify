import { describe, it, expect } from 'vitest';
import {
  inferFonts, inferTypeScale, inferWeights, inferSpacing, inferRadii, inferShadows, inferDesignSystem,
} from '../src/engine/design';
import type { StyleSample } from '../src/engine/types';

function sample(o: Partial<StyleSample> = {}): StyleSample {
  return {
    tag: 'div', area: 0, textLen: 0, interactive: false, width: 0, height: 0,
    color: 'rgba(0, 0, 0, 0)', backgroundColor: 'rgba(0, 0, 0, 0)', borderColor: null,
    fontFamily: 'Arial', fontSize: 16, fontWeight: 400, lineHeight: null,
    borderRadius: 0, boxShadow: null, spacing: [], ...o,
  };
}

describe('inferFonts', () => {
  it('normalizes quoted and generic font families', () => {
    const fonts = inferFonts([
      sample({ fontFamily: '"Inter Variable", system-ui, sans-serif', textLen: 900 }),
      sample({ fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif', textLen: 50 }),
      sample({ fontFamily: '"JetBrains Mono", monospace', textLen: 50 }),
      sample({ fontFamily: 'Georgia, "Times New Roman", serif', textLen: 100 }),
    ]);
    const sans = fonts.find(f => f.role === 'sans')!;
    expect(sans.family).toBe('Inter Variable');
    expect(sans.stack).toBe('"Inter Variable", system-ui, sans-serif');
    expect(fonts.find(f => f.role === 'mono')!.family).toBe('JetBrains Mono');
    expect(fonts.find(f => f.role === 'serif')!.family).toBe('Georgia');
    expect(fonts).toHaveLength(3);
  });

  it('keeps one font per role, heaviest wins', () => {
    const fonts = inferFonts([
      sample({ fontFamily: '-apple-system, sans-serif', textLen: 10 }),
      sample({ fontFamily: 'Inter, sans-serif', textLen: 90 }),
    ]);
    expect(fonts).toHaveLength(1);
    expect(fonts[0].family).toBe('Inter');
    expect(fonts[0].usage).toBeCloseTo(0.9);
  });

  it('maps next/font hashed families to readable names and drops the fallback', () => {
    const fonts = inferFonts([sample({ fontFamily: "'__Inter_aaf875', '__Inter_Fallback_aaf875'", textLen: 100 })]);
    expect(fonts[0].family).toBe('Inter');
    expect(fonts[0].stack).toBe('Inter');
    expect(inferFonts([sample({ fontFamily: '__GeistSans_abc123, sans-serif', textLen: 5 })])[0].family).toBe('GeistSans');
  });

  it('detects mono by family name', () => {
    expect(inferFonts([sample({ fontFamily: 'Consolas, Menlo', textLen: 5 })])[0].role).toBe('mono');
  });
});

describe('inferTypeScale', () => {
  it('anchors base on the body size', () => {
    const scale = inferTypeScale([
      sample({ fontSize: 16, textLen: 8000, lineHeight: 24 }),
      sample({ fontSize: 14, textLen: 2000 }),
      sample({ fontSize: 32, textLen: 500 }),
      sample({ fontSize: 48, textLen: 300 }),
      sample({ fontSize: 11, textLen: 10 }),
    ]);
    expect(scale.map(s => [s.name, s.px])).toEqual([['sm', 14], ['base', 16], ['lg', 32], ['xl', 48]]);
    expect(scale.find(s => s.name === 'base')!.lineHeight).toBe(24);
  });

  it('names further sizes xs/2xs and 2xl', () => {
    const scale = inferTypeScale([
      sample({ fontSize: 16, textLen: 1000 }),
      sample({ fontSize: 14, textLen: 100 }), sample({ fontSize: 12, textLen: 100 }), sample({ fontSize: 10, textLen: 100 }),
      sample({ fontSize: 20, textLen: 100 }), sample({ fontSize: 24, textLen: 100 }), sample({ fontSize: 32, textLen: 100 }),
    ]);
    expect(scale.map(s => s.name)).toEqual(['2xs', 'xs', 'sm', 'base', 'lg', 'xl', '2xl']);
  });

  it('caps at 8 sizes', () => {
    const s = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(px => sample({ fontSize: px, textLen: 100 + px }));
    expect(inferTypeScale(s)).toHaveLength(8);
  });
});

describe('inferWeights', () => {
  it('returns distinct weights ascending with coverage floor', () => {
    expect(inferWeights([
      sample({ fontWeight: 700, textLen: 200 }), sample({ fontWeight: 400, textLen: 1000 }),
      sample({ fontWeight: 600, textLen: 100 }), sample({ fontWeight: 300, textLen: 1 }),
    ])).toEqual([400, 600, 700]);
  });
  it('caps at 5', () => {
    const s = [100, 200, 300, 400, 500, 600, 700].map((w, i) => sample({ fontWeight: w, textLen: 100 + i }));
    expect(inferWeights(s)).toHaveLength(5);
  });
});

describe('inferSpacing', () => {
  it('detects a 4px spacing base', () => {
    expect(inferSpacing([sample({ spacing: [4, 8, 12, 16, 24, 32, 8, 16] })])).toEqual({ base: 4, scale: [1, 2, 3, 4, 6, 8] });
    expect(inferSpacing([sample({ spacing: [8, 16, 24, 40] })]).base).toBe(4);
    expect(inferSpacing([sample({ spacing: [6, 12, 18] })]).base).toBe(6);
  });
  it('falls back to the most common small value', () => {
    expect(inferSpacing([sample({ spacing: [2, 2, 2, 6, 10] })])).toEqual({ base: 2, scale: [1, 3, 5] });
  });
});

describe('inferRadii', () => {
  it('buckets', () => {
    const s = [4, 4, 8, 8, 8, 12, 9999].map(r => sample({ borderRadius: r, width: 100, height: 100 }));
    expect(inferRadii(s).map(r => [r.name, r.px])).toEqual([['sm', 4], ['md', 8], ['lg', 12], ['full', 9999]]);
  });
  it('treats radius >= half the short side as full', () => {
    const r = inferRadii([sample({ borderRadius: 20, width: 40, height: 40 })]);
    expect(r.map(x => x.name)).toEqual(['full']);
  });
  it('ignores zero radius', () => {
    expect(inferRadii([sample({ borderRadius: 0, width: 0, height: 0 })])).toEqual([]);
  });
  it('names fewer buckets from the first names', () => {
    const r = inferRadii([4, 8].map(x => sample({ borderRadius: x, width: 100, height: 100 })));
    expect(r.map(x => x.name)).toEqual(['sm', 'md']);
  });
});

describe('inferShadows', () => {
  it('ranks by the max blur across layers', () => {
    const a = 'rgba(0, 0, 0, 0.5) 0px 24px 24px 0px';
    const b = 'rgba(0, 0, 0, 0.1) 0px 4px 8px -1px';
    const c = 'rgba(0, 0, 0, 0.1) 0px 1px 2px 0px, rgba(0, 0, 0, 0.1) 0px 20px 40px 0px';
    const s = [a, a, b, b, b, c, 'none', null].map(v => sample({ boxShadow: v }));
    const out = inferShadows(s);
    expect(out.map(x => [x.name, x.value])).toEqual([['sm', b], ['md', a], ['lg', c]]);
  });
});

describe('inferShadows tailwind stacks', () => {
  const Z = 'rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px';
  const md = 'rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0, 0, 0, 0.1) 0px 2px 4px -2px';
  const xl = 'rgba(0, 0, 0, 0.1) 0px 20px 25px -5px, rgba(0, 0, 0, 0.1) 0px 8px 10px -6px';
  it('drops transparent layers, merges, ranks, and excludes all-transparent', () => {
    const s = [`${Z}, ${xl}`, `${Z}, ${xl}`, `${Z}, ${md}`, md, Z, `${Z}, ${Z}`].map(v => sample({ boxShadow: v }));
    const out = inferShadows(s);
    expect(out.map(x => [x.name, x.value])).toEqual([['sm', md], ['md', xl]]);
    expect(out[0].usage).toBeCloseTo(2 / 4);
  });
});

describe('inferDesignSystem', () => {
  it('empty sample set yields a valid empty design', () => {
    const ds = inferDesignSystem({ samples: [], customProps: {}, sampled: 0, capped: false, ms: 0 });
    expect(ds.colors.find(c => c.role === 'background')!.value).toBe('#ffffff');
    expect(ds.colors.find(c => c.role === 'foreground')).toBeTruthy();
    expect(ds.colors.find(c => c.role === 'primary')).toBeTruthy();
    expect(ds.fonts).toEqual([]);
    expect(ds.typeScale).toEqual([]);
    expect(ds.spacing).toEqual({ base: 4, scale: [] });
    expect(ds.meta).toEqual({ sampled: 0, capped: false, fromSiteVars: 0 });
  });
});

// linear.app at 1280px (captured 2026-12-12): rem-scaled and zoomed UI yields
// fractional computed px — radius 5.52727 / 18.4242, type 11.0545 / 11.9758 /
// 13.8182, spacing 5.52727 / 7.3697 / 1.84242 — which leaked into the exports.
describe('fractional px from scaled UI (linear.app)', () => {
  const LINEAR_SPACING: [number, number][] = [
    [5.52727, 115], [32, 105], [7.3697, 70], [4, 50], [12, 48], [8, 32], [30, 32], [6, 27], [16, 22], [10, 20],
    [1.84242, 20], [9.21212, 20], [20, 16], [3.68485, 16], [11.0545, 14], [24, 11], [1, 10], [128, 10], [2.76364, 10],
    [28, 8], [80, 8], [64, 5], [96, 5], [18.4242, 5], [18, 4],
  ];

  it('rounds type sizes and line heights to 0.5px, merging what rounds together', () => {
    const s = [
      sample({ fontSize: 13, textLen: 540 }), sample({ fontSize: 11.9758, lineHeight: 14.7394, textLen: 240 }),
      sample({ fontSize: 12, textLen: 50 }), sample({ fontSize: 11.0545, textLen: 220 }),
      sample({ fontSize: 13.8182, lineHeight: 16.5818, textLen: 50 }), sample({ fontSize: 15, textLen: 220 }),
    ];
    const t = inferTypeScale(s);
    expect(t.map(x => x.px)).toEqual([11, 12, 13, 14, 15]);
    expect(t.find(x => x.px === 12)!.lineHeight).toBe(14.5);
    expect(t.find(x => x.px === 12)!.usage).toBeCloseTo(290 / 1320, 5);
  });

  it('rounds radii to 0.5px', () => {
    const s = [...Array(21).fill(5.52727), ...Array(12).fill(8), ...Array(9).fill(18.4242)]
      .map(r => sample({ borderRadius: r, width: 1000, height: 1000 }));
    // stripe.com's pill radius
    s.push(sample({ borderRadius: 429.7749938964844, width: 800, height: 60 }));
    expect(inferRadii(s).map(r => r.px)).toEqual([5.5, 8, 18.5, 430]);
  });

  it('derives an integer spacing base from authored (integer) px', () => {
    const vals = LINEAR_SPACING.flatMap(([v, n]) => Array(n).fill(v));
    const { base, scale } = inferSpacing([sample({ spacing: vals })]);
    expect(base).toBe(4);
    expect(scale).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 16, 20, 24, 32]);
  });

  it('spacing base is an integer even when nothing is authored in whole px', () => {
    const { base, scale } = inferSpacing([sample({ spacing: [5.52727, 5.52727, 11.0545, 16.5818] })]);
    expect(Number.isInteger(base)).toBe(true);
    expect(scale.every(Number.isInteger)).toBe(true);
  });
});
