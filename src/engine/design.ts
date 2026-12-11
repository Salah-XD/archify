import type { ColorToken, StyleSampleResult } from './types';
import {
  type RGBA, parseCssColor, toHex, toOklchString, oklabDistance, chroma, lightness, compositeOverWhite,
} from './color';

const MERGE = 0.02;
const CHROMATIC = 0.06;
const MAX_COLORS = 12;

type Channel = 'bg' | 'text' | 'border';
interface Entry { rgba: RGBA; comp: RGBA; w: number; interactive: boolean; link: boolean; }
interface Cluster {
  rgba: RGBA; comp: RGBA; w: number; iw: number; lw: number; hasInteractive: boolean; hasLink: boolean;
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
  for (const e of sorted) {
    let cl = out.find(c => oklabDistance(c.comp, e.comp) <= MERGE);
    if (!cl) {
      cl = { rgba: e.rgba, comp: e.comp, w: 0, iw: 0, lw: 0, hasInteractive: false, hasLink: false, channel, usage: 0 };
      out.push(cl);
    }
    cl.w += e.w;
    if (e.interactive) { cl.iw += e.w; cl.hasInteractive = true; }
    if (e.link) { cl.lw += e.w; cl.hasLink = true; }
  }
  for (const cl of out) cl.usage = total > 0 ? cl.w / total : 0;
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

const near = (a: RGBA, b: RGBA) => oklabDistance(a, b) <= MERGE;
const isChromatic = (c: RGBA) => chroma(c) >= CHROMATIC;

export function inferColors(r: StyleSampleResult): { colors: ColorToken[]; mode: 'light' | 'dark'; fromSiteVars: number } {
  const parsed = r.samples.map(s => ({ s, link: s.tag === 'a', bg: parse(s.backgroundColor), fg: parse(s.color), bd: parse(s.borderColor) }));
  const bgE: Entry[] = [];
  for (const p of parsed) {
    if (p.bg) bgE.push({ rgba: p.bg, comp: compositeOverWhite(p.bg), w: p.s.area, interactive: p.s.interactive, link: p.link });
  }
  const bgs = cluster(bgE, 'bg');

  const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };
  const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };

  type Pick = { rgba: RGBA; usage: number };
  const roles: { role: string; rgba: RGBA; usage: number }[] = [];
  const add = (role: string, p: Pick) => { roles.push({ role, rgba: p.rgba, usage: p.usage }); };
  const heaviest = (cs: Cluster[]) => cs.reduce<Cluster | undefined>((m, c) => (!m || c.w > m.w ? c : m), undefined);
  const byUsage = (cs: Cluster[]) => [...cs].sort((a, b) => b.usage - a.usage || b.w - a.w);

  // background
  const bgC = heaviest(bgs);
  const background: Pick = bgC ? { rgba: bgC.comp, usage: bgC.usage } : { rgba: WHITE, usage: 0 };
  const bgComp = bgC ? bgC.comp : WHITE;
  // Every other color is resolved against the page background so translucency is not lost.
  for (const c of bgs) c.comp = over(c.rgba, bgComp);
  const textE: Entry[] = [], borderE: Entry[] = [];
  for (const p of parsed) {
    const s = p.s;
    if (p.fg) textE.push({ rgba: p.fg, comp: over(p.fg, bgComp), w: s.textLen, interactive: s.interactive, link: p.link });
    if (p.bd) borderE.push({ rgba: p.bd, comp: over(p.bd, bgComp), w: 2 * (s.width + s.height), interactive: s.interactive, link: p.link });
  }
  const texts = cluster(textE, 'text');
  const borders = cluster(borderE, 'border');
  const bgL = lightness(bgComp);
  const mode: 'light' | 'dark' = bgL < 0.5 ? 'dark' : 'light';
  add('background', background);

  // foreground
  const fgC = heaviest(texts);
  const foreground: Pick = fgC ? { rgba: fgC.comp, usage: fgC.usage } : { rgba: mode === 'dark' ? WHITE : BLACK, usage: 0 };
  add('foreground', foreground);
  const fgContrast = Math.abs(lightness(fgC ? fgC.comp : foreground.rgba) - bgL);

  // primary
  const all = [...bgs, ...texts, ...borders];
  let primaryC: Cluster | undefined;
  const best = (cs: Cluster[], key: (c: Cluster) => number) =>
    cs.reduce<Cluster | undefined>((m, c) => (!m || key(c) > key(m) ? c : m), undefined);
  primaryC = best(bgs.filter(c => c.hasInteractive && isChromatic(c.comp)), c => c.iw)
    ?? best(texts.filter(c => c.hasLink && isChromatic(c.comp)), c => c.lw)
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
  if (pf) add('primary-foreground', { rgba: pf.rgba, usage: texts.find(t => near(t.rgba, pf.rgba))?.usage ?? 0 });
  else {
    const pl = lightness(primaryComp);
    add('primary-foreground', { rgba: Math.abs(1 - pl) >= Math.abs(pl) ? WHITE : BLACK, usage: 0 });
  }

  const taken = () => roles.map(x => x.rgba);
  const free = (c: Cluster) => !taken().some(t => near(t, c.comp));

  // muted
  const mutedC = heaviest(bgs.filter(c => free(c) && Math.abs(lightness(c.comp) - bgL) <= 0.08));
  if (mutedC) add('muted', { rgba: mutedC.comp, usage: mutedC.usage });

  // muted-foreground
  const mfC = heaviest(texts.filter(c => free(c) && Math.abs(lightness(c.comp) - bgL) < fgContrast));
  if (mfC) add('muted-foreground', { rgba: mfC.comp, usage: mfC.usage });

  // border
  const bdC = heaviest(borders.filter(free));
  if (bdC) add('border', { rgba: bdC.comp, usage: bdC.usage });

  // accent, secondary, color-n
  const ranked = byUsage(all);
  const nextChromatic = () =>
    ranked.find(c => isChromatic(c.comp) && !taken().some(t => near(t, c.comp)));
  for (const role of ['accent', 'secondary']) {
    const c = nextChromatic();
    if (c) add(role, { rgba: c.comp, usage: c.usage });
  }
  let n = 1;
  for (const c of ranked) {
    if (roles.length >= MAX_COLORS) break;
    if (taken().some(t => near(t, c.comp))) continue;
    add(`color-${n++}`, { rgba: c.comp, usage: c.usage });
  }

  // site variables
  const vars = Object.entries(r.customProps)
    .map(([name, v]) => ({ name, c: parseCssColor(v) }))
    .filter((x): x is { name: string; c: RGBA } => !!x.c && x.c.a > 0);
  let fromSiteVars = 0;
  const colors: ColorToken[] = roles.slice(0, MAX_COLORS).map(x => {
    const tok: ColorToken = { role: x.role, value: toHex(x.rgba), oklch: toOklchString(x.rgba), usage: x.usage };
    const hit = vars.find(v => oklabDistance(v.c, x.rgba) <= MERGE);
    if (hit) { tok.siteVar = hit.name; fromSiteVars++; }
    return tok;
  });

  return { colors, mode, fromSiteVars };
}
