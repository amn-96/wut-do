import { flushSync } from 'react-dom';

/** Where the next animation grows from or shrinks to: the element's box, else the stylesheet's default (a soft pop). */
function setOrigin(el: Element | null | undefined) {
  const root = document.documentElement, box = el?.getBoundingClientRect();
  if (box?.width) root.style.setProperty('--nav-from', `translate(${box.x}px, ${box.y}px) scale(${box.width / innerWidth}, ${box.height / innerHeight})`);
  else root.style.removeProperty('--nav-from');
}

export const FRAME_READY = 'gs-frame-ready';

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
    // The page stays on the old snapshot until this resolves, so a guide frame's parse, layout and first images land before the animation, not in it.
    if (nav === 'open' && document.querySelector('iframe.html-guide[srcdoc]')) await new Promise((resolve) => window.addEventListener(FRAME_READY, resolve, { once: true }));
  });
  animationDone = running.finished.catch(() => {});
  running.finished.finally(() => delete root.dataset.nav);
  await running.updateCallbackDone;
}
