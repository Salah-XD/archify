import type { DesignSystem, StyleSampleResult } from '../../engine/types';
import type { SamplerFailure } from '../../shared/sampleStyles';

export type DesignState =
  | { status: 'loading' }
  | { status: 'ok'; ds: DesignSystem }
  | { status: 'unavailable' }
  | { status: 'reload'; tabId: number }
  | { status: 'error' }; // the page answered but its styles couldn't be processed

type Reply =
  | { status: 'ok'; data: StyleSampleResult | SamplerFailure }
  | { status: 'unavailable' }
  | { status: 'reload'; tabId: number };

const SHORT_ROLES: Record<string, string> = {
  'primary-foreground': 'primary-fg',
  'muted-foreground': 'muted-fg',
};
/** Display label for a color role where width is tight (the full role stays in the tooltip). */
export function shortRole(role: string): string {
  return SHORT_ROLES[role] ?? role;
}

/** Compact px figure for display: rem-derived values like 5.52727 read as 5.5. */
export function fmtPx(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** Map a content-script reply to a view state; processing failures are errors, never "reload". */
export function toDesignState(
  r: Reply,
  infer: (s: StyleSampleResult) => DesignSystem,
  log: (e: unknown) => void = (e) => console.error('[archify] design inference failed', e),
): DesignState {
  if (r.status !== 'ok') return r;
  if ('error' in r.data) return { status: 'error' }; // the sampler threw in the page; reloading would throw again
  try { return { status: 'ok', ds: infer(r.data) }; }
  catch (e) { log(e); return { status: 'error' }; }
}
