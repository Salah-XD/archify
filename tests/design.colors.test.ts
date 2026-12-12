import { describe, it, expect } from 'vitest';
import { inferColors } from '../src/engine/design';
import { parseCssColor, oklabDistance } from '../src/engine/color';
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
  it('composites translucent colors over the background instead of emitting them opaque', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6, color: '#111111', textLen: 5000 }),
      sample({ backgroundColor: 'rgba(0, 0, 0, 0.05)', area: 50000 }),
    ]));
    const muted = by(colors, 'muted');
    expect(muted.value).not.toBe('#000000');
    expect(muted.value).toBe('#f2f2f2');
  });

  it('composites a translucent border over a dark background', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#0b0b0f', area: 1e6, color: '#f5f5f5', textLen: 5000, borderColor: 'rgba(255, 255, 255, 0.1)', width: 100, height: 100 }),
    ]));
    const border = by(colors, 'border');
    expect(border.value).not.toBe('#ffffff');
    expect(border.value).toBe('#232327');
  });

  it('ignores zero-weight colors', () => {
    const samples = [
      sample({ backgroundColor: '#ffffff', area: 1e6, color: '#111111', textLen: 5000 }),
      sample({ tag: 'a', color: '#635bff', textLen: 40 }),
    ];
    const junk: string[] = [];
    for (let i = 0; i < 20; i++) {
      const c = `rgb(${(i * 37) % 256}, ${(i * 91 + 40) % 256}, ${(i * 151 + 100) % 256})`;
      junk.push(c);
      samples.push(sample({ tag: 'a', color: c, textLen: 0 }));
    }
    const { colors } = inferColors(result(samples));
    expect(colors.length).toBeLessThanOrEqual(6);
    expect(colors.every(c => c.usage > 0 || ['background', 'foreground', 'primary', 'primary-foreground'].includes(c.role))).toBe(true);
    expect(by(colors, 'primary').value).toBe('#635bff');
  });

  it('does not repeat a light chromatic primary as muted', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6, color: '#111111', textLen: 5000 }),
      sample({ tag: 'button', interactive: true, backgroundColor: '#fef9c3', color: '#111111', area: 4000, textLen: 6 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#fef9c3');
    expect(by(colors, 'muted')?.value).not.toBe('#fef9c3');
  });

  // stripe.com (captured 2026-12-12): white is spread over many sections
  // (7.68M px²) while the single largest box is an #f8fafd panel (2.74M px²).
  // The two merge (d≈0.016), and the cluster must be named after its heaviest
  // colour, not its largest single element.
  it('names a merged cluster after its heaviest colour, not its largest element', () => {
    const samples = [sample({ backgroundColor: 'rgb(248, 250, 253)', area: 2741330, color: '#061b31', textLen: 2000 })];
    for (let i = 0; i < 6; i++) samples.push(sample({ backgroundColor: 'rgb(255, 255, 255)', area: 1280000 }));
    const { colors } = inferColors(result(samples));
    expect(by(colors, 'background').value).toBe('#ffffff');
  });

  // Captured 2026-12-12. Body copy is often a softer grey that outweighs the
  // primary text ink; shadcn's foreground is the primary ink, the grey is
  // muted-foreground. linear.app: tertiary #8a8f98 (1722 chars) vs primary
  // #f7f8f8 (855); #08090a is dark label text on light buttons.
  it('foreground is the strongest substantial text ink, not the most common grey (linear.app)', () => {
    const { colors, mode } = inferColors(result([
      sample({ backgroundColor: 'rgb(8, 9, 10)', area: 6281800 }),
      sample({ color: 'rgb(138, 143, 152)', textLen: 1722 }),
      sample({ color: 'rgb(247, 248, 248)', textLen: 855 }),
      sample({ color: 'rgb(8, 9, 10)', textLen: 539 }),
      sample({ color: 'rgb(208, 214, 224)', textLen: 431 }),
      sample({ color: 'rgb(130, 143, 255)', textLen: 12 }),
    ]));
    expect(mode).toBe('dark');
    expect(by(colors, 'foreground').value).toBe('#f7f8f8');
    expect(by(colors, 'muted-foreground').value).toBe('#8a8f98');
  });

  // stripe.com: body #50617a (3246) vs headings #061b31 (2795) vs #64748d (2749).
  it('foreground is the heading ink when it carries real weight (stripe.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 7680647 }),
      sample({ color: 'rgb(80, 97, 122)', textLen: 3246 }),
      sample({ color: 'rgb(6, 27, 49)', textLen: 2795 }),
      sample({ color: 'rgb(100, 116, 141)', textLen: 2749 }),
      sample({ color: 'rgb(255, 255, 255)', textLen: 471 }),
    ]));
    expect(by(colors, 'foreground').value).toBe('#061b31');
    expect(by(colors, 'muted-foreground').value).toBe('#50617a');
  });

  // slack.com (captured 2026-12-12): the hero headline and copy are #181818;
  // pure #000 (1362 chars) only appears screens further down. An ink the
  // visitor can't see doesn't outrank the one on screen for being darker.
  it('foreground is an ink on screen when one qualifies (slack.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 5124128 }),
      sample({ tag: 'span', color: 'rgb(24, 24, 24)', textLen: 46, nearViewport: true }),
      sample({ tag: 'div', color: 'rgb(24, 24, 24)', textLen: 2450, nearViewport: false }),
      sample({ tag: 'div', color: 'rgb(0, 0, 0)', textLen: 1362, nearViewport: false }),
      sample({ tag: 'p', color: 'rgb(92, 92, 92)', textLen: 1013, nearViewport: false }),
    ]));
    expect(by(colors, 'foreground').value).toBe('#181818');
  });

  // duolingo.com (captured 2026-12-12): the only dark ink on screen is the
  // 32px headline #4b4b4b (77 chars); #777 labels and footer copy at 15–17px
  // have 14x the characters. By glyph area the headline is a fifth of the
  // grey, so it counts as a substantial ink.
  it('a large headline ink qualifies as foreground by the area it inks (duolingo.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 3126080 }),
      sample({ tag: 'p', color: 'rgb(119, 119, 119)', fontSize: 17, textLen: 623, nearViewport: false }),
      sample({ tag: 'span', color: 'rgb(119, 119, 119)', fontSize: 15, textLen: 327 }),
      sample({ tag: 'span', color: 'rgb(119, 119, 119)', fontSize: 17, textLen: 155 }),
      sample({ tag: 'h1', color: 'rgb(75, 75, 75)', fontSize: 32, textLen: 53 }),
      sample({ tag: 'span', color: 'rgb(75, 75, 75)', fontSize: 14, textLen: 24, nearViewport: false }),
    ]));
    expect(by(colors, 'foreground').value).toBe('#4b4b4b');
    expect(by(colors, 'muted-foreground').value).toBe('#777777');
  });

  // A light page with a dark hero: the only ink on screen is the hero's white
  // text. Being on screen doesn't make an ink that vanishes against the page
  // the foreground; the dark body copy further down still is.
  it('white hero text on a light page is not the foreground', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 5e6 }),
      sample({ tag: 'h1', color: '#ffffff', fontSize: 48, textLen: 60 }),
      sample({ tag: 'p', color: '#ffffff', textLen: 300 }),
      sample({ tag: 'p', color: '#222222', textLen: 2000, nearViewport: false }),
    ]));
    expect(by(colors, 'foreground').value).toBe('#222222');
  });

  // The duolingo.com headline case, plus an oversized wordmark: off screen in
  // the footer, or on screen in brand colour at 300px. Neither may raise the
  // glyph-area bar past the real headline ink.
  it('an oversized wordmark does not price the headline ink out', () => {
    const base = [
      sample({ backgroundColor: '#ffffff', area: 3126080 }),
      sample({ tag: 'span', color: 'rgb(119, 119, 119)', fontSize: 15, textLen: 327 }),
      sample({ tag: 'span', color: 'rgb(119, 119, 119)', fontSize: 17, textLen: 155 }),
      sample({ tag: 'h1', color: 'rgb(75, 75, 75)', fontSize: 32, textLen: 53 }),
    ];
    const footer = inferColors(result([...base, sample({ tag: 'span', color: '#111111', fontSize: 300, textLen: 8, nearViewport: false })]));
    expect(by(footer.colors, 'foreground').value).toBe('#4b4b4b');
    const hero = inferColors(result([...base, sample({ tag: 'span', color: '#58cc02', fontSize: 300, textLen: 8 })]));
    expect(by(hero.colors, 'foreground').value).toBe('#4b4b4b');
  });

  // framer.com (captured 2026-12-13): white CTAs on black, plus nav pills
  // tinted rgba(255,255,255,.1) with 8x their area. Over white the tint is
  // white too; on the black page it is #1a1a1a and must not rename the CTAs.
  it('a translucent tint does not join the opaque colour it only matches over white (framer.com)', () => {
    const { colors } = inferColors(result([
      sample({ tag: 'body', backgroundColor: '#000000', color: '#ffffff', area: 4e6, textLen: 900 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(255, 255, 255)', color: '#000000', area: 5042, height: 34, textLen: 20 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(255, 255, 255)', color: '#000000', area: 1970, height: 30, textLen: 7 }),
      sample({ tag: 'div', backgroundColor: 'rgba(255, 255, 255, 0.1)', area: 59415 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#ffffff');
  });

  it('a stray high-contrast label does not displace the body ink', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6 }),
      sample({ color: '#333333', textLen: 5000 }),
      sample({ color: '#000000', textLen: 200 }),
    ]));
    expect(by(colors, 'foreground').value).toBe('#333333');
  });

  // linear.app (captured 2026-12-12): the only chromatic clickable surface is a
  // 427×475 yellow promo tile with no text; buttons are neutral; the indigo
  // brand shows as text on chips and is named by the site's own variables.
  it('ignores clickable tiles and takes a brand the site names (linear.app)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(8, 9, 10)', area: 6281800 }),
      sample({ color: 'rgb(247, 248, 248)', textLen: 855 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(228, 242, 34)', width: 427, height: 475, area: 202208 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(229, 229, 230)', color: 'rgb(8, 9, 10)', width: 112, height: 40, area: 4480, textLen: 11 }),
      sample({ backgroundColor: 'color(srgb 0.368627 0.415686 0.823529 / 0.2)', color: 'rgb(130, 143, 255)', width: 37, height: 25, area: 925, textLen: 12 }),
    ], {
      '--color-accent': '#7170ff', '--color-accent-hover': '#828fff', '--color-link-primary': '#828fff',
      '--color-brand-bg': '#5e6ad2', '--color-text-primary': '#f7f8f8',
    }));
    expect(by(colors, 'primary').value).toBe('#828fff');
  });

  // vercel.com (captured 2026-12-12): black CTAs on #fafafa; the only chromatic
  // paint is a translucent blue decoration and three characters of blue text.
  it('prefers the neutral buttons over decorative colour (vercel.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(250, 250, 250)', area: 2642239 }),
      sample({ color: 'rgb(23, 23, 23)', textLen: 1048 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(23, 23, 23)', color: '#ffffff', width: 124, height: 40, area: 4949 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(23, 23, 23)', color: '#ffffff', width: 75, height: 32, area: 2404 }),
      sample({ backgroundColor: 'rgba(82, 174, 255, 0.8)', width: 400, height: 300, area: 17453 }),
      sample({ tag: 'span', color: 'rgb(0, 104, 214)', textLen: 3 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#171717');
  });

  it('a full-width brand banner link still counts as a button', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6, color: '#111111', textLen: 5000 }),
      sample({ tag: 'a', interactive: true, backgroundColor: '#5e6ad2', color: '#ffffff', width: 1425, height: 32, area: 45600, textLen: 30 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#5e6ad2');
  });

  // Near-black neutrals ~0.03–0.04 apart in OKLab read as the same swatch, but
  // only fold when the lighter one is noise by weight. Task 7's fixture: #111
  // is a 3-char "NEW" badge against #0a0a0a headings. Light-side steps that
  // size are real tokens (muted #f4f4f5 on white), and chromatic darks stay.
  it('folds a near-black text noise colour but keeps distinct darks and light muted surfaces', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6 }),
      sample({ color: '#4b5563', textLen: 400 }),
      sample({ color: '#0a0a0a', textLen: 70 }),
      sample({ color: '#111111', textLen: 3 }),
      sample({ backgroundColor: '#f4f4f5', area: 50000 }),
      sample({ backgroundColor: '#061b31', area: 40000 }),
      sample({ backgroundColor: '#0a2540', area: 30000 }),
    ]));
    const hexes = colors.map(c => c.value);
    expect(by(colors, 'foreground').value).toBe('#0a0a0a');
    expect(hexes).not.toContain('#111111');
    expect(hexes).toContain('#f4f4f5');
    expect(hexes).toContain('#061b31');
    expect(hexes).toContain('#0a2540');
  });

  // linear.app: #0f1011 and #101112 (d=0.005) are one swatch; together they
  // carry ~22% of #08090a's area, under the noise cut, so they fold into it.
  it('merges a dark surface ramp on a dark page (linear.app)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(8, 9, 10)', area: 6281800, color: 'rgb(247, 248, 248)', textLen: 900 }),
      sample({ backgroundColor: 'rgb(16, 17, 18)', area: 786482 }),
      sample({ backgroundColor: 'rgb(15, 16, 17)', area: 581171 }),
      sample({ backgroundColor: 'rgb(28, 28, 31)', area: 300000 }),
    ]));
    const hexes = colors.map(c => c.value);
    expect(by(colors, 'background').value).toBe('#08090a');
    expect(hexes).not.toContain('#101112');
    expect(hexes).not.toContain('#0f1011');
    expect(hexes).toContain('#1c1c1f');
  });

  // Real dark-mode elevation steps are as close as near-black noise:
  // VS Code #1e1e1e/#252526 0.030, Material #202124/#292a2d 0.037, Notion
  // #191919/#202020 0.030, YouTube #181818/#1f1f1f 0.030. When the step
  // carries real surface area (sidebars, cards, panels) it is the muted token,
  // and its own variable must not be attached to the background or vice versa.
  for (const [name, bg, surface] of [
    ['VS Code', '#1e1e1e', '#252526'], ['Material dark', '#202124', '#292a2d'],
    ['Notion', '#191919', '#202020'], ['YouTube', '#181818', '#1f1f1f'],
  ] as const) {
    it(`keeps a dark surface step that carries real area as muted (${name})`, () => {
      const { colors } = inferColors(result([
        sample({ backgroundColor: bg, area: 600000, color: '#d4d4d4', textLen: 3000 }),
        sample({ backgroundColor: surface, area: 240000 }),
      ], { '--editor-background': bg, '--sidebar-background': surface }));
      expect(by(colors, 'background').value).toBe(bg);
      expect(by(colors, 'background').siteVar).toBe('--editor-background');
      expect(by(colors, 'muted')?.value).toBe(surface);
      expect(by(colors, 'muted')?.siteVar).toBe('--sidebar-background');
    });
  }

  it('names a token after the closest site variable, not the first one in range', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(8, 9, 10)', area: 1e6, color: '#f7f8f8', textLen: 100 }),
    ], { '--level-1': '#0f1011', '--bg-primary': '#08090a' }));
    expect(by(colors, 'background').siteVar).toBe('--bg-primary');
  });

  // tailwindcss.com: black CTAs in the hero; the only chromatic button is a
  // pink demo component five screens down. Demo UI must not define the brand.
  it('only buttons near the viewport define the primary (tailwindcss.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 5060868 }),
      sample({ color: 'rgb(3, 7, 18)', textLen: 1011 }),
      sample({ color: 'rgb(74, 85, 101)', textLen: 2185 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(0, 0, 0)', color: '#ffffff', width: 108, height: 40, area: 4320, textLen: 11, nearViewport: true }),
      sample({ tag: 'button', interactive: true, backgroundColor: 'rgb(246, 51, 154)', color: '#ffffff', width: 147, height: 40, area: 5880, textLen: 18, nearViewport: false }),
    ]));
    expect(by(colors, 'primary').value).toBe('#000000');
  });

  // github.com (captured 2026-12-12): the green CTA's label lives in a child
  // span, so no text is measured on it; white must still win on #08872b
  // (WCAG 4.8:1 vs 4.4:1 for black), which a lightness midpoint got wrong.
  it('primary-foreground falls back to the higher-contrast of white and black (github.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 2492048, color: '#000000', textLen: 2064 }),
      sample({ tag: 'button', interactive: true, backgroundColor: 'rgb(8, 135, 43)', color: 'rgb(255, 255, 255)', width: 184, height: 43, area: 7912, textLen: 0 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#08872b');
    expect(by(colors, 'primary-foreground').value).toBe('#ffffff');
  });

  // linear.app (captured 2026-12-12): its hairlines are #1c1d1e (64% of border
  // length), the same grey as its #1a1a1b muted surface. Skipping the border
  // because muted already took that grey left a light #e5e5e6 button outline
  // as the border of a dark theme. Roles may share a value (shadcn's dark
  // muted and border often do); only the background is off limits.
  it('border may share a grey with muted (linear.app)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(8, 9, 10)', area: 6281800, color: 'rgb(247, 248, 248)', textLen: 900 }),
      sample({ backgroundColor: 'rgb(26, 26, 27)', area: 98705 }),
      ...Array.from({ length: 20 }, () => sample({ borderColor: 'rgb(28, 29, 30)', width: 600, height: 40 })),
      sample({ borderColor: 'rgb(229, 229, 230)', width: 112, height: 40 }),
    ]));
    expect(by(colors, 'muted').value).toBe('#1a1a1b');
    // #1c1d1e is the same token within merge distance: it reuses muted's exact
    // value, so the palette and card don't show two near-identical greys.
    expect(by(colors, 'border').value).toBe('#1a1a1b');
    expect(by(colors, 'border').usage).toBeGreaterThan(0.9);
  });

  // geospatialaeronautics.com (captured 2026-12-12; source tokens: --color-ink
  // #071827 is the body colour, --color-slate #7c838b the body-copy grey).
  // The ink carries 428 chars against the grey's 2162 (~20%).
  it('foreground is the ink at a fifth of the grey copy (geospatialaeronautics.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(244, 247, 251)', area: 2.7e6 }),
      sample({ color: 'rgb(124, 131, 139)', textLen: 2162 }),
      sample({ color: 'rgb(7, 24, 39)', textLen: 428 }),
      sample({ color: 'rgb(183, 196, 214)', textLen: 360 }),
      sample({ color: 'rgb(201, 214, 230)', textLen: 279 }),
    ]));
    expect(by(colors, 'foreground').value).toBe('#071827');
    expect(by(colors, 'muted-foreground').value).toBe('#7c838b');
  });

  // shineup.digital (source app/globals.css): Tailwind's rgb(var(--x) / <alpha>)
  // pattern stores bare channels (--primary: 13 102 99); classic shadcn themes
  // store bare HSL (--primary: 222.2 47.4% 11.2%). Both are site tokens.
  it('matches site variables stored as bare RGB or HSL channels', () => {
    const { colors, fromSiteVars } = inferColors(result([
      sample({ backgroundColor: 'rgb(244, 247, 245)', area: 1e6, color: 'rgb(16, 38, 36)', textLen: 3000 }),
      sample({ tag: 'button', interactive: true, backgroundColor: 'rgb(13, 102, 99)', color: '#ffffff', area: 4000, textLen: 8, height: 40 }),
      sample({ tag: 'button', interactive: true, backgroundColor: 'rgb(15, 23, 42)', color: '#ffffff', area: 100, textLen: 2, height: 40 }),
    ], { '--background': '244 247 245', '--foreground': '16 38 36', '--primary': '13 102 99', '--ring': '222.2 47.4% 11.2%' }));
    expect(by(colors, 'background').siteVar).toBe('--background');
    expect(by(colors, 'foreground').siteVar).toBe('--foreground');
    expect(by(colors, 'primary').siteVar).toBe('--primary');
    expect(colors.find(c => c.value === '#0f172a')?.siteVar).toBe('--ring');
    expect(fromSiteVars).toBeGreaterThanOrEqual(4);
  });

  it('does not read non-colour number triplets as colours', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6, color: 'rgb(4, 8, 12)', textLen: 3000 }),
    ], { '--space-scale': '4 8 12', '--shadow-offset': '4 8 12' }));
    expect(by(colors, 'foreground').siteVar).toBeUndefined();
  });

  // shineup.digital: --primary, --ring and --signal all hold 13 102 99, and
  // --foreground / --card-foreground both 16 38 36. On an exact tie the
  // variable named after the role is the one a developer would look for.
  it('on a tie, names a token after the variable matching its role', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(244, 247, 245)', area: 1e6, color: 'rgb(16, 38, 36)', textLen: 3000 }),
      sample({ tag: 'button', interactive: true, backgroundColor: 'rgb(13, 102, 99)', color: '#ffffff', area: 4000, textLen: 8, height: 40 }),
    ], {
      '--card-foreground': '16 38 36', '--foreground': '16 38 36',
      '--ring': '13 102 99', '--signal': '13 102 99', '--primary': '13 102 99', '--color-background': '#f4f7f5',
    }));
    expect(by(colors, 'foreground').siteVar).toBe('--foreground');
    expect(by(colors, 'primary').siteVar).toBe('--primary');
    expect(by(colors, 'background').siteVar).toBe('--color-background');
  });

  // Primary ladder, link tier. vercel.com with its blue text as a real <a>:
  // three characters of link must not outrank the black hero CTAs.
  it('a few characters of chromatic link text do not beat the neutral CTA (vercel.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: 'rgb(250, 250, 250)', area: 2642239 }),
      sample({ color: 'rgb(23, 23, 23)', textLen: 1048 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(23, 23, 23)', color: '#ffffff', width: 124, height: 40, area: 4949 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(23, 23, 23)', color: '#ffffff', width: 75, height: 32, area: 2404 }),
      sample({ tag: 'a', interactive: true, color: 'rgb(0, 104, 214)', textLen: 3, height: 24 }),
    ]));
    expect(by(colors, 'primary').value).toBe('#171717');
  });

  // tailwindcss.com: the primary came from a 4-char sky-800 link (#00598a)
  // while the hero CTA is black; likewise a footer link screens down.
  it('a tiny or far-away chromatic link does not beat black hero buttons (tailwindcss.com)', () => {
    const base = [
      sample({ backgroundColor: '#ffffff', area: 5060868 }),
      sample({ color: 'rgb(3, 7, 18)', textLen: 1011 }),
      sample({ color: 'rgb(74, 85, 101)', textLen: 2185 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(0, 0, 0)', color: '#ffffff', width: 108, height: 40, area: 4320, textLen: 11 }),
    ];
    expect(by(inferColors(result([...base,
      sample({ tag: 'a', interactive: true, color: 'rgb(0, 89, 138)', textLen: 4, height: 24 }),
    ])).colors, 'primary').value).toBe('#000000');
    expect(by(inferColors(result([...base,
      sample({ tag: 'a', interactive: true, color: 'rgb(37, 99, 235)', textLen: 400, height: 20, nearViewport: false }),
    ])).colors, 'primary').value).toBe('#000000');
  });

  it('heavy link colour is the primary on a site with no buttons', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6 }),
      sample({ color: '#222222', textLen: 5000 }),
      ...Array.from({ length: 30 }, () => sample({ tag: 'a', interactive: true, color: 'rgb(26, 13, 171)', textLen: 20, height: 20 })),
    ]));
    expect(by(colors, 'primary').value).toBe('#1a0dab');
  });

  // stripe.com (captured 2026-12-12): foreground #061b31 and a dark navy
  // section #0d1738 are 0.022 apart (chroma 0.066, just over 0.06): the card
  // showed two near-identical navies as foreground and accent.
  it('accent is not a near-duplicate of the foreground (stripe.com)', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 7680647 }),
      sample({ backgroundColor: 'rgb(229, 237, 245)', area: 3346120 }),
      sample({ backgroundColor: 'rgb(13, 23, 56)', area: 2703271 }),
      sample({ backgroundColor: 'rgb(24, 38, 89)', area: 1150000 }),
      sample({ tag: 'a', interactive: true, backgroundColor: 'rgb(83, 58, 253)', color: '#ffffff', width: 190, height: 48, area: 66825, textLen: 19 }),
      sample({ color: 'rgb(80, 97, 122)', textLen: 3246 }),
      sample({ color: 'rgb(6, 27, 49)', textLen: 2795 }),
      sample({ color: 'rgb(100, 116, 141)', textLen: 2749 }),
    ]));
    const fg = parseCssColor(by(colors, 'foreground').value)!;
    expect(by(colors, 'foreground').value).toBe('#061b31');
    for (const role of ['accent', 'secondary']) {
      const c = by(colors, role);
      if (c) expect(oklabDistance(parseCssColor(c.value)!, fg), role).toBeGreaterThan(0.04);
    }
    const near = colors.filter(c => c.role !== 'foreground' && oklabDistance(parseCssColor(c.value)!, fg) <= 0.04);
    expect(near.map(c => `${c.role} ${c.value}`)).toEqual([]);
  });
});

describe('review fixes', () => {
  it('primary-foreground is the composited colour, not the raw translucent one', () => {
    const { colors } = inferColors(result([
      sample({ tag: 'body', backgroundColor: '#ffffff', area: 1e6, color: '#0a2540', textLen: 5000 }),
      sample({ tag: 'button', interactive: true, backgroundColor: '#635bff', color: 'rgba(255, 255, 255, 0.5)', area: 4000, textLen: 40 }),
    ]));
    const pf = by(colors, 'primary-foreground').value;
    expect(pf).toMatch(/^#[0-9a-f]{6}$/);
    expect(pf).not.toBe('#ffffff');
  });

  it('muted-foreground is never a chromatic text colour', () => {
    const { colors } = inferColors(result([
      sample({ backgroundColor: '#ffffff', area: 1e6 }),
      sample({ color: '#0a0a0a', textLen: 3000 }),
      sample({ color: '#16a34a', textLen: 1500 }),
    ]));
    const mf = by(colors, 'muted-foreground');
    if (mf) expect(mf.value).not.toBe('#16a34a');
  });
});
