import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { type SavedAsset, toBase64 } from '@wutdo/core';
import { useSyncExternalStore } from 'react';
import { motionOff } from './transition';

export type FoldResult = 'FOLDED' | 'ALREADY_FOLDED' | 'PERMISSION_MISSING' | 'HANDLE_FAILED';
type Flag = Promise<{ value: boolean }>;

interface OverlayPlugin {
  canDrawOverlays(): Flag;
  requestPermission(): Promise<void>;
  fold(): Promise<{ result: FoldResult }>;
  unfold(): Promise<void>;
  swapAppDisplay(): Flag;
  swapPanelDisplay(): Flag;
  parkPanel(): Promise<void>;
  setFocusable(options: { value: boolean }): Promise<void>;
  hasOtherDisplay(): Flag;
  setLook(look: { art?: string; primary: string; onPrimary: string; surface: string; onSurface: string; motion: boolean }): Promise<void>;
  addListener(event: 'folded' | 'unfolded' | 'panelShown' | 'panelParked' | 'back', handler: () => void): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<OverlayPlugin>('Overlay');
export const overlaySupported = Capacitor.isNativePlatform();

let panelOpen = false;
const subscribers = new Set<() => void>();
const setPanel = (open: boolean) => { panelOpen = open; subscribers.forEach((notify) => notify()); };
const isEditable = (el: Element | null) => !!el && (el.matches('input:not([type=checkbox], [type=radio], [type=range], [type=button]), textarea') || (el as HTMLElement).isContentEditable);

/** Whether the app is currently shown as the overlay panel over another app. */
export const usePanelOpen = () => useSyncExternalStore((notify) => { subscribers.add(notify); return () => { subscribers.delete(notify); }; }, () => panelOpen);

if (overlaySupported) {
  plugin.addListener('panelShown', () => setPanel(true));
  plugin.addListener('panelParked', () => setPanel(false));
  plugin.addListener('unfolded', () => setPanel(false));
  // The panel window refuses focus so the game keeps its buttons; a field in it asks for focus while it has it. The blur is deferred so moving between fields does not flicker the flag.
  document.addEventListener('focusin', (e) => { if (panelOpen && isEditable(e.target as Element)) plugin.setFocusable({ value: true }); });
  document.addEventListener('focusout', () => setTimeout(() => { if (panelOpen && !isEditable(document.activeElement)) plugin.setFocusable({ value: false }); }));
}

export const canDrawOverlays = async () => (await plugin.canDrawOverlays()).value;
export const requestOverlayPermission = () => plugin.requestPermission();
export const fold = async () => (await plugin.fold()).result;
export const unfold = () => plugin.unfold();
export const parkPanel = () => plugin.parkPanel();
export const swapPanelDisplay = async () => (await plugin.swapPanelDisplay()).value;
export const swapAppDisplay = async () => (await plugin.swapAppDisplay()).value;
export const hasOtherDisplay = async () => (await plugin.hasOtherDisplay()).value;
/** Hands the native overlay the open guide's cover and the theme it should match. */
export function setOverlayLook(art?: SavedAsset) {
  if (!overlaySupported) return;
  const theme = getComputedStyle(document.documentElement);
  const color = (role: string) => theme.getPropertyValue(`--md-${role}`).trim();
  void plugin.setLook({ art: art && toBase64(art.bytes), primary: color('primary'), onPrimary: color('on-primary'), surface: color('surface-container'), onSurface: color('on-surface'), motion: !motionOff() });
}
/** Listens for any of `events` until the returned function is called; does nothing outside the app. */
const listen = (events: Array<'folded' | 'unfolded' | 'panelShown' | 'panelParked'>, handler: () => void) => {
  const handles = overlaySupported ? events.map((event) => plugin.addListener(event, handler)) : [];
  return () => handles.forEach((handle) => void handle.then((listener) => listener.remove()));
};
export const onPanelHidden = (handler: () => void) => listen(['folded', 'panelParked'], handler);
export const onPanelVisible = (handler: () => void) => listen(['unfolded', 'panelShown'], handler);
export const onPanelBack = (handler: () => void) => plugin.addListener('back', handler);
