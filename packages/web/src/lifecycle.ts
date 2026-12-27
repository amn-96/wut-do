import { onPanelHidden, onPanelVisible } from './overlay';

const on = (state: DocumentVisibilityState, handler: () => void) => {
  const check = () => { if (document.visibilityState === state) handler(); };
  document.addEventListener('visibilitychange', check);
  return () => document.removeEventListener('visibilitychange', check);
};

/** The app left the screen: backgrounded, screen off, or folded away over a game. One change can report twice. Returns the remover. */
export const onBackground = (handler: () => void) => {
  const removers = [on('hidden', handler), onPanelHidden(handler)];
  return () => removers.forEach((remove) => remove());
};

export const onForeground = (handler: () => void) => {
  const removers = [on('visible', handler), onPanelVisible(handler)];
  return () => removers.forEach((remove) => remove());
};
