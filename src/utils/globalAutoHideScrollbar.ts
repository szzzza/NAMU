/**
 * Global auto-hide scrollbar manager.
 * - Uses ONE capture-phase `scroll` listener on `document` to toggle `.is-scrolling`
 *   on any scrollable container (pages, modals, lists, tables, dropdowns, horizontal scroll)
 *   and hides it ~1s after scrolling stops.
 * - Detects hovering over a scrollbar track/thumb and dragging a scrollbar thumb
 *   (via `.is-scrollbar-hover` + `.is-scrolling`) so both Chrome/Edge and Firefox show
 *   the scrollbar while hovered or dragged, without causing any layout/width shift.
 */

const HIDE_DELAY_MS = 1000;
const SCROLLBAR_HIT_MARGIN_PX = 14;

let initialized = false;

function isElementScrollable(el: HTMLElement): { canScrollY: boolean; canScrollX: boolean } {
  const canScrollY = el.scrollHeight > el.clientHeight + 1;
  const canScrollX = el.scrollWidth > el.clientWidth + 1;
  if (!canScrollY && !canScrollX) {
    return { canScrollY: false, canScrollX: false };
  }
  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  const overflowX = style.overflowX;
  const scrollableY =
    canScrollY &&
    (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay");
  const scrollableX =
    canScrollX &&
    (overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay");
  return { canScrollY: scrollableY, canScrollX: scrollableX };
}

function isPointerOverScrollbar(el: HTMLElement, clientX: number, clientY: number): boolean {
  const { canScrollY, canScrollX } = isElementScrollable(el);
  if (!canScrollY && !canScrollX) return false;

  const rect = el.getBoundingClientRect();
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return false;
  }

  // Vertical scrollbar sits along the right inner edge (left edge in RTL, though app is LTR)
  if (canScrollY) {
    const nativeVBar = Math.max(el.offsetWidth - el.clientWidth, SCROLLBAR_HIT_MARGIN_PX);
    if (clientX >= rect.right - nativeVBar) {
      return true;
    }
  }

  // Horizontal scrollbar sits along the bottom inner edge
  if (canScrollX) {
    const nativeHBar = Math.max(el.offsetHeight - el.clientHeight, SCROLLBAR_HIT_MARGIN_PX);
    if (clientY >= rect.bottom - nativeHBar) {
      return true;
    }
  }

  return false;
}

function findScrollbarTargetAtPoint(startNode: EventTarget | null, clientX: number, clientY: number): HTMLElement | null {
  let node: HTMLElement | null =
    startNode instanceof HTMLElement
      ? startNode
      : startNode instanceof Node
        ? startNode.parentElement
        : null;

  let depth = 0;
  while (node && depth < 16) {
    if (isPointerOverScrollbar(node, clientX, clientY)) {
      return node;
    }
    if (node === document.documentElement) break;
    node = node.parentElement;
    depth++;
  }
  return null;
}

export function initGlobalAutoHideScrollbar(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }
  if (initialized) {
    return () => {};
  }
  initialized = true;

  const timers = new WeakMap<HTMLElement, number>();
  let hoveredEl: HTMLElement | null = null;
  let draggingEl: HTMLElement | null = null;

  const clearTimer = (el: HTMLElement) => {
    const existing = timers.get(el);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timers.delete(el);
    }
  };

  const scheduleHide = (el: HTMLElement) => {
    clearTimer(el);
    const id = window.setTimeout(() => {
      timers.delete(el);
      if (draggingEl === el || hoveredEl === el) {
        return;
      }
      el.classList.remove("is-scrolling");
    }, HIDE_DELAY_MS);
    timers.set(el, id);
  };

  const markScrolling = (el: HTMLElement) => {
    el.classList.add("is-scrolling");
    if (draggingEl === el) {
      clearTimer(el);
      return;
    }
    scheduleHide(el);
  };

  const setHoveredEl = (next: HTMLElement | null) => {
    if (hoveredEl === next) return;
    if (hoveredEl) {
      const prev = hoveredEl;
      prev.classList.remove("is-scrollbar-hover");
      if (draggingEl !== prev && prev.classList.contains("is-scrolling")) {
        scheduleHide(prev);
      }
    }
    hoveredEl = next;
    if (hoveredEl) {
      hoveredEl.classList.add("is-scrollbar-hover");
      clearTimer(hoveredEl);
    }
  };

  const onScroll = (event: Event) => {
    const rawTarget = event.target;
    const el =
      rawTarget === document
        ? document.documentElement
        : rawTarget instanceof HTMLElement
          ? rawTarget
          : null;
    if (!el) return;
    markScrolling(el);
  };

  let rafPending = false;
  let lastMoveEvent: PointerEvent | null = null;

  const processPointerMove = () => {
    rafPending = false;
    const e = lastMoveEvent;
    lastMoveEvent = null;
    if (!e || e.pointerType === "touch") return;
    if (draggingEl) return;

    const hit = findScrollbarTargetAtPoint(e.target, e.clientX, e.clientY);
    setHoveredEl(hit);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch" || draggingEl) return;
    lastMoveEvent = event;
    if (!rafPending) {
      rafPending = true;
      window.requestAnimationFrame(processPointerMove);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const hit = findScrollbarTargetAtPoint(event.target, event.clientX, event.clientY);
    if (hit) {
      draggingEl = hit;
      hit.classList.add("is-scrolling", "is-scrollbar-hover");
      clearTimer(hit);
    }
  };

  const finishDrag = (event?: PointerEvent) => {
    if (!draggingEl) return;
    const el = draggingEl;
    draggingEl = null;

    const stillHovering =
      event && event.pointerType !== "touch"
        ? isPointerOverScrollbar(el, event.clientX, event.clientY)
        : false;

    if (stillHovering) {
      setHoveredEl(el);
    } else {
      el.classList.remove("is-scrollbar-hover");
      if (hoveredEl === el) hoveredEl = null;
      scheduleHide(el);
    }
  };

  const onDocumentLeave = () => {
    if (!draggingEl) {
      setHoveredEl(null);
    }
  };

  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  window.addEventListener("pointerup", finishDrag, { passive: true });
  window.addEventListener("pointercancel", finishDrag, { passive: true });
  window.addEventListener("blur", () => finishDrag(), { passive: true });
  document.addEventListener("mouseleave", onDocumentLeave, { passive: true });

  return () => {
    initialized = false;
    document.removeEventListener("scroll", onScroll, { capture: true });
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerdown", onPointerDown, { capture: true });
    window.removeEventListener("pointerup", finishDrag);
    window.removeEventListener("pointercancel", finishDrag);
    document.removeEventListener("mouseleave", onDocumentLeave);
  };
}
