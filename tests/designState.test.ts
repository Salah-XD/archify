import { describe, it, expect, vi } from 'vitest';
import { toDesignState } from '../src/entrypoints/popup/designState';
import type { StyleSampleResult } from '../src/engine/types';

const data = { samples: [], customProps: {}, sampled: 0, capped: false, ms: 0 } as StyleSampleResult;

describe('toDesignState', () => {
  it('maps an inference exception to error (not reload) and logs it', () => {
    const log = vi.fn();
    const boom = new Error('boom');
    const s = toDesignState({ status: 'ok', data }, () => { throw boom; }, log);
    expect(s).toEqual({ status: 'error' });
    expect(log).toHaveBeenCalledWith(boom);
  });
  it('keeps reload only for the no-content-script reply', () => {
    expect(toDesignState({ status: 'reload', tabId: 3 }, () => { throw new Error('x'); })).toEqual({ status: 'reload', tabId: 3 });
    expect(toDesignState({ status: 'unavailable' }, () => { throw new Error('x'); })).toEqual({ status: 'unavailable' });
  });
  it('maps the sampler-failed sentinel to error (not reload)', () => {
    const infer = vi.fn();
    expect(toDesignState({ status: 'ok', data: { error: true } }, infer)).toEqual({ status: 'error' });
    expect(infer).not.toHaveBeenCalled();
  });
});
