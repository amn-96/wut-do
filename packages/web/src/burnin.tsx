import { useEffect, useRef, useState } from 'react';
import { everyWhileOpen, onBackground, onForeground } from './lifecycle';

const INPUTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/** True after `seconds` without any input (0 = never). Any input clears it at once, and so does leaving the app; `onWake` runs when it does. */
export function useIdle(seconds: number, onWake?: () => void): boolean {
  const [idle, setIdle] = useState(false);
  const wake = useRef(onWake);
  wake.current = onWake;
  useEffect(() => {
    setIdle(false);
    if (!seconds) return;
    let last = Date.now();
    let isIdle = false;
    const set = (v: boolean) => { isIdle = v; setIdle(v); };
    const onInput = () => {
      last = Date.now();
      if (isIdle) { set(false); wake.current?.(); }
    };
    const stopTick = everyWhileOpen(1000, () => { if (!isIdle && Date.now() - last >= seconds * 1000) set(true); });
    const removers = [onBackground(onInput), onForeground(onInput)];
    INPUTS.forEach((e) => window.addEventListener(e, onInput, { capture: true, passive: true }));
    return () => { stopTick(); removers.forEach((remove) => remove()); INPUTS.forEach((e) => window.removeEventListener(e, onInput, { capture: true })); };
  }, [seconds]);
  return idle;
}

const ORBIT = [[0, 0], [3, 2], [-2, 3], [-3, -2], [2, -3]] as const;

/** Moves anything with the `drift` class a few px every minute so static UI never lights the same pixels for long. */
export function useBurnInShift() {
  useEffect(() => {
    let step = 0;
    // Scoped to the drifting elements: inherited properties set on :root restyle the whole document, ~40 ms on a long text guide.
    const sheet = document.head.appendChild(document.createElement('style'));
    const apply = () => {
      const [x, y] = ORBIT[step++ % ORBIT.length]!;
      sheet.textContent = `.drift, .app-bar > * { --shift-x: ${x}px; --shift-y: ${y}px; }`;
    };
    const stop = everyWhileOpen(60_000, apply);
    return () => { stop(); sheet.remove(); };
  }, []);
}

/** Full-screen black veil after the idle period. It lets input through, so the touch that wakes the screen also lands. */
export function IdleDim({ seconds }: { seconds: number }) {
  return <div className={`dim${useIdle(seconds) ? ' on' : ''}`} aria-hidden="true" />;
}
