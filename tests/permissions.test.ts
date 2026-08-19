import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Chrome Web Store enforcement compares declared permissions against real call
 * sites: a permission with no call site is a policy violation ("Requesting but
 * not using") and grounds for REMOVAL, not just rejection. Archify was pulled on
 * 2026-08-20 for shipping `scripting`, which came from the initial WXT scaffold
 * and was never called — the MAIN-world script goes in via `runtime.getURL()` +
 * `web_accessible_resources`, not `chrome.scripting`.
 *
 * This test fails the build if that regresses. See docs/chrome-web-store-listing.md §6.
 */

/** Permissions granting an API namespace, where declaring one implies calling it. */
const API_BACKED: Record<string, string> = {
  scripting: 'scripting',
  tabs: 'tabs',
  webRequest: 'webRequest',
  cookies: 'cookies',
  bookmarks: 'bookmarks',
  history: 'history',
  downloads: 'downloads',
  notifications: 'notifications',
  alarms: 'alarms',
  contextMenus: 'contextMenus',
  debugger: 'debugger',
  management: 'management',
  storage: 'storage',
  idle: 'idle',
  proxy: 'proxy',
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const src = sourceFiles('src').map((f) => readFileSync(f, 'utf8')).join('\n');

const declared: string[] = (() => {
  const cfg = readFileSync('wxt.config.ts', 'utf8');
  const m = cfg.match(/permissions:\s*\[([^\]]*)\]/);
  if (!m) return [];
  return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
})();

describe('manifest permissions are actually used', () => {
  it('declares at least one permission (guards against a broken parse)', () => {
    expect(declared.length).toBeGreaterThan(0);
  });

  it.each(declared)('%s has a call site in src/', (perm) => {
    const ns = API_BACKED[perm];
    if (!ns) return; // non-API permission (e.g. a host match) — audited manually
    const called = new RegExp(`(browser|chrome)\.${ns}\.`).test(src);
    expect(called, `"${perm}" is declared in wxt.config.ts but no (browser|chrome).${ns}.* call exists in src/. Remove the permission or the code that needs it.`).toBe(true);
  });

  it('does not declare `scripting` — injection uses web_accessible_resources', () => {
    expect(declared).not.toContain('scripting');
  });
});
