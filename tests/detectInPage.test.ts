// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { reactComponentName, isRealComponentName, collectFrameworkSignals } from '../src/shared/detectInPage';

describe('isRealComponentName', () => {
  it('accepts PascalCase component names', () => {
    expect(isRealComponentName('LoginButton')).toBe(true);
    expect(isRealComponentName('Dialog')).toBe(true);
  });
  it('rejects minified single letters', () => {
    expect(isRealComponentName('a')).toBe(false);
    expect(isRealComponentName('A')).toBe(false);
  });
  it('rejects lowercase host names', () => {
    expect(isRealComponentName('div')).toBe(false);
  });
});

describe('reactComponentName', () => {
  it('returns null when the element has no fiber', () => {
    document.body.innerHTML = '<button id="b"></button>';
    expect(reactComponentName(document.getElementById('b')!)).toBeNull();
  });
  it('walks the fiber to the nearest named component', () => {
    document.body.innerHTML = '<button id="b"></button>';
    const el = document.getElementById('b')! as unknown as Record<string, unknown>;
    function LoginButton() {}
    el['__reactFiber$abc'] = { type: 'button', return: { type: LoginButton, return: null } };
    expect(reactComponentName(document.getElementById('b')!)).toBe('LoginButton');
  });
  it('returns null when only minified names exist (honesty)', () => {
    document.body.innerHTML = '<button id="b"></button>';
    const el = document.getElementById('b')! as unknown as Record<string, unknown>;
    function a() {}
    el['__reactFiber$abc'] = { type: a, return: null };
    expect(reactComponentName(document.getElementById('b')!)).toBeNull();
  });
});

describe('collectFrameworkSignals', () => {
  it('detects React via a fiber expando on the element', () => {
    document.body.innerHTML = '<div id="d"></div>';
    const el = document.getElementById('d')! as unknown as Record<string, unknown>;
    el['__reactFiber$z'] = { type: 'div', return: null };
    expect(collectFrameworkSignals(document.getElementById('d')!).hasReactFiberKeys).toBe(true);
  });
  it('detects React via an ancestor fiber (host node without own fiber)', () => {
    document.body.innerHTML = '<div id="root"><span id="leaf"></span></div>';
    const root = document.getElementById('root')! as unknown as Record<string, unknown>;
    root['__reactContainer$z'] = { type: 'div', return: null };
    expect(collectFrameworkSignals(document.getElementById('leaf')!).hasReactFiberKeys).toBe(true);
  });
  it('reports no framework on a bare element', () => {
    document.body.innerHTML = '<p id="p"></p>';
    expect(collectFrameworkSignals(document.getElementById('p')!).hasReactFiberKeys).toBe(false);
  });
});

// Perf regression guard: the hover probe runs every animation frame. Page-level
// facts (any <astro-island>? any Qwik container?) need a WHOLE-DOCUMENT query,
// which on a 70k-node app was ~72% of Archify's hover cost. They must be cached,
// not recomputed per hover — but still notice the page changing.
describe('collectFrameworkSignals page-level facts', () => {
  let clock = 1_000_000;
  beforeEach(() => {
    vi.useFakeTimers();
    clock += 60_000; // jump past any cache window left by a previous test
    vi.setSystemTime(clock);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const pageWideQueries = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.filter(([sel]) => sel === 'astro-island' || sel === '[q\\:container]').length;

  it('does not rescan the whole document on every hover', () => {
    document.body.innerHTML = '<div><p id="p"></p></div>';
    const spy = vi.spyOn(document, 'querySelector');
    const el = document.getElementById('p')!;
    for (let i = 0; i < 60; i++) collectFrameworkSignals(el); // ~one second of hover frames
    expect(pageWideQueries(spy)).toBeLessThanOrEqual(2); // one scan per fact, not 60
  });

  it('still reports page-level Astro islands', () => {
    document.body.innerHTML = '<astro-island></astro-island><p id="p"></p>';
    expect(collectFrameworkSignals(document.getElementById('p')!).pageHasAstroIslands).toBe(true);
  });

  it('notices islands that appear after the cache window', () => {
    document.body.innerHTML = '<p id="p"></p>';
    const el = document.getElementById('p')!;
    expect(collectFrameworkSignals(el).pageHasAstroIslands).toBe(false);
    document.body.insertAdjacentHTML('beforeend', '<astro-island></astro-island>');
    vi.advanceTimersByTime(1_500);
    vi.setSystemTime(clock + 1_500);
    expect(collectFrameworkSignals(el).pageHasAstroIslands).toBe(true);
  });

});
