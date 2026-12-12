/**
 * Real-site accuracy scorecard for design-system colour inference.
 *
 * Fixtures are raw StyleSampleResults captured from live sites by
 * scripts/capture-design-sites.mjs; truth.json is a hand-made ground truth
 * (see its _policy) decided from screenshots and site CSS before looking at
 * Archify's output. Each role is a hit when it is within TOL OKLab distance of
 * the truth (or a listed alternative); mode must match exactly.
 *
 * KNOWN_MISSES keeps the score honest both ways: a miss not listed fails (a
 * regression), and a listed miss that now hits fails too (update the list).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { inferDesignSystem } from '../src/engine/design';
import { parseCssColor, oklabDistance } from '../src/engine/color';
import type { StyleSampleResult } from '../src/engine/types';

const DIR = path.resolve(__dirname, 'fixtures/design-sites');
const TOL = 0.05;
const ROLES = ['mode', 'background', 'foreground', 'primary'] as const;
type Role = typeof ROLES[number];
type ColorRole = Exclude<Role, 'mode'>;

interface Truth {
  mode: 'light' | 'dark'; background: string; foreground: string; primary: string; source: string;
  alternatives?: Partial<Record<ColorRole, string[]>>;
}

/** `host:role` → why it still misses. Keep one line each. */
const KNOWN_MISSES: Record<string, string> = {
  'duolingo.com:foreground': 'headline ink #4b4b4b is 97 chars, under FG_SHARE of the #777 label/footer text (1105)',
  'duolingo.com:primary': 'GET STARTED fill is not on a sampled element; falls back to the most-used chromatic, footer link text #a5ed6e',
  'linear.app:primary': 'brand-var match takes --color-link-primary #828fff from 12 off-screen chars over the neutral CTA',
  'slack.com:foreground': 'darkest ink with 15% weight wins: below-the-fold #000 over the heavier headline/body #181818',
};

/**
 * Sites the inference was already tuned against before this scorecard existed
 * (named in tests/design.colors.test.ts). Their hits are not independent
 * evidence, so the held-out rate is printed separately.
 */
const TUNED_ON = new Set(['stripe.com', 'linear.app', 'vercel.com', 'tailwindcss.com', 'github.com']);

const truth: Record<string, Truth> = Object.fromEntries(
  Object.entries(JSON.parse(fs.readFileSync(path.join(DIR, 'truth.json'), 'utf8')) as Record<string, unknown>)
    .filter(([k]) => !k.startsWith('_')) as [string, Truth][],
);
const fixtures = fs.readdirSync(DIR).filter(f => f.endsWith('.json.gz')).map(f => f.replace(/\.json\.gz$/, '')).sort();
const load = (host: string): StyleSampleResult =>
  JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, `${host}.json.gz`))).toString('utf8'));

interface Cell { role: Role; hit: boolean; viaAlt?: boolean; expected: string; got: string; d?: number }
function score(host: string): Cell[] {
  const t = truth[host];
  const ds = inferDesignSystem(load(host));
  const cells: Cell[] = [{ role: 'mode', hit: ds.mode === t.mode, expected: t.mode, got: ds.mode }];
  for (const role of ['background', 'foreground', 'primary'] as const) {
    const got = ds.colors.find(c => c.role === role)?.value ?? '(none)';
    const g = parseCssColor(got);
    const accepted = [t[role], ...(t.alternatives?.[role] ?? [])];
    const dists = accepted.map(a => (g ? oklabDistance(parseCssColor(a)!, g) : Infinity));
    const d = Math.min(...dists);
    const alt = accepted.length > 1 ? `|${accepted.slice(1).join('|')}` : '';
    cells.push({ role, hit: d <= TOL, viaAlt: d <= TOL && dists[0] > TOL, expected: t[role] + alt, got, d });
  }
  return cells;
}

const scored = fixtures.filter(h => truth[h]);
const results = new Map(scored.map(h => [h, score(h)]));

function scorecard(): string {
  const lines: string[] = [];
  const pad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
  lines.push(pad('site', 17) + ROLES.map(r => pad(r, 36)).join(''));
  for (const [host, cells] of results) {
    lines.push(pad(host + (TUNED_ON.has(host) ? '†' : ''), 17) + cells.map(c => {
      const mark = c.hit ? (c.viaAlt ? '~' : '✓') : '✗';
      const known = !c.hit && KNOWN_MISSES[`${host}:${c.role}`] ? '*' : '';
      const body = c.hit ? c.got : `${c.got} ≠ ${c.expected}`;
      return pad(`${mark}${known} ${body}`, 36);
    }).join(''));
  }
  const rate = (label: string, hosts: string[]) => {
    const rows = hosts.map(h => results.get(h)!);
    const n = rows.length;
    lines.push(label + ROLES.map(r => {
      const hits = rows.filter(cs => cs.find(c => c.role === r)!.hit).length;
      const alts = rows.filter(cs => cs.find(c => c.role === r)!.viaAlt).length;
      return `${r} ${hits}/${n} (${Math.round((100 * hits) / n)}%${alts ? `, ${alts} via alternative` : ''})`;
    }).join(' · '));
  };
  rate('hit rate, all:      ', [...results.keys()]);
  rate('hit rate, held-out: ', [...results.keys()].filter(h => !TUNED_ON.has(h)));
  lines.push('~ = hit an accepted alternative, not the main truth · * = listed in KNOWN_MISSES · † = tuned on before (TUNED_ON)');
  return lines.join('\n');
}

describe('design accuracy on real sites', () => {
  it('every fixture has ground truth and every truth has a fixture', () => {
    expect(fixtures.filter(h => !truth[h])).toEqual([]);
    expect(Object.keys(truth).filter(h => !fixtures.includes(h))).toEqual([]);
  });

  it('KNOWN_MISSES only names scored sites and roles', () => {
    const bad = Object.keys(KNOWN_MISSES).filter(k => {
      const [host, role] = k.split(':');
      return !results.has(host) || !(ROLES as readonly string[]).includes(role);
    });
    expect(bad).toEqual([]);
  });

  it('scorecard', () => {
    console.log('\n' + scorecard());
  });

  it.each(scored)('%s: misses are exactly the known ones', (host) => {
    const cells = results.get(host)!;
    const misses = cells.filter(c => !c.hit).map(c => `${host}:${c.role}`);
    const known = Object.keys(KNOWN_MISSES).filter(k => k.startsWith(`${host}:`));
    const regressions = misses.filter(m => !known.includes(m))
      .map(m => { const c = cells.find(x => `${host}:${x.role}` === m)!; return `${m} got ${c.got}, expected ${c.expected}${c.d !== undefined ? ` (d=${c.d.toFixed(3)})` : ''}`; });
    const nowPassing = known.filter(k => !misses.includes(k)).map(k => `${k} now hits: remove it from KNOWN_MISSES`);
    expect([...regressions, ...nowPassing]).toEqual([]);
  });
});
