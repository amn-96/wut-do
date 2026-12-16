import { Capacitor, registerPlugin } from '@capacitor/core';

const Scrollbar = registerPlugin<{ set(opts: { visible: boolean }): Promise<void> }>('Scrollbar');

/** Android draws the page's scrollbar natively, out of CSS reach. */
export function setNativeScrollbar(visible: boolean) {
  if (Capacitor.getPlatform() === 'android') Scrollbar.set({ visible });
}
