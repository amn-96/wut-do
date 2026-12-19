import { Capacitor, registerPlugin } from '@capacitor/core';
import { TonalPalette, argbFromHex, hexFromArgb, themeFromSourceColor } from '@material/material-color-utilities';

type Tones = Record<(typeof ROLE_TONES)[number][0], number>;
interface Palette { name: string; group: 'dynamic' | 'pastel' | 'mono' | 'custom'; seed?: string; hue?: number; chroma?: number; fixed?: 'light' | 'dark'; tones?: Partial<Tones> }

/** Used for Material You when the system has no accent to give (web, Android < 12), and as the first custom color. */
export const FALLBACK_SEED = '#2a7f8f';

export const PALETTES = {
  dynamic: { name: 'Material You', group: 'dynamic' },
  custom: { name: 'Custom', group: 'custom' },
  sage: { name: 'Sage', group: 'pastel', seed: '#7fa38a' },
  lavender: { name: 'Lavender', group: 'pastel', seed: '#a79bd6' },
  sky: { name: 'Sky', group: 'pastel', seed: '#7aaee0' },
  rose: { name: 'Rose', group: 'pastel', seed: '#e08fab' },
  peach: { name: 'Peach', group: 'pastel', seed: '#eba883' },
  paper: { name: 'Paper', group: 'mono', fixed: 'light', hue: 100, chroma: 3, tones: { primary: 30, primaryContainer: 86, secondaryContainer: 84, surface: 95, lowest: 97, low: 93, c: 91, high: 89, highest: 86, outlineVariant: 75 } },
  grey: { name: 'Grey', group: 'mono', fixed: 'dark', hue: 0, chroma: 0, tones: { primaryContainer: 45, onPrimaryContainer: 98, secondaryContainer: 38, onSecondaryContainer: 95, surface: 17, lowest: 14, low: 20, c: 23, high: 27, highest: 31, outlineVariant: 40 } },
  oled: { name: 'OLED Black', group: 'mono', fixed: 'dark', hue: 0, chroma: 0, tones: { primaryContainer: 25, secondaryContainer: 22, surface: 0, lowest: 0, low: 6, c: 10, high: 14, highest: 18, outlineVariant: 25, outline: 55 } },
} satisfies Record<string, Palette>;
export type PaletteId = keyof typeof PALETTES;

// [tone key, light, dark]: the M3 tone of each role on its tonal palette.
const ROLE_TONES = [
  ['primary', 40, 80], ['onPrimary', 100, 20], ['primaryContainer', 90, 30], ['onPrimaryContainer', 10, 90],
  ['secondary', 40, 80], ['secondaryContainer', 90, 30], ['onSecondaryContainer', 10, 90],
  ['tertiary', 40, 80], ['tertiaryContainer', 90, 30], ['onTertiaryContainer', 10, 90],
  ['surface', 98, 6], ['lowest', 100, 4], ['low', 96, 10], ['c', 94, 12], ['high', 92, 17], ['highest', 90, 22],
  ['onSurface', 10, 90], ['onSurfaceVariant', 30, 80], ['outline', 50, 60], ['outlineVariant', 80, 30],
] as const;

/** The seed of a palette that has none of its own: the custom color, or the system accent for Material You. */
export const seedOf = (id: PaletteId, customColor: string, accent: string | null) => (id === 'custom' ? customColor : accent);

const palettesOf = (p: Palette, systemSeed: string | null) => {
  if (p.hue !== undefined) { const t = TonalPalette.fromHueAndChroma(p.hue, p.chroma!); return { primary: t, secondary: t, tertiary: t, neutral: t, neutralVariant: t }; }
  return themeFromSourceColor(argbFromHex(p.seed ?? systemSeed ?? FALLBACK_SEED)).palettes;
};

/** The M3 color roles of a palette as `--md-*` custom properties. */
export function roleVars(id: PaletteId, dark: boolean, systemSeed: string | null): Record<string, string> {
  const p: Palette = PALETTES[id];
  const { primary: P, secondary: S, tertiary: T, neutral: N, neutralVariant: NV } = palettesOf(p, systemSeed);
  const tone = Object.fromEntries(ROLE_TONES.map(([k, light, darkTone]) => [k, p.tones?.[k] ?? (dark ? darkTone : light)])) as Tones;
  const hex = (palette: TonalPalette, key: keyof Tones) => hexFromArgb(palette.tone(tone[key]));
  return {
    '--md-primary': hex(P, 'primary'), '--md-on-primary': hex(P, 'onPrimary'), '--md-primary-container': hex(P, 'primaryContainer'), '--md-on-primary-container': hex(P, 'onPrimaryContainer'),
    '--md-secondary': hex(S, 'secondary'), '--md-secondary-container': hex(S, 'secondaryContainer'), '--md-on-secondary-container': hex(S, 'onSecondaryContainer'),
    '--md-tertiary': hex(T, 'tertiary'), '--md-tertiary-container': hex(T, 'tertiaryContainer'), '--md-on-tertiary-container': hex(T, 'onTertiaryContainer'),
    '--md-surface': hex(N, 'surface'), '--md-surface-container-lowest': hex(N, 'lowest'), '--md-surface-container-low': hex(N, 'low'), '--md-surface-container': hex(N, 'c'),
    '--md-surface-container-high': hex(N, 'high'), '--md-surface-container-highest': hex(N, 'highest'),
    '--md-on-surface': hex(N, 'onSurface'), '--md-on-surface-variant': hex(NV, 'onSurfaceVariant'), '--md-outline': hex(NV, 'outline'), '--md-outline-variant': hex(NV, 'outlineVariant'),
  };
}

/** Light or dark for a palette: the monochromes fix their own. */
export const isDark = (id: PaletteId, theme: 'dark' | 'light' | 'system', systemDark: boolean) => {
  const fixed = (PALETTES[id] as Palette).fixed;
  return fixed ? fixed === 'dark' : theme === 'system' ? systemDark : theme === 'dark';
};

/** Swatch for a palette row: primary and tertiary at display tones; a monochrome shows its own surface instead of the tertiary. */
export function swatch(id: PaletteId, systemSeed: string | null) {
  const p: Palette = PALETTES[id];
  const { primary, tertiary } = palettesOf(p, systemSeed);
  const second = p.tones?.surface !== undefined ? primary.tone(p.tones.surface) : tertiary.tone(80);
  return `conic-gradient(${hexFromArgb(primary.tone(60))} 0 50%, ${hexFromArgb(second)} 50% 100%)`;
}

const plugin = registerPlugin<{ accent(): Promise<{ color: string | null }> }>('DynamicColor');

/** The system accent (Android 12+ wallpaper color) as hex, or null where there is none. */
export const systemAccent = async () => (Capacitor.isNativePlatform() ? (await plugin.accent()).color : null);
