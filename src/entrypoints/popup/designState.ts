import type { DesignSystem, StyleSampleResult } from '../../engine/types';

export type DesignState =
  | { status: 'loading' }
  | { status: 'ok'; ds: DesignSystem }
  | { status: 'unavailable' }
  | { status: 'reload'; tabId: number }
  | { status: 'error' }; // the page answered but its styles couldn't be processed

type Reply =
  | { status: 'ok'; data: StyleSampleResult }
  | { status: 'unavailable' }
  | { status: 'reload'; tabId: number };

/** Map a content-script reply to a view state; processing failures are errors, never "reload". */
export function toDesignState(
  r: Reply,
  infer: (s: StyleSampleResult) => DesignSystem,
  log: (e: unknown) => void = (e) => console.error('[archify] design inference failed', e),
): DesignState {
  if (r.status !== 'ok') return r;
  try { return { status: 'ok', ds: infer(r.data) }; }
  catch (e) { log(e); return { status: 'error' }; }
}
