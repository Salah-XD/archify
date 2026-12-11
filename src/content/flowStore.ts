import { assembleFlow, classifyStorage } from '../engine/flow';
import { detectComponentType } from '../engine/componentType';
import type {
  DomSignals, InteractionFlow, FlowStep, Attribution, RawNetwork,
} from '../engine/types';

interface Open { id: number; component: string | null; type: string; steps: FlowStep[]; }

export class FlowStore {
  private open: Open | null = null;
  private latestFlow: InteractionFlow | null = null;

  openInteraction(p: { id: number; component: string | null; dom: DomSignals }) {
    // Reset previous flow when a new interaction begins (not on locationchange, so a
    // SPA nav that is PART of the current flow can still be read from the overlay).
    this.latestFlow = null;
    this.open = { id: p.id, component: p.component, type: detectComponentType(p.dom).type, steps: [] };
    this.commit();
  }

  /** Each add* returns true only if the step joined the open flow (so callers can
   *  skip repainting / re-parking the flow for unrelated traffic). */
  addApi(n: RawNetwork & { attribution: Attribution | null }): boolean {
    if (!n.attribution) return false;
    return this.push(n.attribution, {
      kind: 'api', confidence: n.attribution.confidence,
      method: n.method, url: n.url, status: n.status, latencyMs: n.latencyMs,
    });
  }
  addStorage(p: { area: 'local' | 'session' | 'cookie'; key: string; attribution: Attribution | null }): boolean {
    if (!p.attribution) return false;
    return this.push(p.attribution, {
      kind: 'storage', confidence: p.attribution.confidence,
      storageClass: classifyStorage(p.key, p.area), storageKey: p.key, storageArea: p.area,
    });
  }
  addNav(p: { to: string; kind: 'push' | 'replace' | 'pop'; attribution: Attribution | null }): boolean {
    if (!p.attribution) return false;
    return this.push(p.attribution, {
      kind: 'nav', confidence: p.attribution.confidence, to: p.to, navKind: p.kind,
    });
  }

  latest(): InteractionFlow | null { return this.latestFlow; }
  reset() { this.open = null; this.latestFlow = null; }

  /** Restore a flow traced on the previous page (carried across a navigation).
   *  Tagged `carried` for the UI; the next openInteraction replaces it as usual. */
  hydrate(flow: InteractionFlow) {
    this.open = null;
    this.latestFlow = { ...flow, carried: true };
  }

  private push(attr: Attribution | null, step: FlowStep): boolean {
    if (!attr || !this.open || attr.interactionId !== this.open.id) return false;
    this.open.steps.push(step);
    this.commit();
    return true;
  }
  private commit() {
    if (this.open) this.latestFlow = assembleFlow(this.open.id, this.open.component, this.open.type, this.open.steps);
  }
}
