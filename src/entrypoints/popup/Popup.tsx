import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { PageProfile, TechDetection, ApiSurface } from '../../engine/types';
import { getHoverEnabled, setHoverEnabled, getPopupTab, setPopupTab, type PopupTab } from '../../shared/settings';
import { recordProfileView, dismissReviewNudge } from '../../shared/reviewNudge';
import { REVIEW_URL } from '../../shared/links';
import { inventoryMarkdown, drawShareCard, exportCard } from './share';
import { Section, Empty, ReloadPrompt, UnavailableNote, resolveTargetTab, askTab } from './ui';
import { DesignTab } from './DesignTab';

type State =
  | { status: 'loading' }
  | { status: 'ok'; profile: PageProfile }
  | { status: 'unavailable' }            // restricted page — chrome://, web store, etc.
  | { status: 'reload'; tabId: number }; // normal page, but the content script isn't running

type Target = { tabId: number; url: string | undefined };

const TABS = ['profile', 'design'] as const;

function hostOf(url: string | undefined): string {
  try { return url ? new URL(url).hostname : ''; } catch { return ''; }
}

export function Popup() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [showNudge, setShowNudge] = useState(false);
  const [target, setTarget] = useState<Target | null | undefined>(undefined); // undefined = resolving
  const [tab, setTab] = useState<PopupTab | null>(null);                      // null = restoring
  const [designSeen, setDesignSeen] = useState(false);

  useEffect(() => { resolveTargetTab().then(setTarget); }, []);
  useEffect(() => { getPopupTab().then(setTab).catch(() => setTab('profile')); }, []);

  const selectTab = (t: PopupTab) => { setTab(t); void setPopupTab(t); };
  useEffect(() => { if (tab === 'design') setDesignSeen(true); }, [tab]);

  // PROFILE loads the first time it is shown (so a popup restored onto DESIGN
  // doesn't count a profile view the user never saw).
  const wantProfile = tab === 'profile';
  useEffect(() => {
    if (!wantProfile || target === undefined || state.status !== 'loading') return;
    if (target === null) return setState({ status: 'unavailable' });
    askTab<PageProfile>(target.tabId, target.url, 'archify:getProfile').then((r) => {
      if (r.status !== 'ok') return setState(r);
      // A real profile rendered = a successful use; count it toward the
      // one-time review ask. A storage failure only delays the ask.
      recordProfileView().then(setShowNudge).catch(() => {});
      setState({ status: 'ok', profile: r.data });
    });
  }, [wantProfile, target, state.status]);

  const host = (target && hostOf(target.url)) || (state.status === 'ok' ? state.profile.host : '');

  return (
    <div className="flex max-h-[560px] w-80 flex-col bg-paper font-mono text-ink">
      <header className="shrink-0 border-b border-ink/80">
        <div className="flex items-center gap-2 px-3 pb-1.5 pt-2.5">
          <span className="h-1.5 w-1.5 bg-redline" />
          <span className="text-[11px] font-semibold tracking-[0.28em]">ARCHIFY</span>
          <span className="ml-auto truncate text-[10px] text-muted">{host}</span>
        </div>
        <div role="tablist" className="popup-tabs relative flex px-3">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              data-tab={t}
              onClick={() => selectTab(t)}
              className={`popup-tab w-[76px] pb-1.5 pt-1 text-[9px] tracking-[0.2em] transition-colors duration-150 ${
                tab === t ? 'font-semibold text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              {t.toUpperCase()}
            </button>
          ))}
          {/* 2px ink bar riding the header rule; slides between tabs */}
          {tab && (
            <span
              aria-hidden
              className="popup-tab-ink arch-slide pointer-events-none absolute -bottom-px left-3 h-[2px] w-[76px] bg-ink"
              style={{ transform: `translateX(${TABS.indexOf(tab) * 76}px)` }}
            />
          )}
        </div>
      </header>

      {tab === 'profile' && (
        <div className="arch-fade flex min-h-0 flex-1 flex-col">
          {/* Header and toggle stay pinned; the profile scrolls between them. */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {state.status === 'loading' && <div className="px-3 py-4 text-[11px] text-muted">reading page…</div>}
            {state.status === 'unavailable' && <UnavailableNote />}
            {state.status === 'reload' && <ReloadPrompt tabId={state.tabId} />}
            {state.status === 'ok' && <Profile profile={state.profile} />}
          </div>

          {/* Pinned: the share/export actions must never scroll below the fold. */}
          {state.status === 'ok' && <ShareRow profile={state.profile} />}
          {state.status === 'ok' && showNudge && <ReviewNudge onDone={() => setShowNudge(false)} />}
        </div>
      )}

      {/* Mounted on first visit and kept (hidden) so the sample is requested once per popup lifetime.
          display none → flex restarts .arch-fade, so each return cross-fades in. */}
      {designSeen && target !== undefined && (
        <div className={`arch-fade min-h-0 flex-1 flex-col ${tab === 'design' ? 'flex' : 'hidden'}`}>
          {target === null ? <UnavailableNote /> : <DesignTab tabId={target.tabId} host={host} url={target.url} />}
        </div>
      )}

      <HoverToggle />
    </div>
  );
}

/** One-time review ask: earned (5th successful use), honest, and gone forever once acted on. */
function ReviewNudge({ onDone }: { onDone: () => void }) {
  const done = () => { void dismissReviewNudge(); onDone(); };
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-ink/80 px-3 py-2 text-[10px]">
      <span className="text-muted">Enjoying Archify?</span>
      <button
        onClick={() => { void browser.tabs.create({ url: REVIEW_URL }); done(); }}
        className="tracking-wide text-redline hover:text-ink"
      >
        ★ Review — 30 seconds
      </button>
      <button onClick={done} aria-label="Dismiss" className="text-muted hover:text-ink">✕</button>
    </div>
  );
}

function HoverToggle() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { getHoverEnabled().then(setOn); }, []);
  if (on === null) return null;
  return (
    <div className="shrink-0 border-t border-ink/80 px-3 py-2">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-muted">
          Archify inspector <span className="text-muted/60">· Ctrl+Shift+H</span>
        </span>
        <button
          onClick={() => { const next = !on; setOn(next); void setHoverEnabled(next); }}
          aria-pressed={on}
          className={`border px-2 py-0.5 tracking-wide ${on ? 'border-ink bg-ink text-paper' : 'border-line text-muted'}`}
        >
          {on ? '● ON' : '○ OFF'}
        </button>
      </div>
      <p className="mt-1 text-[9px] leading-snug text-muted/70">
        Hover any element to inspect it. Alt+click to lock onto one without triggering the page.
      </p>
    </div>
  );
}

function Profile({ profile }: { profile: PageProfile }) {
  const { stack, hosting, security } = profile;
  return (
    <div className="space-y-3 px-3 py-3 text-[11px]">
      <Section title="STACK">
        {stack.length === 0 ? (
          <Empty>no recognizable stack signals</Empty>
        ) : (
          groupByCategory(stack).map(([cat, items]) => (
            <div key={cat} className="flex gap-2 py-0.5">
              <span className="w-[68px] shrink-0 text-[8px] uppercase tracking-[0.12em] text-muted/70">{cat}</span>
              <span className="text-ink">{items.map((d) => d.name).join(' · ')}</span>
            </div>
          ))
        )}
      </Section>

      <Section title="HOSTING">
        {hosting.host || hosting.cdn || hosting.server ? (
          <div className="space-y-0.5">
            <HostRow label="host" value={hosting.host} />
            <HostRow label="cdn" value={hosting.cdn} />
            <HostRow label="server" value={hosting.server} />
          </div>
        ) : (
          <Empty>headers not exposed</Empty>
        )}
      </Section>

      <Section title="APIS">
        <ApiList apis={profile.apis ?? []} />
      </Section>

      <Section title="SECURITY">
        <div className="space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span className="text-muted">third-party scripts</span>
            <span className="tabular-nums">{security.thirdPartyScripts} / {security.totalScripts}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">third-party domains</span>
            <span className="tabular-nums">{security.thirdPartyDomains}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">scripts reading sensitive fields</span>
            <span className={`tabular-nums ${security.sensitiveReaders > 0 ? 'text-redline' : 'text-safe'}`}>
              {security.sensitiveReaders}
            </span>
          </div>
        </div>
        <Inventory profile={profile} />
      </Section>
    </div>
  );
}

function ApiList({ apis }: { apis: ApiSurface[] }) {
  if (apis.length === 0) return <Empty>no API traffic observed yet</Empty>;
  return (
    <div className="space-y-1">
      {apis.slice(0, 6).map((a) => (
        <div key={a.origin} className="text-[10px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className={`truncate ${a.isThirdParty ? 'text-redline' : 'text-ink'}`}>{a.origin}</span>
            <span className="shrink-0 tabular-nums text-muted">{a.count}× · {a.methods.join('/')}</span>
          </div>
          {a.paths[0] && <div className="truncate pl-2 text-[9px] text-muted/70">{a.paths.slice(0, 2).join(' · ')}</div>}
        </div>
      ))}
      {apis.length > 6 && <div className="text-[9px] text-muted/70">+{apis.length - 6} more origins</div>}
    </div>
  );
}

function Inventory({ profile }: { profile: PageProfile }) {
  const [open, setOpen] = useState(false);
  const rows = profile.scripts ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="mt-1.5">
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between text-[9px] tracking-[0.12em] text-muted hover:text-ink"
      >
        <span>{open ? '▾' : '▸'} SCRIPT INVENTORY <span className="text-muted/60">(PCI DSS 6.4.3)</span></span>
        <span className="tabular-nums">{rows.filter((r) => !r.inline).length}</span>
      </button>
      {open && (
        // No inner scroll — the inventory flows in the popup's main scroll region
        // (nested scrollbars inside a 560px popup fight each other).
        <div className="mt-1 space-y-0.5 border-t border-line pt-1">
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-1.5 text-[9px]">
              <span className={r.readsSensitive ? 'font-bold text-redline' : r.isThirdParty ? 'text-redline/70' : 'text-muted/50'}>
                {r.readsSensitive ? '!' : '▸'}
              </span>
              <span className="truncate text-ink/80" title={r.src ?? undefined}>
                {r.inline ? '(inline scripts)' : (r.src?.replace(/^https?:\/\//, '') ?? '—')}
              </span>
              {r.isThirdParty && <span className="ml-auto shrink-0 text-[8px] text-muted">3P</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ShareRow({ profile }: { profile: PageProfile }) {
  const [status, setStatus] = useState<string | null>(null);
  const flash = (s: string) => { setStatus(s); setTimeout(() => setStatus(null), 2000); };
  return (
    <div className="flex shrink-0 items-center gap-1.5 border-t border-ink/80 px-3 py-2 text-[9px]">
      <button
        onClick={async () => {
          try {
            const result = await exportCard(drawShareCard(profile), profile.host);
            flash(result === 'copied' ? 'card copied — paste anywhere' : 'card downloaded');
          } catch { flash('export failed'); }
        }}
        className="border border-ink/80 px-2 py-1 tracking-wide hover:bg-ink hover:text-paper"
      >
        SHARE CARD
      </button>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(inventoryMarkdown(profile));
            flash('inventory copied as markdown');
          } catch { flash('copy failed'); }
        }}
        className="border border-line px-2 py-1 tracking-wide text-muted hover:border-ink/80 hover:text-ink"
      >
        COPY INVENTORY
      </button>
      <span className="ml-auto truncate text-muted/70">{status ?? ''}</span>
    </div>
  );
}

function HostRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{label}</span>
      <span className={value ? 'text-ink' : 'text-muted/60'}>{value ?? '—'}</span>
    </div>
  );
}
function groupByCategory(stack: TechDetection[]): [string, TechDetection[]][] {
  const map = new Map<string, TechDetection[]>();
  for (const d of stack) {
    const arr = map.get(d.category) ?? [];
    arr.push(d);
    map.set(d.category, arr);
  }
  return [...map.entries()];
}
