// Serialises a DesignSystem into paste-ready snippets (Tailwind v4 / shadcn / Tailwind v3 / CSS).
import type { DesignSystem, ColorToken } from './types';
import { exportFamilies, type FontRole } from './fontStack';
import { parseCssColor, chroma, lightness, oklchHue, toOklchString } from './color';

export type DesignFormat = 'tailwind4' | 'shadcn' | 'tailwind3' | 'css';

export const SHADCN_VARS = ['background','foreground','card','card-foreground','popover','popover-foreground','primary','primary-foreground','secondary','secondary-foreground','muted','muted-foreground','accent','accent-foreground','destructive','border','input','ring','chart-1','chart-2','chart-3','chart-4','chart-5','sidebar','sidebar-foreground','sidebar-primary','sidebar-primary-foreground','sidebar-accent','sidebar-accent-foreground','sidebar-border','sidebar-ring'] as const;

export function pasteTarget(format: DesignFormat): string {
  switch (format) {
    case 'tailwind4':
    case 'shadcn': return 'globals.css';
    case 'tailwind3': return 'tailwind.config.js';
    default: return 'your stylesheet';
  }
}

/** Copy-confirmation guidance: v3 output is a whole config, so it must be merged, never pasted over one. */
export function pasteHint(format: DesignFormat): string {
  return `${format === 'tailwind3' ? 'merge into' : 'paste into'} ${pasteTarget(format)}`;
}

// ---------- sanitisers ----------

/** Text safe to embed inside a /* … *\/ comment. */
const commentSafe = (s: string) => String(s).replace(/\*\//g, '* /').replace(/\/\*/g, '/ *').replace(/[\r\n]+/g, ' ');
/** A CSS declaration value that cannot break out of its declaration/block/comment. */
const cssValue = (s: string) => String(s).replace(/[;{}\r\n]+/g, ' ').replace(/\/\*|\*\//g, '').replace(/\s+/g, ' ').trim();
/** A CSS custom-property name segment. */
const ident = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

const px = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}px`;
// `full` is always 9999px: a measured pill (e.g. 20px) would override Tailwind's rounded-full.
const radiusPx = (name: string, n: number) => (name === 'full' ? '9999px' : px(n));

const header = (ds: DesignSystem, host: string) =>
  `/* Design tokens inferred from ${commentSafe(host)} by Archify — sampled from ${ds.meta.sampled} elements, not the site's source. */`;

const hasType = (ds: DesignSystem) => ds.typeScale.length > 0;
const hasSpacing = (ds: DesignSystem) => ds.spacing.base > 0 && ds.spacing.scale.length > 0;

/** Valid custom-property declarations for the site's type scale. */
function typeDecls(ds: DesignSystem): string[] {
  const d: string[] = [];
  for (const t of ds.typeScale) {
    const n = ident(t.name);
    d.push(`--text-${n}: ${px(t.px)};`);
    if (t.lineHeight != null) d.push(`--text-${n}--line-height: ${px(t.lineHeight)};`);
  }
  return d;
}

const spacingDecls = (ds: DesignSystem): string[] => (hasSpacing(ds) ? [`--spacing: ${px(ds.spacing.base)};`] : []);

/** A fully commented-out block: remove the /* and *\/ markers and the contents are live code. */
function commented(heading: string, lines: string[], indent = ''): string {
  return [`${indent}/* ${heading}`, ...lines.map((l) => `${indent}${l}`), `${indent}*/`].join('\n');
}

const TYPE_HEADING = 'Site type scale — uncomment to adopt:';
const SPACING_HEADING = 'Site spacing — uncomment to adopt:';

/** Commented blocks for CSS-variable formats (placed inside the open block). */
function cssRhythm(ds: DesignSystem, indent: string): string[] {
  const out: string[] = [];
  if (hasType(ds)) out.push(commented(TYPE_HEADING, typeDecls(ds), indent));
  if (hasSpacing(ds)) out.push(commented(SPACING_HEADING, spacingDecls(ds), indent));
  return out;
}

// ---------- font stacks ----------

const fontStack = (f: { role: string; stack: string }) => exportFamilies(f.stack, f.role as FontRole);
const SIMPLE_FAMILY = /^[A-Za-z_-][\w-]*( [A-Za-z_-][\w-]*)*$/;
const normFamily = (f: string) => {
  const bare = f.replace(/^(["'])(.*)\1$/, '$2');
  return SIMPLE_FAMILY.test(bare) ? bare : `"${bare.replace(/"/g, '')}"`;
};

// ---------- tailwind4 / css ----------

function tokenDecls(ds: DesignSystem): string[] {
  const d: string[] = [];
  for (const c of ds.colors) d.push(`--color-${ident(c.role)}: ${cssValue(c.value)};`);
  for (const f of ds.fonts) d.push(`--font-${ident(f.role)}: ${cssValue(fontStack(f).join(', '))};`);
  for (const r of ds.radii) d.push(`--radius-${ident(r.name)}: ${radiusPx(r.name, r.px)};`);
  for (const s of ds.shadows) d.push(`--shadow-${ident(s.name)}: ${cssValue(s.value)};`);
  return d;
}

function block(selector: string, decls: string[], raw: string[] = []): string {
  return [`${selector} {`, ...decls.map((x) => `  ${x}`), ...raw.map((r) => r.replace(/^/gm, '  ')), '}'].join('\n');
}

// ---------- shadcn ----------

const DEFAULTS = {
  background: 'oklch(1 0 0)',
  foreground: 'oklch(0.145 0 0)',
  primary: 'oklch(0.205 0 0)',
  destructive: 'oklch(0.577 0.245 27.325)',
};

const withAlpha = (oklch: string, a: number) => oklch.replace(/\)\s*$/, ` / ${a})`);

function shadcnValues(ds: DesignSystem): { vars: Record<string, string>; radius: string } {
  const by = new Map<string, ColorToken>();
  for (const c of ds.colors) if (!by.has(c.role)) by.set(c.role, c);
  const ok = (c?: ColorToken) => (c ? (c.oklch?.startsWith('oklch(') ? c.oklch : (() => { const p = parseCssColor(c.value); return p ? toOklchString(p) : undefined; })()) : undefined);
  const get = (role: string) => ok(by.get(role));

  const background = get('background') ?? DEFAULTS.background;
  const foreground = get('foreground') ?? DEFAULTS.foreground;
  const primary = get('primary') ?? DEFAULTS.primary;
  let primaryFg = get('primary-foreground');
  if (!primaryFg) {
    const p = parseCssColor(by.get('primary')?.value ?? '');
    primaryFg = p && lightness(p) >= 0.65 ? 'oklch(0.205 0 0)' : 'oklch(0.985 0 0)';
  }
  const muted = get('muted') ?? background;
  const mutedFg = get('muted-foreground') ?? foreground;
  const border = get('border') ?? withAlpha(by.has('muted-foreground') ? mutedFg : foreground, 0.2);

  // destructive: an extracted red-ish color
  let destructive = DEFAULTS.destructive;
  let bestC = 0;
  for (const c of ds.colors) {
    const p = parseCssColor(c.value);
    if (!p) continue;
    const ch = chroma(p), h = oklchHue(p);
    if (ch >= 0.15 && h >= 15 && h <= 35 && ch > bestC) {
      const o = ok(c);
      if (o) { destructive = o; bestC = ch; }
    }
  }

  // charts: primary, other chromatic, then neutrals
  const chromatic: string[] = [];
  const neutral: string[] = [];
  for (const c of ds.colors) {
    const o = ok(c);
    if (!o || c.role === 'primary') continue;
    const p = parseCssColor(c.value);
    (p && chroma(p) >= 0.04 ? chromatic : neutral).push(o);
  }
  const chartPool = [...new Set([primary, ...chromatic, ...neutral])];
  const chart = (i: number) => chartPool[i % chartPool.length];

  const vars: Record<string, string> = {
    background, foreground,
    card: background, 'card-foreground': foreground,
    popover: background, 'popover-foreground': foreground,
    primary, 'primary-foreground': primaryFg,
    secondary: muted, 'secondary-foreground': foreground,
    muted, 'muted-foreground': mutedFg,
    accent: muted, 'accent-foreground': foreground,
    destructive, border, input: border, ring: primary,
    'chart-1': chart(0), 'chart-2': chart(1), 'chart-3': chart(2), 'chart-4': chart(3), 'chart-5': chart(4),
    sidebar: background, 'sidebar-foreground': foreground,
    'sidebar-primary': primary, 'sidebar-primary-foreground': primaryFg,
    'sidebar-accent': muted, 'sidebar-accent-foreground': foreground,
    'sidebar-border': border, 'sidebar-ring': primary,
  };

  const byName = (n: string) => ds.radii.find((r) => r.name === n && r.px < 9999);
  const r = byName('md') ?? byName('lg') ?? byName('sm');
  return { vars, radius: r ? px(r.px) : '0.5rem' };
}

function exportShadcn(ds: DesignSystem): string {
  const { vars, radius } = shadcnValues(ds);
  const decls = [`--radius: ${radius};`, ...SHADCN_VARS.map((n) => `--${n}: ${vars[n]};`)];
  const parts = [block(':root', decls)];
  if (ds.mode === 'dark') {
    parts.push('/* Dark theme captured — applied to both :root and .dark */', block('.dark', decls));
  }
  const lines = [...(hasType(ds) ? typeDecls(ds) : []), ...spacingDecls(ds)];
  if (lines.length) {
    const heading = hasType(ds) ? TYPE_HEADING : SPACING_HEADING;
    parts.push(commented(heading, ['@theme {', ...lines.map((l) => `  ${l}`), '}']));
  }
  return parts.join('\n\n');
}

// ---------- tailwind3 ----------

function exportTailwind3(ds: DesignSystem): string {
  const colors: Record<string, string> = {};
  for (const c of ds.colors) colors[ident(c.role)] = c.value;
  const fontFamily: Record<string, string[]> = {};
  for (const f of ds.fonts) fontFamily[ident(f.role)] = fontStack(f).map(normFamily);
  const borderRadius: Record<string, string> = {};
  for (const r of ds.radii) borderRadius[ident(r.name)] = radiusPx(r.name, r.px);
  const boxShadow: Record<string, string> = {};
  for (const s of ds.shadows) boxShadow[ident(s.name)] = cssValue(s.value);
  const obj = (o: Record<string, unknown>) =>
    JSON.stringify(o, null, 2).replace(/^/gm, '      ').trimStart();
  const extra: string[] = [];
  if (hasType(ds)) {
    const fs = ds.typeScale.map((t) => {
      const v = t.lineHeight != null ? `[${JSON.stringify(px(t.px))}, { lineHeight: ${JSON.stringify(px(t.lineHeight))} }]` : JSON.stringify(px(t.px));
      return `  ${JSON.stringify(ident(t.name))}: ${v},`;
    });
    extra.push(commented(TYPE_HEADING, ['fontSize: {', ...fs, '},'], '      '));
  }
  if (hasSpacing(ds)) {
    const sp = ds.spacing.scale.map((m) => `  ${JSON.stringify(String(m))}: ${JSON.stringify(px(m * ds.spacing.base))},`);
    extra.push(commented(SPACING_HEADING, ['spacing: {', ...sp, '},'], '      '));
  }
  return [
    '/* Merge theme.extend into your existing tailwind.config — keep your content and plugins. */',
    'module.exports = {',
    '  theme: {',
    '    extend: {',
    `      colors: ${obj(colors)},`,
    `      fontFamily: ${obj(fontFamily)},`,
    `      borderRadius: ${obj(borderRadius)},`,
    `      boxShadow: ${obj(boxShadow)},`,
    ...extra,
    '    },',
    '  },',
    '};',
  ].join('\n');
}

// ---------- entry ----------

export function exportDesign(ds: DesignSystem, format: DesignFormat, host: string): string {
  let body: string;
  switch (format) {
    case 'tailwind4': body = block('@theme', tokenDecls(ds), cssRhythm(ds, '')); break;
    case 'shadcn': body = exportShadcn(ds); break;
    case 'tailwind3': body = exportTailwind3(ds); break;
    default: body = block(':root', tokenDecls(ds), cssRhythm(ds, ''));
  }
  return `${header(ds, host)}\n${body}\n`;
}
