import { type RefObject, useEffect } from 'react';
import { motionOff } from './transition';

// AOSP EdgeEffect (TYPE_STRETCH) constants.
const NATURAL_FREQUENCY = 24.657, DAMPING_RATIO = 0.98;
const DAMPED_FREQUENCY = NATURAL_FREQUENCY * Math.sqrt(1 - DAMPING_RATIO ** 2);
const ON_ABSORB_VELOCITY_ADJUSTMENT = 13;
const LINEAR_VELOCITY_TAKE_OVER = 200, LINEAR_DISTANCE_TAKE_OVER = 8;
const VELOCITY_THRESHOLD = 0.01, VALUE_THRESHOLD = 0.001;
/** EdgeEffect.dampStretchVector: stretch intensity for a pull of `t` (0..1 of the view height). */
const intensity = (t: number) => 0.016 * t + 0.016 * (1 - Math.exp((-t * Math.E) / 0.33));
/** RenderNode.stretch is a shader, not a scale; this gain makes a full pull an 8% scale. */
const SCALE_GAIN = 2.5;

/**
 * Android's stretch overscroll, redone on one element: the WebView's own stretches the whole screen, fixed bars included, so
 * MainActivity turns it off. A drag past the end stretches; release and flings that hit the end run EdgeEffect's spring.
 */
export function useStretch(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    // Without its own layer every transform change repaints and re-rasters the whole grid: about 16 ms per frame on the Duo.
    const grid = ref.current!;
    grid.style.willChange = 'transform';
    let distance = 0; // EdgeEffect.mDistance: 0..1 of the viewport height
    let velocity = 0; // px/s
    let edge: 'top' | 'bottom' = 'top';
    let touching = false, releasedAt = 0, frame = 0, lastT = 0;
    let lastScrollY = window.scrollY, lastScrollT = 0, scrollV = 0;
    const atEnd = (e: typeof edge) => (e === 'top' ? window.scrollY <= 0 : window.scrollY >= document.documentElement.scrollHeight - innerHeight - 1);

    const paint = () => {
      const el = ref.current!;
      if (distance <= 0) { el.style.transform = ''; return; }
      // The origin must come from the untransformed box, so only set it as a stretch begins.
      if (!el.style.transform) el.style.transformOrigin = `0 ${(edge === 'top' ? 0 : innerHeight) - el.getBoundingClientRect().top}px`;
      el.style.transform = `scaleY(${1 + intensity(distance) * SCALE_GAIN})`;
    };

    // EdgeEffect.updateSpring, per frame.
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      const h = innerHeight;
      if (Math.abs(velocity) <= LINEAR_VELOCITY_TAKE_OVER && distance * h < LINEAR_DISTANCE_TAKE_OVER && Math.sign(velocity) === -Math.sign(distance)) {
        velocity = Math.sign(velocity) * LINEAR_VELOCITY_TAKE_OVER;
        const next = distance + (velocity * dt) / h;
        distance = Math.sign(next) !== Math.sign(distance) ? 0 : next;
      } else {
        const decay = Math.exp(-DAMPING_RATIO * NATURAL_FREQUENCY * dt);
        const cos = distance * h;
        const sin = (DAMPING_RATIO * NATURAL_FREQUENCY * cos + velocity) / DAMPED_FREQUENCY;
        const x = decay * (cos * Math.cos(DAMPED_FREQUENCY * dt) + sin * Math.sin(DAMPED_FREQUENCY * dt));
        velocity = x * -NATURAL_FREQUENCY * DAMPING_RATIO + decay * (-DAMPED_FREQUENCY * cos * Math.sin(DAMPED_FREQUENCY * dt) + DAMPED_FREQUENCY * sin * Math.cos(DAMPED_FREQUENCY * dt));
        distance = x / h;
        if (distance > 1) { distance = 1; velocity = 0; }
        if (x < 0 || (Math.abs(velocity) < VELOCITY_THRESHOLD && x < VALUE_THRESHOLD)) { distance = 0; velocity = 0; }
      }
      paint();
      frame = distance > 0 || velocity !== 0 ? requestAnimationFrame(step) : 0;
    };
    const animate = () => { if (!frame) { lastT = performance.now(); frame = requestAnimationFrame(step); } };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };

    // Once a drag stretches, native scrolling in the same gesture would move the page while the stretch unwinds: two motion sources.
    // The page is locked and this drag scrolls it from JS instead, unwinding the stretch first like EdgeEffect.
    const root = document.documentElement;
    let locked = false, lastY = 0;
    const lock = (on: boolean) => { locked = on; root.style.overflow = on ? 'hidden' : ''; };
    const start = (e: TouchEvent) => {
      touching = true;
      stop();
      velocity = 0;
      lastY = e.touches[0]!.clientY;
      lock(distance > 0); // a stretch still in motion is caught where it is
    };
    const move = (e: TouchEvent) => {
      const y = e.touches[0]!.clientY, dy = y - lastY;
      lastY = y;
      if (motionOff() || dy === 0) return;
      const want = dy > 0 ? 'top' : 'bottom';
      if (distance === 0 && !atEnd(want)) { if (locked) window.scrollTo(0, window.scrollY - dy); return; }
      if (distance === 0) { edge = want; lock(true); }
      distance = Math.min(1, Math.max(0, distance + ((edge === 'top' ? dy : -dy)) / innerHeight));
      paint();
    };
    const end = () => {
      touching = false;
      releasedAt = performance.now();
      lock(false);
      if (distance > 0) animate();
    };
    // A fling that runs into an end: EdgeEffect.onAbsorb starts the spring from the fling's velocity.
    const scroll = () => {
      const now = performance.now(), y = window.scrollY;
      const dt = (now - lastScrollT) / 1000;
      const prevV = dt < 0.1 ? scrollV : 0;
      scrollV = dt > 0 && dt < 0.1 ? (y - lastScrollY) / dt : 0;
      lastScrollY = y;
      lastScrollT = now;
      const v = Math.abs(prevV) > Math.abs(scrollV) ? prevV : scrollV;
      if (touching || frame || distance > 0 || motionOff() || now - releasedAt > 3000 || v === 0) return;
      const hit = v > 0 ? 'bottom' : 'top';
      if (!atEnd(hit)) return;
      edge = hit;
      velocity = Math.abs(v) * ON_ABSORB_VELOCITY_ADJUSTMENT;
      paint();
      animate();
    };

    const listeners = { touchstart: start, touchmove: move, touchend: end, touchcancel: end, scroll } as const;
    const entries = Object.entries(listeners) as Array<[string, EventListener]>;
    entries.forEach(([type, fn]) => window.addEventListener(type, fn, { passive: true }));
    return () => { stop(); lock(false); grid.style.willChange = ''; entries.forEach(([type, fn]) => window.removeEventListener(type, fn)); };
  }, [ref, on]);
}
