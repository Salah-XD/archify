import type { PageProfile, DesignSystem, ColorToken } from '../../engine/types';
import { shortRole, fmtPx } from './designState';

/** Markdown export of the script inventory — the PCI DSS 6.4.3-shaped artifact. */
export function inventoryMarkdown(p: PageProfile): string {
  const rows = p.scripts ?? [];
  const date = new Date().toISOString().slice(0, 10);
  const lines = [
    `# Script inventory — ${p.host} (${date})`,
    '',
    'Generated locally by Archify (https://github.com/Salah-XD/archify). PCI DSS 6.4.3 asks for an inventory of all payment-page scripts with written justification — fill the last column.',
    '',
    '| script | origin | third-party | reads sensitive fields | justification |',
    '|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const name = r.inline ? '(inline scripts)' : (r.src ?? '—');
    lines.push(`| ${name} | ${r.origin ?? '—'} | ${r.isThirdParty ? 'YES' : 'no'} | ${r.readsSensitive ? '**YES**' : 'no'} | |`);
  }
  const sec = p.security;
  lines.push('', `Summary: ${sec.totalScripts} scripts (${sec.thirdPartyScripts} third-party), ${sec.thirdPartyDomains} third-party domains, ${sec.sensitiveReaders} script(s) able to read password/card fields.`);
  return lines.join('\n');
}

const PAPER = '#f6f4ee';
const PAPER2 = '#efece1';
const INK = '#18160f';
const MUTED = '#8c8675';
const REDLINE = '#df4f25';
const SAFE = '#3f7a4e';
const MONO = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';

const LINE = '#d9d4c6';
const W = 1200, H = 630;
const REPO = 'github.com/Salah-XD/archify';

/** 1200×630 paper with the ink frame and redline registration ticks at each corner. */
function cardCanvas(): { c: HTMLCanvasElement; x: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  x.fillStyle = PAPER; x.fillRect(0, 0, W, H);
  x.strokeStyle = INK; x.lineWidth = 2; x.strokeRect(24, 24, W - 48, H - 48);
  x.strokeStyle = REDLINE; x.lineWidth = 3;
  for (const [cx, cy, dx, dy] of [[24, 24, 1, 1], [W - 24, 24, -1, 1], [24, H - 24, 1, -1], [W - 24, H - 24, -1, -1]] as const) {
    x.beginPath(); x.moveTo(cx + dx * 18, cy); x.lineTo(cx, cy); x.lineTo(cx, cy + dy * 18); x.stroke();
  }
  return { c, x };
}

/** Header band: redline tick + ARCHIFY, a right-aligned note, and the ink rule under it. */
function drawHeader(x: CanvasRenderingContext2D, right: string) {
  x.fillStyle = REDLINE; x.fillRect(60, 62, 12, 12);
  x.fillStyle = INK; x.font = `600 26px ${MONO}`;
  x.fillText('A R C H I F Y', 88, 76);
  x.fillStyle = MUTED; x.font = `20px ${MONO}`;
  x.fillText(right, W - 60 - x.measureText(right).width, 76);
  x.fillStyle = INK; x.fillRect(60, 100, W - 120, 1);
}

/** Footer band: ink rule, tagline left, repo link right in redline. */
function drawFooter(x: CanvasRenderingContext2D, tagline: string) {
  x.fillStyle = INK; x.fillRect(60, 520, W - 120, 1);
  x.fillStyle = MUTED; x.font = `18px ${MONO}`;
  x.fillText(tagline, 60, 560);
  x.fillStyle = REDLINE;
  x.fillText(REPO, W - 60 - x.measureText(REPO).width, 560);
}

/** Render the shareable 1200×630 finding card. 100% local (a canvas in the popup). */
export function drawShareCard(p: PageProfile): HTMLCanvasElement {
  const { c, x } = cardCanvas();
  drawHeader(x, p.host);

  // the three stats
  const sec = p.security;
  const stats: [string, string, string][] = [
    ['THIRD-PARTY SCRIPTS', `${sec.thirdPartyScripts} / ${sec.totalScripts}`, INK],
    ['THIRD-PARTY DOMAINS', `${sec.thirdPartyDomains}`, INK],
    ['CAN READ CARD / PASSWORD FIELDS', `${sec.sensitiveReaders}`, sec.sensitiveReaders > 0 ? REDLINE : SAFE],
  ];
  stats.forEach(([label, value, color], i) => {
    const sx = 60 + i * 380;
    x.fillStyle = PAPER2; x.fillRect(sx, 140, 340, 190);
    x.strokeStyle = INK; x.lineWidth = 1; x.strokeRect(sx, 140, 340, 190);
    x.fillStyle = color; x.font = `600 84px ${MONO}`;
    x.fillText(value, sx + 28, 258);
    x.fillStyle = MUTED; x.font = `17px ${MONO}`;
    wrapText(x, label, sx + 28, 296, 290, 22);
  });

  // stack chips
  const stack = (p.stack ?? []).slice(0, 6);
  x.fillStyle = MUTED; x.font = `16px ${MONO}`;
  x.fillText('STACK', 60, 396);
  let cx = 60;
  x.font = `600 22px ${MONO}`;
  for (const d of stack) {
    const w = x.measureText(d.name).width + 36;
    if (cx + w > W - 60) break;
    x.fillStyle = INK; x.fillRect(cx, 412, w, 44);
    x.fillStyle = PAPER; x.fillText(d.name, cx + 18, 441);
    cx += w + 14;
  }
  if (stack.length === 0) {
    x.fillStyle = MUTED; x.font = `20px ${MONO}`;
    x.fillText('no recognizable stack signals', 60, 440);
  }

  drawFooter(x, 'Archify — understand software. 100% local, open source.');
  return c;
}

// Which colors earn a place on the card (max 8): brand first, then the page's
// ground, then supporting greys. Equal hexes are shown once. Card order follows
// the extracted palette order so it reads like the popup.
const CARD_PRIORITY = ['primary', 'background', 'foreground', 'accent', 'secondary', 'muted', 'border', 'muted-foreground', 'primary-foreground'];
export function cardColors(colors: ColorToken[], max = 8): ColorToken[] {
  const rank = (c: ColorToken) => { const i = CARD_PRIORITY.indexOf(c.role); return i < 0 ? CARD_PRIORITY.length : i; };
  const seen = new Set<string>();
  const picked = new Set<ColorToken>();
  for (const c of [...colors].sort((a, b) => rank(a) - rank(b))) {
    const hex = c.value.toLowerCase();
    if (picked.size >= max || seen.has(hex)) continue;
    seen.add(hex); picked.add(c);
  }
  return colors.filter((c) => picked.has(c));
}

/** Tracked label (canvas letterSpacing where supported). */
function tracked(x: CanvasRenderingContext2D, text: string, tx: number, ty: number, spacing: string) {
  const ls = x as CanvasRenderingContext2D & { letterSpacing?: string };
  const prev = ls.letterSpacing;
  if (prev !== undefined) ls.letterSpacing = spacing;
  x.fillText(text, tx, ty);
  const w = x.measureText(text).width;
  if (prev !== undefined) ls.letterSpacing = prev;
  return w;
}

/** Render the 1200×630 design-system card: palette, type, shape. 100% local. */
export function drawDesignCard(ds: DesignSystem, host: string): HTMLCanvasElement {
  const { c, x } = cardCanvas();
  drawHeader(x, `${ds.meta.sampled.toLocaleString('en-US')} elements measured`);
  const L = 60, R = W - 60;

  // title — THE DESIGN SYSTEM OF <host>
  x.fillStyle = MUTED; x.font = `18px ${MONO}`;
  const pw = tracked(x, 'THE DESIGN SYSTEM OF', L, 152, '3px');
  x.fillStyle = INK; x.font = `600 34px ${MONO}`;
  x.fillText(fit(x, host, R - (L + pw + 18)), L + pw + 18, 152);

  // palette — up to 8 swatches, role + hex under each
  const sw = cardColors(ds.colors);
  const SW = 120, GAP = (R - L - 8 * SW) / 7, TOP = 180, SH = 100;
  sw.forEach((col, i) => {
    const sx = L + i * (SW + GAP);
    x.fillStyle = col.value; x.fillRect(sx, TOP, SW, SH);
    x.strokeStyle = 'rgba(24,22,15,0.35)'; x.lineWidth = 1; x.strokeRect(sx + 0.5, TOP + 0.5, SW - 1, SH - 1);
    x.fillStyle = INK; x.font = `600 16px ${MONO}`;
    x.fillText(fit(x, shortRole(col.role), SW), sx, TOP + SH + 26);
    x.fillStyle = MUTED; x.font = `16px ${MONO}`;
    x.fillText(col.value, sx, TOP + SH + 48);
  });
  if (sw.length === 0) { x.fillStyle = MUTED; x.font = `20px ${MONO}`; x.fillText('no colors measured', L, TOP + 56); }

  x.fillStyle = LINE; x.fillRect(L, 362, R - L, 1);

  // type — family names in Archify mono (page fonts aren't loaded in the popup)
  const COL = L + 110;
  x.fillStyle = MUTED; x.font = `15px ${MONO}`;
  tracked(x, 'TYPE', L, 416, '3px');
  let fx = COL;
  if (ds.fonts.length === 0) { x.fillStyle = MUTED; x.font = `20px ${MONO}`; x.fillText('nothing measurable', fx, 416); }
  for (const f of ds.fonts) {
    x.font = `600 40px ${MONO}`;
    const room = R - fx;
    if (room < 160) break;
    const name = fit(x, f.family, room - 70);
    x.fillStyle = INK; x.fillText(name, fx, 416);
    fx += x.measureText(name).width + 10;
    x.fillStyle = MUTED; x.font = `15px ${MONO}`;
    x.fillText(f.role, fx, 416);
    fx += x.measureText(f.role).width + 44;
  }

  // shape — radius specimens + shadow / spacing notes
  x.fillStyle = MUTED; x.font = `15px ${MONO}`;
  tracked(x, 'SHAPE', L, 484, '3px');
  let rx = COL;
  for (const r of ds.radii) {
    const label = r.name === 'full' ? 'full' : `${fmtPx(r.px)}px`;
    x.font = `15px ${MONO}`;
    const bw = Math.max(88, Math.ceil(x.measureText(label).width) + 28);
    x.beginPath(); x.roundRect(rx + 0.75, 455.75, bw - 1.5, 40.5, Math.min(r.px, 20));
    x.fillStyle = PAPER2; x.fill();
    x.strokeStyle = INK; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = INK;
    x.fillText(label, rx + bw / 2 - x.measureText(label).width / 2, 481);
    rx += bw + 14;
  }
  const notes: [string, string][] = [
    ['shadow', ds.shadows.length ? ds.shadows.map((s) => s.name).join(' · ') : '—'],
    ['spacing', ds.spacing.scale.length ? `${fmtPx(ds.spacing.base)}px base · ${ds.spacing.scale.slice(0, 8).join(' ')}` : '—'],
  ];
  const nx = Math.max(rx + (ds.radii.length ? 30 : 0), COL);
  notes.forEach(([k, v], i) => {
    const ny = 470 + i * 26;
    x.fillStyle = MUTED; x.font = `15px ${MONO}`;
    x.fillText(k, nx, ny);
    x.fillStyle = INK; x.font = `17px ${MONO}`;
    x.fillText(fit(x, v, R - nx - 90), nx + 90, ny);
  });

  drawFooter(x, "Archify — take any site's design home. 100% local, open source.");
  return c;
}

/** Ellipsize `text` to `maxW` at the current font. */
function fit(x: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (x.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && x.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function wrapText(x: CanvasRenderingContext2D, text: string, tx: number, ty: number, maxW: number, lh: number) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const probe = line ? `${line} ${w}` : w;
    if (x.measureText(probe).width > maxW && line) {
      x.fillText(line, tx, ty); ty += lh; line = w;
    } else line = probe;
  }
  if (line) x.fillText(line, tx, ty);
}

/** Copy the card to the clipboard as PNG; fall back to a download. */
export async function exportCard(canvas: HTMLCanvasElement, host: string): Promise<'copied' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('canvas export failed');
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return 'copied';
  } catch {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `archify-${host}-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    URL.revokeObjectURL(a.href);
    return 'downloaded';
  }
}
