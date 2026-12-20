import { App as AppPlugin } from '@capacitor/app';
import { onPanelBack, overlaySupported, parkPanel } from './overlay';

const handlers = new Set<() => void>();
const fire = () => handlers.forEach((handler) => handler());

AppPlugin.addListener('backButton', fire);
// The panel window is not the activity's, so its Back arrives as a plugin event; with nothing left to close it folds the panel away.
if (overlaySupported) onPanelBack(() => (handlers.size ? fire() : parkPanel()));

/** Registers a Back handler (the system button, or Back inside the overlay panel); returns its remover. */
export const onBack = (handler: () => void) => {
  handlers.add(handler);
  return () => { handlers.delete(handler); };
};
