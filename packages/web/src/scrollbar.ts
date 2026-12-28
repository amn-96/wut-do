import { Capacitor, registerPlugin } from '@capacitor/core';

const Scrollbar = registerPlugin<{ set(opts: { visible: boolean }): Promise<void> }>('Scrollbar');

/** The page's own scrollbar. Android draws it natively, out of CSS reach; iOS honors the CSS from 18.2 on. */
export function setNativeScrollbar(visible: boolean) {
  if (Capacitor.getPlatform() === 'android') Scrollbar.set({ visible });
  else document.documentElement.style.scrollbarWidth = visible ? '' : 'none';
}
