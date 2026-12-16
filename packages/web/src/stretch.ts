import { type RefObject, useEffect } from 'react';
import { motionOff } from './transition';

const MAX_STRETCH = 0.08;

/**
 * Android's stretch overscroll, redone on one element: the WebView's own stretches the whole screen, fixed bars included, so
 * styles.css turns it off where this is used.
 */
export function useStretch(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    let anchorY = 0; // finger position where the page stopped being able to scroll
    const start = (e: TouchEvent) => {
      anchorY = e.touches[0]!.clientY;
      ref.current!.style.transition = '';
    };
    const move = (e: TouchEvent) => {
      const el = ref.current!;
      const y = e.touches[0]!.clientY;
      const pull = y - anchorY;
      const atTop = window.scrollY <= 0;
      const atBottom = window.scrollY >= document.documentElement.scrollHeight - innerHeight - 1;
      if (motionOff() || !((pull > 0 && atTop) || (pull < 0 && atBottom))) {
        anchorY = y;
        el.style.transform = '';
        return;
      }
      if (!el.style.transform) el.style.transformOrigin = `0 ${(pull > 0 ? 0 : innerHeight) - el.getBoundingClientRect().top}px`;
      el.style.transform = `scaleY(${1 + Math.min(1, Math.abs(pull) / innerHeight) * MAX_STRETCH})`;
    };
    const end = () => {
      const el = ref.current!;
      el.style.transition = 'transform var(--dur-long) var(--ease-emph-decel)';
      el.style.transform = '';
    };
    const listeners = { touchstart: start, touchmove: move, touchend: end, touchcancel: end };
    const entries = Object.entries(listeners) as Array<[keyof typeof listeners, (e: TouchEvent) => void]>;
    entries.forEach(([type, fn]) => window.addEventListener(type, fn, { passive: true }));
    return () => entries.forEach(([type, fn]) => window.removeEventListener(type, fn));
  }, [ref, on]);
}
