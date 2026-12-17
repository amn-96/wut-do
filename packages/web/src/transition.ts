import { flushSync } from 'react-dom';

/** Where the next animation grows from or shrinks to: the element's box, else the stylesheet's default (a soft pop). */
function setOrigin(el: Element | null | undefined) {
  const root = document.documentElement, box = el?.getBoundingClientRect();
  if (box?.width) root.style.setProperty('--nav-from', `translate(${box.x}px, ${box.y}px) scale(${box.width / innerWidth}, ${box.height / innerHeight})`);
  else root.style.removeProperty('--nav-from');
}

export const FRAME_READY = 'gs-frame-ready';
const FRAME_WAIT_MS = 150;

/** Resolves when the running screen animation ends (at once if none). */
export let animationDone: Promise<unknown> = Promise.resolve();

export const motionOff = () => {
  const { motion, perf } = document.documentElement.dataset;
  return motion === 'reduce' || perf === 'low' || matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * Applies a screen change as an open or close animation (styles.css), or at once when motion is turned down. `tile` finds the card
 * the screen belongs to. Resolves once the change is applied, without waiting for the animation.
 */
export async function transition(nav: 'open' | 'close', update: () => void, tile?: () => Element | null) {
  const root = document.documentElement;
  if (!document.startViewTransition || motionOff()) return update();
  root.dataset.nav = nav;
  const running = document.startViewTransition(async () => {
    // The card is measured while home is on screen: before opening, after closing.
    if (nav === 'open') setOrigin(tile?.());
    flushSync(update);
    if (nav === 'close') setOrigin(tile?.());
    // The page stays on the old snapshot until the frame's first content is ready, so its parse, layout and first images land before the animation, not in it. A slow frame is not waited for past the cap.
    if (nav === 'open' && document.querySelector('iframe.html-guide[srcdoc]')) await Promise.race([new Promise((resolve) => window.addEventListener(FRAME_READY, resolve, { once: true })), new Promise((resolve) => setTimeout(resolve, FRAME_WAIT_MS))]);
  });
  animationDone = running.finished.catch(() => {});
  running.finished.finally(() => delete root.dataset.nav);
  await running.updateCallbackDone;
}

/** A duration token in milliseconds. The production CSS minifier rewrites `220ms` as `.22s`, so the unit has to be read. */
export const tokenMs = (name: string) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value.endsWith('ms') ? parseFloat(value) : parseFloat(value) * 1000;
};
