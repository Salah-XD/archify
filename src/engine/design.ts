import type { ColorToken, DesignSystem, FontToken, ShadowToken, SizeToken, StyleSample, StyleSampleResult } from './types';
import {
  type RGBA, parseCssColor, toHex, toOklchString, oklabDistance, chroma, lightness, compositeOverWhite, relativeLuminance,
} from './color';

import { cleanStack, splitStack } from './fontStack';

const MERGE = 0.02;
/**
 * Near-black neutrals 0.03–0.04 apart in OKLab read as one swatch, but real
 * dark-mode elevation steps are just as close (VS Code #1e1e1e/#252526 0.030,
 * Material #202124/#292a2d 0.037). So distance alone can't decide: a dark
 * neutral neighbour folds into a heavier one only when it is noise by weight
 * (under NOISE_SHARE of it: a 3-char badge ink, linear.app's thin surface
 * ramp at ~22%). A sidebar or card surface carrying real area stays a token.
 * Matching (near(), site variables) always uses the plain MERGE distance.
 */
const MERGE_DARK = 0.04;
const NOISE_SHARE = 0.25;
const NEUTRAL = 0.02;
const DARK_L = 0.3;
const darkNeutralPair = (x: RGBA, y: RGBA) =>
  Math.max(lightness(x), lightness(y)) < DARK_L && chroma(x) < NEUTRAL && chroma(y) < NEUTRAL;
/** Accent/secondary/color-n must stand apart from the foreground and background by this much. */
const DISTINCT = 0.04;
/** Chromatic link text must carry this share of all text (near the viewport) to define the primary. */
const LINK_SHARE = 0.02;
const CHROMATIC = 0.06;
const MAX_COLORS = 12;
/** A text colour needs this share of the heaviest text colour's weight to be the foreground. */
const FG_SHARE = 0.15;
/** Taller clickable boxes are cards/tiles, not buttons: their paint is not a CTA colour. */
const BUTTON_MAX_H = 96;
/** Glyph-area size factor cap: (48px / 16px)^2. */
const VIS_MAX = 9;
/** An on-screen ink needs at least this share of the best ink's contrast with the background. */
const ON_SCREEN_CONTRAST = 0.5;
/**
 * A CTA: a button-sized clickable box near what the user is looking at.
 * Buttons screens further down are often demo UI (tailwindcss.com's pink
 * "Check availability"), not the site's own brand.
 */
const isButton = (s: StyleSample) => s.interactive && s.height <= BUTTON_MAX_H && s.nearViewport !== false;
/** Site variables whose names declare a brand colour. */
const BRAND_VAR = /(^|-)(brand|primary|accent)(-|$)/i;

type Channel = 'bg' | 'text' | 'border';
interface Entry { rgba: RGBA; comp: RGBA; w: number; interactive: boolean; link: boolean; near?: boolean;
  /** Text only: glyph area, textLen × (fontSize/16)². Defaults to w. */
  vis?: number;
}
interface Cluster {
  rgba: RGBA; comp: RGBA; w: number; iw: number; lw: number; hasInteractive: boolean; hasLink: boolean;
  /** Weight within two viewports of what the visitor is looking at. */
  nw: number;
  /** Summed Entry.vis. */
  vw: number;
  channel: Channel; usage: number;
}

function parse(s: string | null): RGBA | null {
  if (!s) return null;
  const c = parseCssColor(s);
  return c && c.a > 0 ? c : null;
}

function cluster(entries: Entry[], channel: Channel): Cluster[] {
  entries = entries.filter(e => e.w > 0);
  const total = entries.reduce((n, e) => n + e.w, 0);
  const sorted = [...entries].sort((a, b) => b.w - a.w);
  const out: Cluster[] = [];
  // Each cluster is named after its heaviest member colour, not after the
  // single largest element that seeded it.
  const members = new Map<Cluster, Map<string, { rgba: RGBA; comp: RGBA; w: number }>>();
  for (const e of sorted) {
    let cl = out.find(c => oklabDistance(c.comp, e.comp) <= MERGE);
    if (!cl) {
      cl = { rgba: e.rgba, comp: e.comp, w: 0, iw: 0, lw: 0, nw: 0, vw: 0, hasInteractive: false, hasLink: false, channel, usage: 0 };
      out.push(cl);
      members.set(cl, new Map());
    }
    cl.w += e.w;
    if (e.near !== false) cl.nw += e.w;
    cl.vw += e.vis ?? e.w;
    if (e.interactive) { cl.iw += e.w; cl.hasInteractive = true; }
    if (e.link) { cl.lw += e.w; cl.hasLink = true; }
    const ms = members.get(cl)!;
    const key = `${toHex(e.rgba)}/${e.rgba.a.toFixed(3)}`;
    const m = ms.get(key) ?? { rgba: e.rgba, comp: e.comp, w: 0 };
    m.w += e.w;
    ms.set(key, m);
  }
  // Fold dark-neutral noise into a much heavier dark neighbour (lightest first).
  for (const c of [...out].sort((a, b) => a.w - b.w)) {
    const host = out
      .filter(h => h !== c && h.w > 0 && c.w < NOISE_SHARE * h.w
        && darkNeutralPair(h.comp, c.comp) && oklabDistance(h.comp, c.comp) <= MERGE_DARK)
      .reduce<Cluster | undefined>((m, h) => (!m || h.w > m.w ? h : m), undefined);
    if (!host) continue;
    host.w += c.w; host.iw += c.iw; host.lw += c.lw; host.nw += c.nw; host.vw += c.vw;
    host.hasInteractive ||= c.hasInteractive; host.hasLink ||= c.hasLink;
    const hm = members.get(host)!;
    for (const [k, m] of members.get(c)!) {
      const t = hm.get(k);
      if (t) t.w += m.w; else hm.set(k, { ...m });
    }
    out.splice(out.indexOf(c), 1);
  }
  for (const cl of out) {
    cl.usage = total > 0 ? cl.w / total : 0;
    const top = [...members.get(cl)!.values()].reduce((a, b) => (b.w > a.w ? b : a));
    cl.rgba = top.rgba;
    cl.comp = top.comp;
  }
  return out;
}

function over(c: RGBA, base: RGBA): RGBA {
  const a = c.a;
  return {
    r: Math.round(c.r * a + base.r * (1 - a)),
    g: Math.round(c.g * a + base.g * (1 - a)),
    b: Math.round(c.b * a + base.b * (1 - a)),
    a: 1,
  };
}

/**
 * A site variable's colour. Besides CSS colours, accepts bare channel triplets:
 * Tailwind's rgb(var(--x) / <alpha-value>) pattern (`13 102 99`) and classic
 * shadcn HSL (`222.2 47.4% 11.2%`).
 */
const NOT_COLOR_VAR = /space|spacing|size|gap|offset|width|height|radius|shadow|blur|duration|delay|index|leading|tracking|font|weight|scale|opacity|ratio|columns|rows/i;
function parseVar(name: string, v: string): RGBA | null {
  const t = v.trim();
  const m = NOT_COLOR_VAR.test(name) ? null : /^(-?[\d.]+(?:deg)?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(\s*\/\s*[\d.]+%?)?$/.exec(t);
  const c = m ? parseCssColor(m[2].endsWith('%') ? `hsl(${t})` : `rgb(${t})`) : parseCssColor(t);
  return c && c.a > 0 ? c : null;
}

const near = (a: RGBA, b: RGBA) => oklabDistance(a, b) <= MERGE;
const isChromatic = (c: RGBA) => chroma(c) >= CHROMATIC;

export function inferColors(r: StyleSampleResult): { colors: ColorToken[]; mode: 'light' | 'dark'; fromSiteVars: number } {
  const parsed = r.samples.map(s => ({ s, link: s.tag === 'a', bg: parse(s.backgroundColor), fg: parse(s.color), bd: parse(s.borderColor) }));
  const bgE: Entry[] = [];
  for (const p of parsed) {
    if (p.bg) bgE.push({ rgba: p.bg, comp: compositeOverWhite(p.bg), w: p.s.area, interactive: isButton(p.s), link: p.link });
  }
  // Grouped over white first, only to find the page background.
  const bgs0 = cluster(bgE, 'bg');

  const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };
  const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };

  type Pick = { rgba: RGBA; usage: number };
  const roles: { role: string; rgba: RGBA; usage: number }[] = [];
  const add = (role: string, p: Pick) => { roles.push({ role, rgba: p.rgba, usage: p.usage }); };
  const heaviest = (cs: Cluster[]) => cs.reduce<Cluster | undefined>((m, c) => (!m || c.w > m.w ? c : m), undefined);
  const byUsage = (cs: Cluster[]) => [...cs].sort((a, b) => b.usage - a.usage || b.w - a.w);

  // background
  const bgC = heaviest(bgs0);
  const background: Pick = bgC ? { rgba: bgC.comp, usage: bgC.usage } : { rgba: WHITE, usage: 0 };
  const bgComp = bgC ? bgC.comp : WHITE;
  // Every other color is resolved against the page background so translucency
  // is not lost, and surfaces are regrouped as they show on it: over white, a
  // 10% white tint is white, so framer.com's nav pills joined its white CTAs
  // and, being heavier, renamed them #1a1a1a on its black page.
  const bgs = cluster(bgE.map(e => ({ ...e, comp: over(e.rgba, bgComp) })), 'bg');
  for (const c of bgs) c.comp = over(c.rgba, bgComp);
  const textE: Entry[] = [], borderE: Entry[] = [];
  for (const p of parsed) {
    const s = p.s;
    if (p.fg) textE.push({ rgba: p.fg, comp: over(p.fg, bgComp), w: s.textLen, interactive: s.interactive, link: p.link && s.nearViewport !== false, near: s.nearViewport, vis: s.nearViewport === false ? 0 : s.textLen * Math.min((s.fontSize / 16) ** 2, VIS_MAX) });
    if (p.bd) borderE.push({ rgba: p.bd, comp: over(p.bd, bgComp), w: 2 * (s.width + s.height), interactive: s.interactive, link: p.link });
  }
  const texts = cluster(textE, 'text');
  const textTotal = texts.reduce((n, c) => n + c.w, 0);
  const borders = cluster(borderE, 'border');
  const bgL = lightness(bgComp);
  const mode: 'light' | 'dark' = bgL < 0.5 ? 'dark' : 'light';
  add('background', background);

  // foreground: the strongest neutral ink that carries real weight. Body copy
  // is often a softer grey that outweighs the primary ink (headings, nav);
  // that grey is muted-foreground, not foreground.
  // An ink qualifies by characters or by the area its glyphs cover: a 32px
  // headline inks 4x what body copy does per character (duolingo.com: #4b4b4b
  // headline vs 14x the characters of #777 labels). An ink only found screens
  // further down doesn't outrank one the visitor sees for being darker
  // (slack.com: #000 below the fold vs #181818 copy).
  // Glyph area counts only on screen and is capped at a 48px size, so an
  // oversized footer wordmark can't price real headline ink out. (Every ink
  // sets that bar, brand colours too: with only neutrals setting it, a page
  // whose body ink is chromatic, like stripe.com's navy, would let 18
  // characters of white button text qualify.)
  // An on-screen ink must also read against the page: white hero text on a
  // light page is on screen, but it is not the page's foreground.
  const textTop = heaviest(texts);
  const visTop = texts.reduce((m, c) => Math.max(m, c.vw), 0);
  const substantial = texts.filter(c => textTop && (c.w >= FG_SHARE * textTop.w || c.vw >= FG_SHARE * visTop) && !isChromatic(c.comp));
  const contrast = (c: Cluster) => Math.abs(lightness(c.comp) - bgL);
  const maxContrast = substantial.reduce((m, c) => Math.max(m, contrast(c)), 0);
  const onScreen = substantial.filter(c => c.nw > 0 && contrast(c) >= ON_SCREEN_CONTRAST * maxContrast);
  const inks = onScreen.length ? onScreen : substantial;
  const fgC = inks.reduce<Cluster | undefined>(
    (m, c) => (!m || Math.abs(lightness(c.comp) - bgL) > Math.abs(lightness(m.comp) - bgL) ? c : m), undefined,
  ) ?? textTop;
  const foreground: Pick = fgC ? { rgba: fgC.comp, usage: fgC.usage } : { rgba: mode === 'dark' ? WHITE : BLACK, usage: 0 };
  add('foreground', foreground);
  const fgContrast = Math.abs(lightness(fgC ? fgC.comp : foreground.rgba) - bgL);

  // primary
  const all = [...bgs, ...texts, ...borders];
  let primaryC: Cluster | undefined;
  const best = (cs: Cluster[], key: (c: Cluster) => number) =>
    cs.reduce<Cluster | undefined>((m, c) => (!m || key(c) > key(m) ? c : m), undefined);
  // Chromatic colours on the page that the site's own variables call brand/primary/accent.
  const brandVars = Object.entries(r.customProps)
    .filter(([name]) => BRAND_VAR.test(name.replace(/^--/, '')))
    .map(([name, v]) => parseVar(name, v))
    .filter((c): c is RGBA => !!c)
    .map(c => over(c, bgComp))
    .filter(isChromatic);
  // Neutral buttons (a monochrome site's CTA): the most contrasting one.
  const neutralButton = bgs
    .filter(c => c.hasInteractive && !isChromatic(c.comp) && !near(c.comp, bgComp))
    .reduce<Cluster | undefined>((m, c) => (!m || Math.abs(lightness(c.comp) - bgL) > Math.abs(lightness(m.comp) - bgL) ? c : m), undefined);
  primaryC = best(bgs.filter(c => c.hasInteractive && isChromatic(c.comp)), c => c.iw)
    ?? best(texts.filter(c => c.hasLink && isChromatic(c.comp) && c.lw >= LINK_SHARE * textTotal), c => c.lw)
    ?? best(all.filter(c => isChromatic(c.comp) && brandVars.some(v => near(v, c.comp))), c => c.usage)
    ?? neutralButton
    ?? best(all.filter(c => isChromatic(c.comp)), c => c.usage);
  let primary: Pick;
  if (primaryC) {
    primary = { rgba: primaryC.comp, usage: primaryC.usage };
  } else {
    const cands = [...bgs.filter(c => c.hasInteractive), ...texts.filter(c => c.hasInteractive)]
      .filter(c => !near(c.comp, bgComp));
    const pick = cands.reduce<Cluster | undefined>((m, c) => {
      if (!m) return c;
      return (mode === 'dark' ? lightness(c.comp) > lightness(m.comp) : lightness(c.comp) < lightness(m.comp)) ? c : m;
    }, undefined);
    primary = pick ? { rgba: pick.comp, usage: pick.usage } : { ...foreground };
  }
  add('primary', primary);
  const primaryComp = primary.rgba;

  // primary-foreground
  const onPrimary: Entry[] = [];
  for (const s of r.samples) {
    const bg = parse(s.backgroundColor), fg = parse(s.color);
    if (bg && fg && near(over(bg, bgComp), primaryComp)) {
      onPrimary.push({ rgba: fg, comp: over(fg, primaryComp), w: s.textLen, interactive: false, link: false });
    }
  }
  const pf = heaviest(cluster(onPrimary, 'text'));
  if (pf) add('primary-foreground', { rgba: pf.comp, usage: texts.find(t => near(t.rgba, pf.rgba))?.usage ?? 0 });
  else {
    // No text measured on it (labels often sit in a child span): the higher WCAG contrast.
    const y = relativeLuminance(primaryComp);
    add('primary-foreground', { rgba: 1.05 / (y + 0.05) >= (y + 0.05) / 0.05 ? WHITE : BLACK, usage: 0 });
  }

  const taken = () => roles.map(x => x.rgba);
  const free = (c: Cluster) => !taken().some(t => near(t, c.comp));

  // muted
  const mutedC = heaviest(bgs.filter(c => free(c) && Math.abs(lightness(c.comp) - bgL) <= 0.08));
  if (mutedC) add('muted', { rgba: mutedC.comp, usage: mutedC.usage });

  // muted-foreground
  const mfC = heaviest(texts.filter(c => free(c) && !isChromatic(c.comp) && Math.abs(lightness(c.comp) - bgL) < fgContrast));
  if (mfC) add('muted-foreground', { rgba: mfC.comp, usage: mfC.usage });

  // border
  // May share a grey with muted (shadcn dark themes often do); an invisible border may not.
  const bdC = heaviest(borders.filter(c => !near(c.comp, bgComp)));
  // Within merge distance of a role already assigned it is the same token: reuse its exact value.
  if (bdC) add('border', { rgba: taken().find(t => near(t, bdC.comp)) ?? bdC.comp, usage: bdC.usage });

  // accent, secondary, color-n
  const ranked = byUsage(all);
  // Extra colours must read as different swatches from the page's ink and canvas.
  const distinct = (c: Cluster) =>
    oklabDistance(c.comp, foreground.rgba) > DISTINCT && oklabDistance(c.comp, bgComp) > DISTINCT;
  const nextChromatic = () =>
    ranked.find(c => isChromatic(c.comp) && distinct(c) && !taken().some(t => near(t, c.comp)));
  for (const role of ['accent', 'secondary']) {
    const c = nextChromatic();
    if (c) add(role, { rgba: c.comp, usage: c.usage });
  }
  let n = 1;
  for (const c of ranked) {
    if (roles.length >= MAX_COLORS) break;
    if (taken().some(t => near(t, c.comp)) || !distinct(c)) continue;
    add(`color-${n++}`, { rgba: c.comp, usage: c.usage });
  }

  // site variables
  const vars = Object.entries(r.customProps)
    .map(([name, v]) => ({ name, c: parseVar(name, v) }))
    .filter((x): x is { name: string; c: RGBA } => !!x.c);
  let fromSiteVars = 0;
  const colors: ColorToken[] = roles.slice(0, MAX_COLORS).map(x => {
    const tok: ColorToken = { role: x.role, value: toHex(x.rgba), oklch: toOklchString(x.rgba), usage: x.usage };
    const hit = vars
      .map(v => ({ ...v, d: oklabDistance(v.c, x.rgba) }))
      .filter(v => v.d <= MERGE)
      // nearest wins; on an exact tie, the variable named after the role (--primary, --color-primary)
      .map(v => ({ ...v, d: v.d + (new RegExp(`^--(color-)?${x.role}$`).test(v.name) ? 0 : 1e-9) }))
      .reduce<{ name: string; d: number } | undefined>((m, v) => (!m || v.d < m.d ? v : m), undefined);
    if (hit) { tok.siteVar = hit.name; fromSiteVars++; }
    return tok;
  });

  return { colors, mode, fromSiteVars };
}

// ---- fonts, scales, aggregate ----

const COVERAGE = 0.01;

function weighted<K>(items: { key: K; w: number }[]): { key: K; w: number }[] {
  const m = new Map<K, number>();
  for (const i of items) m.set(i.key, (m.get(i.key) ?? 0) + i.w);
  return [...m].map(([key, w]) => ({ key, w })).sort((a, b) => b.w - a.w);
}

export function inferFonts(s: StyleSample[]): FontToken[] {
  const total = s.reduce((n, x) => n + x.textLen, 0);
  if (total <= 0) return [];
  const best = new Map<FontToken['role'], { family: string; stack: string; w: number }>();
  const byStack = weighted(s.map(x => ({ key: x.fontFamily, w: x.textLen })));
  for (const { key: stack, w } of byStack) {
    if (w <= 0) continue;
    const cleaned = cleanStack(stack);
    const parts = splitStack(cleaned).map(p => p.replace(/^["']|["']$/g, ''));
    const family = parts[0];
    if (!family) continue;
    const role: FontToken['role'] =
      parts.some(p => p.toLowerCase() === 'monospace') || /mono|code|consolas|courier/i.test(family) ? 'mono'
        : parts.some(p => p.toLowerCase() === 'serif') ? 'serif' : 'sans';
    const cur = best.get(role);
    if (!cur || w > cur.w) best.set(role, { family, stack: cleaned, w });
  }
  return [...best].map(([role, f]) => ({ role, family: f.family, stack: f.stack, usage: f.w / total }))
    .sort((a, b) => b.usage - a.usage).slice(0, 3);
}

/**
 * Computed px are often fractional (rem/em scaling, zoomed mockups: 5.52727,
 * 11.9758); tokens are snapped to the nearest 0.5px so exports stay clean.
 */
const half = (v: number) => Math.round(v * 2) / 2;

export function inferTypeScale(s: StyleSample[]): SizeToken[] {
  s = s.map(x => ({ ...x, fontSize: half(x.fontSize), lineHeight: x.lineHeight == null ? null : half(x.lineHeight) }));
  const total = s.reduce((n, x) => n + x.textLen, 0);
  if (total <= 0) return [];
  const sizes = weighted(s.map(x => ({ key: x.fontSize, w: x.textLen })))
    .filter(x => x.w / total >= COVERAGE).slice(0, 8);
  if (!sizes.length) return [];
  const base = sizes[0].key;
  const lineHeight = (px: number) => {
    const lh = weighted(s.filter(x => x.fontSize === px && x.lineHeight != null).map(x => ({ key: x.lineHeight as number, w: x.textLen })));
    return lh.length ? lh[0].key : undefined;
  };
  const asc = sizes.sort((a, b) => a.key - b.key);
  const bi = asc.findIndex(x => x.key === base);
  const down = ['sm', 'xs'], up = ['lg', 'xl'];
  return asc.map((x, i) => {
    let name = 'base';
    if (i < bi) { const n = bi - i; name = n <= 2 ? down[n - 1] : `${n - 1}xs`; }
    else if (i > bi) { const n = i - bi; name = n <= 2 ? up[n - 1] : `${n - 1}xl`; }
    const tok: SizeToken = { name, px: x.key, usage: x.w / total };
    const lh = lineHeight(x.key);
    if (lh !== undefined) tok.lineHeight = lh;
    return tok;
  });
}

export function inferWeights(s: StyleSample[]): number[] {
  const total = s.reduce((n, x) => n + x.textLen, 0);
  if (total <= 0) return [];
  return weighted(s.map(x => ({ key: x.fontWeight, w: x.textLen })))
    .filter(x => x.w / total >= COVERAGE).slice(0, 5).map(x => x.key).sort((a, b) => a - b);
}

export function inferSpacing(s: StyleSample[]): { base: number; scale: number[] } {
  const raw = s.flatMap(x => x.spacing).filter(v => v > 0);
  if (!raw.length) return { base: 4, scale: [] };
  // The grid is read from authored whole-px values; fractional ones come from
  // rem/em scaling or zoomed mockups. If nothing is whole, round everything.
  const whole = raw.filter(v => Math.abs(v - Math.round(v)) < 0.01).map(Math.round);
  const vals = whole.length ? whole : raw.map(v => Math.max(1, Math.round(v)));
  const share = (d: number) => vals.filter(v => v % d === 0).length / vals.length;
  let base = 4;
  if (share(4) < 0.6) {
    // A value divisible by 8 is divisible by 4, so an 8 base can never win where 4 fails.
    const small = weighted(vals.filter(v => v <= 8).map(v => ({ key: v, w: 1 })))
      .sort((a, b) => b.w - a.w || a.key - b.key);
    base = Math.max(1, small.length ? small[0].key : 4);
  }
  const scale = [...new Set(vals.filter(v => v % base === 0).map(v => v / base))].sort((a, b) => a - b).slice(0, 12);
  return { base, scale };
}

export function inferRadii(s: StyleSample[]): SizeToken[] {
  const withRadius = s.map(x => ({ ...x, borderRadius: half(x.borderRadius) })).filter(x => x.borderRadius > 0);
  if (!withRadius.length) return [];
  const total = withRadius.length;
  const isFull = (x: StyleSample) => {
    const m = Math.min(x.width, x.height);
    return x.borderRadius >= 9999 || (m > 0 && x.borderRadius >= 0.5 * m);
  };
  const full = withRadius.filter(isFull);
  const rest = weighted(withRadius.filter(x => !isFull(x)).map(x => ({ key: x.borderRadius, w: 1 })))
    .slice(0, 3).sort((a, b) => a.key - b.key);
  const names = ['sm', 'md', 'lg'];
  const out: SizeToken[] = rest.map((x, i) => ({ name: names[i], px: x.key, usage: x.w / total }));
  if (full.length) out.push({ name: 'full', px: Math.max(...full.map(x => x.borderRadius)), usage: full.length / total });
  return out;
}

function splitLayers(shadow: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < shadow.length; i++) {
    const c = shadow[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) { out.push(shadow.slice(start, i).trim()); start = i + 1; }
  }
  out.push(shadow.slice(start).trim());
  return out.filter(Boolean);
}

function layerBlur(layer: string): number {
  const lengths = layer.replace(/[a-z-]+\([^)]*\)/gi, '').match(/-?\d*\.?\d+px|(?<![\w.])-?0(?![\w.])/g) ?? [];
  return lengths.length >= 3 ? parseFloat(lengths[2]) : 0;
}

// Drops fully transparent layers (Tailwind emits zero-ring placeholders); null when nothing visible remains.
function visibleShadow(shadow: string): { value: string; blur: number } | null {
  const layers = splitLayers(shadow).filter(l => {
    const m = l.match(/(?:rgba?|hsla?|color)\([^)]*\)|#[0-9a-f]{3,8}\b/i);
    const c = m ? parseCssColor(m[0]) : null;
    return !(c && c.a === 0);
  });
  if (!layers.length) return null;
  return { value: layers.join(', '), blur: Math.max(...layers.map(layerBlur)) };
}

export function inferShadows(s: StyleSample[]): ShadowToken[] {
  const shadowed: { value: string; blur: number }[] = [];
  for (const x of s) {
    if (!x.boxShadow || x.boxShadow === 'none') continue;
    const v = visibleShadow(x.boxShadow);
    if (v) shadowed.push(v);
  }
  if (!shadowed.length) return [];
  const blurOf = new Map(shadowed.map(x => [x.value, x.blur]));
  const top = weighted(shadowed.map(x => ({ key: x.value, w: 1 }))).slice(0, 3)
    .sort((a, b) => blurOf.get(a.key)! - blurOf.get(b.key)!);
  const names = ['sm', 'md', 'lg'];
  return top.map((x, i) => ({ name: names[i], value: x.key, usage: x.w / shadowed.length }));
}

export function inferDesignSystem(r: StyleSampleResult): DesignSystem {
  const { colors, mode, fromSiteVars } = inferColors(r);
  return {
    colors, mode,
    fonts: inferFonts(r.samples),
    typeScale: inferTypeScale(r.samples),
    weights: inferWeights(r.samples),
    spacing: inferSpacing(r.samples),
    radii: inferRadii(r.samples),
    shadows: inferShadows(r.samples),
    meta: { sampled: r.sampled, capped: r.capped, fromSiteVars },
  };
}
