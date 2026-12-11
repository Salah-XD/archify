import type { ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { isRestrictedUrl } from '../../shared/pageKind';

/** Shared popup primitives — the draughtsman look used by PROFILE and DESIGN. */

/** `drawAt` (ms): draw the hairline in from the left after this delay (reveal motion). */
export function Section({ title, children, drawAt }: { title: string; children: ReactNode; drawAt?: number }) {
  const drawn = drawAt !== undefined;
  return (
    <div data-section={title}>
      {/* labeled-rule header: redline tick + ink title + hairline — clearly a section, not a row */}
      <div className="section-rule mb-1.5 flex items-center gap-2">
        <span className="h-1 w-1 shrink-0 bg-redline" />
        <span className="text-[9px] font-semibold tracking-[0.28em] text-ink">{title}</span>
        <span
          className={`section-hairline h-px flex-1 bg-line ${drawn ? 'arch-rule' : ''}`}
          style={drawn ? { animationDelay: `${drawAt}ms` } : undefined}
        />
      </div>
      <div className="pl-3">{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-[10px] text-muted/70">{children}</div>;
}

export function UnavailableNote() {
  return (
    <div className="px-3 py-4 text-[11px] leading-relaxed text-muted">
      Archify can't inspect this page. Chrome blocks extensions on browser pages (<span className="text-ink-2">chrome://</span>) and the Web Store — open any normal website to use it.
    </div>
  );
}

export function ReloadPrompt({ tabId }: { tabId: number }) {
  return (
    <div className="px-3 py-4 text-[11px] leading-relaxed text-muted">
      <p className="mb-3">
        This page was open before Archify was ready. <span className="text-ink">Reload it</span> to inspect the page.
      </p>
      <button
        onClick={() => { void browser.tabs.reload(tabId); window.close(); }}
        className="border border-ink bg-ink px-3 py-1.5 text-[10px] font-semibold tracking-wide text-paper hover:border-redline hover:bg-redline"
      >
        ↻ Reload &amp; analyze
      </button>
    </div>
  );
}

/**
 * Which tab the popup inspects. `?tabId=` is a test-only hook (the e2e opens
 * popup.html as a regular tab, where "active tab" would be the popup itself).
 */
export async function resolveTargetTab(): Promise<{ tabId: number; url: string | undefined } | null> {
  const raw = new URLSearchParams(location.search).get('tabId');
  const forced = raw ? Number(raw) : NaN;
  const tab = Number.isFinite(forced) && forced > 0
    ? await browser.tabs.get(forced).catch(() => undefined)
    : (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  return tab?.id ? { tabId: tab.id, url: tab.url } : null;
}

export type TabReply<T> =
  | { status: 'ok'; data: T }
  | { status: 'unavailable' }            // restricted page — chrome://, web store, etc.
  | { status: 'reload'; tabId: number }; // normal page, but the content script isn't running

/** Ask the content script something; classify "no answer" exactly the same for every tab. */
export async function askTab<T>(tabId: number, url: string | undefined, type: string): Promise<TabReply<T>> {
  const restricted = isRestrictedUrl(url);
  try {
    const data = (await browser.tabs.sendMessage(tabId, { type })) as T | undefined;
    if (data) return { status: 'ok', data };
  } catch {
    // sendMessage threw → no content script listening. On a normal page that
    // means it loaded before Archify was installed/enabled — a reload fixes it.
  }
  return restricted ? { status: 'unavailable' } : { status: 'reload', tabId };
}
