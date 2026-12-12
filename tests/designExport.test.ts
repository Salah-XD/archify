import { describe, it, expect } from 'vitest';
import { exportDesign, pasteTarget, pasteHint, SHADCN_VARS, type DesignFormat } from '../src/engine/designExport';
import { inferDesignSystem } from '../src/engine/design';
import type { DesignSystem } from '../src/engine/types';

const fixture = (mode: 'light' | 'dark' = 'light'): DesignSystem => ({
  colors: [
    { role: 'background', value: '#ffffff', oklch: 'oklch(1 0 0)', usage: 100 },
    { role: 'foreground', value: '#0a2540', oklch: 'oklch(0.255 0.062 255.4)', usage: 90 },
    { role: 'primary', value: '#635bff', oklch: 'oklch(0.567 0.233 276.9)', usage: 40, siteVar: '--brand' },
    { role: 'primary-foreground', value: '#ffffff', oklch: 'oklch(1 0 0)', usage: 30 },
    { role: 'muted', value: '#f6f9fc', oklch: 'oklch(0.98 0.005 248)', usage: 20 },
    { role: 'muted-foreground', value: '#425466', oklch: 'oklch(0.44 0.035 250)', usage: 20 },
    { role: 'border', value: '#e3e8ee', oklch: 'oklch(0.93 0.01 250)', usage: 15 },
    { role: 'color-1', value: '#ff5630', oklch: 'oklch(0.67 0.2 33)', usage: 5 },
  ],
  fonts: [{ role: 'sans', family: 'Inter', stack: '"Inter", sans-serif', usage: 90 }],
  typeScale: [
    { name: 'sm', px: 14, usage: 10, lineHeight: 20 },
    { name: 'base', px: 16, usage: 50, lineHeight: 24 },
    { name: 'lg', px: 20, usage: 5 },
  ],
  weights: [400, 600],
  spacing: { base: 4, scale: [1, 2, 4] },
  radii: [{ name: 'md', px: 8, usage: 10 }, { name: 'full', px: 9999, usage: 3 }],
  shadows: [{ name: 'md', value: '0 4px 6px rgba(0, 0, 0, 0.1)', usage: 4 }],
  mode,
  meta: { sampled: 3812, capped: false, fromSiteVars: 1 },
});

const FORMATS: DesignFormat[] = ['tailwind4', 'shadcn', 'tailwind3', 'css'];
const HEADER = "/* Design tokens inferred from stripe.com by Archify — sampled from 3812 elements, not the site's source. */";

/** Remove /* ... *\/ comments. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const varOf = (out: string, name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(out)?.[1];

describe('exportDesign', () => {
  it('every format starts with the honesty header', () => {
    for (const f of FORMATS) expect(exportDesign(fixture(), f, 'stripe.com').split('\n')[0]).toBe(HEADER);
  });

  it('no comment can be terminated early by hostile text', () => {
    for (const f of FORMATS) {
      const out = exportDesign(fixture(), f, 'evil*/.com');
      expect(stripComments(out)).not.toContain('evil');
    }
  });

  it('tailwind4 emits active look tokens', () => {
    const out = exportDesign(fixture(), 'tailwind4', 'stripe.com');
    expect(out).toContain('@theme {');
    expect(out).toContain('--color-primary: #635bff;');
    expect(out).toContain('--font-sans: "Inter", sans-serif;');
    expect(out).toContain('--radius-md: 8px;');
    expect(out).toContain('--radius-full: 9999px;');
    expect(out).toContain('--shadow-md: 0 4px 6px rgba(0, 0, 0, 0.1);');
    expect(stripComments(out)).not.toMatch(/--spacing|--text-/);
    expect(out).toMatch(/\/\*[\s\S]*line-height[\s\S]*\*\//);
  });

  it('shadcn defines every variable', () => {
    const out = exportDesign(fixture(), 'shadcn', 'stripe.com');
    for (const n of SHADCN_VARS) expect(out).toContain(`--${n}: oklch(`);
    expect(varOf(out, 'secondary')).toBe(varOf(out, 'muted'));
    expect(varOf(out, 'accent')).toBe(varOf(out, 'muted'));
    expect(varOf(out, 'card')).toBe(varOf(out, 'background'));
    expect(varOf(out, 'ring')).toBe(varOf(out, 'primary'));
    expect(varOf(out, 'input')).toBe(varOf(out, 'border'));
    expect(varOf(out, 'destructive')).toBe('oklch(0.67 0.2 33)');
    expect(out).toContain('--radius: 8px;');
    expect(out).not.toContain('.dark');
  });

  it('shadcn destructive falls back when no red-ish color exists', () => {
    const ds = fixture();
    ds.colors = ds.colors.filter((c) => c.role !== 'color-1');
    expect(varOf(exportDesign(ds, 'shadcn', 'x.com'), 'destructive')).toBe('oklch(0.577 0.245 27.325)');
  });

  it('shadcn radius never uses full and falls back to 0.5rem', () => {
    const ds = fixture();
    ds.radii = [{ name: 'full', px: 9999, usage: 1 }];
    expect(exportDesign(ds, 'shadcn', 'x.com')).toContain('--radius: 0.5rem;');
  });

  it('shadcn dark capture writes :root and .dark', () => {
    const out = exportDesign(fixture('dark'), 'shadcn', 'stripe.com');
    expect(out).toContain(':root {');
    expect(out).toContain('.dark {');
    expect(out).toContain('/* Dark theme captured — applied to both :root and .dark */');
  });

  it('tailwind3 is valid JS', () => {
    const out = exportDesign(fixture(), 'tailwind3', 'stripe.com');
    const m = { exports: {} as any };
    new Function('module', out)(m);
    const e = m.exports.theme.extend;
    expect(e.colors.primary).toBe('#635bff');
    expect(e.fontFamily.sans).toEqual(['Inter', 'sans-serif']);
    expect(e.borderRadius.md).toBe('8px');
    expect(e.borderRadius.full).toBe('9999px');
    expect(e.boxShadow.md).toBe('0 4px 6px rgba(0, 0, 0, 0.1)');
  });

  it('css output is well-formed', () => {
    const out = exportDesign(fixture(), 'css', 'stripe.com');
    const body = stripComments(out);
    expect(body.split('{').length).toBe(body.split('}').length);
    const lines = body.split('\n').filter((l) => l.trim());
    expect(lines[0]).toBe(':root {');
    for (const l of lines.slice(1, -1)) expect(l).toMatch(/^\s*--[a-z0-9-]+:\s*[^;]+;$/);
  });

  it('exports stay valid for an empty design', () => {
    const ds = inferDesignSystem({ samples: [], customProps: {}, sampled: 0, capped: false, ms: 0 });
    for (const f of FORMATS) expect(exportDesign(ds, f, 'empty.com').length).toBeGreaterThan(0);
    const m = { exports: {} as any };
    new Function('module', exportDesign(ds, 'tailwind3', 'empty.com'))(m);
    expect(m.exports.theme.extend).toBeTruthy();
    const css = stripComments(exportDesign(ds, 'css', 'empty.com'));
    expect(css.split('{').length).toBe(css.split('}').length);
    const shadcn = exportDesign(ds, 'shadcn', 'empty.com');
    for (const n of SHADCN_VARS) expect(shadcn).toContain(`--${n}: oklch(`);
  });
});

/** Remove only the comment markers of the "uncomment to adopt" blocks. */
const uncomment = (s: string) =>
  s.replace(/\/\*\s*Site (?:type scale|spacing) — uncomment to adopt:[^\n]*\n/g, '').replace(/^\s*\*\/\s*$/gm, '');

describe('uncomment-to-adopt rhythm blocks', () => {
  const wellFormed = (css: string, open: string) => {
    const body = stripComments(css);
    expect(body.split('{').length).toBe(body.split('}').length);
    const lines = body.split('\n').filter((l) => l.trim());
    expect(lines[0]).toBe(open);
    for (const l of lines.slice(1, -1)) expect(l).toMatch(/^\s*--[a-z0-9-]+:\s*[^;]+;$/);
  };

  it('tailwind4 block works once uncommented', () => {
    const out = exportDesign(fixture(), 'tailwind4', 'stripe.com');
    expect(out).toContain('/* Site type scale — uncomment to adopt:');
    const un = uncomment(out);
    expect(un).toContain('--text-base: 16px;');
    expect(un).toContain('--text-base--line-height: 24px;');
    expect(un).toContain('--spacing: 4px;');
    wellFormed(un, '@theme {');
  });

  it('css block works once uncommented', () => {
    const out = exportDesign(fixture(), 'css', 'stripe.com');
    const un = uncomment(out);
    expect(un).toContain('--text-base:');
    wellFormed(un, ':root {');
  });

  it('shadcn block is a commented @theme', () => {
    const out = exportDesign(fixture(), 'shadcn', 'stripe.com');
    expect(stripComments(out)).not.toMatch(/@theme|--text-|--spacing/);
    const un = uncomment(out);
    expect(un).toMatch(/@theme \{[\s\S]*--text-base: 16px;[\s\S]*--spacing: 4px;[\s\S]*\}/);
  });

  it('tailwind3 block works once uncommented', () => {
    const out = exportDesign(fixture(), 'tailwind3', 'stripe.com');
    const m = { exports: {} as any };
    new Function('module', uncomment(out))(m);
    expect(m.exports.theme.extend.fontSize.base).toEqual(['16px', { lineHeight: '24px' }]);
    expect(m.exports.theme.extend.spacing['2']).toBe('8px');
  });

  it('empty design emits no adopt block', () => {
    const ds = inferDesignSystem({ samples: [], customProps: {}, sampled: 0, capped: false, ms: 0 });
    for (const f of FORMATS) expect(exportDesign(ds, f, 'empty.com')).not.toContain('uncomment to adopt');
  });
});

describe('pasteTarget', () => {
  it('maps formats to files', () => {
    expect(pasteTarget('tailwind4')).toBe('globals.css');
    expect(pasteTarget('shadcn')).toBe('globals.css');
    expect(pasteTarget('tailwind3')).toBe('tailwind.config.js');
    expect(pasteTarget('css')).toBe('your stylesheet');
  });
});

describe('font stacks', () => {
  const withFont = (stack: string, role: 'sans' | 'serif' | 'mono' = 'sans') => {
    const ds = fixture();
    ds.fonts = [{ role, family: 'X', stack, usage: 90 }];
    return ds;
  };
  const stackOf = (out: string, f: DesignFormat) => {
    if (f === 'tailwind3') return /"sans":\s*\[([^\]]*)\]/.exec(out)?.[1].replace(/\s+/g, ' ').trim();
    return varOf(out, 'font-sans');
  };
  it('maps next/font hashed families and always ends in the generic', () => {
    const ds = withFont("'__Inter_aaf875', '__Inter_Fallback_aaf875'");
    for (const f of FORMATS.filter((x) => x !== 'shadcn')) {
      const out = exportDesign(ds, f, 'x.com');
      expect(out, f).not.toContain('__');
      const st = stackOf(out, f)!;
      expect(st, f).toContain('Inter');
      expect(st.replace(/"/g, '').trim().endsWith('sans-serif'), f).toBe(true);
    }
  });
  it('uses the role generic for serif and mono', () => {
    const ser = exportDesign(withFont('Lora', 'serif'), 'css', 'x.com');
    expect(varOf(ser, 'font-serif')).toBe('Lora, serif');
    expect(varOf(exportDesign(withFont('Fira Code', 'mono'), 'css', 'x.com'), 'font-mono')).toBe('Fira Code, monospace');
  });
  it('does not double-append when a generic exists', () => {
    for (const f of FORMATS.filter((x) => x !== 'shadcn')) {
      const out = exportDesign(withFont('"Inter", system-ui, sans-serif'), f, 'x.com');
      expect((out.match(/sans-serif/g) ?? []).length, f).toBe(1);
    }
  });
});

describe('radius full', () => {
  it('is always 9999px regardless of the measured value', () => {
    const ds = fixture();
    ds.radii = [{ name: 'md', px: 8, usage: 10 }, { name: 'full', px: 20, usage: 3 }];
    for (const f of FORMATS.filter((x) => x !== 'shadcn')) {
      const out = exportDesign(ds, f, 'x.com');
      expect(out, f).toMatch(/(--radius-full:|"full":)\s*"?9999px/);
      expect(out, f).not.toMatch(/full[^\n]*\b20px/);
    }
  });
});

describe('tailwind3 merge guidance', () => {
  it('the copy hint says merge for v3 and paste otherwise', () => {
    expect(pasteHint('tailwind3')).toBe('merge into tailwind.config.js');
    expect(pasteHint('shadcn')).toBe('paste into globals.css');
  });
  it('tells the user to merge, right after the header', () => {
    const lines = exportDesign(fixture(), 'tailwind3', 'x.com').split('\n');
    expect(lines[1]).toBe('/* Merge theme.extend into your existing tailwind.config — keep your content and plugins. */');
  });
});
