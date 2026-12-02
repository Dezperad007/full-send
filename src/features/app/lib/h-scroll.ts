/** Pure helpers for the shared horizontal chip-row scroller (v3.63.1). */

/** How far a pointer must move before a click is treated as a drag (px). */
export const DRAG_THRESHOLD = 6;

/** Convert a wheel event into a horizontal delta to apply, or null if the page should keep the event.
 *  Vertical movement on an overflowing row becomes a horizontal scroll. Native horizontal / pinch-zoom is left alone. */
export function wheelDelta(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey?: boolean }, clientWidth: number): number | null {
  if (e.ctrlKey) return null;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return null;
  if (e.deltaY === 0) return null;
  const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(clientWidth, 1) : 1;
  return e.deltaY * scale;
}

/** Whether applying `delta` to `scrollLeft` would actually move the row (so we should preventDefault).
 *  At either end, scrolling further that way is left to the page. */
export function wouldScroll(scrollLeft: number, max: number, delta: number): boolean {
  if (max <= 0 || delta === 0) return false;
  const next = Math.max(0, Math.min(max, scrollLeft + delta));
  return next !== scrollLeft;
}

export function edgesOf(scrollLeft: number, scrollWidth: number, clientWidth: number): { left: boolean; right: boolean } {
  const max = scrollWidth - clientWidth;
  return { left: scrollLeft > 1, right: max - scrollLeft > 1 };
}

export function stepAmount(clientWidth: number, dir: -1 | 1): number {
  return Math.max(clientWidth * 0.7, 160) * dir;
}
