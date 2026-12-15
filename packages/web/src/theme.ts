import { useEffect } from 'react';
import { SEED_HUES, type Settings } from './settings';

/** Mirrors the theme-related settings onto <html> attributes that theme.css keys on. */
export function useApplyTheme({ theme, seed, readerTheme, reduceMotion }: Settings) {
  const root = document.documentElement;
  useEffect(() => {
    const light = matchMedia('(prefers-color-scheme: light)');
    const apply = () => { root.dataset.theme = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme; };
    apply();
    light.addEventListener('change', apply);
    return () => light.removeEventListener('change', apply);
  }, [root, theme]);
  useEffect(() => {
    const hue = SEED_HUES[seed];
    if (hue === null) { delete root.dataset.seed; root.style.removeProperty('--seed-h'); return; }
    root.dataset.seed = '';
    root.style.setProperty('--seed-h', String(hue));
  }, [root, seed]);
  useEffect(() => { root.dataset.reader = readerTheme; }, [root, readerTheme]);
  useEffect(() => { root.dataset.motion = reduceMotion ? 'reduce' : ''; }, [root, reduceMotion]);
}
