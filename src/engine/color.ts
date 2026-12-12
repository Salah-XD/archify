// Pure color parsing + OKLab/OKLCH math (no dependencies).

export type RGBA = { r: number; g: number; b: number; a: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const fromLinear = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

/** Linear-light sRGB (0–1, may be out of gamut) → clamped gamma-encoded RGBA. */
function fromLinearRgb(lr: number, lg: number, lb: number, a: number): RGBA {
  return {
    r: clamp(fromLinear(clamp(lr, 0, 1)), 0, 1) * 255,
    g: clamp(fromLinear(clamp(lg, 0, 1)), 0, 1) * 255,
    b: clamp(fromLinear(clamp(lb, 0, 1)), 0, 1) * 255,
    a: clamp(a, 0, 1),
  };
}

function oklabToRgba(L: number, A: number, B: number, a: number): RGBA {
  const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
  return fromLinearRgb(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    a,
  );
}

export function toOklab(c: RGBA): { L: number; a: number; b: number } {
  const r = toLinear(c.r / 255);
  const g = toLinear(c.g / 255);
  const b = toLinear(c.b / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabDistance(x: RGBA, y: RGBA): number {
  const p = toOklab(x);
  const q = toOklab(y);
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}

export function chroma(c: RGBA): number {
  const { a, b } = toOklab(c);
  return Math.hypot(a, b);
}

/** WCAG relative luminance (0–1). */
export function relativeLuminance(c: RGBA): number {
  return 0.2126 * toLinear(c.r / 255) + 0.7152 * toLinear(c.g / 255) + 0.0722 * toLinear(c.b / 255);
}

export function lightness(c: RGBA): number {
  return toOklab(c).L;
}

export function toHex(c: RGBA): string {
  const h = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

const round = (v: number, dp: number) => {
  const n = Number(v.toFixed(dp));
  return Object.is(n, -0) ? 0 : n;
};

export function toOklchString(c: RGBA): string {
  const { L, a, b } = toOklab(c);
  const C = Math.hypot(a, b);
  let H = (Math.atan2(b, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  const Cr = round(C, 3);
  const Hr = Cr === 0 ? 0 : round(H, 1);
  return `oklch(${round(L, 3)} ${Cr} ${Hr})`;
}

export function compositeOverWhite(c: RGBA): RGBA {
  const a = c.a;
  return {
    r: c.r * a + 255 * (1 - a),
    g: c.g * a + 255 * (1 - a),
    b: c.b * a + 255 * (1 - a),
    a: 1,
  };
}

// ---------- parsing ----------

/** Parse one channel: number, percentage (scaled to `pctScale`), or `none` (0). */
function chan(tok: string | undefined, pctScale: number): number | null {
  if (tok === undefined) return null;
  const t = tok.toLowerCase();
  if (t === 'none') return 0;
  if (t.endsWith('%')) {
    const v = parseFloat(t);
    return Number.isFinite(v) ? (v / 100) * pctScale : null;
  }
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function hue(tok: string | undefined): number | null {
  if (tok === undefined) return null;
  const t = tok.toLowerCase();
  if (t === 'none') return 0;
  const v = parseFloat(t);
  if (!Number.isFinite(v)) return null;
  if (t.endsWith('grad')) return v * 0.9;
  if (t.endsWith('rad')) return (v * 180) / Math.PI;
  if (t.endsWith('turn')) return v * 360;
  return v;
}

function alphaOf(tok: string | undefined): number | null {
  if (tok === undefined) return 1;
  const v = chan(tok, 1);
  return v === null ? null : clamp(v, 0, 1);
}

function parseHex(h: string): RGBA | null {
  if (!/^[0-9a-f]+$/i.test(h)) return null;
  if (h.length === 3 || h.length === 4) {
    h = h.split('').map((x) => x + x).join('');
  }
  if (h.length !== 6 && h.length !== 8) return null;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
  };
}

/** CIE Lab (D50) → sRGB, via XYZ and Bradford D50→D65 adaptation. */
function labToRgba(L: number, A: number, B: number, a: number): RGBA {
  const fy = (L + 16) / 116;
  const fx = fy + A / 500;
  const fz = fy - B / 200;
  const e = 216 / 24389;
  const k = 24389 / 27;
  const f = (t: number) => (t * t * t > e ? t * t * t : (116 * t - 16) / k);
  const X = 0.3457 / 0.3585 * f(fx);
  const Y = L > 8 ? Math.pow(fy, 3) : L / k;
  const Z = (1 - 0.3457 - 0.3585) / 0.3585 * f(fz);
  return xyzD50ToRgba(X, Y, Z, a);
}

/** CIE XYZ (D65) → sRGB. */
function xyzD65ToRgba(x: number, y: number, z: number, a: number): RGBA {
  return fromLinearRgb(
    3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z,
    -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z,
    0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z,
    a,
  );
}

/** CIE XYZ (D50) → sRGB, via Bradford D50 → D65 adaptation. */
function xyzD50ToRgba(X: number, Y: number, Z: number, a: number): RGBA {
  return xyzD65ToRgba(
    0.9554734527042182 * X - 0.023098536874261423 * Y + 0.0632593086610217 * Z,
    -0.028369706963208136 * X + 1.0099954580058226 * Y + 0.021041398966943008 * Z,
    0.012314001688319899 * X - 0.020507696433477912 * Y + 1.3303659366080753 * Z,
    a,
  );
}

/**
 * `color(<space> c1 c2 c3)` → sRGB. Chrome reports colours authored in a
 * non-sRGB space (e.g. `color(display-p3 …)`) in that space, so they must be
 * converted, not dropped. Out-of-gamut colours are clamped.
 */
function colorFnToRgba(space: string, c1: number, c2: number, c3: number, a: number): RGBA | null {
  switch (space) {
    case 'srgb':
      return { r: clamp(c1, 0, 1) * 255, g: clamp(c2, 0, 1) * 255, b: clamp(c3, 0, 1) * 255, a };
    case 'srgb-linear':
      return fromLinearRgb(c1, c2, c3, a);
    case 'display-p3': {
      // Same transfer curve as sRGB; linear P3 → linear sRGB.
      const r = toLinear(c1), g = toLinear(c2), b = toLinear(c3);
      return fromLinearRgb(
        1.2249401762805598 * r - 0.22494017628055996 * g,
        -0.04205695470968816 * r + 1.0420569547096881 * g,
        -0.019637554590334432 * r - 0.07863604555063188 * g + 1.0982736001409663 * b,
        a,
      );
    }
    case 'xyz':
    case 'xyz-d65':
      return xyzD65ToRgba(c1, c2, c3, a);
    case 'xyz-d50':
      return xyzD50ToRgba(c1, c2, c3, a);
    default:
      return null; // a98-rgb, prophoto-rgb, rec2020: not seen in computed styles yet
  }
}

export function parseCssColor(input: string): RGBA | null {
  const s = (input ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s[0] === '#') return parseHex(s.slice(1));

  const m = /^([a-z-]+)\(\s*(.*)\)$/.exec(s);
  if (!m) return null;
  const fn = m[1];
  const body = m[2].replace(/\//g, ' / ').replace(/,/g, ' ');
  const toks = body.split(/\s+/).filter(Boolean);
  const slash = toks.indexOf('/');
  let alphaTok: string | undefined;
  let args = toks;
  if (slash >= 0) {
    alphaTok = toks[slash + 1];
    args = toks.slice(0, slash);
    if (alphaTok === undefined) return null;
  } else if ((fn === 'rgb' || fn === 'rgba' || fn === 'hsl' || fn === 'hsla') && toks.length === 4) {
    // legacy comma syntax: rgba(r, g, b, a) / hsla(h, s, l, a)
    alphaTok = toks[3];
    args = toks.slice(0, 3);
  }
  const a = alphaOf(alphaTok);
  if (a === null) return null;

  switch (fn) {
    case 'rgb':
    case 'rgba': {
      if (args.length !== 3) return null;
      const [r, g, b] = args.map((t) => chan(t, 255));
      if (r === null || g === null || b === null) return null;
      return { r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a };
    }
    case 'color': {
      if (args.length !== 4) return null;
      const [r, g, b] = args.slice(1).map((t) => chan(t, 1));
      if (r === null || g === null || b === null) return null;
      return colorFnToRgba(args[0], r, g, b, a);
    }
    case 'hsl':
    case 'hsla': {
      if (args.length !== 3) return null;
      const H0 = hue(args[0]);
      const H = H0 === null ? null : ((H0 % 360) + 360) % 360;
      const S = chan(args[1], 100);
      const L = chan(args[2], 100);
      if (H === null || S === null || L === null) return null;
      const sat = clamp(S, 0, 100) / 100, lit = clamp(L, 0, 100) / 100;
      const k = (n: number) => (n + H / 30) % 12;
      const f = (n: number) => lit - sat * Math.min(lit, 1 - lit) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
      return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a };
    }
    case 'oklch': {
      if (args.length !== 3) return null;
      const L = chan(args[0], 1);
      const C = chan(args[1], 0.4);
      const H = hue(args[2]);
      if (L === null || C === null || H === null) return null;
      const rad = (H * Math.PI) / 180;
      return oklabToRgba(L, C * Math.cos(rad), C * Math.sin(rad), a);
    }
    case 'oklab': {
      if (args.length !== 3) return null;
      const L = chan(args[0], 1);
      const A = chan(args[1], 0.4);
      const B = chan(args[2], 0.4);
      if (L === null || A === null || B === null) return null;
      return oklabToRgba(L, A, B, a);
    }
    case 'lch': {
      if (args.length !== 3) return null;
      const L = chan(args[0], 100);
      const C = chan(args[1], 150);
      const H = hue(args[2]);
      if (L === null || C === null || H === null) return null;
      const rad = (H * Math.PI) / 180;
      return labToRgba(L, C * Math.cos(rad), C * Math.sin(rad), a);
    }
    case 'lab': {
      if (args.length !== 3) return null;
      const L = chan(args[0], 100);
      const A = chan(args[1], 125);
      const B = chan(args[2], 125);
      if (L === null || A === null || B === null) return null;
      return labToRgba(L, A, B, a);
    }
    default:
      return null;
  }
}

/** OKLCH hue in degrees, 0–360 (0 for achromatic colors). */
export function oklchHue(c: RGBA): number {
  const { a, b } = toOklab(c);
  if (Math.hypot(a, b) < 1e-4) return 0;
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
}
