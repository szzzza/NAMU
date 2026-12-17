import { useCallback, useEffect, useRef } from 'react';

/**
 * Attaches a passive scroll listener to a scrollable element and adds the
 * `is-scrolling` class while actively scrolling, removing it after `delayMs`
 * (default 800ms) of inactivity. Safe for both always-mounted and conditionally
 * mounted elements (e.g., modals and dropdowns).
 */
export function useAutoHideScrollbar<T extends HTMLElement = HTMLDivElement>(
  delayMs = 800
) {
  const elementRef = useRef<T | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupListenerRef = useRef<(() => void) | null>(null);

  const detach = useCallback(() => {
    if (cleanupListenerRef.current) {
      cleanupListenerRef.current();
      cleanupListenerRef.current = null;
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const setRef = useCallback(
    (node: T | null) => {
      if (elementRef.current === node) return;
      detach();
      elementRef.current = node;

      if (!node) return;

      const handleScroll = () => {
        node.classList.add('is-scrolling');
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
        }
        timerRef.current = setTimeout(() => {
          node.classList.remove('is-scrolling');
          timerRef.current = null;
        }, delayMs);
      };

      node.addEventListener('scroll', handleScroll, { passive: true });
      cleanupListenerRef.current = () => {
        node.removeEventListener('scroll', handleScroll);
        node.classList.remove('is-scrolling');
      };
    },
    [delayMs, detach]
  );

  useEffect(() => {
    return () => {
      detach();
    };
  }, [detach]);

  return setRef;
}
