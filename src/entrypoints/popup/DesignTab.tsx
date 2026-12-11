import { useEffect, useRef, useState } from 'react';
import type { DesignSystem, StyleSampleResult } from '../../engine/types';
import { inferDesignSystem } from '../../engine/design';
import { exportDesign, pasteTarget, type DesignFormat } from '../../engine/designExport';
import { getDesignFormat, setDesignFormat } from '../../shared/settings';
import { Section, Empty, ReloadPrompt, UnavailableNote, askTab } from './ui';

type State =
  | { status: 'loading' }
  | { status: 'ok'; ds: DesignSystem }
  | { status: 'unavailable' }
  | { status: 'reload'; tabId: number };

const FORMATS: { id: DesignFormat; label: string }[] = [
  { id: 'tailwind4', label: 'v4' },
  { id: 'shadcn', label: 'shadcn' },
  { id: 'tailwind3', label: 'v3' },
  { id: 'css', label: 'css' },
];

export function DesignTab({ tabId, host, url }: { tabId: number; host: string; url?: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [format, setFormat] = useState<DesignFormat>('tailwind4');

  // Requested once, on first open; the popup keeps this component mounted afterwards.
  useEffect(() => {
    let live = true;
    getDesignFormat().then((f) => { if (live) setFormat(f); }).catch(() => {});
    askTab<StyleSampleResult>(tabId, url, 'archify:getDesign').then((r) => {
      if (!live) return;
      if (r.status !== 'ok') return setState(r);
      try { setState({ status: 'ok', ds: inferDesignSystem(r.data) }); }
      catch { setState({ status: 'reload', tabId }); }
    });
    return () => { live = false; };
  }, [tabId, url]);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {state.status === 'loading' && <div className="px-3 py-4 text-[11px] text-muted">sampling styles…</div>}
        {state.status === 'unavailable' && <UnavailableNote />}
        {state.status === 'reload' && <ReloadPrompt tabId={state.tabId} />}
        {state.status === 'ok' && <DesignBody ds={state.ds} />}
      </div>
      {state.status === 'ok' && (
        <ActionRow
          ds={state.ds}
          host={host}
          format={format}
          onFormat={(f) => { setFormat(f); void setDesignFormat(f); }}
        />
      )}
    </>
  );
}

/** Transient "copied" state for click-to-copy values. */
function useCopy() {
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setDone(text); }
    catch { setDone('!'); }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(null), 1200);
  };
  return { done, copy };
}

function DesignBody({ ds }: { ds: DesignSystem }) {
  const { done, copy } = useCopy();
  const tip = (c: DesignSystem['colors'][number]) =>
    [c.value, c.role, `${Math.round(c.usage * 100)}%`, c.siteVar].filter(Boolean).join(' · ');
  const shapeEmpty = ds.radii.length === 0 && ds.shadows.length === 0 && ds.spacing.scale.length === 0;
  return (
    <div className="space-y-3 px-3 py-3 text-[11px]">
      <Section title="COLORS">
        {ds.colors.length === 0 ? (
          <Empty>nothing measurable</Empty>
        ) : (
          <div className="grid grid-cols-6 gap-1">
            {ds.colors.map((c) => (
              <button
                key={c.role + c.value}
                onClick={() => void copy(c.value)}
                title={tip(c)}
                className="swatch group min-w-0 text-left"
              >
                <span
                  className="swatch-chip relative flex h-7 w-full items-center justify-center border border-ink/30 text-[9px]"
                  style={{ backgroundColor: c.value }}
                >
                  {done === c.value && <span className="bg-paper px-0.5 text-ink">✓</span>}
                </span>
                <span className="mt-0.5 block truncate text-[7px] leading-none tracking-wide text-muted group-hover:text-ink">
                  {c.role}
                </span>
              </button>
            ))}
          </div>
        )}
      </Section>

      <Section title="TYPE">
        {ds.fonts.length === 0 && ds.typeScale.length === 0 ? (
          <Empty>nothing measurable</Empty>
        ) : (
          <div className="space-y-1.5">
            {ds.fonts.map((f) => (
              <div key={f.role} className="type-specimen flex items-baseline justify-between gap-2">
                <button
                  onClick={() => void copy(f.family)}
                  title={f.stack}
                  className="min-w-0 truncate text-left text-[13px] text-ink hover:text-redline"
                  style={{ fontFamily: f.stack }}
                >
                  {done === f.family ? '✓ copied' : f.family}
                </button>
                <span className="shrink-0 text-[8px] uppercase tracking-[0.12em] text-muted/70">{f.role}</span>
              </div>
            ))}
            {ds.typeScale.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {ds.typeScale.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => void copy(`${t.px}px`)}
                    title={`${t.name} · ${t.px}px${t.lineHeight ? ` / ${t.lineHeight}` : ''} · ${Math.round(t.usage * 100)}%`}
                    className="size-chip border border-line px-1 py-0.5 text-[9px] tabular-nums text-ink-2 hover:border-ink/80 hover:text-ink"
                  >
                    {done === `${t.px}px` ? '✓' : <>{t.name} <span className="text-muted">{t.px}</span></>}
                  </button>
                ))}
              </div>
            )}
            {ds.weights.length > 0 && (
              <div className="text-[9px] text-muted">weights <span className="text-ink-2">{ds.weights.join(' · ')}</span></div>
            )}
          </div>
        )}
      </Section>

      <Section title="SHAPE">
        {shapeEmpty ? (
          <Empty>nothing measurable</Empty>
        ) : (
          <div className="space-y-2">
            {ds.radii.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {ds.radii.map((r) => (
                  <button key={r.name} onClick={() => void copy(`${r.px}px`)} title={`radius ${r.name} · ${r.px}px`} className="radius-specimen text-center">
                    <span
                      className="block h-6 w-6 border border-ink/60 bg-paper-2"
                      style={{ borderRadius: Math.min(r.px, 12) }}
                    />
                    <span className="mt-0.5 block text-[8px] text-muted">{done === `${r.px}px` ? '✓' : r.name}</span>
                  </button>
                ))}
              </div>
            )}
            {ds.shadows.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {ds.shadows.map((s) => (
                  <button key={s.name} onClick={() => void copy(s.value)} title={s.value} className="shadow-specimen text-center">
                    <span className="block h-6 w-8 border border-line bg-paper" style={{ boxShadow: s.value }} />
                    <span className="mt-0.5 block text-[8px] text-muted">{done === s.value ? '✓' : s.name}</span>
                  </button>
                ))}
              </div>
            )}
            {ds.spacing.scale.length > 0 && (
              <div className="text-[9px] text-muted">
                spacing <span className="text-ink-2">{ds.spacing.base}px</span> base ·{' '}
                <span className="tabular-nums text-ink-2">{ds.spacing.scale.join(' ')}</span>
              </div>
            )}
          </div>
        )}
      </Section>

      <p className="text-[8px] leading-snug text-muted/70">
        sampled {ds.meta.sampled} elements · {ds.meta.fromSiteVars} from site CSS
        {ds.mode === 'dark' ? ' · dark theme captured' : ''}
      </p>
    </div>
  );
}

function ActionRow({ ds, host, format, onFormat }: {
  ds: DesignSystem; host: string; format: DesignFormat; onFormat: (f: DesignFormat) => void;
}) {
  const [label, setLabel] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = (s: string) => {
    setLabel(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setLabel(null), 2000);
  };
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(exportDesign(ds, format, host));
      flash(`✓ copied — paste into ${pasteTarget(format)}`);
    } catch { flash('copy failed'); }
  };
  return (
    <div className="shrink-0 border-t border-ink/80 px-3 py-2 text-[9px]">
      <div className="flex items-center gap-1.5">
        <div role="group" aria-label="Export format" className="format-seg flex shrink-0">
          {FORMATS.map((f, i) => (
            <button
              key={f.id}
              data-format={f.id}
              aria-pressed={format === f.id}
              onClick={() => onFormat(f.id)}
              className={`border border-ink/80 px-1.5 py-1 tracking-wide ${i > 0 ? '-ml-px' : ''} ${
                format === f.id ? 'bg-ink text-paper' : 'text-muted hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => void copyCode()}
          className="copy-code min-w-0 flex-1 truncate border border-ink bg-ink px-2 py-1 tracking-wide text-paper hover:border-redline hover:bg-redline"
        >
          {label ?? 'COPY CODE'}
        </button>
      </div>
      {/* Task 7: DESIGN CARD action goes on this second line. */}
      <div className="design-actions-secondary mt-1.5 flex items-center gap-1.5 empty:hidden" />
    </div>
  );
}
