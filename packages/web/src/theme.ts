import { useEffect, useState } from 'react';
import { isDark, roleVars, seedOf, systemAccent } from './palette';
import type { Settings } from './settings';

/** Mirrors the theme-related settings onto <html>: generated M3 role variables, and attributes that theme.css keys on. */
export function useApplyTheme({ theme, palette, customColor, readerTheme, reduceMotion, lowPerf }: Settings) {
  const root = document.documentElement;
  const accent = useSystemAccent();
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSystemDark(dark.matches);
    dark.addEventListener('change', on);
    return () => dark.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    const dark = isDark(palette, theme, systemDark);
    root.dataset.theme = dark ? 'dark' : 'light';
    for (const [k, v] of Object.entries(roleVars(palette, dark, seedOf(palette, customColor, accent)))) root.style.setProperty(k, v);
  }, [root, theme, palette, customColor, systemDark, accent]);
  useEffect(() => { root.dataset.reader = readerTheme; }, [root, readerTheme]);
  useEffect(() => { root.dataset.motion = reduceMotion ? 'reduce' : ''; }, [root, reduceMotion]);
  useEffect(() => { root.dataset.perf = lowPerf ? 'low' : ''; }, [root, lowPerf]);
}

/** The wallpaper accent, re-read when the app returns to the front (the wallpaper may have changed meanwhile). */
export function useSystemAccent() {
  const [accent, setAccent] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { if (document.visibilityState === 'visible') systemAccent().then(setAccent, () => {}); };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);
  return accent;
}
