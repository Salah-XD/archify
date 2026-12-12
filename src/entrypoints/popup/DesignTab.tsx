import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { DesignSystem, StyleSampleResult } from '../../engine/types';
import type { SamplerFailure } from '../../shared/sampleStyles';
import { inferDesignSystem } from '../../engine/design';
import { exportDesign, pasteHint, type DesignFormat } from '../../engine/designExport';
import { getDesignFormat, setDesignFormat } from '../../shared/settings';
import { toDesignState, shortRole, fmtPx, type DesignState } from './designState';
import { drawDesignCard, exportCard } from './share';
import { Section, Empty, ReloadPrompt, UnavailableNote, askTab } from './ui';

type State = DesignState;

const FORMATS: { id: DesignFormat; label: string }[] = [
  { id: 'tailwind4', label: 'v4' },
  { id: 'shadcn', label: 'shadcn' },
  { id: 'tailwind3', label: 'v3' },
  { id: 'css', label: 'css' },
];

/** The measuring state is held at least this long so a fast page doesn't flash it. */
const MIN_MEASURE_MS = 350;
/** Reveal choreography (ms). Section rules draw first; their contents follow. */
const T = { colors: 0, swatches: 60, stagger: 35, type: 180, shape: 300, note: 440, done: 1100 };
const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

export function DesignTab({ tabId, host, url }: { tabId: number; host: string; url?: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [format, setFormat] = useState<DesignFormat>('tailwind4');

  // Requested once, on first open; the popup keeps this component mounted afterwards.
  useEffect(() => {
    let live = true;
    let hold: ReturnType<typeof setTimeout> | undefined;
    const t0 = performance.now();
    getDesignFormat().then((f) => { if (live) setFormat(f); }).catch(() => {});
    askTab<StyleSampleResult | SamplerFailure>(tabId, url, 'archify:getDesign').then((r) => {
      if (!live) return;
      const next = toDesignState(r, inferDesignSystem);
      hold = setTimeout(() => { if (live) setState(next); }, Math.max(0, MIN_MEASURE_MS - (performance.now() - t0)));
    });
    return () => { live = false; clearTimeout(hold); };
  }, [tabId, url]);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {state.status === 'loading' && <Measuring host={host} />}
        {state.status === 'unavailable' && <UnavailableNote />}
        {state.status === 'error' && (
          <div className="px-3 py-4 text-[11px] leading-relaxed text-muted">Couldn't read this page's styles.</div>
        )}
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

/**
 * A hairline ruler with a redline needle sweeping across it — the page being
 * measured — over a faint construction-line sketch of the sheet to come. The
 * sketch roughly holds the final height so the popup doesn't jump on reveal.
 */
function Measuring({ host }: { host: string }) {
  return (
    <div className="design-measuring min-h-[436px] space-y-3.5 px-3 py-3" aria-live="polite">
      <div className="pb-1">
        <div className="flex items-baseline justify-between gap-2 text-[10px]">
          <span className="min-w-0 truncate text-muted">
            measuring <span className="text-ink">{host || 'this page'}</span>…
          </span>
          <span className="shrink-0 text-[8px] tracking-[0.2em] text-muted/70">COLOR · TYPE · SHAPE</span>
        </div>
        <div className="arch-scan mt-2 h-4">
          <span className="arch-scan-needle" />
        </div>
      </div>
      <Sketch title="COLORS">
        <div className="grid grid-cols-4 gap-x-1.5 gap-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}>
              <div className="h-7 border border-dashed border-line" />
              <div className="mt-1.5 h-[3px] w-9 bg-line/70" />
              <div className="mt-1 h-[3px] w-7 bg-line/50" />
            </div>
          ))}
        </div>
      </Sketch>
      <Sketch title="TYPE">
        <div className="space-y-2.5 pt-0.5">
          {[52, 40, 46].map((w) => <div key={w} className="h-[5px] bg-line/70" style={{ width: `${w}%` }} />)}
        </div>
      </Sketch>
      <Sketch title="SHAPE">
        <div className="flex gap-2.5">
          {[2, 6, 10].map((r) => <div key={r} className="h-5 w-7 border border-dashed border-line" style={{ borderRadius: r }} />)}
        </div>
      </Sketch>
    </div>
  );
}

function Sketch({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="h-1 w-1 shrink-0 bg-line" />
        <span className="text-[9px] font-semibold tracking-[0.28em] text-muted/50">{title}</span>
        <span className="h-px flex-1 border-t border-dashed border-line" />
      </div>
      <div className="pl-3">{children}</div>
    </div>
  );
}

/**
 * Transient copy feedback, keyed per element (not per copied text — two tokens
 * with the same value must not both light up). Failure is surfaced too.
 */
type Mark = { id: string; n: number; ok: boolean };
function useCopy() {
  const [mark, setMark] = useState<Mark | null>(null);
  const n = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (id: string, text: string) => {
    clearTimeout(timer.current);
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch { ok = false; }
    setMark({ id, n: ++n.current, ok });
    timer.current = setTimeout(() => setMark(null), 2000);
  };
  return { mark, copy };
}

/** ✓ / ✕ glyph for a marked token. */
const glyph = (m: Mark) => (m.ok ? '✓' : '✕');

/** The 1px redline that sweeps in under a just-copied value. */
function Underline({ k }: { k: number }) {
  return <span key={k} aria-hidden className="arch-underline pointer-events-none absolute inset-x-0 bottom-0 h-px bg-redline" />;
}

function DesignBody({ ds }: { ds: DesignSystem }) {
  const { mark, copy } = useCopy();
  const at = (id: string) => (mark?.id === id ? mark : null);
  const failed = mark !== null && !mark.ok;
  // Reveal classes only during the intro, so returning to the tab (display
  // none → flex restarts CSS animations) just cross-fades instead of redrawing.
  const [intro, setIntro] = useState(true);
  useEffect(() => { const t = setTimeout(() => setIntro(false), T.done); return () => clearTimeout(t); }, []);
  const anim = (cls: string, ms: number) => (intro ? { className: cls, style: delay(ms) } : { className: '', style: undefined });

  const tip = (c: DesignSystem['colors'][number]) =>
    [c.value, c.role, `${Math.round(c.usage * 100)}%`, c.siteVar].filter(Boolean).join(' · ');
  const shapeEmpty = ds.radii.length === 0 && ds.shadows.length === 0 && ds.spacing.scale.length === 0;
  const maxSpace = Math.max(1, ...ds.spacing.scale);
  let k = 0; // running stagger index for the TYPE rows

  return (
    <div className="space-y-3.5 px-3 py-3 text-[11px]">
      <Section title="COLORS" drawAt={intro ? T.colors : undefined}>
        {ds.colors.length === 0 ? (
          <Empty>nothing measurable</Empty>
        ) : (
          <div className="grid grid-cols-4 gap-x-1.5 gap-y-2">
            {ds.colors.map((c, i) => {
              const id = `color:${i}`;
              const m = at(id);
              const a = anim('arch-draw-x', T.swatches + i * T.stagger);
              return (
                <button
                  key={id}
                  onClick={() => void copy(id, c.value)}
                  title={tip(c)}
                  aria-label={`${c.role} ${c.value}`}
                  className="swatch group min-w-0 text-left outline-none"
                >
                  <span
                    className={`swatch-chip flex h-7 w-full items-center justify-center border border-ink/25 group-hover:border-ink/60 group-focus-visible:border-ink ${a.className}`}
                    style={{ backgroundColor: c.value, ...a.style }}
                  >
                    {m && (
                      <span className={`arch-fade flex h-3.5 w-3.5 items-center justify-center border bg-paper text-[9px] leading-none ${
                        m.ok ? 'border-ink/70 text-ink' : 'border-redline text-redline'
                      }`}>
                        {glyph(m)}
                      </span>
                    )}
                  </span>
                  <span className="relative mt-1 block w-fit max-w-full truncate text-[8px] leading-tight tracking-[0.04em] text-ink-2 group-hover:text-ink">
                    {shortRole(c.role)}
                    {m?.ok && <Underline k={m.n} />}
                  </span>
                  <span className={`block text-[8px] leading-tight tabular-nums ${m ? 'text-redline' : 'text-muted'}`}>
                    {m ? (m.ok ? 'copied' : 'failed') : c.value}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Section>

      <Section title="TYPE" drawAt={intro ? T.type : undefined}>
        {ds.fonts.length === 0 && ds.typeScale.length === 0 ? (
          <Empty>nothing measurable</Empty>
        ) : (
          <div className="space-y-1.5">
            {ds.fonts.map((f) => {
              const id = `font:${f.role}`;
              const m = at(id);
              const a = anim('arch-fade-up', T.type + 40 + k++ * 40);
              return (
                <div key={f.role} className={`type-specimen flex items-baseline justify-between gap-2 ${a.className}`} style={a.style}>
                  <button
                    onClick={() => void copy(id, f.family)}
                    title={f.stack}
                    className="relative min-w-0 truncate text-left text-[13px] text-ink hover:text-redline"
                    style={{ fontFamily: f.stack }}
                  >
                    {m ? (m.ok ? '✓ copied' : '✕ copy failed') : f.family}
                    {m?.ok && <Underline k={m.n} />}
                  </button>
                  <span className="shrink-0 text-[8px] uppercase tracking-[0.12em] text-muted/70">{f.role}</span>
                </div>
              );
            })}
            {ds.typeScale.length > 0 && (() => {
              const a = anim('arch-fade-up', T.type + 40 + k++ * 40);
              return (
                <div className={`flex flex-wrap gap-1 pt-0.5 ${a.className}`} style={a.style}>
                  {ds.typeScale.map((t) => {
                    const id = `size:${t.name}`;
                    const m = at(id);
                    return (
                      <button
                        key={t.name}
                        onClick={() => void copy(id, `${t.px}px`)}
                        title={`${t.name} · ${fmtPx(t.px)}px${t.lineHeight ? ` / ${fmtPx(t.lineHeight)}` : ''} · ${Math.round(t.usage * 100)}%`}
                        className="size-chip relative border border-line px-1 py-0.5 text-[9px] tabular-nums text-ink-2 hover:border-ink/80 hover:text-ink"
                      >
                        {t.name} <span className={m ? 'text-redline' : 'text-muted'}>{m ? glyph(m) : fmtPx(t.px)}</span>
                        {m?.ok && <Underline k={m.n} />}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            {ds.weights.length > 0 && (() => {
              const a = anim('arch-fade-up', T.type + 40 + k++ * 40);
              return (
                <div className={`text-[9px] text-muted ${a.className}`} style={a.style}>
                  weights <span className="text-ink-2">{ds.weights.join(' · ')}</span>
                </div>
              );
            })()}
          </div>
        )}
      </Section>

      <Section title="SHAPE" drawAt={intro ? T.shape : undefined}>
        {shapeEmpty ? (
          <Empty>nothing measurable</Empty>
        ) : (
          <div className="space-y-2">
            {ds.radii.length > 0 && (
              <SpecRow label="radius" anim={anim('arch-fade-up', T.shape + 40)}>
                {ds.radii.map((r) => {
                  const id = `radius:${r.name}`;
                  return (
                    <Specimen key={r.name} id={id} cls="radius-specimen" title={`radius ${r.name} · ${fmtPx(r.px)}px`}
                      onCopy={() => void copy(id, r.name === 'full' ? '9999px' : `${r.px}px`)} m={at(id)}
                      caption={r.name === 'full' ? 'full' : <>{r.name} <span className="text-muted/70">{fmtPx(r.px)}</span></>}>
                      <span className="block h-5 w-7 border border-ink/60 bg-paper-2" style={{ borderRadius: Math.min(r.px, 10) }} />
                    </Specimen>
                  );
                })}
              </SpecRow>
            )}
            {ds.shadows.length > 0 && (
              <SpecRow label="shadow" anim={anim('arch-fade-up', T.shape + 80)}>
                {ds.shadows.map((s) => {
                  const id = `shadow:${s.name}`;
                  return (
                    <Specimen key={s.name} id={id} cls="shadow-specimen" title={s.value}
                      onCopy={() => void copy(id, s.value)} m={at(id)} caption={s.name}>
                      <span className="block h-5 w-7 border border-line bg-paper" style={{ boxShadow: s.value }} />
                    </Specimen>
                  );
                })}
              </SpecRow>
            )}
            {ds.spacing.scale.length > 0 && (
              <SpecRow
                label={<>spacing<span className="block normal-case tracking-normal text-ink-2">{fmtPx(ds.spacing.base)}px</span></>}
                anim={anim('arch-fade-up', T.shape + 120)}
                tight
              >
                {ds.spacing.scale.map((v) => {
                  const id = `space:${v}`;
                  const px = v * ds.spacing.base;
                  return (
                    <Specimen key={v} id={id} cls="space-specimen w-3.5" title={`${v} × ${fmtPx(ds.spacing.base)}px = ${fmtPx(px)}px`}
                      onCopy={() => void copy(id, `${px}px`)} m={at(id)} caption={v}>
                      <span className="mx-auto block w-1.5 bg-ink-2" style={{ height: Math.max(2, Math.round((v / maxSpace) * 18)) }} />
                    </Specimen>
                  );
                })}
              </SpecRow>
            )}
          </div>
        )}
      </Section>

      <p
        className={`design-note text-[8px] leading-snug ${failed ? 'text-redline' : 'text-muted/70'} ${intro ? 'arch-fade-up' : ''}`}
        style={intro ? delay(T.note) : undefined}
        aria-live="polite"
      >
        {failed ? (
          <span key="fail" className="arch-fade">copy failed — the clipboard isn't available here</span>
        ) : (
          <>
            sampled {ds.meta.sampled.toLocaleString('en-US')} elements · {ds.meta.fromSiteVars} from site CSS
            {ds.mode === 'dark' ? ' · dark theme captured' : ''}
          </>
        )}
      </p>
    </div>
  );
}

/** One row of the SHAPE specimen sheet: a fixed label column, specimens bottom-aligned. */
function SpecRow({ label, anim, tight, children }: {
  label: ReactNode; anim: { className: string; style: CSSProperties | undefined }; tight?: boolean; children: ReactNode;
}) {
  return (
    <div className={`flex items-end gap-2 ${anim.className}`} style={anim.style}>
      <span className="w-[46px] shrink-0 text-[8px] uppercase leading-tight tracking-[0.12em] text-muted/70">{label}</span>
      <div className={`flex min-w-0 flex-wrap items-end gap-y-1 ${tight ? 'gap-x-1' : 'gap-x-2.5'}`}>{children}</div>
    </div>
  );
}

function Specimen({ id, cls, title, onCopy, m, caption, children }: {
  id: string; cls: string; title: string; onCopy: () => void; m: Mark | null; caption: ReactNode; children: ReactNode;
}) {
  return (
    <button data-token={id} onClick={onCopy} title={title} className={`${cls} group flex flex-col items-center`}>
      {children}
      <span className={`relative mt-1 block whitespace-nowrap text-[8px] leading-tight tabular-nums ${
        m ? 'text-redline' : 'text-muted group-hover:text-ink'
      }`}>
        {m ? glyph(m) : caption}
        {m?.ok && <Underline k={m.n} />}
      </span>
    </button>
  );
}

type Flash = { text: string; ok: boolean; out: boolean; n: number };

function ActionRow({ ds, host, format, onFormat }: {
  ds: DesignSystem; host: string; format: DesignFormat; onFormat: (f: DesignFormat) => void;
}) {
  // COPY CODE confirmation: a full-row ink panel wipes in from the right with
  // the message, holds, then retracts the same way.
  const [flash, setFlash] = useState<Flash | null>(null);
  const n = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => clear, []);
  const show = (text: string, ok: boolean) => {
    clear();
    setFlash({ text, ok, out: false, n: ++n.current });
    timers.current.push(
      setTimeout(() => setFlash((f) => (f ? { ...f, out: true } : f)), 1840),
      setTimeout(() => setFlash(null), 2000),
    );
  };
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(exportDesign(ds, format, host));
      show(`✓ copied — ${pasteHint(format)}`, true);
    } catch { show('copy failed', false); }
  };

  // DESIGN CARD: same clipboard / download fallback as the profile's SHARE CARD.
  const [card, setCard] = useState<string | null>(null);
  const cardTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(cardTimer.current), []);
  const exportDesignCard = async () => {
    let msg: string;
    try {
      const r = await exportCard(drawDesignCard(ds, host), `${host || 'site'}-design`);
      msg = r === 'copied' ? '✓ card copied — paste anywhere' : '✓ card downloaded';
    } catch { msg = 'export failed'; }
    setCard(msg);
    clearTimeout(cardTimer.current);
    cardTimer.current = setTimeout(() => setCard(null), 2000);
  };

  const active = Math.max(0, FORMATS.findIndex((f) => f.id === format));
  return (
    <div className="shrink-0 border-t border-ink/80 px-3 py-2 text-[9px]">
      <div className="relative flex items-center gap-1.5">
        <div role="group" aria-label="Export format" className="format-seg relative flex shrink-0 border border-ink/80">
          {/* the ink block slides behind the active format */}
          <span
            aria-hidden
            className="arch-slide pointer-events-none absolute inset-y-0 left-0 w-[38px] bg-ink"
            style={{ transform: `translateX(${active * 38}px)` }}
          />
          {FORMATS.map((f) => (
            <button
              key={f.id}
              data-format={f.id}
              aria-pressed={format === f.id}
              onClick={() => onFormat(f.id)}
              className={`relative w-[38px] py-1 text-center tracking-wide transition-colors duration-150 ${
                format === f.id ? 'text-paper' : 'text-muted hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => void copyCode()}
          className="copy-code min-w-0 flex-1 truncate border border-ink bg-ink px-2 py-1 font-semibold tracking-[0.12em] text-paper hover:border-redline hover:bg-redline"
        >
          COPY CODE
        </button>
        {flash && (
          // A sibling of the button (not a child) so clicks aimed at the format control
          // underneath aren't bubbled into COPY CODE; pointer-events-none keeps it clickable.
          // Positioned against the row, so it spans the format control too.
            <span
              key={flash.n}
              aria-live="polite"
              data-testid="copy-flash"
              className={`pointer-events-none absolute inset-0 flex items-center overflow-hidden px-2 font-normal tracking-wide text-paper ${
                flash.ok ? 'bg-ink' : 'bg-redline'
              } ${flash.out ? 'arch-wipe-out' : 'arch-wipe-in'}`}
            >
              <span className="arch-fade min-w-0 truncate" style={delay(110)}>{flash.text}</span>
              {flash.ok && <span aria-hidden className="arch-underline absolute inset-x-0 bottom-0 h-px bg-redline" style={delay(150)} />}
            </span>
        )}
      </div>
      <div className="design-actions-secondary mt-1.5 flex items-center gap-1.5">
        <button
          onClick={() => void exportDesignCard()}
          className="design-card border border-ink/80 px-2 py-1 tracking-wide hover:bg-ink hover:text-paper"
        >
          {card ?? 'DESIGN CARD'}
        </button>
        <span className="ml-auto shrink-0 text-muted/70">1200×630 png</span>
      </div>
    </div>
  );
}
