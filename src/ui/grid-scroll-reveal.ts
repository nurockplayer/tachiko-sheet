export function scrollCellIntoGridNearest(cell: HTMLElement, scrollport: HTMLElement): boolean {
  const before = cell.getBoundingClientRect();
  const port = scrollport.getBoundingClientRect();
  const bodyTop = port.top + scrollport.clientTop + (scrollport.querySelector<HTMLElement>("thead")?.getBoundingClientRect().height ?? 0);
  const bodyBottom = port.top + scrollport.clientTop + scrollport.clientHeight;
  const right = port.left + scrollport.clientLeft + scrollport.clientWidth;
  const frozen = scrollport.querySelector<HTMLElement>("thead .ts-frozen-first-column");
  const gutter = scrollport.querySelector<HTMLElement>(".ts-gutter-head");
  const left = cell.classList.contains("ts-frozen-first-column") ? port.left
    : frozen?.getBoundingClientRect().right ?? (port.left + (gutter?.getBoundingClientRect().width ?? 0));
  const wide = before.right - before.left > right - left;
  const tall = before.bottom - before.top > bodyBottom - bodyTop;
  const tolerance = 1;
  const visible = (rect: DOMRect) => (wide ? Math.abs(rect.left - left) <= tolerance : rect.left >= left - tolerance && rect.right <= right + tolerance)
    && (tall ? Math.abs(rect.top - bodyTop) <= tolerance : rect.top >= bodyTop - tolerance && rect.bottom <= bodyBottom + tolerance);
  if (wide ? Math.abs(before.left - left) > tolerance : before.left < left - tolerance) scrollport.scrollLeft -= left - before.left;
  else if (!wide && before.right > right + tolerance) scrollport.scrollLeft += before.right - right;
  if (tall ? Math.abs(before.top - bodyTop) > tolerance : before.top < bodyTop - tolerance) scrollport.scrollTop -= bodyTop - before.top;
  else if (!tall && before.bottom > bodyBottom + tolerance) scrollport.scrollTop += before.bottom - bodyBottom;
  return visible(cell.getBoundingClientRect());
}

export interface FocusRevealBounds {
  top: number;
  bottom: number;
}

export function focusRevealScrollDelta(target: FocusRevealBounds, visible: FocusRevealBounds, clearance = 4): number {
  const targetTop = target.top - clearance;
  const targetBottom = target.bottom + clearance;
  if (targetTop < visible.top) return targetTop - visible.top;
  if (targetBottom > visible.bottom) return targetBottom - visible.bottom;
  return 0;
}

export function focusRevealNextScrollTop(current: number, delta: number, maximum: number): number {
  return Math.max(0, Math.min(maximum, current + delta));
}

export function focusRevealStillCurrent(input: {
  targetConnected: boolean;
  targetIsActive: boolean;
  compositionConnected: boolean;
  compositionIsCurrent: boolean;
}): boolean {
  return input.targetConnected && input.targetIsActive && input.compositionConnected && input.compositionIsCurrent;
}

/** Available grid viewport inside the active panel, before the panel itself must scroll. */
export function availableGridScrollHeight(gridTop: number, panelBottom: number): number {
  return Math.max(0, Math.floor(panelBottom - gridTop));
}
