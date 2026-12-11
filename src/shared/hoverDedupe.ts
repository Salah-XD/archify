type Rect = { x: number; y: number; width: number; height: number } | null;

/**
 * The hover probe fires every animation frame while the mouse moves, but the
 * cursor usually stays on the SAME element for many frames. Re-sending an
 * identical payload re-collects signals, crosses the world boundary and
 * re-renders the overlay for nothing (~2ms/frame on a large app). This drops
 * repeats: same element, same box. Elements with no usable box always send,
 * because the panel then follows the cursor. Call reset() whenever the overlay
 * may need a fresh hover to re-show (Esc soft-hide, click, inspector toggle).
 */
export class HoverDeduper {
  private lastEl: unknown = null;
  private lastKey = '';

  shouldSend(el: unknown, rect: Rect): boolean {
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      this.reset();
      return true;
    }
    const key = `${rect.x},${rect.y},${rect.width},${rect.height}`;
    if (el === this.lastEl && key === this.lastKey) return false;
    this.lastEl = el;
    this.lastKey = key;
    return true;
  }

  reset() {
    this.lastEl = null;
    this.lastKey = '';
  }
}
