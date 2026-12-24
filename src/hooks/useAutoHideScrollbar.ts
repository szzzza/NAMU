import { useCallback } from 'react';

/**
 * Scrollbar auto-hiding is now managed globally via `initGlobalAutoHideScrollbar`
 * (single capture-phase scroll listener on `document`).
 * Kept as a compatible no-op ref hook for existing callers.
 */
export function useAutoHideScrollbar<T extends HTMLElement = HTMLDivElement>(
  _delayMs = 1000
) {
  return useCallback((_node: T | null) => {
    // Handled globally by initGlobalAutoHideScrollbar
  }, []);
}
