import { Capacitor, registerPlugin } from '@capacitor/core';

interface ScreenBrightnessPlugin { set(options: { value: number }): Promise<void> }

const plugin = registerPlugin<ScreenBrightnessPlugin>('ScreenBrightness');

/** Only the Android app can set screen brightness. */
export const brightnessSupported = Capacitor.isNativePlatform();

/** Sets the brightness of the screen this app's window is on (null = system, sent as -1 = BRIGHTNESS_OVERRIDE_NONE). Native only: the Activity's window attribute, so no other display changes. */
export const setScreenBrightness = (value: number | null) => (brightnessSupported ? plugin.set({ value: value ?? -1 }) : Promise.resolve());
